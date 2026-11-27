# zanhua.asia 项目 AI 交接手册

> 本文档是「赞话论坛」项目的完整交接包，供后续接手的 AI 或工程师阅读。任何一次改动都请遵循末尾的「每轮交付规范」。

---

## 1. 项目概览

- 站点：赞话论坛（中文社交/论坛 SPA）
- 域名：`zanhua.asia`（主域名，用户访问入口）
- 后端域名：`zanhuaweb.asia`（API 后端，走 Cloudflare）
- 服务器：香港 VPS（**主机、账号与全部凭据只记录在私有交接包里，本文件不再写任何口令**）
- 站点目录：`/var/www/html/zanhua`
- SQLite DB：`/var/www/html/zanhua/zanhua.db`
- 进程管理：`pm2` 应用名 `zanhua`，端口 3001
- 反代：nginx 1.18（HTTP/2、TLS 证书 `/etc/ssl/zanhua.asia/`）
- 备份机（仅冷备）：AWS（见私有交接包）
- GitHub Pages：`vivi232/zanhua-web`（静态资源 CDN）
- 用户技术水平：编程新手，通过手机操作

> ⚠️ 2026-11-28 安全整改：本文件的历史版本曾明文写出服务器 sudo 口令、GitHub PAT 前缀/后缀和 token 密钥前缀/后缀。现已全部移除。**这些凭据视为已泄露，必须轮换**（sudo 口令、PAT、以及 `ZANHUA_TOKEN_SECRET` —— 注意轮换 secret 会强制全站登出，需挑低峰期并提前告知用户）。
>
> 注意：**旧内容仍存在于该仓库的 git 历史 commit 里**，单改当前文件不能把它从历史中抹掉。要彻底清除只能重写历史 + 强推，风险较高（会破坏本地克隆与 Pages 构建关联），需用户明确要求后再做；轮换口令/令牌才是真正有效的止损。今后**任何** README（包括私有交接包）都不要把凭据写进公开仓库。

## 2. 网络与架构（关键，v124 修复）

**这是 v124 修复的核心：**

DNS 层面：
- `zanhua.asia` → CNAME 到 `vivi232.github.io`（GitHub Pages）
- `www.zanhua.asia` → 同上
- `zanhuaweb.asia` → Cloudflare（104.21.x、172.67.x）→ HK 服务器
- HK 服务器 nginx HTTPS 只匹配 `zanhua.asia`/`www.zanhua.asia`，但 DNS 不指过来，实际是「备用」

因此真实流量路径：
- 用户浏览器 → `https://zanhua.asia` → GitHub Pages 返回 index.html/app.js
- 静态资源（图片、字体、API）→ `https://zanhuaweb.asia/...` → Cloudflare → HK nginx (80) → pm2:3001
- SW 缓存的字体、默认头像等硬编码走 `https://154.201.81.86/zanhua/...`

**因此 app.js 里的 `API_HOST` 必须按 hostname 分派（v124 引入）**：

```js
const API_HOST = location.hostname === "zanhua.asia" || location.hostname === "www.zanhua.asia"
    ? "https://zanhuaweb.asia"
    : "";
const API_FALLBACK = API_HOST ? "https://154.201.81.86" : "";
```

- Pages 域名下：API 和媒体都走 `zanhuaweb.asia`
- HK 直连（例如 `zanhuaweb.asia/zanhua/`、`154.201.81.86/zanhua/`）：同源相对路径

CORS 已经在 `server.js` 里配置好，允许 origin：
```
https://zanhua.asia, https://www.zanhua.asia,
https://zanhuaweb.asia, https://www.zanhuaweb.asia,
https://vivi232.github.io, https://154.201.81.86,
https://banli.site, https://www.banli.site
```

对应 `sw.js` 的 `isSharedAsset` / `isUserMedia` 也已放行 `zanhuaweb.asia`（v124）。

## 3. 文件与仓库约束（硬规矩）

GitHub Pages 仓库 `vivi232/zanhua-web` 里**只能有**以下文件：
```
app.js, sw.js, index.html, app.css, 404.html, CNAME, ads.txt, README.md, zanhua_icon.webp
```

**绝对不允许**：`admin.html`、`server.js`（含管理员密钥和服务器逻辑）。

**服务器文件**（`/var/www/html/zanhua`）比仓库多出：
`server.js`, `admin.html`, `zanhua.db`, `uploads/`, `node_modules/`, 备份文件 `*.bak*`。

代码注释规则：**部署到 GitHub 和线上的 app.js / sw.js / index.html 必须无注释**，`scope_gate.js` 检查 `real=0` 才算通过。

## 4. 版本号规则

- `index.html` 中 `app.js?v=N` 的 N 是内部版本号（当前 N=149）
- 对外发布的版本公式 `v1.<(N-1)//30>.<((N-1)%30)+1>` **自 N=130（对外 v1.5.0）起废弃**，之后对外版本按功能里程碑手工命名，内部号 N 继续 +1
- `sw.js?v=` 单独计数（当前 21）
- `app.css?v=` 单独计数（当前 15）

## 5. 每轮交付规范（必须严格遵守）

一轮完整的改动 = 一次对话回合，按下列顺序执行：

1. **调研**：SSH 进 HK 服务器（paramiko）查代码、日志、数据
2. **修复**：本地 `/data/work` 编辑代码
3. **测试**：`node --check`、必要时 curl 验证接口
4. **构建**：确认无注释、scope_gate 通过
5. **部署**：masters 改完 → 服务器 `bash build.sh N`（Terser 压缩并落到 webroot，旧的 webroot 存成 `_prevwebroot_<时间戳>` 便于回滚）→ 需要重启时**必须 `pm2 restart zanhua` 且不加 `--update-env`**
6. **验证**：HTTPS 从公网拉一遍比对 md5
7. **推 GitHub**：走 `ghpush*.py`（GitHub API base64 blob → tree → commit → ref）
8. **README**：更新本文件
9. **交付 1 个交接包**：`zanhua-ai-handoff-v<N>.zip`，内部结构沿用 v123 包：
   `zanhua-handoff/{masters,dist/github,dist/server,server-config,server-extras,tools,README.md}`
   （其中 `README.md` 是 30 万+ 字符的完全手册，含凭据，**只发给 AI，绝不外传**；公开仓库里这份 `README.md` 不含任何凭据）
10. **一次中文汇报**：说明本轮做了什么、验证结果、用户下一步能感受到的变化；如涉及 pm2 restart，必须实测确认 `ZANHUA_TOKEN_SECRET` 未变、用户未被登出；提醒 GitHub Pages CDN 大约滞后 10 分钟生效（只有 push 时提醒）。

## 6. v124 变更摘要

- **修复未登录用户首页空白**：`API_HOST` 按 `location.hostname` 分派，Pages 域名下走 `zanhuaweb.asia` 跨域，HK 直连保持同源。之前 Pages 域名下所有 API 都请求到 GitHub Pages → 404 → 游客看不到任何帖子。
- **广告视频骨架屏期间预下载**：`adBootPriority()` 每次运行都会把当前广告视频路径写入 `localStorage.zanhua_advid`；下一轮 app.js 加载后，`render()` 之前直接从 localStorage 读取路径并调用 `adVideoBlobUrl()` 排队下载。这样在用户还在看骨架屏时视频字节已经拉回，等帖子渲染出来直接命中内存/IndexedDB 缓存。
- **SW 缓存兼容 zanhuaweb 域名**：`isSharedAsset` / `isUserMedia` 允许 `zanhuaweb.asia`/`www.zanhuaweb.asia` 的媒体命中 CacheStorage；`sw.js?v=18` 触发老用户重装。

## 7. 广告模块现状

- 广告行了权 `clientConfig.adConfig.enabled=false` 时（游客或未开启）走 `AdManager.injectFeed` 透传，不注入 `<ins class="adsbygoogle">`。
- 广告视频文件（例如 `/zanhua/uploads/posts/1793637683796_lj0r8b.mp4`）：`adMediaNames` 集合在启动时和 `adCreate` 时加入，绕过水印签名路径。
- `VIDEO_SIGN_AD_BUCKET = 30*24*3600`：广告视频签名 URL 30 天分桶，让浏览器/nginx 长缓存生效。
- **换广告（无需 pm2 restart）流程**：
  1. `POST /zanhua/api/admin/adUpload`（multipart 字段名 `files`，`compress=0`）→ 返回 `{code:1, data:{urls:[...], covers:[...]}}`
  2. `POST /zanhua/api/admin/adCreate`（字段 `video`，`skip_review=true, skip_compress=true`）→ 自动写入 `adMediaNames`
  3. `POST /zanhua/api/admin/adSetStatus` `{id, status:"paused"}` 停用旧的
  4. 管理员鉴权：`Authorization: admin_<...>`，HMAC 校验，uid = `10000000`，ts >= `SERVER_START_MS`
- 视频编码经验（1 vCPU 服务器）：
  - x265 太慢太大
  - x264 preset=veryfast+maxrate 会「马赛克」
  - **推荐**：x264 2-pass ABR + preset=medium
  - 当前 v123 已选定的码率结果：ad22_2p400 1.9MB / SSIM 0.986；ad23_2p350 0.86MB / SSIM 0.993

## 8. 服务器运维要点

- SSH：以 root 直连 HK（paramiko；主机与口令只写在私有交接包）
- 服务器默认 shell 是 **dash**，复杂命令一律写成脚本上传后用 `bash` 跑，不要在命令里嵌引号/`$( )`
- 上传：SFTP 落 `/tmp`，再 `install -m` / `cp -f` 到目标位置
- **`pm2 restart zanhua` 不会登出用户**：`ZANHUA_TOKEN_SECRET`、`VIDEO_SIGN_SALT`、`CODE_SIGN_SALT`、`ZANHUA_IDCARD_KEY`、`ZANHUA_ZUI_PASSWORD` 已固化在 pm2 环境（`/root/.pm2/dump.pm2`）。只要**不加 `--update-env`**，重启后密钥字节不变（v148 实测：进程 environ 与 dump.pm2 的 md5 完全一致）。加 `--update-env` 会用当前登录 shell 的环境覆盖，那些变量缺失时才会导致全站登出。
- 日志轮转：`/etc/logrotate.d/pm2-zanhua`（size 20M、rotate 7、copytruncate）。pm2 error log 曾长到 100MB 且无轮转。
- nginx reload 是安全的（`systemctl reload nginx`），只影响反代配置
- 日志：
  - `pm2 logs zanhua --lines 50`（错误日志常见有：水印处理失败 / ERR_HTTP_HEADERS_SENT，历史遗留，不影响主流程）
  - `/var/log/nginx/access.log` 只有 SW 硬编码到 IP 的资源请求，用户主流量走 Pages → 看不到

## 9. ads.txt 与 AdSense 状态

- 文件内容：`google.com, pub-3101480018553178, DIRECT, f08c47fec0942fa0`
- 部署路径：
  - GitHub Pages：`vivi232/zanhua-web/ads.txt` → `https://zanhua.asia/ads.txt` 200 OK
  - HK 服务器：`/var/www/html/ads.txt` → `https://zanhuaweb.asia/ads.txt` 也能命中（nginx HTTP 块有 `location = /ads.txt`，HTTPS 块同样有；Pages 走 GitHub，HK 走 nginx）
- 现状验证：
  - `curl -sL https://zanhua.asia/ads.txt` → 正确内容
  - `curl -sL https://www.zanhua.asia/ads.txt` → GitHub Pages 301 → apex → 正确内容
- Google AdSense 报「找不到 ads.txt」通常是 **Google 侧的抓取周期还没刷新**（每 24h+ 拉一次，有时几天），文件本身是可达的、格式正确的。如果持续不刷新，可以到 AdSense 面板「设置 → 我的广告文件」里请求重新抓取。

## 10. 常见坑（历史踩过）

- `paramiko` 首次装：`pip3 install paramiko`
- SSH 需要 `sudo` 时用 `echo pw | sudo -S`，不要用 `sshpass`
- 老 `gh132` 目录权限是 root，`cp` 会 permission denied，必须先 `sudo cp -f`
- Admin API 路径必须是 `/zanhua/api/admin/...`，否则会被 `checkAdmin` 拒绝（提示「请使用 zanhuaweb.asia/zanhua/ 访问管理员后台」）
- `adUpload` multer 字段名是 **`files`（复数）**，且是 `multer.array`
- `adUpload` 返回结构：`{code:1, data:{urls:[...], covers:[...]}}`
- Python f-string 里嵌 JS 的 `{}` 会解析报错，改成写脚本文件 SFTP 上传再执行
- GitHub API 从沙箱直连会被 GnuTLS / HTTP2 stream 报错，`raw.githubusercontent.com` 还会被 SSL reset；**推 GitHub 与校验仓库内容都要从 HK 服务器发**

## 10.1 v148 新增的坑

- 后台 try/catch 把接线错误吞掉：给 `getIpGeo()` 加过大范围 try/catch 后，测试脚手架漏拷贝 `CF_V4/CF_V6` 常量导致 `ReferenceError` 被静默吞成 `null`，误判成"接口不通"。**验证子系统时先直接调用它的判断函数**（`isCloudflarePeer` 等），再看整体结果。
- `sqlite3 <不存在的.db>` 会**创建**一个 0 字节库；曾因此在 webroot 造出多余的 `forum.db`。写库路径前先确认文件名（线上是 `zanhua.db`）。
- `linkGuestVisits()` 的 SQL 回调是 `() => {}`，出错会被完全吞掉。这类"看不见失败的写操作"必须在 DB 副本上用真实 `sqlite3` 驱动跑一遍，看 `changes` 计数。
- `pkill -f wm_worker.py` 会顺手杀掉生产水印 worker（`watermark.js:42` 会自动重启，但别依赖它）。

## 10.2 v149 新增的坑

- ★**SQLite 列亲和性**：`posts.id` 是 `TEXT PRIMARY KEY`、`user_violations.content_id` 是 `TEXT`，而 `reports.target_id` 声明为 `INTEGER`。node-sqlite3 绑定 **JS number 去查 TEXT 列永远返回 0 行**（不做隐式转换），症状就是"帖子明明在库里却报『帖子不存在』"。**一律把内容 id 归一成数字字符串再绑定**（`normContentId()` / `String(target_id)`），字符串对 TEXT 与 INTEGER 两种列都能命中。
- **`--update-env` 不要拼进组合命令**：本轮我在一条 `&&` 链里误带了一次 `pm2 restart zanhua --update-env`。pm2 该选项是**合并**登录 shell 环境、不是清空，恰好旧密钥还在 → 无人被登出，但这依赖实现细节、属于运气。规则：重启单独成一条命令，逐字写 `pm2 restart zanhua`，重启后立刻比对 `ZANHUA_TOKEN_SECRET` 的 md5。
- **服务器 loopback 调后台接口必须带 `Host: zanhuaweb.asia`**：`isAdminOnlyPath()` 有 `ADMIN_HOSTS` 网关（`banli.site` / `zanhuaweb.asia` / `154.201.81.86` / `zanhua.asia`），不带就被挡回"请使用zanhuaweb.asia/zanhua/访问管理员后台"。
- **解封必须"全量撤销"**：一条内容可能挂多条违规，只撤销最新一条会导致"帖子已恢复但仍标着已封禁"的自相矛盾状态。`liftContentPunish()` 现对该内容的全部未撤销违规一起处理，且遇 `永久封禁` 直接拒绝（防止用「解封」绕过永久封禁）。

## 11. 遗留 / 待做

- ~~`EMBED_QUALITY` 88 → 80~~ **v148 已做**（连同 `REQUEST_TIMEOUT_MS` 12s→60s、`wm_worker.py` `method=4`→`method=2`，见 §19）
- ~~举报成立不隐藏内容 / 帖子管理没有封禁功能~~ **v149 已做**（见 §21）
- ~~admin extract 超时 `3e4` → `3e5`、`EXTRACT_TIMEOUT_MS` `12e4` → `24e4`~~ **仍未做**：提取比嵌入更吃 CPU，1 vCPU 上 60s 内已跑不完典型样本，贸然放大超时会让用户端长时间空等；等有低峰窗口或换机器再处理
- **缩略图路由双次嵌水印放大**：`server.js` 的 thumb 处理链对同一张图可能再次触发嵌入（约 898–901 / 959 行附近）。改动会直接影响游客可见行为，未经用户明确要求不要动
- AdSense 如果继续报 ads.txt 未找到，去 AdSense 面板请求重新抓取

## 12. 关键代码定位（app.js）

| 位置 | 说明 |
|---|---|
| 行 56 | `API_HOST`（v124 修改，按 hostname 分派） |
| 行 58 | `API_FALLBACK` |
| 行 427 | `adDlGate` — 下载时暂停 imgPrefetch |
| 行 439 | `adQueueRun` — 优先级队列调度 |
| 行 467 | `adBootPriority` — 骨架屏阶段优先下载第一条广告（localStorage 保存） |
| 行 740 | `adFetchNow` — 拉单条广告 blob |
| 行 777 | `adVideoBlobUrl` — 加入队列并返回 promise |
| 行 1790 | `reportVisit()` — 页面访问上报；**v148 删掉了开头的 `if (!getToken()) return;`，游客也上报** |
| 行 1794 | `api()` — 所有 API 请求入口（带重试和 forceLogout 处理） |
| 行 4225 | `loadPosts` — 首页帖子加载 |
| 行 13213 / 13239 | boot 段与 `visibilitychange` 中的 `reportVisit()` 调用 |

## 13. 关键代码定位（server.js）

| 位置 | 说明 |
|---|---|
| 行 426 | `ALLOWED_ORIGINS`（CORS） |
| 行 430 | CORS 中间件 |
| 行 581 | 部分接口 `Access-Control-Allow-Origin: *` |
| 行 1615 | `getRealClientIP(req)` — v148 真实 IP 取值链（CF 范围校验 + XFF 抗伪造） |
| 行 2552 | `recordVisit()` — v148 起游客也入库，并写 province/city/district/isp/country |
| 行 2589 | `linkGuestVisits()` — 注册/登录时把 30 天内游客访问归到账号 |
| 行 3651 起 | v148 cz88 真实 IP 归属地子系统（`GEO_API_HOST` / 缓存 / `getIpGeo` 行 3814 / `provinceFromGeo` 行 3838 / `getIpGeoRow` 行 3862） |
| 行 6168 | `GET /api/ipGeo` — 改为走 cz88，只查调用者自己的 IP（**已移除 `?ip=` 透传，避免变成免费定位代理**） |
| 行 11106 | `GET /api/admin/userVisits` — 后台访问记录（含游客） |
| **行 3205–3400** | **v149 内容处置链**：`CONTENT_KINDS` / `normContentId()` / `getContentKind()` / `isRowHidden()` / `resolveContentTarget()` / `punishContent()` / `liftContentPunish()` / `openViolationsByContent()` / `notifyContentHiddenOnly()` |
| **行 10741** | `POST /api/admin/handleReport`（v149 重写：`{id, action, penalize?, reason?}`，结论写 `reports.handle_action/handle_note`） |
| **行 12106** | `POST /api/admin/banPostContent`（v149 新增：`{postId, action:'ban'/'unban', reason}`） |
| **行 12061** | `POST /api/admin/togglePostHidden`（v149：取消隐藏委托 `liftContentPunish`） |
| **行 1167–1169** | v149 容错 ALTER/索引：`reports.handle_action`、`reports.handle_note`、`idx_violation_content ON user_violations(content_id)` |
| 行 13943 | `adUpload` handler |
| `parseToken()` | Authorization 空/无效 → 返回 null → 游客路径 |
| `postList` | 游客返回 `{code:1, data:[4条]}`；`limited:true` 让前端显示「登录查看更多」 |

---

**接手第一步**：SSH 到 HK → `md5sum /var/www/html/zanhua/app.js`（应为 `f510d47f2d94ce17b166a3f8d95d4503`）→ `md5sum /var/www/html/zanhua/server.js`（v149 应为 `2bf956df1a9c33b90b5ad7ed8f8fb6fa`）→ `curl -sI https://zanhua.asia/ads.txt` 应 200。

**接手第二步**：用手机打开 `https://zanhua.asia`（无痕/未登录）→ 首页应能看到 4 条帖子；继续下滑应出现「登录查看更多内容」提示。


## 14. v125 安全加固（2026-11-11）

本次更新集中修复安全漏洞，无功能变更。版本 N=125，公开版本 `v1.4.5`。

### 路径穿越防护
`server.js` 以下端点增加 `..` / `\` 过滤 + `path.basename()` 双保险：
- `GET /res/fonts/:filename`
- `GET /res/pay/:filename`
- `GET /uploads/posts/:filename`（thumb 处理器）
- `GET /uploads/posts/:filename`（主处理器）
- `use /uploads`（通用 thumb 处理器，使用 `req.path`）
- `POST /api/signVideo`（`normalized.includes('..')` 检查）

nginx 层 `zanhua.asia` HTTP+HTTPS 块添加：`if ($request_uri ~* "\.\.") { return 403; }`

### X-Admin-Via 后门移除（P0-1）
- `server.js`：删除 `req.headers["x-admin-via"] === "banli"` 信任逻辑
- nginx（zanhua.asia + banli.site）：所有 proxy location 加 `proxy_set_header X-Admin-Via "";`
- CORS `Access-Control-Allow-Headers` 移除 `X-Admin-Via`

### 管理员 API 限速（P0-2）
`server.js` 新增 `adminRateLimit`：同一 IP 每分钟 admin API 超 60 次 → 429。

### admin.html XSS 修复（P1-1）
`keyword`、`h.nickname`、`s.user_nickname`、`v.violation_category`、`r.msg`、`b.value`、`b.appeal_reason`、`t.code` 均改用 `escapeHtml()` 转义。

### app.js XSS 修复（P1-2）
`c.lastMessage`（3 处）、`v.violation_category`（2 处）、`r.msg`（3 处）、`res.msg`（4 处）、`data.msg`、弹窗 `msg` 均加 `escapeHtml()`。

### 其他修复
- P1-4 企业上传：`entUpload` 加 `fileFilter` 白名单（pdf/doc/xls/ppt/zip/jpg/png/mp4 等）
- P1-5 JSON body：200MB → 2MB（防 DoS）
- P2-3 上传错误：`err.message` → `"上传失败，请重试"`

### P0-3 说明
`CODE_SIGN_SALT`、`ZANHUA_IDCARD_KEY`、`ZANHUA_TOKEN_SECRET` 已通过 pm2 环境变量固定，不依赖硬编码兜底值。本次未轮换（轮换会使现有兑换码失效）。

### pm2 状态
pm2 restart 未加 `--update-env`，环境变量保留，`ZANHUA_TOKEN_SECRET` 不变，**用户未被强制退出**。



## 15. v1.4.6（index.html N=126）评论加载修复

### 根因：评论广告导致无限递归崩溃（Stack Overflow）

`commentList` API 为已登录用户注入广告评论（`withCommentAds` → `injectCommentAdsFor`）。
广告对象由 `adCommentToSend()` 生成，其 `post_seq: 0`、`parent_seq: 0`。

`app.js` `loadComments()` 中 `buildTree(0)` 会取所有 `parent_seq == 0` 的条目，包括该广告。
`renderTopLevel(ad)` 调用 `collectAllDescendants(ad.post_seq = 0)`，后者再次找到 `parent_seq == 0` 的所有条目（包括广告本身），递归调用 → 无限递归 → 浏览器抛出 `RangeError: Maximum call stack size exceeded` → `list.innerHTML` 永不赋值 → 骨架屏永久停留。

**用户可见症状**：登录后打开任何有评论的帖子，评论区永久停留在加载骨架状态。未登录时广告不注入，故未登录用户不受影响。

### 修复（app.js v126）

三处 `renderTopLevel` 函数（帖子详情、表白墙、作业）均在开头加入：
```js
if (c.is_ad) return renderComment(c, "", "");
// 或 renderHwComment(c, "", "") 视场景而定
```

广告作为顶层元素直接渲染，不再参与 `collectAllDescendants` 递归。

### 附带修复：评论缓存竞态条件（race condition）

`_goPostDetailDirect()` 在命中 `postDetailCache` 时并行发起两个请求：`commentList` 和后台 `postDetail` 刷新。若 `postDetail` 先返回且数据有变（`!_same`），则触发第二次 `render()`，此时 `#commentList` 节点被替换，`loadComments()` 第二次运行时检查到缓存与数据相同（`_cc0.raw === html`）却跳过 `list.innerHTML = html` → 骨架持续。

修复：在缓存命中判断中加 DOM 有效性检查：
```js
if (_cc0 && _cc0.raw === html) {
    if (!list.querySelector(".comment-item")) list.innerHTML = _cc0.html;
    _rebindCommentExpandButtons(list);
    bindCommentLongPress();
    return;
}
```


## 16. v1.4.7（index.html N=127）广告评论 + 导航提速

### 评论广告图片不可见（collapsed 截断）

广告评论的 `content` 被包裹在 `.c-content.collapsed`（`-webkit-line-clamp: 3`），图片在折叠区外，用户必须点"展开"才能看到。

修复（app.js）：两处 `loadComments`（帖子详情、表白墙）渲染逻辑：
```js
`<div class="c-content${c.is_ad ? "" : " collapsed"}" ...>`
```
广告条目直接去掉 `collapsed`，全图无需展开即可见。

### 评论广告图片 1:1 裁剪

CSS `.post-images img { aspect-ratio: 1; object-fit: cover; }` 将所有帖子图片强制裁剪为 1:1。

修复（app.css）：在 `.comment-replies .c-content` 规则后新增：
```css
.comment-item .post-images img { aspect-ratio: auto; object-fit: contain; }
```
评论区图片按原比例显示。

### 评论广告位置：随机 → 始终最顶部

`injectCommentAds()` 原来使用 `feedAdSlots()` 随机插位。

修复（server.js）：固定插入位置：
```js
out.splice(0, 0, { ...onlyAd, is_ad: true });
```

### 帖子详情导航慢（水印预检阻塞）

`goPostDetail()` 原来先 `await` 一次 `checkWatermark` API，再跳转，导致点击后白等。

修复：水印检查移入 `_goPostDetailDirect()` 的 `postDetail` API 回调中；
`showProtectedPostWarning(postId, onConfirm)` 新增第二个参数，点击确认后直接渲染，不再重复压栈。

### 后台 postDetail 刷新触发不必要重渲染

缓存命中路径中，`_goPostDetailDirect()` 并行发 `api("/postDetail")` 后台刷新；
原逻辑：数据有任何差异（含点赞数）就 `render()` → 闪屏。

修复：只比较 `content` / `title` / `images`，其余字段静默更新：
```js
const contentChanged = r.data.content !== _pd.data.content
    || r.data.title !== _pd.data.title
    || r.data.images !== _pd.data.images;
if (contentChanged && document.getElementById("commentList")) { currentPostDetail = r.data; render(); }
else { currentPostDetail = r.data; }
```



## 17. v1.4.8（index.html N=128）帖子信息流广告文案样式

### 问题

`adRowToSend()` 返回帖子广告对象，文案放在 `title` 字段，`content` 字段为空。
`renderFeedItem()` 对 `p.title` 使用 `font-weight: 600` 标题样式，广告文案看起来像标题加粗，与正常帖子标题无异。

### 修复（app.js）

`renderFeedItem` 中区分广告与非广告的 title 渲染：
```js
${p.title && !isAd ? `<div style="padding:0 16px 6px;font-size:16px;font-weight:600;">${escapeHtml(p.title)}</div>` : ""}
${isAd && p.title ? `<div class="post-content" style="padding:0 16px 6px;">${formatContentWithTopics(p.title)}</div>` : ""}
```
广告文案改为 `.post-content` 正文样式（正常字重），视觉与帖子正文一致。


## 18. v1.4.9（index.html N=129）广告视频循环 + 评论图片布局 + 导航加速

### 广告视频反复重载问题

广告视频播放结束后，`IntersectionObserver` 或定时器触发 `playAdVideo()`，该函数对已有 `src` 的视频调用 `v.play()`，导致浏览器从头重新播放（blob URL 播放结束→再play→回到0秒）。

**修复（app.js）**：广告视频 `<video>` 添加 `loop` 属性：
```html
<video muted playsinline autoplay loop preload="auto" ...>
```

视频自然循环播放，不再触发 IO 重启。

同时改善 `hookAdVideoPlayer` 的 `error` 事件处理：若视频已处于 `ready` 状态且有 `src`，仅记录当前时间戳、延迟 400ms 重试 play，不删除 `src`、不显示加载图标：
```js
if (pl.classList.contains("ready") && vv.getAttribute("src")) {
    const _t = vv.currentTime;
    setTimeout(function() { vv.currentTime = _t; vv.play(); }, 400);
    return;
}
```

### 评论广告图片：对齐正文首字 + 缩至 2/3 宽

`.post-images { padding: 0 16px 8px; }` 的全局左 padding 使图片偏离文字左边 16px。

**修复（app.css）**：
```css
.c-content .post-images { padding: 0 0 8px; }
.c-content .post-images.single img { width: 66.67%; }
```

图片左边与正文首字对齐，宽度为文字区域的 2/3。

### 帖子详情导航仍慢：预填充缓存

首次点击帖子进入详情时，`postDetailCache` 为空，必须等待 `/postDetail` API 响应，期间显示"加载中"。

**修复（app.js）**：feed 数据加载完成后，立即用 feed 数据填充 `postDetailCache`（排除广告帖和受水印保护帖）。用户点击任意 feed 中的帖子时，缓存路径命中，立即渲染内容；后台 `/postDetail` 刷新补充 liked/collected 状态。
```js
list.forEach(function(p) {
    if (p && p.id && !p.is_ad && p.watermark_protected != 1) {
        postDetailCache[String(p.id)] = { data: p, ts: Date.now(), raw: JSON.stringify(p) };
    }
});
```

`refreshFeedDelta()` 中新增帖子同样写入缓存。

---

## v1.5.0 (v130) — 抖音去水印永久直链接入

### 背景
帖子广告的视频素材原先由本机 `/uploads` 直出，服务器带宽吃紧。目标是让客户端直接引用抖音官方 CDN 的无水印地址，把视频流量从本机剥离。

### 关键发现：永久直链，无需定时刷新
- 抖音作品的 `video_id`（`v0xxxx` 内部格式）是**永久文件 ID**，不随时间过期。
- 用 `https://www.douyin.com/aweme/v1/play/?video_id=<vid>&line=0&is_play_url=1` 作为 `<video>` 源：该端点免 Cookie、免签名，每次请求 302 到一个**新生成的签名 CDN 地址**，因此不存在过期问题，无需任何定时刷新逻辑（比原设想的"每 5 分钟拉取"更稳）。
- 实测 CDN 防盗链规则：`Referer` 为空 或 `Referer=www.douyin.com` → 200/206；`Referer=其它任意站点`（如 zanhua.asia）→ 403。Range 分片（206）正常，浏览器可拖动进度。

### video_id 提取方案
用 Evil0ctal/Douyin_TikTok_Download_API 的公开 demo 实例（`api.douyin.wtf`，内置 demo 账号）走异步任务接口提取：
```
POST /api/v1/auth/login  {username:demo, password:<公开demo口令>}
POST /api/v1/parse?wait=30  {url:<分享链接>}
→ data.media.video.urls 末项 / play 链接内含 video_id=v0xxxx
```
注意：该接口存在风控冷却（circuit_open / 限流），需带重试；个别设为非公开的作品返回 NOT_FOUND。

### 改动
1. **app.js** — 广告 `<video>` 与全屏播放器 `<video id="player-video">` 增加 `referrerpolicy="no-referrer"`，使跨站请求不带 Referer，命中 CDN 白名单。
2. **app.js** — `adFetchNow()` 对非本站（`!mediaIsFirstParty`）URL 直接返回原地址，跳过 IndexedDB blob 抓取（跨站 fetch 会带本站 Referer 触发 403，且抖音 CDN 本就带宽优化，缓存无意义）。
3. **数据库 ads 表** — ad 27（吴泽拓新 iPhone18）`video` 字段切为 `.../aweme/v1/play/?video_id=v02f52g10003danl1bfog65mvh261bd0&line=0&is_play_url=1`，`video_w=1024 video_h=576`，封面保留本地 webp。`server.js` 的 `adMediaUsable / adRemoteUrl / adRowToSend` 早已支持远程视频 URL，无需改动。

### 权重 / 多广告（复核，均已具备）
- `weight` 7 档（极低1/低2/较低3/常规4/较高5/高6/极高7）在 `admin.html` 发布表单与列表下拉均可设，落库到 `ads.weight`。
- `adWeightBoost=[1,2,3,5,8,13,21]`，`feedAdSlots` 每页生成多个广告位，`adSeqPick(ads,k,prevId)` 用 `prevId` 过滤确保同页不连续重复同一广告。

### 待办
- ad 28（星海轨迹 iPhone18）解析返回 NOT_FOUND，需作者把作品设为公开后再切直链；当前仍走本机 mp4。


---

## 19. v131 → v147 版本索引（历史文档缺失，按 GitHub commit 与线上实测还原）

v1.5.0（N=130，抖音去水印永久直链）之后没有再逐版写文档，内部号一直加到 N=147。可核实的关键节点：

| N | 说明 |
|---|---|
| 131–139 | 广告视频 blob 化与 `ad.zanhua.asia` 直连调试期（仓库多出 `dytest.html`、`videos/ad27.mp4`、`videos/ad28.mp4`）；`backup_v140_adblob` 是这一段的存档点 |
| 140–144 | 144 = `2e3d43b175`「江苏上课时段实时封禁 + 后台节假日设置 + NTP 每 3 天校准」（改了 server.js ⇒ 有 pm2 restart） |
| 145 | `77fa3bbbf4`：app.js 改为 Terser 压缩上线，并建 `/root/zanhua_master`（700/root）私有原文 + `build.sh N` 流水线，公开仓库只放压缩产物 |
| 146 | `9cd34199`：Apple squircle 圆角引擎 → **已被 `e85da0f5` revert** |
| 147 | `3daafb09`：`index.html` / `404.html` 加 no-cache meta，强制刷掉旧缓存 |

对外版本号自 N=130 起不再用公式推算，以 commit 描述与本表为准。


## 20. v1.5.1（index.html N=148，2026-11-28）— 真实 IP 归属地（cz88）+ 水印超时修复

这一版是两件事：**归属地从"猜"变成"查"**，以及**水印嵌入失败（请求超时）的根因修复**。

### 20.1 为什么要换掉旧的归属地逻辑

线上 IPv6 普及后，大量用户的 socket 源地址是移动/联通的 IPv6 前缀，而旧的 cz88 IPv4 库对 IPv6 无能为力，于是 `resolveProvinceForUser()` 退化成"翻这个账号历史上出现过的 IPv4 记录"来猜省份 —— 用户换了网络就报错省，注册地也长期为空。

实测验证了换掉它是可行的：中国联通 IPv6 `240e:3a3:a209:7651:...` 用 cz88 阿里云接口 90ms 返回 `江苏 / 扬州市 / 高邮市 / 中国电信`（该前缀实际由电信代播，说明必须查真实 IP，历史猜测毫无意义）。旧的 `pickUserIPv4()` 与 IPv6 回退分支已删除。

### 20.2 后端 cz88 子系统（server.js 行 3651 起）

对用户的 6 条硬性要求逐条落实：

1. **每个 IP 缓存 7 天**：内存缓存 `GEO_TTL_MS = 7*24*3600*1e3`，另加磁盘缓存 `/var/lib/zanhua/geo_cache.json`（600/root，30 秒防抖 + 每 5 分钟定时落盘，启动时回灌）。查不到的结果进 10 分钟负缓存，同一 IP 的并发请求用 in-flight 去重合并，条目上限 2 万。
2. **超时 2.5s，任何异常都不抛错**：`https.request` 设 `timeout = 2500`；超时、网络错误、HTTP 非 200、JSON 解析失败一律 `resolve(null)`，全链路外层再包一层 try/catch。**用户端绝不会因为定位失败而看到报错或变慢。**
3. **`get_real_client_ip()`**：即 `getRealClientIP(req)`（行 1615）。先判断 socket 对端是否落在 Cloudflare IP 段内 —— 只有落在 CF 段里才信任 `CF-Connecting-IP`，否则从 `X-Forwarded-For` 右侧往左扫第一个非 CF、非内网地址；再退回 nginx 写的 `X-Real-IP`，最后退回 socket 对端。伪造 XFF 头拿不到别人的归属地。
4. **AppCode 绝不出现在前端和日志**：密钥只存在 `/etc/zanhua/geo.env`（目录 700、文件 600、owner root），由服务端按需读取。实测 `ZANHUA_TOKEN_SECRET` 所在的那个 node 进程环境里 **没有** `GEO_APPCODE`，压缩后的 app.js / index.html / 仓库文件里也搜不到该字符串。
5. **函数签名**：`getIpGeo(ip)` → `Promise<{country, province, city, districts, isp} | null>`。
6. **前台只显示省份，城市/区/运营商只在后台可见**：`provinceFromGeo()` 把港澳台规范化为「中国香港 / 中国澳门 / 中国台湾」，海外返回国家名，国内返回去后缀的省名 —— 这是用户端唯一可见的字段。`city / district / isp / country` 落库后仅 `admin.html` 的「归属地」列与访问记录弹窗渲染。

`GET /api/ipGeo`（行 6168）也改成走 cz88，返回 `{country, regionName, province, city, districts, isp}`，并且**只允许查调用者自己的 IP** —— 我顺手删掉了原来的 `req.query.ip` 透传，否则它会变成一个可以被任何人刷的免费定位代理（还顺带消耗你的 AppCode 配额）。

### 20.3 游客访问记录与注册/登录归户

- 前端 `reportVisit()` 原本第一行就是 `if (!getToken()) return;`，后端 `/api/visit` 也只记已登录用户 —— 游客访问从来没有被记录过。现在两端都放开：新增 `GET /api/visit` 无条件写库，游客行 `uid = ''`。
- `recordVisit()`（行 2552）一次写入 `province/city/district/isp/country`；命中内存缓存就同步写，没命中就先插占位行、拿到结果再按 `lastID` UPDATE，不阻塞响应。
- `linkGuestVisits()`（行 2589）在**注册成功**和**登录成功**两条路径后各调一次，把 30 天内 `uid=''` 且 `cleared=0`、device 或 fp 相同的游客行 UPDATE 到该账号名下，并回填空手机号。
- `users` 表补齐注册期采集：`register_city / register_district / register_isp` 与 `last_province / last_city / last_district / last_isp`（连同原有列一起 INSERT，16 列）；`user_visits` 也加了 `province/city/district/isp/country`，并建 `idx_visit_env`。
- 后台新增「游客访问记录」按钮（同一弹窗，`uid='guest'`），游客行带 `游客` 徽章；实测在 DB 副本上跑真实的链接 SQL：命中 1 行、手机号成功回填、不匹配的游客行保持 `uid=''`。

### 20.4 水印「嵌入失败：请求超时」根因与修复

`水印嵌入失败: 请求超时` 不是 Pillow 慢，而是超时预算给少了 + 编码参数太重：

- `watermark.js:17` `REQUEST_TIMEOUT_MS` 由 12s 提到 **60s**（`EXTRACT_TIMEOUT_MS` 保持 120s 未动，理由见 §11）。
- `watermark.js:15` `EMBED_QUALITY` 88 → **80**（可用 `WM_QUALITY` 环境变量覆盖）。
- `wm_worker.py:33` WEBP `method=4` → **method=2**：1 vCPU 上 method 4 的压缩搜索耗时远超必要，肉眼差别很小。
- 修复后嵌入实测 **0.31–0.36s**（热路径），比修复前基线快约 3 倍，错误日志里的超时条目不再新增。
- 诊断记录与两份 patch 存 `wm/`（根因分析 + `01-watermark-timeout-12s-to-60s.patch` + `02-optional-method2-quality80.patch`）。

### 20.5 顺带处理的运维债与一处源码安全回退

- pm2 错误日志已长到 **100MB 且没有轮转** → 新增 `/etc/logrotate.d/pm2-zanhua`（size 20M、rotate 7、compress、copytruncate），已强制跑过一次，当前错误日志 0 字节、历史保留在 `.1`。
- `/root/zanhua_master/app.js` 曾一度变成"只有压缩产物、没有原文"（v145 建流水线后又退化），本轮用可还原的可读源码替换，并逐字节 diff 确认与线上产物只差本轮这一处改动（删 `reportVisit` 的游客 return 门）。原文流水线恢复正常。
- 本 README 曾把服务器 sudo 口令、PAT 与 token 密钥片段写进公开仓库 → 已在 §1 移除并加了轮换提示。

### 20.6 线上状态与验证（2026-11-28）

| 文件 | md5 |
|---|---|
| webroot `server.js` | `5138f1dc52dcbc1d72a483f9f42aaccc` |
| webroot `app.js` | `f510d47f2d94ce17b166a3f8d95d4503` |
| webroot `index.html` | `d3f82e8ca90140e5d54e6ea938cbd0ad`（`app.js?v=148`、`sw.js?v=21`） |
| webroot `admin.html` | `56969af01056987538b8368bcc72d3ec` |
| master `watermark.js` | `d5991dcda56615db72eae312c67d47e0` |
| master `wm_worker.py` | `547f60d83e2e6ed6a7858e3f98a1d591` |

- GitHub commit `c7980a0a098d053f1a7ebba90c5bb62622b03027`（只推 app.js / index.html / 404.html；`admin.html`、`server.js` 从未进仓库，Pages 上 `admin.html` 仍 404）。
- pm2 restarts **127 → 131**（本轮共三次重启，每次都**不加** `--update-env`）：实测 `ZANHUA_TOKEN_SECRET` 在 node 进程 environ 与 `/root/.pm2/dump.pm2` 里字节完全相同（64 字符，md5 值只登记在私有交接包，不写进公开仓库），**本轮没有任何用户被强制登出**。
- 测试数据已清理：临时游客行与 `/tmp` 下的 DB 副本全部删除，`user_visits` 里无残留。

### 20.7 同轮的 IP 链路修正（重要：这解释了为什么之前几条测试是废的）

第一次上线后我自测发现：经 `cloudflared` 隧道进来的请求，`user_visits.ip` 被记成 `::ffff:127.0.0.1`、归属地全空，`/api/ipGeo` 一律「定位失败」——而 cz88 接口本身在服务器上是正常的（直连 `8.8.8.8` 与联通 IPv6 都返回 200 + 正确数据）。

根因不在接口，而在自己的 IP 工具函数：node 双栈 socket 会把 IPv4 连接的 `remoteAddress` 写成 **IPv4-mapped IPv6**（`::ffff:127.0.0.1`），`ipToBytes()` 按 IPv6 解出 16 字节，而 `isPrivateOrLoopback()` 写的是 `if (!b || b.length !== 4) return false;` → mapped 形式的 `127.x/10.x/192.168.x` 全被判成「公网」，于是"只信任本机代理转发头"的分支根本进不去。

修了两处（都在 server.js 行 1480 起的 IP 工具区）：

1. `cleanIpRaw()` 把 `::ffff:a.b.c.d` / `::a.b.c.d` 归一成点分 IPv4 —— 内网判断、CF 段匹配、落库、封禁匹配从此只看一种形式。
2. `getRealClientIP()` 改成显式可信门：仅当 socket 对端 ∈ Cloudflare 段 **或** 是本机回环/内网时，才依次采信 `CF-Connecting-IP` → `X-Real-IP` → `X-Forwarded-For`（右起，跳过 CF 段与内网）；外部直连时转发头一概不信（ufw 默认拒绝 3001，外部本来就打不到 node）。`X-Real-IP` 落在 CF 段时也跳过——CF 回源时 nginx 的 `$remote_addr` 就是 CF 边缘 IP，存下来只是一条定位不了的废记录。

**为什么回环对端可以信转发头**：能到 node 的只有本机 nginx 与本机 cloudflared；而 Cloudflare 自己会覆盖 `CF-Connecting-IP`（客户端带这个头进来会被 CF 直接 `403 error code 1000`，实测）。所以"对端是本机"≈"这些头是我们自己的前置写的"。

**为什么这不是"为了让测试变绿"**：服务器上有 `cloudflared tunnel run`，`zanhuaweb.asia` 走 CF 代理。真实访客经隧道进来时 nginx 看到的 `$remote_addr` 就是 `::1`，真实 IP 只存在于 CF 头/XFF 左段；不这么改，所有隧道访客的归属地会永久为空。

验证：
- 纯函数单测 12 条全过（★切代码做单测时必须从 `const CF_V4 =` 开始切，只从 `function cleanIpRaw` 起切会漏掉 CF 段常量，`isCloudflarePeer` 抛 ReferenceError 被外层 try/catch 静默吞成 null —— 本轮第一次误判「接口不通」就是这么来的）。
- 服务器本机：`X-Forwarded-For: 240e:3a3:a209:7651:...` → `中国/江苏/扬州/高邮市/中国电信`；`8.8.8.8` → `美国/加利福尼亚州/山景城/Google LLC`；伪造内网 `10.1.2.3` → 正确降级「定位失败」。
- 沙箱走公网隧道（不带任何伪造头）：新增记录 `ip=39.102.163.47`、`province=北京`、`isp=阿里云`；`/api/ipGeo` 同路径返回 `中国/北京/北京/阿里云`。
- 本轮测试产生的 7 条游客记录（id 640–646）已全部删除，`user_visits` 回到 637 条；error log 0 字节。
- pm2 restarts 最终 **127 → 131**（三次重启都没加 `--update-env`，`ZANHUA_TOKEN_SECRET` md5 始终一致，**无人被登出**）。
- 顺带改掉 `build.sh` 结尾的误导提示——它原本教人 `pm2 restart zanhua --update-env`（连回滚提示也是），这正是历史「全站登出」的源头；现在写明**绝对不要加 `--update-env`** 并附密钥自检命令。

---

## 21. v1.5.2（index.html N=149，2026-11-28）— 举报成立真正下架内容 + 帖子管理新增「封禁 / 解封」

用户原话：**「你优化一下代码。还有，你那个帖子管理里面没有帖子封禁的功能。用户举报帖子，举报成立之后，没有办法让那个帖子自动隐藏。」**

### 21.1 之前的真实缺陷（已复现确认）
- 后台点「举报成立」只写 `reports.status=1` 和一段给举报人的话术，**从不调用任何下架函数** → 被举报的帖子照样公开。线上积压的举报 #4 / #5（帖子 `7006155273`、`6161092350`，2026-11-24 因「色情 / 性暗示」被举报，内容涉及诱导未成年人）就是「处理完了但还挂在站内」。
- 后台「帖子管理」只有 `隐藏 / 恢复显示`，没有封禁语义，也看不到该内容是否已经产生违规记录、处罚多久。
- `togglePostHidden` 取消隐藏只把 `visibility` 改回 `public`，**不撤销对应的违规记录** → 用户处罚还在生效、页面却显示「内容正常」，状态自相矛盾。

### 21.2 本轮做法：把「下架」收敛成唯一一条链（`server.js` 行 3205–3400）
| 函数 | 作用 |
|---|---|
| `CONTENT_KINDS` | 6 类内容的元数据：`post / comment / confession / confession_comment / homework / homework_comment / message`，各自记录表名、`hideTarget`、作者列（私信是 `from_user`）、正文字段、中文名 |
| `normContentId()` | ★把内容 id 统一成数字**字符串**再绑定（见 §10.2 的亲和性坑） |
| `resolveContentTarget()` | 定位内容行，返回 `{found, id, kind, label, hideTarget, row, hidden, authorId, text}` |
| `punishContent()` | **唯一下架出口**：总是隐藏（幂等），`penalize` 为真且作者不是管理员时再计一条违规 |
| `liftContentPunish()` | **唯一点**：撤销该内容**全部**未撤销违规 + 还原可见性；遇「永久封禁」直接拒绝并提示去「违规管理」人工处理 |
| `openViolationsByContent()` | 批量反查「这条内容还有没有生效处罚」，给列表打「已封禁」标记，走新索引 |

接入点全部走这条链，不再各写各的状态：
- `POST /api/admin/handleReport`（重写、扁平化）：`approved` → `punishContent`，`rejected` → 只标记；目标已删 → `approved_target_gone`；类型不认识 → `unknown_type`（**不会假装成功**）。结论写进新增的 `reports.handle_action`（`violation_hidden` / `hidden_only` / `rejected` / …）与 `reports.handle_note`。
- **新增** `POST /api/admin/banPostContent`：`{postId, action:'ban'|'unban', reason}`。管理员主动封禁必然计违规；解封会提示撤销了几条违规记录。
- `togglePostHidden` 的「取消隐藏」委托 `liftContentPunish`，被拒绝时把原因原样抛回后台。
- `GET /api/admin/reports` 批量补充 `target_exists / target_hidden / target_author`；`GET /api/admin/posts` 补 `visibility` 与 `banned / violation_id / penalty_*`。

### 21.3 后台界面（admin.html，287KB / 4,655 行，**永不进 GitHub**）
- 帖子列表三态徽章 `正常 / 已隐藏 / 已封禁`（封禁显示处罚类型与天数），按钮随状态给 `解封` / `恢复显示`+`封禁` / `隐藏`+`封禁`；封禁前弹框填原因并二次确认。
- 举报面板重写：新增「内容状态」列与红色 `成立但仍可见` 徽章；处理弹窗三选一 `计入违规并隐藏` / `仅隐藏不处罚` / `驳回举报` + 处置说明；原因码全部中文化。
- ★修掉帖子标题未转义导致的后台 XSS（管理员打开含 `<img onerror>` 的标题即会执行）。

### 21.4 顺带的代码优化
删除重复注册的死路由 `POST /api/admin/delPost`（同名注册两次、后者永不生效）；`handleReport` 从 4 层回调金字塔压平；新增 `idx_violation_content`；修 `reportDetail` 因 id 绑定错误**永远加载不出被举报帖子**的老 bug；修后台列表 XSS。

### 21.5 验证
- 离线功能测试 **39 项断言全过**（在生产库的副本上跑，测完删除副本，库里没有留下任何测试行）。
- 线上回环实测：两条积压举报现返回「举报成立：已隐藏帖子 #7006155273，用户端不再显示」；两帖 `status=1 / visibility='moderation_hidden' / pre_hide_visibility='public'`，用户端读 SQL 已查不到；本轮按「仅隐藏、不追溯计违规」处置，要升级成处罚可用新的「封禁」按钮重做。
- `pm2 restarts` 131 → **133**，`ZANHUA_TOKEN_SECRET` md5 与 `/root/.pm2/dump.pm2` 一致 → **无人被登出**（中途一次 `--update-env` 误触已核实无害，教训见 §10.2）。
- 匿名访问、`/app.js?v=149` 正常，pm2 error log 无新增。GitHub 本轮只需推 `index.html` / `404.html`（`app.js` 与仓库逐字节相同，未重推）。
