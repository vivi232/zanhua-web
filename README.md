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

- `index.html` 中 `app.js?v=N` 的 N 是内部版本号（当前 N=150）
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

## 10.3 v150 新增的坑

- ★**「仅隐藏」也必须可申诉，但它绝不能进处罚阶梯**。v149 的「仅隐藏」发的是一条纯文本 `内容处理通知`，前端渲染成普通气泡、没有申诉入口。v150 改成写一条 `user_violations.hidden_only=1` 的记录，复用与阿里云自动审核**一字不差**的 `用户违规通知` 模板（前端只认这条模板才会渲染卡片 + 「查看详情」跳安全中心申诉）。三处必须同时成立，缺一条就会变成真处罚：`penalty_type='内容隐藏'`、`penalty_days=0`、`penalty_end_time=''`，并且 `content_type` **永不升级成 `all`**。
  - 阶梯计数 SQL 必须带 `AND COALESCE(hidden_only,0)=0`（`server.js:3176`），否则点几次「仅隐藏」就把用户推到「限制功能 / 永久封禁」。
  - 历史重算 `recalc_violations_penalty_once`（`server.js:1332`）同样要排除 `hidden_only`，否则重启后这些记录会被阶梯公式重新算成真实处罚。
  - 功能拦截查询只认 `penalty_type IN ('限制功能','永久封禁')`，所以 `内容隐藏` 天然不会封功能——**不要**为了让它「生效」去改这条查询。
- **疑似违规（medium）不再自动下架**：`enqueueSuspect()`（`server.js:3536`）现在只 INSERT `content_suspects`，不再 `setReviewFlag(...,1)`。以前写 `review=1` 会让帖子在青少年模式信息流里被悄悄摘掉（列表 SQL 带 `AND (p.review IS NULL OR p.review=0)`），等于没经人工复核就自动处罚。`setReviewFlag()` 仍保留，用于「放行」时清除历史遗留的 `review=1`。
- **`/api/admin/suspects` 的 id 亲和性坑复发过一次**：`content_suspects.content_id` 是 **INTEGER**，而 `posts.id` / `user_violations.content_id` 是 **TEXT**。跨表判定「这条内容还在不在 / 是不是已被隐藏」时必须 `normContentId()` 转成字符串绑定，否则永远显示「内容不存在」。
- **评论数不能用 ±1 维护**：`hideViolationContent` 用 `MAX(comments-1,0)` 而恢复用 `comments+1`，遇到计数本就对不上、或重复隐藏同一条内容时，**解封一次就把评论数凭空加 1**（v150 自检实测复现）。现改为按真实可见评论数重算：`UPDATE posts SET comments=(SELECT COUNT(*) FROM comments WHERE post_id=? AND COALESCE(status,0)=0) WHERE id=?`。
- **后台 loopback 调 admin 接口仍要带 `Host: zanhuaweb.asia`**；另外 `checkAdmin()` 只认 `Authorization: Bearer admin_<base64(uid:ts)>.<hmac>` 且 `ts >= SERVER_START_MS`——**重启即作废旧 token**，自检脚本必须在重启之后现造 token。
- **CZ88 接口的查询参数是 `?ip=`，不是 `?v=`**：写成 `?v=` 时接口 HTTP 200 但 `code != 200`，表现为「全部解析失败」，很容易误判成配额用尽。

## 11. 遗留 / 待做

- ~~`EMBED_QUALITY` 88 → 80~~ **v148 已做**（连同 `REQUEST_TIMEOUT_MS` 12s→60s、`wm_worker.py` `method=4`→`method=2`，见 §19）
- ~~举报成立不隐藏内容 / 帖子管理没有封禁功能~~ **v149 已做**（见 §21）
- ~~评论 / 作业 / 表白墙没有封禁入口、后台看不到疑似违规之外的内容处置状态~~ **v150 已做**（`/api/admin/banContent` + 新增「评论管理」页，见 §22）
- ~~疑似违规被自动处理（自动 `review=1` 下架）~~ **v150 已改为只登记、由管理员判定**（见 §22.3）
- ~~后台没有「有哪些待办 / 未读」的汇总~~ **v150 已做**（`/api/admin/pendingSummary` + 顶栏铃铛、侧边栏红点、概览面板，见 §22.4）
- ~~历史 IP 归属地没校准、后台看不到省 / 市 / 区县~~ **v150 已做**（CZ88 全量回填 + 后台用户列表三段归属地，见 §22.5）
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
| **行 12145** | `violationKindLabel()` — **v150** 违规类型中文化（帖子 / 评论 / 作业 / 表白墙内容 / 表白墙评论 / 作业评论 / 私信 / 昵称 / 简介 / 头像 / 视频内容 / 账号） |
| **行 12165** | `violationPenaltyLabel()` — **v150** 处罚文案，`penalty_type='内容隐藏'` 或 `hidden_only=1` 显示「内容已隐藏」，不再出现「0天封禁」 |
| 行 12175 | `renderSafetyCenter()` — 安全中心，违规列表与申诉入口（v150 起同样吃上面两个 helper） |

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
| **行 3211–3410** | **v149 内容处置链**（v150 扩充）：`CONTENT_KINDS`(3220) / `normContentId()`(3236) / `getContentKind()` / `isRowHidden()` / `resolveContentTarget()` / `punishContent()`(3299) / `liftContentPunish()`(3343) / `openViolationsByContent()`(3404) |
| **行 3110 / 3139** | `hideViolationContent()` / `restoreViolationContent()` — **v150 改为按真实可见评论数重算 `posts.comments` / `homework.comments`**，不再 ±1 |
| **行 3168** | `recordViolation()` — **v150 新增第 9 参 `opts.hiddenOnly`**：写 `hidden_only=1`、`penalty_type='内容隐藏'`、天数 0、无结束时间、`content_type` 不升级 `all`，但通知模板与自动审核完全一致（含 32 位 `appeal_token`，可申诉） |
| **行 3176** | ★阶梯计数 SQL 带 `AND COALESCE(hidden_only,0)=0`（仅隐藏不累犯） |
| **行 1332** | `recalc_violations_penalty_once` — 同样过滤 `hidden_only`，防止重启后把「仅隐藏」重算成真实处罚 |
| **行 1172** | v150 容错 ALTER：`ALTER TABLE user_violations ADD COLUMN hidden_only INTEGER DEFAULT 0` |
| **行 3536** | `enqueueSuspect()` — **v150 只登记 `content_suspects`，不再写 `review=1`**（疑似违规先不处理，交管理员判定） |
| **行 10433** | `POST /api/admin/handleSuspect` — **v150 重写**：`{id, action:'pass'|'violation', penalize, note}`，内容类走 `punishContent`，昵称/简介走重置，头像/视频帧删文件；结论写 `content_suspects.handle_note` |
| **行 10368** | `GET /api/admin/suspects` — v150 补 `type_label / user_phone / can_ban / content_found / content_hidden / content_state`（正常展示 / 已隐藏 / 已删除不存在） |
| **行 10890** | **★v150 新增** `GET /api/admin/pendingSummary` — 待办中心：举报 / 申诉 / 疑似违规 / 意见反馈 / 解封申诉 / 订阅订单 / 服务订单 / 企业认证，返回 `{items,total,fresh,window_ms}`，`?since=` 自定义未读窗口（默认 24h） |
| **行 12264** | **★v150 新增** `adminPunishContent()` + 行 12322 `POST /api/admin/banContent` — `{contentType, contentId, action:'ban'|'hide'|'unban', reason}`，7 类内容统一走这条 |
| 行 12325 | `POST /api/admin/banPostContent` — v149 的帖子专用入口，现仅做参数归一后转 `adminPunishContent`（兼容旧按钮） |
| **行 12335 / 12365** | **★v150 新增** `ADMIN_COMMENT_KINDS` + `GET /api/admin/comments` — 帖子评论 / 表白墙评论 / 作业评论三张表的后台列表（表名、外键、父表标题列全部白名单常量），带 `hidden / banned / penalty_type / hidden_only / parent_title` 与三页签计数 |
| 行 10985 | `GET /api/admin/users` — **v150 起额外返回 `register_isp`**（连同 register/last 的 province/city/district），后台据此显示三段式归属地 |
| 行 9213 / 12445 | `GET /api/admin/homeworks` / `GET /api/admin/confessions` — v150 补 `COALESCE(status,0)` 与 `openViolationsByContent()` → `hidden / banned / penalty_type / hidden_only` |
| **行 10826** | `POST /api/admin/handleReport`（v149 重写，v150 起「仅隐藏」返回 `hidden_only` 并生成可申诉记录），结论写 `reports.handle_action/handle_note` |
| **行 1167–1172** | v149 容错 ALTER/索引：`reports.handle_action`、`reports.handle_note`、`idx_violation_content ON user_violations(content_id)`，v150 再加 `hidden_only` 列 |
| 行 13943 | `adUpload` handler |
| `parseToken()` | Authorization 空/无效 → 返回 null → 游客路径 |
| `postList` | 游客返回 `{code:1, data:[4条]}`；`limited:true` 让前端显示「登录查看更多」 |

---

**接手第一步**：SSH 到 HK → `md5sum /var/www/html/zanhua/app.js`（v150 应为 `6bd01903809a33617e93d5f0bee7b12c`）→ `md5sum /var/www/html/zanhua/server.js`（v150 应为 `086e919731522fb7eb33eb34bd729112`）→ `md5sum /var/www/html/zanhua/admin.html`（`93c9d48b0cb1c2d75c2d043775c6e4f4`，**永不进 GitHub**）→ `curl -sI https://zanhua.asia/ads.txt` 应 200。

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

---

## 22. v1.5.3（index.html N=150，2026-11-28）— 全站内容封禁 + 「仅隐藏」可申诉 + 疑似违规只登记 + 后台待办中心 + CZ88 归属地校准

用户原话：**「你帖子、评论、作业、表白墙都要有这种封禁的系统，然后要和用户封禁的那种提示差不多，也要是同样可以申诉……那个阿里云内容安全审核……帖子违规处理的那种提示就是非常好的，你就按照他那种样式。」「阿里云内容安全审核，这个疑似违规你没有做好。疑似违规就先不处理，让管理员来处理。」「你给管理员后台做个未读消息功能，就是需要处理的事，比如说又有哪些新增的订阅订单，有哪些要处理的举报、申诉、疑似违规之类的。」「你用 CZ88 把之前的 IP 校准一遍，在平台上面显示正确的 IP 归属。」「而且管理员后台似乎看不到省、区、县。管理员后台要能看到省、区、县。」**

### 22.1 本轮交付的五件事
| 需求 | 落地 |
|---|---|
| ① 帖子 / 评论 / 作业 / 表白墙都能封禁，提示同款、可申诉 | 新增 `POST /api/admin/banContent`（`server.js:12264` / `12322`）+ 后台新页「评论管理」（`/api/admin/comments`）；帖子/表白墙/作业列表补状态列与 `隐藏 / 封禁 / 解封` 按钮 |
| ② 「仅隐藏」也走自动审核那套提示且能申诉 | `recordViolation(..., {hiddenOnly:true})` 写 `user_violations.hidden_only=1`，复用**逐字相同**的 `用户违规通知` 模板（`server.js:3168`） |
| ③ 疑似违规先不处理 | `enqueueSuspect()`（`server.js:3536`）删掉 `setReviewFlag(...,1)`，只登记；`/api/admin/handleSuspect`（`10433`）重写为 `放行 / 仅隐藏 / 判违规` |
| ④ 后台未读 / 待办 | `GET /api/admin/pendingSummary`（`server.js:10890`）+ admin.html 顶栏铃铛、侧边栏红点、概览面板、60s 轮询、localStorage 已读时间 |
| ⑤ IP 归属校准 + 后台显示省 / 市 / 区县 | `geo_backfill150.js` 全量回填 users / user_visits，`geo_content150.js` 校准帖子与评论的对外属地；`/api/admin/users` 补 `register_isp`，前端渲染三段归属地 |

### 22.2 内容封禁全覆盖（后端 + 后台）
- `adminPunishContent()` 三个动作：`ban`＝隐藏 + 计违规（走原有累犯阶梯，可能升级为 `限制功能` / `永久封禁`）；`hide`＝隐藏 + 计一条 `hidden_only` 记录（不限制任何功能）；`unban`＝恢复可见 + 撤销该内容上全部未撤销违规（遇永久封禁直接拒绝，提示去「违规管理」）。
- id 一律 `normContentId()` 归一为数字字符串（`posts.id` / `user_violations.content_id` 是 TEXT，`content_suspects.content_id` 是 INTEGER），v149 的亲和性坑在疑似违规面板又复现过一次，已修。
- 后台原本**完全没有评论列表**，所以新建 `ADMIN_COMMENT_KINDS`（`server.js:12335`）白名单描述 `comments / confession_comments / homework_comments` 三张表的表名、外键、父表、父标题列、中文名，`GET /api/admin/comments`（`12365`）只允许拼这些常量、keyword 仅作绑定参数；返回行带 `hidden / banned / violation_id / penalty_type / hidden_only / parent_title` 和三个页签的 `total / hidden` 计数。
- `GET /api/admin/confessions`、`GET /api/admin/homeworks` 补 `COALESCE(status,0)` 与 `openViolationsByContent()`，列表新增「状态」列（`正常 / 已隐藏 / 已封禁(内容已隐藏|N天封禁|永久封禁)`）。
- 旧 `POST /api/admin/banPostContent` 保留为兼容入口，仅做参数归一后转 `adminPunishContent`，避免两套逻辑。

### 22.3 「仅隐藏」= 可申诉的 `hidden_only` 记录（本轮核心语义）
用户看到的卡片与阿里云自动审核**完全一致**，线上实测落库原文：
```
用户违规通知

违规原因：广告引流·站外引流/推广
违规类型：广告引流
处理结果：内容已隐藏（不限制功能使用）
处理时间：2026-11-28 09:29:52

您发布的帖子"（图片/视频内容，无文字）"因包含违规内容已被系统处理。请遵守赞话社区规范，维护良好的社区氛围。

查看详情
```
- 该记录 `penalty_type='内容隐藏'`、`penalty_days=0`、`penalty_end_time=''`、`content_type` 保持内容类型本身（**绝不升级 `all`**），并带 32 位 `appeal_token`、`appeal_status='pending'` → 用户可从安全中心直接申诉，走的就是原有 `appealSubmit` → 后台「申诉」链路。
- 三处保护必须同时存在：阶梯计数 `AND COALESCE(hidden_only,0)=0`（`3176`）、历史重算同过滤（`1332`）、功能拦截只认 `penalty_type IN ('限制功能','永久封禁')`。实测「仅隐藏」后 `ladderCount` 与 `activeBan` 均无变化。
- 纯图片 / 视频帖子没有正文，原文快照为空时会写占位符「（图片/视频内容，无文字）」，避免通知里出现 `帖子""` 这种断裂文案。
- 解封时 `liftContentPunish` 会把 `hidden_only` 记录一起置为 `revoked` 并给作者发《违规处罚解除通知》。

### 22.4 疑似违规只登记 + 后台待办中心
- `enqueueSuspect()` 现在只 INSERT `content_suspects`，**不再自动 `review=1`**，也不给用户发任何通知；库里历史遗留的 `posts.review=1` 实测为 0 条。
- `/api/admin/handleSuspect` 提供 `pass`（放行，顺带清 `review` 标记）/ `violation + penalize=false`（仅隐藏）/ `violation + penalize=true`（隐藏并计违规）三种，备注写进 `content_suspects.handle_note`；昵称 / 简介走字段重置，头像 / 视频帧删文件，非内容类只能「仅记录违规」。
- `/api/admin/pendingSummary` 一次返回 8 类待办（待处理举报、待处理申诉、疑似违规待复核、待回复意见反馈、封禁解封申诉、待确认订阅订单、待确认服务订单、待审核企业认证），每类给 `count`（当前待处理）与 `fresh`（默认 24h 内新增，`?since=<毫秒>` 可调），全部走白名单表/列/条件。
- admin.html：`.bell-btn` 铃铛 + `.bell-dot` 总未读点，`.pend-pop` 明细浮层（点任一项跳对应页并标记已读），侧边栏与移动端 tab 的 `.pend-dot` 分模块红点，概览页 `.pend-grid` 待办面板；60 秒轮询一次，退出登录清定时器。已读基线存 `localStorage.zanhuaAdminPendingSeenAt`。
- 线上实测返回：`举报0 申诉0 疑似违规0 反馈1 解封申诉1 订阅1 服务2 企业0`，`total=5`、窗口 24h。

### 22.5 CZ88 归属地校准与后台展示
- `/home/banli/geo_backfill150.js`（md5 `2a199fc9e21f1b51fe459ceb7acfc44d`）：收集 `users.register_ip` / `users.last_ip` / `user_visits.ip` 去重，跳过回环 / 私网 / 保留段 / Cloudflare 出口，串行 + 600ms 节流 + 单次退避重试，`--max-fail 15` / `--max-runtime 1800` 预算保护，默认只填空值、`--overwrite` 才覆盖旧值，分批 `BEGIN IMMEDIATE` 写入，绝不打印 AppCode。
- 生产实跑：`284/284` 个 IP 全部解析成功、失败 0、平均 292ms、总耗时 253.6s；写入 `users.register_*` 162 行、`users.last_*` 158 行、`user_visits` 633 行。跑前先 `sqlite3 .backup /root/db_bak_pre150geo.db`。
- 校准后填充率：用户表 164 个账号 → 省 163 / 市 135 / 区县 81 / 运营商 162；访问记录 638 条 → 省 634 / 市 486 / 区县 360 / 运营商 634（缺的多为海外 IP 与运营商会无数据）。
- 内容表对外属地：`/home/banli/geo_content150.js`（md5 `5d71923085c9913cb6ca5c62a6ee1b56`）复用同一份缓存，58 行内容、38 个 IP，仅需 14 次接口调用，校准 1 条（帖子 `#9244483370` 原标「北京」→ CZ88 为「江苏」）。
- 后台 `/api/admin/users` 现返回 `register_province/city/district/isp` 与 `last_*` 四件套，用户列表「归属地」一栏主行显示 `省/市/区县`，下面分别列出「注册」「最近」的 省 / 市 / 区县 / 运营商；访问记录弹窗同样显示三段式并允许国家 / 区县参与筛选。

### 22.6 表结构变更（容错 ALTER，`server.js:1172`）
- `user_violations` 新增 `hidden_only INTEGER DEFAULT 0`。老库无需迁移脚本，重启后自动补列；所有读写点统一用 `COALESCE(hidden_only,0)`，老行按「真实处罚」处理。

### 22.7 自检与线上验证
- 离线功能测试升级为 **466 行 / 108 项断言**（`_moderation_test.js` md5 `b9e0c1e408fcd54005a017bb5c0e8c30`），在生产库 `.backup` 副本上 **PASS 108 / FAIL 0**：帖子封禁→幂等→解封全撤销、`hidden_only` 卡片格式与可申诉性、不进阶梯、不被功能拦截命中，评论 / 作业 / 作业评论 / 表白墙 / 表白墙评论五类各跑「封禁→计违规→卡片→解封→复原」（库内无真实数据时自动插自检样本并在测后删除），疑似违规只登记不 `review=1`，非法 id / 不支持类型 / 管理员内容免罚 / 永久封禁不可绕过解封。
- 线上回环（`Host: zanhuaweb.asia` → `127.0.0.1:3001`，token 重启后现造）实测 `banContent`：`hide` 生成违规 #46（`hidden_only=1`、`token_len=32`、`appeal_status=pending`），帖子 `status=1/visibility=moderation_hidden`；`ban` 生成 #47「限制发帖1天」；`unban` 一次撤销 2 条并把帖子恢复 `public`、`pre_hide_visibility=''`。测后已删除本次自检产生的违规行与站内信，现库 `hidden_only` 记录数 0、未撤销违规 34、隐藏帖 3、未处理举报 0、未处理疑似违规 0。
- 路由统计（正则扫 `BASE_PATH + "…"` 字面注册、去重后按 `/api/admin/` 前缀分桶）：**`/api/` 路由 205 条 = 管理端 96 + 用户端 109**，另有 11 条静态 / 入口路径（`/`、`/admin.html@banli`、`/app.js`、`/sw.js`、`/appeal/:token`、`/uploads/posts/:id` 等）。本轮管理端新增 `banContent` / `pendingSummary` / `comments` 三条。★口径要固定：v149 手册里写的「203 = 94 + 109」用的是同一算法，但漏了本轮之前的若干条，**以本轮这条正则的实时结果为准**，下一轮重测请照抄这段脚本（`/home/banli/rt150b.sh`，只读）。
- 出口链路：`https://zanhua.asia/`、`https://zanhuaweb.asia/`、`http://154.201.81.86/` 均 200 且 `app.js?v=150`；`/admin.html` 200（309,399 B）含「评论管理 / 待办 / 疑似违规」；pm2 error log 无新增。

### 22.8 部署记录
- masters：`server.js 086e919731522fb7eb33eb34bd729112`（668,656 B / 15,760 行）、`app.js` 可读原文 `edbd7615ae45433732c528d3a2dba819`（823,277 B / 13,293 行）、`admin.html 93c9d48b0cb1c2d75c2d043775c6e4f4`（309,399 B / 4,969 行）。
- `bash /root/zanhua_master/build.sh 150` → webroot：`app.js 6bd01903809a33617e93d5f0bee7b12c`（631,972 B，terser 823,277→631,972）、`server.js 086e9197…`（原文）、`admin.html 93c9d48b…`、`index.html 2b39ea42eb34bea8283f20a6366385ff`、`404.html 1381996eeda89fad26f470f0469ee908`。
- **两次 `pm2 restart zanhua`（均单独成一条命令、绝不带 `--update-env`）**，restarts 133 → **135**；重启前后 `ZANHUA_TOKEN_SECRET` 的原值 md5 完全一致（64 字节，哈希值只登记在私有交接包，理由见上文「不写进公开仓库」）→ **无人被登出**。★为避免口径混乱，明确两种指纹算法（完整值同样只登记在私有包）：`printf '%s' "$V" | md5sum` ＝「原值」口径，历次基线都用它；`tr '\0' '\n' < /proc/PID/environ | grep '^ZANHUA_TOKEN_SECRET=' | md5sum` ＝「整行」口径，含变量名前缀与换行。**同一个密钥在两种算法下哈希值不同，别误判成密钥被换过。**
- 回滚点：`/root/zanhua_master/_prevwebroot_20261128_092652`（v149 线上）、`_prevwebroot_20261128_093039`（v150 第一次构建），库备份 `/root/db_bak_pre150geo.db`。
- GitHub（`vivi232/zanhua-web` main）：代码 commit `49ce46547ab4a31ea6d3502d419fe9b2384e5ef3`（`index.html` / `404.html` / `app.js`，本轮前端有改动故 `app.js` 一并重推，推后仓库与线上逐字节一致）；README 另一次提交。**仓库 tree 仍不含 `admin.html` / `server.js`**。
- 下一轮 N=151。GitHub Pages CDN 约 10 分钟后生效。


---

## 23. v151（2026-12-01）本轮变更：上课时段口径与时区根治 + 解封真正生效 + 后台三处修复 + 全站访问记录 + 去闪烁 + AdSense 可抓取性

对外命名 **v1.5.4**，内部构建号 N=150 → **N=151**（缓存号 `app.js?v=151`、样式 `app.css?v=16`）。改动文件：`server.js`、`app.js`、`app.css`、`admin.html`、`index.html`、`404.html`，并新增 `robots.txt` 与带结尾换行的 `ads.txt`。

### 23.1 江苏上课时段封禁（口径改对）
- 规则改成：周一~周五 `8:00–11:30` 与 `14:00–20:30`；**周六全天不限制**；**周日只保留上午 `8:00–11:30`**（省里只免了周日下午）。
- `holiday_dates` 表注记优先于星期：`holiday` = 全天自由，`workday` = 两个窗口都封（调休上课的周六靠它）。
- 命中后按「永久封禁 + 拉黑该环境（uid / phone / ip / device / fp / ua）」处理，幂等。

### 23.2 时间一律显式按东八区算（★不再依赖机器时区）
新增 `BJ_OFFSET_MS` + `bjParts()`：把时间戳 `+8h` 之后统一用 `getUTC*` 拆分出年/月/日/星期/时/分，`toBeijingStr()` 也基于它。自检把这段函数原样抽出来，在 `TZ=Asia/Shanghai / UTC / America/New_York / Australia/Sydney` 四个环境下跑同一批 22 条断言，**全 PASS、fail=0**；边界（8:00 / 11:30 / 14:00 / 20:30 / 周六 / 周日下午）逐条核对。今后新代码禁止再用 `getHours()/getDay()/getDate()` 判时段。

### 23.3 检测不再看登录态
命中时段内的访问者：走注册就先建号、随即永久封禁并拉黑环境；走登录就记录该 UID 并封禁。两种情况用户端只看到顶部红色封禁横幅，其它信息不外泄。原先「已登录一律 403」的全局拦截收窄为只对写操作生效，正常浏览不受影响。

### 23.4 封禁横幅重复点击
前端新增 `zanhua_login_ban` 回放缓存：取到验证码后无论点几次登录/注册都重放同一条横幅，只有「重新获取验证码」或换号才清除；后端把 `codeCache` 的删除时机从「判封禁之前」挪到「登录成功之后」。这是**期望行为**，不是 bug。

### 23.5 申诉通过 → 真的解除拉黑（并且★绝不删除任何记录）
- 解除是纯标记：`status='disabled'` + `appeal_status='approved'` + `appeal_result='lifted'` + 在 `remark` 末尾追加「[已失效 时间｜原因]」；同一标识日后重新命中时由 `reactivateBlacklistP()` 把**同一行**改回 `active`（因为有 `UNIQUE(ban_type,value)` 索引，不复活就会静默封不回去）。
- ★本轮揪出并修掉一个真 bug：`ban_blacklist` 表**从来没有 `appeal_result` 这一列**（历史 ALTER 列表漏了），SQLite 遇到未知列是整条 UPDATE 失败、错误又被回调吞掉，表现就是「后台点了同意解除、提示成功，但黑名单还在」。已给线上库补列（**只 ADD COLUMN，127 行一条没动**），并在 `server.js` 里补上同款容错 ALTER；同时新写一个列名一致性扫描脚本，确认没有第二处同类缺列。
- 端到端回归（在生产库的临时副本上跑，测完删副本）：**25 项断言全过** —— 解除 5 行、总行数不变、仍在封禁中的他人来源共用 IP 不被误放、重新拉黑不产生重复行。

### 23.6 后台三处修复
- 「用户申诉」红点跳错页：待办项现在带 `page` + `anchor`，前端 `gotoPending(page, anchor)` 精确落到申诉页并高亮新增的「封禁解封申诉」卡片（同意解除 / 驳回 / 详情）。
- 疑似违规面板空白：接口本身正常（`{"code":1,"data":{"list":[],"total":0}}`），是前端按数组直接用、又没有 `.catch`。已改为「正在加载」占位 + `Array.isArray` 归一 + `.catch` 错误文案 + 明确的空态说明。
- 黑名单页：「删除」全部改名「解除」并加状态列（生效中 / 已解除，已解除行可一键重新拉黑），确认框文案明确写出「系统不会删除任何记录」。

### 23.7 网页版「用户详情」
新增 `GET /api/admin/userDetail?uid=`，后台用户列表每行加「详情」按钮，点开即看该账号被采集到的全部信息，不必再下载 `.zui` 包：账号本体 / 标识符与拉黑状态 / 黑名单（含已解除）/ 登录访问记录 / 游客访问记录 / 身份绑定 / 设备指纹 / 命中流水 / **共用同一标识符的其它账号** / 违规与申诉 / 帖子与评论 / IP 解析用量 / 当前是否上课时段与规则。

### 23.8 每次访问都记录 + 访客用免费 IP 源
- 前端新增 `reportRouteVisit()`：SPA 内部切页也上报一次（同页 30 秒去重），配合原有的开机 / 回前台 / 登录三个上报点，做到「每次访问都留痕」。
- 后端 `user_visits` 新增 `geo_src` 列区分来源：**访客（未登录）只用免费接口 `ip-api.com` 解析**，写 `geo_src='free'`，**绝不消耗 CZ88 额度**；已登录走 CZ88 写 `cz88`；账号一旦注册或登录，`upgradeIpGeoOnAuth()` 会用 CZ88 把该 IP 名下的历史行整体回填升级。
- 实测部署后新增记录：`free` 8 条 / `cz88` 7 条，其中游客行有 4 条已是 `cz88`（即登录后的回填成果）；Googlebot `66.249.64.128`、`49.90.169.159`（江苏 南京 Chinanet）等都正常落库。

### 23.9 CZ88 用量
CZ88 的接口**不返回任何额度/余额字段**（常见额度路径全部 404，错误体也不含），因此本轮改为服务端自计：`/api/admin/geoStats` 与用户详情弹窗展示 `cz88_total / free_total / 缓存条数`。真实剩余额度只能在阿里云市场「已购买的服务」里查看。

### 23.10 修掉「头像 / 帖子图片一直闪」
1. `app.css` 里页面切换关键帧不再动整体透明度（`pageSlideInRight` / `pageFadeIn` 的 `opacity` 全删，只保留位移），`page-enter-soft` 直接 `animation: none`。
2. `goPage()` 不再把 `#app` 的透明度从 0 拉到 1，也不再为「返回」克隆整页 DOM，只做一次 180ms 的横向位移。
3. 列表卡片（`post-card` / `card` / `feed-item` / `notify-item` / `menu-row`）的 `:active` 反馈改为只有极淡背景变化，**只有按钮类**元素保留 `scale` —— 之前手指滑动会被识别成按压，整排卡片跟着缩放，看起来就是「一滑就闪」。
4. 信息流改为追加式更新（只新增/删除差异卡片，不整列重建），图片不会因为重建而重新解码闪白。

### 23.11 AdSense
- `index.html` 与 `404.html` 的 `<head>` 已注入 `ca-pub-3101480018553178` 的 `adsbygoogle.js` 加载脚本（后台页 `admin.html` 故意不加，不参与投放）。
- `ads.txt` 内容 `google.com, pub-3101480018553178, DIRECT, f08c47fec0942fa0`，本轮**补上结尾换行**，源站两处（站点根目录与站点子目录）与 GitHub 仓库三份同步，实测均 `200 text/plain 59B`。
- 新增真正的 `robots.txt`（此前 `/robots.txt` 返回的是 SPA 页面，`text/html`）：全站放行、只屏蔽 `/admin.html` 与 `/api/`，并显式 Allow `Googlebot` / `Googlebot-Image` / `Mediapartners-Google` / `AdsBot-Google` / `AdsBot-Google-Mobile`。
- `canonical` 与 `og:url` 从裸 IP 改为 `https://zanhua.asia/`。
- **为什么 AdSense 还提示「ads.txt 未找到」**：文件本身一个月来一直是正确的 `200 text/plain`，但服务器 14 天日志里 **AdsBot-Google / Mediapartners-Google 命中次数为 0** —— 也就是说 Google 还没来重爬，属于对端审核队列滞后，不是站点侧损坏。要加速只能在 AdSense 后台手动点「检查是否更新」，通常需要数天到一个月。
- ★另一个发现：`zanhuaweb.asia`（走 Cloudflare 的那个域名）上的 `/robots.txt` 会被 Cloudflare 边缘**改写成它自己的默认 content-signals 文件**（约 2.6KB），并不是我们部署的那份 669B；如果希望这个域名也按我们的规则走，需要到 Cloudflare 控制台关闭 robots.txt 改写。主域名 `zanhua.asia` 走 GitHub Pages，不受影响，推送后已实测 `200 text/plain 669B`。

### 23.12 部署与验证小结
- 构建 `bash build.sh 151`；`pm2 restart zanhua` 共 3 次（**每次单独成命令、都不加 `--update-env`**），重启前后 `ZANHUA_TOKEN_SECRET` 的 md5 与 `/root/.pm2/dump.pm2` 完全一致 → **本轮没有任何用户被登出**。
- 内容处置回归（v150 那份 108 项断言，本轮补齐了时间函数依赖后重跑）**PASS 108 / FAIL 0**；解封专项 **PASS 25 / FAIL 0**；`pragma integrity_check` = ok。
- 路由口径（同一脚本重算）：字面注册 220 条，去重后 `/api/` 207 条 = 管理端 98 + 用户端 109，另有 11 条静态/入口路径；本轮新增 `GET /api/admin/userDetail`、`GET /api/admin/geoStats`。
- GitHub 一次推 6 件（`index.html / 404.html / app.js / app.css / robots.txt / ads.txt`），推后逐字节校验仓库与线上一致；`admin.html`、`server.js` 仍然绝不进仓。
- 下一轮 N=152。GitHub Pages CDN 约 10 分钟后全网生效。


---

## 24. v152（2026-12-02）本轮变更：`/admin` 不再通向后台 + 站外引流/辱骂攻击只登记疑似违规 + 发帖 @ 人不露 UID

对外命名 **v1.5.5**，内部构建号 N=151 → **N=152**（缓存号 `app.js?v=152`、样式 `app.css?v=16` 不变）。改动文件：`server.js`、`app.js`、`index.html`、`404.html`，并在 Pages 仓**新增 `admin/index.html`**；`admin.html`、`app.css`、`sw.js` 本轮零改动。★本轮**没有新增或删除任何路由**，也没有执行任何删除操作。

### 24.1 需求一：`/admin` 打开必须是网站首页
站主原话：「https://zanhua.asia/admin 禁止通过这个页面进入后台。打开这个页面依旧是网站首页。」

- 根因有两层。① `server.js` 里原本有两条页面路由把后台文件直接发出去：`app.get(BASE_PATH + "/admin")` 与 `app.get(BASE_PATH + "/admin.html")` → `res.sendFile(admin.html)`；而 Express 默认是**非严格路由 + 大小写不敏感**，所以 `/admin/`、`/ADMIN`、`/AdMiN/` 都会命中同一条路由。② 保护后台的 Host 闸门原先用 `req.url === "/admin.html"` 这种**严格相等**判断，带 `/zanhua` 前缀或尾斜杠的变体（例如 `/zanhua/admin/`）根本不进闸门 —— 这是上一轮复核时实测到的洞，本轮一并堵掉。
- 修法只动两处：页面路由改为 `app.get([ BASE_PATH + "/admin", BASE_PATH + "/admin.html" ], … res.sendFile(index.html))`，一条路由同时覆盖 `/admin`、`/admin.html` 及其全部大小写/尾斜杠/前缀变体，回到普通首页壳；闸门改成先归一化（去 query、去尾斜杠、转小写）再判断，**只对 `/api/admin*` 生效**，非白名单 Host 命中 API 时返回 `{"code":0,"msg":"请使用zanhuaweb.asia/zanhua/访问管理员后台"}`。
- 前端壳同步：`index.html` / `404.html` 里计算 `__BASE` 的内联引导、以及 `app.js` 的 `_pathFirst()`，都把 `admin` 列为**保留路径**（`toLowerCase() === "admin"` → 前缀取空）。不改这里的话，`/admin` 会去请求 `/admin/app.js`，首页壳直接白屏。
- 后台入口本身没动：`admin.html` 文件、隐藏入口 `admin.html@banli` 路由、`ADMIN_HOSTS` 白名单、`BANLI` 与 `X-Admin-Via` 逻辑一字未改，实测 `200 / 329,353B / <title>赞话管理后台</title>`。★`admin.html` 与 `server.js` 依然绝不进本仓。
- 本仓是 GitHub Pages，`zanhua.asia` 的页面由 Pages 提供，因此新增 `admin/index.html`（首页壳副本，仅把图标引用改成根绝对路径），让 `https://zanhua.asia/admin` 成为真正的 **200 首页**（此前是 404 状态码 + 我们的 404 壳）。
- 线上实测（部署后）：`/admin`、`/admin/`、`/ADMIN`、`/AdMiN/`、`/admin.html`、`/zanhua/admin.html`、`/zanhua/admin/` 在回源域名、服务器 IP 的 `/zanhua/*`、备用域名的 `/zanhua/*`、以及 `127.0.0.1:3001` 直连上全部 `200 / 17,611B / <title>赞话</title>`，页面内「赞话管理后台」出现 0 次；webroot 里的历史 `admin.html.bak` 之类副本同样不再可达（SPA 兜底返回首页）。后台 API 未受影响：合法 token 下 `stats / suspects / violations` 均 `code=1`，无 token 与伪造 token 均 `{"code":0,"msg":"无权限"}`，非法 Host + 合法 token 仍被闸门挡下。

### 24.2 需求二：阿里云命中「站外引流 / 辱骂攻击」全部归到疑似违规
站主原话：「阿里云内容安全检测到站外引流或者辱骂攻击的全部归到疑似违规里，已经判定的就不要动了。」

- 新增软标签判定：`SOFT_SUSPECT_KEYWORDS`（引流 / 广告 / 推广 / 辱骂 / 侮辱 / 攻击 / 冒犯 / 歧视 / 骚扰）+ `isSoftSuspectLabel()`。命中标签取自线上真实返回值，例如 `疑似站外引流`、`疑似引流广告号`、`疑似攻击辱骂内容`、`辱骂攻击`、`疑似二维码内容`。
- 两个插入点都必须排在原有「高危直接处置」之前：`checkContentSafety()` 的 `RiskLevel==="high"` 分支与 `checkImageSafety()` 的 `high` 分支（图片这处要放在发拦截提示之前，否则作者仍会收到「图片因涉嫌…已被拦截」的系统消息）。命中软标签时返回 `{pass:true, suspect:true}`，12 个调用点（帖子、评论、私信、表白、表白评论、作业、作业评论、昵称、简介、头像、视频抽帧、广告位）于是统一走 `enqueueSuspect()` 登记，**不再** `pass:false + delayed:true`，也就不会把内容置为 `moderation_hidden`、不会写 `user_violations`、不会拦图。
- 边界保持不动：色情低俗 / 涉政 / 暴恐 / 违法违禁等真高危仍然是自动处置；`RiskLevel=medium` 的既有登记逻辑不变；本地敏感词库的即时拦截不在本轮口径内（站主指的是阿里云检测）。
- **不做任何历史回填**：库里 `content_suspects` 部署前后都是 0 行；`user_violations` 42 行原封不动（其中广告引流 6 条、不良冒犯 2 条，申诉状态 approved 4 / pending 31 / revoked 7）。本轮只影响此后新产生的检测结果。

### 24.3 「已经判定的就不要动了」的两道护栏（以及顺带修掉的一个真 bug）
- `enqueueSuspect()` 依旧只做 INSERT，绝不 UPDATE / DELETE 任何历史行；管理员已判定的 `resolved=1` 记录（`resolve_action / handle_note / handled_by / create_time`）在测试里被逐字段比对，一字未变。
- 护栏①：同 `user_id + content_type + content_id + violation_reason` 已存在 `resolved=0` 的待复核行 → 不再重复登记（避免同一条内容被反复检测刷满队列）。
- 护栏②：该内容在 `user_violations` 里已经挂着**未被撤销**（`appeal_status IS NULL OR NOT IN ('revoked')`）的处置记录 → 说明「已经判定过」，不再另起一条疑似违规；若处置后来被撤销，则允许重新登记。昵称 / 简介这类没有内容主键（`content_id=0`）的条目跳过护栏②，只走护栏①。
- ★写测试时发现一个会让护栏①形同虚设的类型坑：`content_suspects.content_id` 是 **INTEGER** 列，而传进来的内容 id 是纯数字**字符串**，`COALESCE(content_id,0)=?` 用整数去和绑定字符串比较在 SQLite 里**永远不相等**（函数表达式不会继承列亲和性）。已改成两侧统一 `CAST(... AS TEXT)` 再比，并把这条断言固化进测试。

### 24.4 需求三：发帖 @ 人只显示昵称，不显示 UID
站主原话：「发布帖子的时候艾特用户。会出现那种显示的UID模式。我想要的是那种富文本的样式，用户端只能看得到艾特后面跟用户姓名、用户昵称，然后一个空格……系统中记录的还是那种带 UID 的格式。」

- 现象根因：选人后 `insertAtUser()` 直接把 `@[uid]昵称 ` 写进正文输入框，而输入框是 `textarea`，没有富文本，所以用户看得见 UID。展示侧其实早就是富文本（`post-at-tag` 样式 + `/@\[(\d+)\]([^\s\[\]<]{1,30})/g` 渲染成可点击的 @标签），只有「正在编辑」这一段露馅。
- 做法（在不引入富文本编辑器的前提下做到所见即所得）：新增 `pendingAtUsers` 暂存 + `resetAtPickState()` + `materializeAtTokens()`；选人时输入框里只写 **`@昵称` 加一个空格**，真正的 uid 记在暂存列表里；提交时才把每一处 `@昵称` 还原成 `@[uid]昵称` 交给后端。替换只在「后面紧跟空白或行尾」时发生，避免误伤更长的同前缀词；如果用户把这段删掉了，就不再算作提及；一次 @ 多个人也支持。进入发布页和发布成功后各清一次暂存，防止上一帖的选择串到下一帖。
- ★入库格式与服务端校验完全没改：仍然是 `@[uid]昵称 ` 这种带 UID 的令牌，服务端照旧用 `/@\[(\d+)\]([^\s\[\]]{1,30})/g` 解析出被 @ 的人并发通知，并且校验 `users.nickname === 令牌里的昵称`，不一致就把令牌降级成纯文本 `@昵称`（防止手改 UID 冒充他人）。这条安全网也正好兜住同名昵称带来的歧义。
- 回归：把母本 `app.js` 的真实函数抽出来跑 **16 项全 PASS**；再把 `server.js` 里**原样 32 行** mention 校验片段抽出来（只把数据库换成假库）与前端串成一条完整链路，**19 项全 PASS** —— 覆盖「编辑器无 UID → 提交还原令牌 → 服务端入库保留且解析出 uid → 昵称不符降级 → 重置后不串贴」。

### 24.5 部署与验证小结
- 构建 `bash build.sh 152`（母本 `app.js` 830,574B → terser 634,338B）→ webroot：`server.js 2c2793b3…`（16,275 行 / 696,737B 原文）、`app.js c3d00bc1…`、`index.html d7707366…`、`404.html 9bd2c3af…`；`admin.html`、`app.css`、`sw.js` 与上一轮逐字节一致。HTML 的 `admin` 保留路径分支在构建后单独同步，不需要重启（页面是 `res.sendFile` 每次读盘）。
- **`pm2 restart zanhua` 只执行 1 次**（单独一条命令、**不带 `--update-env`**），restarts 137 → **138**；重启前后 `ZANHUA_TOKEN_SECRET` 原值 md5 与 `/root/.pm2/dump.pm2` 完全一致 → **本轮没有任何用户被登出**。
- 测试全绿：疑似违规专项 **PASS 77 / FAIL 0**、@ 提及 **16 / 0**、前后端链路 **19 / 0**；上一轮两份基线复跑仍 **PASS 108 / FAIL 0** 与 **PASS 25 / FAIL 0**。所有测试都在生产库的临时副本上运行（脚本硬性要求副本位于 `/tmp`，绝不连生产库写）。
- 路由口径与部署前那次统计逐字相同：**字面注册 222、去重 221、`/api/` 208 = 管理端 99 + 用户端 109、静态与入口 13** → 本轮零新增路由、零删除。
- GitHub 分两次提交：一次推 7 件静态文件（含新增 `admin/index.html`）并逐字节校验仓库与线上一致，一次追加本 README 章节；`admin.html`、`server.js` 仍然不在仓库树里。
- 下一轮 N=153。GitHub Pages CDN 约 10 分钟后生效。

## 25. v153（2026-12-02）本轮变更：给 `zanhua.asia` 造出**真实可收录的页面** + AdSense「未找到」根因定位

站主本轮提了两件事：①AdSense 一直显示「未找到」，上一次抓取是 11-18；②以前搜索引擎收录过 `zanhuaweb.asia` 和裸 IP，但**从来不收 `zanhua.asia`**，做完迁移操作后旧结果消失了、新域名还是不收。两件事查下去是同一批根因。

> 时间线更正：之前文档里写的「10-07 由 AI 完成」是站主凭记忆给的**虚构日期**，不能当证据。可核实的只有两个时刻：GitHub Pages 上 `ads.txt` 的文件 inode/提交时间是 **2026-09-13**，源站 `/var/www/html/zanhua/ads.txt` 落地时间是 **2026-11-30 21:54**（当时留了 `ads.txt.bak151_20261130_215457`）。后面所有判断都以服务器上的实际时间为准。

### 25.1 先说 AdSense：文件从来没坏，坏的是「抓取那一刻站点的身份」

- 文件本身是对的：`google.com, pub-3101480018553178, DIRECT, f08c47fec0942fa0`，**59 字节、无 BOM、仅 LF、`text/plain`**，从 2026-09-13 起就在 Pages 上，2026-11-30 起源站也有一份。这条记录语法合法、指向的 pub id 与站内 `ca-pub-3101480018553178` 一致。
- 那为什么「未找到」？Google 抓 ads.txt 时是按**站点身份**去取的，而当时 `zanhua.asia` 首页的 `<link rel="canonical">` 写的是裸 IP `https://154.201.81.86/…`，等于告诉 Google「这个站真正的家在 IP 上」，于是它去 IP 那份上校验，而源站那份 11-30 才有。canonical 归一到域名是 v151（11-30）做的，AdSense 那次判定是 11-18 —— **判定比修复早 12 天，结论是过期的，不是现在还坏**。
- 另外要承认一个我自己的错误结论：上一轮我说「nginx 14 天日志里 AdsBot 命中 0 次」，这条**不能**证明 Google 没来抓过 —— `zanhua.asia` 走 GitHub Pages，那些请求根本不经过我们的 nginx，日志里没有是正常的。
- 所以站主侧只剩一个动作：**在 AdSense 后台点「检查更新 / Check site」**，让它重新抓一次。文件侧已经全部就绪，不需要再改代码。

### 25.2 收录为什么一直是零：GitHub Pages 的三条硬性质

1. Pages **只认真实存在的文件**：没有对应文件的路径一律回真实 404 状态码（哪怕 `404.html` 里是完整站点壳）。实测 `https://zanhua.asia/no-such-page-xyz` → `404 text/html 18005B`。
2. 站内是 **hash 路由**：`goPage()` 只做 `history.pushState(…, "#"+page)`，所以整站在爬虫眼里只有 `/` 这一个 URL，没有可抓的二级页面。
3. 壳里 **`<a href>` 数量为 0**、没有 `<meta name="description">`、`og:description` 还是占位的「示例示例示例」，内容全靠 JS 跨源 `POST` 到源站取 —— 而 Pages 对 POST 直接回 `405 Not Allowed`。

结论：爬虫在 `zanhua.asia` 上能读到的永远是一个 18KB 的空壳，正文一个字都没有。旧域名和裸 IP 之所以被收过，是因为它们指向源站 Express（`server.js:16241` 的兜底把任何 GET 都回壳，但那些历史 URL 曾被抓过）；而 canonical 把整站身份搬到 IP 之后，域名本身从没积累过可收录的内容。站主的迁移操作让旧 URL 被摘掉，新域名又没有东西承接 —— **净可见度归零，正好就是他看到的现象**。

### 25.3 本轮做法（站主选定「方案 A」：只发布站点级页面）

新增构建期生成器 **`masters/seo_pages.js`**（约 420 行，纯只读），一次产出 7 个文件：

| 产物 | 内容 | 来源 |
|---|---|---|
| `about/index.html` | 站点定位、邀请码注册、统计卡片、能做什么、内容安全怎么做、未成年人、技术与访问、广告投放说明、联系方式 | 手写口径 + **真库统计**（只读） |
| `topics/index.html` | 话题广场（话题名 + 内容数） | `topics` 表，取 `MAX(post_count, 实际关联数)` |
| `rules/index.html` | 《用户服务协议》全文 | 站内 `_AGREE_TEXT_SERVICE`（10,368 字） |
| `privacy/index.html` | 《用户隐私政策》全文 | 站内 `_AGREE_TEXT_PRIVACY`（13,468 字） |
| `minor/index.html` | 《未成年人（含儿童）隐私政策》全文 | 站内 `_AGREE_TEXT_MINOR`（13,206 字） |
| `sitemap.xml` | 恰好 6 条 `<loc>`：`/` + 上面 5 页，带 lastmod/changefreq | — |
| `robots.txt` | `Sitemap:` 行 + Googlebot / bingbot / Baiduspider / Sogou / 360Spider / 四类 AdSense 抓取各自分段；仍 `Disallow` `/api/`、`/admin.html`、`/zanhua/uploads/` | — |

关键口径：

- **法务正文不重写**，直接从 `app.js` 的模板字面量里按反引号配对取出，构建时校验「含 `${}` / 含 `<script>` / 含 `onclick` 就拒绝发布」。实测三段文本 0 个 `onclick`、0 个 `<script>`、0 个 `${}`，所以是站内文本的逐字副本。
- **绝不出用户内容**：不生成任何帖子 / 表白 / 作业详情页，也不生成指向它们的链接。校园社区的内容一旦进了搜索引擎就会被永久检索、截图外传，这是站主明确要的边界（「只对站点级页面做收录」）。生成器末尾的自检会把 `postDetail|topicDetail|userConfessions|/uploads/posts`、裸 IP、后台隐藏入口、疑似机密列为失败项，命中就 `exit 2`。
- 动态数据一律 HTML 转义。注入用例（话题名写成 `<img src=x onerror=alert(1)>` 和 `" onclick="evil()"`）在真库副本上验证：输出只剩 `&lt;img …&gt;` / `&quot; onclick=&quot;…`，无可执行标签、无活属性。
- 首页壳改成 `index,follow` + 真实 `description` + `og:description`（不再是「示例示例示例」），`og:image` 归一到域名；**404 壳改成 `noindex,follow` 并删掉 canonical**（404 不该抢任何身份）。
- `about/ rules/ privacy/ minor/ topics/` 五个目录名加进前端保留段（`index.html` / `404.html` 的 `_RESERVED`、`app.js` 的 `_RESERVED_SEGS`），否则在源站上访问 `/about/` 会被当成部署前缀去加载 `/about/app.js` 而白屏。保留段只是「不当前缀」，`/zanhua` 这类真前缀不受影响。
- **有一处我上一轮的提议是错的，这轮按实测改了回来**：首页里那 4 个指向裸 IP 的 `/static/…` 与字体引用**不能**归一到 `zanhua.asia` —— Pages 上没有 `/static/` 目录，改了会当场把 Font Awesome、字体和一键登录 SDK 打挂。所以 `index.html` 里仍保留 4 处裸 IP 的静态资源引用，只把 `og:image`、canonical 这类**身份类**字段归一到域名。

### 25.4 构建接入与部署

`build.sh` 里新增 SEO 段（`bash /root/zanhua_master/build.sh 153`）：生成到 `masters/_seo_<VER>`，再把 `robots.txt` 同步到 `/var/www/html/zanhua/robots.txt` 与 `/var/www/html/robots.txt`，`ads.txt` 以 masters 基线落一次，保证仓库 / 线上 / masters 三处一致。生成失败只 `WARN`、沿用线上原文件，**不覆盖、不删除**。

- 部署前把被替换的母本和两份线上 `robots.txt` 全量备份进 `_bak153_20261202_223722/`，构建自身又留了 `_prevwebroot_20261202_223724/`。本轮**没有删除任何文件**。
- **`server.js` 一个字都没改**（webroot 与 masters 都是 `2c2793b3419b…`，前后一致），所以**没有执行 `pm2 restart`**：pid 仍是 **3196235**、restarts 仍是 **138**，进程环境里 `ZANHUA_TOKEN_SECRET` 的原值逐字节未变（值与校验和只记在私有交接包里，不写进公开仓库）→ **本轮零人登出**。
- 产物：母本 `app.js` 831,082B → terser 634,430B，`index.html 18,218B`、`404.html 18,005B`、`robots.txt 1,290B`、`sitemap.xml 917B`、五页 7,290 / 3,948 / 21,828 / 25,892 / 27,836B。
- GitHub 提交 `47c916bb6586…`：13 个路径（5 静态页 + sitemap + robots + ads + index + 404 + app.js + app.css + `admin/index.html`）逐字节回读与线上一致；仓库树共 27 条，**仍然没有 `admin.html`、没有 `server.js`**；机密扫描 CLEAN。

### 25.5 验证

- Pages 侧从服务器真实公网出口实测（权威视角：`zanhua.asia CNAME → vivi232.github.io → 185.199.108-111.153`）：`/about/ /topics/ /rules/ /privacy/ /minor/` 全部 **200 text/html**、字节数与构建产物逐一对齐；`/sitemap.xml` 200 application/xml；`/robots.txt` 200 text/plain 且首行是本站规则、末行是 `Sitemap:`；`/ads.txt` 200 text/plain 59B；`/admin` 与 `/admin/` 200 首页壳（18,219B）；随机路径仍是 404 + `noindex,follow`。
- 源站侧 `banli.site` 的 `/topics/ /about/ /rules/ /privacy/ /minor/ /admin /zanhua/topics/` 七条全部 200 返回首页壳并带 `app.js?v=153` 与 `_RESERVED` 判定 → 保留段生效、**不白屏**；`GET /api/topics` 仍 200，接口未受影响。
- 专项自检 **`_seo_test153.js`：PASS 135 / FAIL 0**（生成器退出码、7 产物齐全、逐页 canonical/robots/description/内链/无裸IP/无后台入口/无机密、法务正文中段指纹与站内一致、统计数字与真库一致、sitemap 恰好 6 条且全在本域名、robots 十类爬虫齐备、注入转义、两次运行逐字节幂等、生成器无任何删除 API 且只读、壳文件与 app.js 口径、ads.txt 完整性）。
- 回归全绿：疑似违规 **77 / 0**、@ 提及 **16 / 0**、前后端链路 **19 / 0**、上一轮基线 **108 / 0** 与 **25 / 0**。生产库 `content_suspects` 仍 0 行、`user_violations` 仍 42 行、`users 171 / posts 46` 与部署前一致（本轮不改任何数据）。
- ★改了一处测试断言：`_suspect_test152.js` 原来写死匹配 `toLowerCase() === "admin"`，v153 把它并进了 `_RESERVED_SEGS` 数组，断言改成**两种写法都算通过**（语义未变：admin 仍是保留路径）。

### 25.6 还剩三件事只能站主自己点（都不是代码问题）

1. **AdSense 后台点「检查更新」**，让它按现在的域名身份重抓一次 ads.txt；11-18 那条「未找到」已经过期。
2. **去 Google Search Console / Bing Webmaster / 百度搜索资源平台各建一个 `zanhua.asia` 资源并提交 `https://zanhua.asia/sitemap.xml`**。新域名没有任何历史权重，光有文件不提交，收录会非常慢。
3. **Cloudflare 侧：`zanhuaweb.asia` 的 robots.txt 被改写了** —— 实测现在返回 **20,894 字节**的「AI 抓取内容信号」文本，而不是我们的 1,290 字节（`zanhua.asia` 直连 Pages，不受影响）。要去 CF 控制台把 robots.txt 改写 / AI 审计那类托管规则关掉，否则旧域名上挂着的爬虫规则永远是我们的。另外 `www.banli.site` 的 Let's Encrypt 证书里没有 www 的 SAN（`CN = banli.site`），要走 https 得补 SAN。

下一轮 N=154。GitHub Pages CDN 约 10 分钟后生效。

## 26. v154 详解：底部四个 tab 换成站主的描边图标组，管理后台入口回到子路径

**日期**：2026-12-03（服务器本地时间）
**改动面**：`masters/app.js`（4 行图标常量）+ `masters/server.js`（一处前缀标记 + 一条路由分支）
**没动的**：数据库、接口、`admin.html`、`index.html`/`404.html` 的结构、robots/ads 内容、任何文件都未删除

### 26.1 底部导航图标

手机底部栏与桌面侧栏共用 `renderTabbar()` 里同一个 `icons` 对象，本轮把这四个键整体替换：

| 键 | 位置 | 内容 |
| --- | --- | --- |
| `home` | 首页 | 房子描边（屋顶 + 墙体 + 门洞） |
| `discover` | 发现 | 圆 + 罗盘指针 |
| `message` | 消息 | 气泡描边 + 三个实心点 |
| `profile` | 我的 | 头圈 + 肩弧 |

统一口径：`viewBox="0 0 24 24"`、`width/height=24`、`fill="none"`、`stroke="currentColor"`、`stroke-width="1.9"`、圆头圆角。

两处主动修正：

1. **线宽归一**：站主给的「我的」是 1.4 线宽，而且肩膀用了一条 1.4 厚的填充带（不是描边），和另外三个 1.9 描边的图标摆在一起明显偏细。本轮把它重画成与其它三个一致的 1.9 描边头肩轮廓（半径按原图形的中线换算，视觉尺寸不变）。
2. **颜色回到主题绿**：原文件在 `<svg>` 上写死了 `color="#17191F"`，会把图标钉成深灰黑，盖掉 CSS 继承。现在删掉这个属性，只留 `stroke="currentColor"`，于是底部栏恢复原来的配色行为——未选中 `#999`、选中 `#099536`（`--color-primary`），桌面侧栏同理。

未读数红点（`#ff2442`）、文字标签、点击逻辑一律未动。

### 26.2 管理后台入口

`server.js` 在剥掉 `/zanhua` 子路径前缀之前先打一个请求级标记，`/admin` 与 `/admin.html` 这条已有路由据此分流：

- `…/zanhua/admin`、`/zanhua/admin/`、`/zanhua/admin.html`、`/zanhua/ADMIN`、`/zanhua/AdMiN` → **302 到管理员专用入口**，实测跟随后 `200 / 329,353B / <title>赞话管理后台</title>`；
- `banli.site/admin`、裸 IP `/admin`、`zanhua.asia/admin`（GitHub Pages 上是仓里的首页壳）→ 仍然是**普通首页壳**，页面里不出现任何后台字样。

选 302 而不是直接返回后台 HTML：后台页面自己按 URL 里有没有那个入口标记决定走哪条登录流程，直接发文件会走到「连点四次 + 点标题」的防机器人仪式，管理员会只看到一句假的「账号或密码错误」。302 复用站主一直在用的那条入口，登录体验、限流、Host 闸门、`admin.html` 文件本身全部零改动。

### 26.3 构建与产物

`build.sh 154` 一次完成：压缩 `app.js`（634,950B）→ 换 `index.html`/`404.html` 的 `app.js?v=154` → 重跑构建期静态页生成器，得到本轮的 `about / topics / rules / privacy / minor + sitemap.xml + robots.txt`（数据快照：注册用户 173、公开内容 44、话题 1、表白 0、作业 2）。`robots.txt`、`ads.txt` 内容逐字节未变。

### 26.4 上线与验证

- 进程 `pm2 restart zanhua`，**不带 `--update-env`**：签名密钥字节与重启前、与 `dump.pm2` 里的值三者一致 → **没有任何用户被登出**（pid 3196235 → 3250687，restarts 139）。
- 备份：`_bak154_20261203_223201`（母本）+ `_prevwebroot_20261203_223204`（线上），回滚只需把备份装回去再重启一次。
- 本轮自检 **PASS 79 / FAIL 0**；回归全部为 0 失败：SEO 135、疑似违规 77、@ 显示 16、@ 入库 19、解封 25、内容审核 108、IP 链路 12。
- Pages 推送后逐字节回读 13 个路径全部一致，仓库内仍然没有后台文件与服务端源码。

## 27. v155 详解：修掉上下滑动时底部四个图标的抖动

**日期**：2026-12-04（服务器本地时间）
**改动面**：只有 `masters/app.css`（底栏区段 +7 行声明与说明注释），外加 `index.html`/`404.html` 里的缓存版本号 `app.css?v=16 → 17`、`app.js?v=154 → 155`
**没动的**：`app.js`（含四个图标本体）、`server.js`、`admin.html`、数据库、接口、进程（**一次都没重启**）、任何文件都未删除

### 27.1 现象与两个成因

反馈：上下滑动页面时，底部那四个图标一直在抖。查下来是两件独立的事叠在一起，都只在触屏滚动时发生：

1. **按压反馈被滑动误触发。** 手指按住屏幕上滑动时浏览器同样会把那一段保持成 `:active`，而底栏四个 tab 的 `:active` 写的是 `transform: scale(0.9)`，又和卡片共用一条 `transition: transform 120ms` 的名单——于是滑一下就是「压扁→回弹→再压扁」，看起来就是抖。这和 v151 修掉的「列表卡片头像随滚动一直闪」是同一类问题，当时漏了底栏。
2. **固定底栏没有独立合成层。** `app.css` 里写了一条注释「不加 translateZ(0)，避免 iOS 滚动时 fixed 元素跳动」，v154 把原来的字体图标换成内联 SVG 描边之后，这条 `position: fixed` 的栏每滚一帧都要按新的亚像素偏移重新栅格化一次 1.9 的描边，线宽在两档灰度间来回跳。实测（DPR 2.75）：滚动偏移从 0 到 2.5 DIP 时，栏顶从 2369px 漂到 2376px，描边行同样整体错位。顶栏是 `sticky`，所以不抖。

### 27.2 五处改动（`app.css`）

| # | 位置 | 改动 |
| --- | --- | --- |
| ① | `.tabbar`（移动端基础规则） | 加 `transform: translateZ(0)` + `will-change: transform` + `backface-visibility: hidden`，把底栏提成独立合成层 |
| ② | `.tab-icon svg` | 加 `shape-rendering: geometricPrecision`，描边不再被吸附到设备像素网格 |
| ③ | 卡片共享过渡名单 | 名单里去掉 `.tab-item`，另起一条 `.tab-item { transition: background-color 120ms }`（其余元素的 `transform` 过渡保持原样） |
| ④ | `.tab-item:active` | 触屏端改成 `transform: none` + 极轻的背景压暗；缩放挪进 `@media (hover: hover) and (pointer: fine)`，桌面鼠标点按仍有 `scale(0.94)` 手感 |
| ⑤ | `.tabbar`（768–1023 平板段） | 居中写法改为 `translateX(-50%) translateZ(0)`，同样吃到合成层收益 |

视觉零变化：静息状态下底栏截图逐字节相同；选中仍是 `--color-primary` 的绿、未选中仍是 `#999`。

### 27.3 验证方式

- 真浏览器复核（headless Chrome + CSSOM + `getComputedStyle`）：底栏计算值从 `transform: none / will-change: auto / backface-visibility: visible` 变为已提升合成层，`shape-rendering` 从 `auto` 变为 `geometricprecision`，`.tab-item` 的 `transition-property` 从 `transform, background-color` 变为只剩 `background-color`；共享名单里确认已无 `.tab-item`，触屏 `:active` 无缩放、缩放只在精确指针媒体查询里。18 项断言全绿。
- 样式自检脚本 `_css_test155.js`：装前 34/34、装后 54/54，其中包含「与 v154 那份 CSS 逐行 diff，差异只落在底栏区段」的白名单核对。
- 回归 `_test155.js`（由 v154 自检派生、版本号参数化）PASS 89 / FAIL 0；部署前 `_test154.js` 原样跑 PASS 79 / FAIL 0。历史专项全部 0 失败：SEO 135、疑似违规 77、@ 显示 16、@ 入库 19、解封 25、内容审核 108、IP 链路 12。

### 27.4 上线与安全边界

- 本轮纯样式，**不重启 pm2**：pid 3250687、restarts 139、签名密钥 md5 三个时点完全一致 → 没有任何用户被登出；老用户靠 `app.css?v=17` 拿到新样式。
- 备份 `_bak155_20261204_222130`（母本 + 线上）与构建自身的 `_prevwebroot_20261204_222133`；回滚只需把 `app.css` 与 `index.html`/`404.html` 装回去再跑一次 `build.sh 154`，同样不需要重启。
- 后台入口行为与 v154 完全一致：子路径部署的 `/zanhua/admin` 仍然 302 到管理员入口并返回 329,353B 的后台页，主站与裸 IP 的 `/admin` 仍然只有首页壳，仓库里依旧没有 `admin.html` 与 `server.js`。
- Pages 侧本轮推送 13 个路径（`app.css`、`app.js`、`index.html`、`404.html`、五个静态页、`sitemap.xml`、`robots.txt`、`ads.txt`、`admin/index.html`），逐字节回读全部一致；`app.js` 与 v154 完全相同，仅作对齐。**仓库内既有文件一个都没删除。**
