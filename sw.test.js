/* ★v189 测试版：Service Worker 改用 Workbox 策略（workbox-sw 与各模块都放在本地 vendor，
   不走 Google CDN，国内可用）。正式版 sw.js 暂不替换，站主在 /admintest 验收后点「立即更新」再切换。
   本文件只在 scope=/admintest/ 下生效，不会影响正式页面。 */
/* eslint-disable no-undef */
const WB_BASE = new URL("vendor/workbox/", self.location.href).href;
try {
    importScripts(WB_BASE + "workbox-sw.js");
} catch (e) {
    /* Workbox 没加载成功时本 SW 不接管任何请求，页面照常走网络 */
}

if (self.workbox) {
    self.workbox.setConfig({
        modulePathPrefix: WB_BASE,
        debug: false
    });
    const { registerRoute } = self.workbox.routing;
    const { CacheFirst } = self.workbox.strategies;
    const { ExpirationPlugin } = self.workbox.expiration;
    const { CacheableResponsePlugin } = self.workbox.cacheableResponse;
    const { RangeRequestsPlugin } = self.workbox.rangeRequests;

    const LATIN_FONT = "https://154.201.81.86/zanhua/res/fonts/ZanhuaSans-Latin-Regular.woff2";
    const FA_BASE = "https://154.201.81.86/zanhua/static/fontawesome/webfonts/";
    const FONT_URLS = [ "https://emoji-fonts-1342939114.cos.ap-nanjing.myqcloud.com/ZanhuaSans-SC-Regular-Decrease.woff2", "https://emoji-fonts-1342939114.cos.ap-nanjing.myqcloud.com/emoji.ttf", LATIN_FONT, FA_BASE + "fa-solid-900.woff2", FA_BASE + "fa-regular-400.woff2", FA_BASE + "fa-brands-400.woff2", FA_BASE + "fa-v4compatibility.woff2" ];
    const ASSET_CACHE = "zanhua-assets-v2";
    const FONT_CACHE = "zanhua-fonts-v12";
    const MEDIA_CACHE = "zanhua-usermedia-v4";
    const ASSET_PATTERNS = [ "/zanhua/uploads/default_avatar.webp", "/zanhua/res/icons/icon-i5xq4thdo.svg", "/zanhua/res/icons/icon-jztvozsrv.svg", "/zanhua/static/fontawesome/" ];
    const USER_MEDIA_PATTERNS = [ "/zanhua/uploads/posts/", "/zanhua/uploads/thumbs/", "/zanhua/uploads/homework/", "/zanhua/uploads/avatars/", "/zanhua/uploads/messages/", "/zanhua/uploads/enterprise/", "/zanhua/uploads/feedbacks/" ];
    const AD_REMOTE_HOSTS = [ "www.douyin.com", "douyin.com", "v.douyin.com", "aweme.snssdk.com", "api.amemv.com" ];

    function sameSite(u) {
        return u.origin === self.location.origin || u.hostname === "154.201.81.86" || u.hostname === "zanhuaweb.asia" || u.hostname === "www.zanhuaweb.asia";
    }
    function isSharedAsset(url) {
        try {
            const u = new URL(url);
            if (!sameSite(u)) return false;
            return ASSET_PATTERNS.some(function(p) {
                return u.pathname.indexOf(p) !== -1;
            });
        } catch (e) {
            return false;
        }
    }
    function isUserMedia(url) {
        try {
            const u = new URL(url);
            if (!sameSite(u)) return false;
            if (u.pathname === "/zanhua/uploads/default_avatar.webp") return false;
            return USER_MEDIA_PATTERNS.some(function(p) {
                return u.pathname.indexOf(p) !== -1;
            });
        } catch (e) {
            return false;
        }
    }
    function isFont(url) {
        return FONT_URLS.some(function(fu) {
            return url === fu || url.indexOf(fu) !== -1;
        });
    }
    function isAdRemoteVideo(url) {
        try {
            const u = new URL(url);
            const h = u.hostname || "";
            if (AD_REMOTE_HOSTS.indexOf(h) >= 0 || /\.douyin\.com$/.test(h) || /\.iesdouyin\.com$/.test(h)) return true;
            if (/zjcdn\.com$/.test(h) || /\.zjcdn\.com$/.test(h)) return true;
            if (/\.amemv\.com$/.test(h) || /\.snssdk\.com$/.test(h)) return true;
            return false;
        } catch (e) {
            return false;
        }
    }

    /* 跨域 CDN 字体可能是 opaque（status 0），也要能缓存 */
    const cacheable = new CacheableResponsePlugin({
        statuses: [ 0, 200 ]
    });

    registerRoute(function(ctx) {
        return isFont(ctx.url.href);
    }, new CacheFirst({
        cacheName: FONT_CACHE,
        plugins: [ cacheable, new ExpirationPlugin({
            maxEntries: 40,
            maxAgeSeconds: 365 * 24 * 3600
        }) ]
    }));

    registerRoute(function(ctx) {
        return isSharedAsset(ctx.url.href);
    }, new CacheFirst({
        cacheName: ASSET_CACHE,
        plugins: [ cacheable, new ExpirationPlugin({
            maxEntries: 80,
            maxAgeSeconds: 30 * 24 * 3600
        }) ]
    }));

    registerRoute(function(ctx) {
        return isUserMedia(ctx.url.href);
    }, new CacheFirst({
        cacheName: MEDIA_CACHE,
        plugins: [ new CacheableResponsePlugin({
            statuses: [ 200 ]
        }), new ExpirationPlugin({
            maxEntries: 300,
            maxAgeSeconds: 30 * 24 * 3600
        }), new RangeRequestsPlugin(), {
            /* 媒体缓存键去掉查询串，和旧实现保持一致（thumb=1 等参数不会拆成多份缓存） */
            cacheKeyWillBeUsed: async function(args) {
                try {
                    const u = new URL(args.request.url);
                    if (/\.(webp|png|jpe?g|gif|ico|mp4|webm|m4v|mov|avi|mkv)$/i.test(u.pathname)) u.search = "";
                    return u.href;
                } catch (e) {
                    return args.request;
                }
            }
        } ]
    }));

    /* 广告视频（抖音等）：不进缓存，保持 no-store + 不带 referer 的直连策略 */
    registerRoute(function(ctx) {
        return isAdRemoteVideo(ctx.url.href);
    }, function(args) {
        const req = args.request;
        let range = null;
        try {
            range = req.headers.get("range");
        } catch (e) {}
        const opts = {
            mode: "cors",
            credentials: "omit",
            redirect: "follow",
            cache: "no-store",
            referrerPolicy: "no-referrer"
        };
        if (range) {
            opts.headers = new Headers();
            opts.headers.set("range", range);
        }
        return fetch(req.url, opts).catch(function() {
            const o2 = {
                mode: "cors",
                credentials: "omit",
                redirect: "follow",
                cache: "no-store",
                referrerPolicy: "origin"
            };
            if (range) {
                o2.headers = new Headers();
                o2.headers.set("range", range);
            }
            return fetch(req.url, o2);
        });
    });
}

self.addEventListener("install", function() {
    self.skipWaiting();
});

self.addEventListener("activate", function(event) {
    event.waitUntil(caches.keys().then(function(keys) {
        const keep = [ "zanhua-fonts-v12", "zanhua-assets-v2", "zanhua-usermedia-v4" ];
        return Promise.all(keys.filter(function(k) {
            return k.indexOf("zanhua-") === 0 && keep.indexOf(k) === -1;
        }).map(function(k) {
            return caches.delete(k);
        }));
    }).then(function() {
        return self.clients.claim();
    }));
});

self.addEventListener("message", function(event) {
    if (event.data && event.data.type === "clearUserMedia") {
        event.waitUntil(caches.delete("zanhua-usermedia-v4"));
    }
});
