/**
 * siteproxy — 宣传站大陆加速反向代理
 * mc.web-tools.top → Cloudflare 边缘（缓存） → wecccfk.github.io（源站）
 * 站点全相对路径，无需任何改动；api.github.com 等跨域请求由浏览器直连不受影响
 */
const ORIGIN = "https://wecccfk.github.io";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405, headers: { "Content-Type": "application/json" } });
    }

    const originUrl = ORIGIN + url.pathname + url.search;
    const cache = caches.default;

    /* 1. 边缘缓存命中直接返回 */
    const cached = await cache.match(request);
    if (cached) return cached;

    /* 2. 回源 github.io（Cloudflare 内部网络到 github.io 通常稳定） */
    let resp;
    try {
      resp = await fetch(originUrl, {
        headers: { "User-Agent": "packmate-siteproxy/1.0", "Accept-Encoding": "gzip" },
        redirect: "follow",
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: "origin_unreachable", message: "源站暂时不可达，请稍后刷新" }), { status: 502, headers: { "Content-Type": "application/json" } });
    }

    /* 3. 只缓存成功的 GET；透传源站缓存策略（github.io HTML=600s） */
    const headers = new Headers(resp.headers);
    headers.set("X-Proxied-By", "packmate-siteproxy");
    if (resp.status === 200) headers.set("Cache-Control", "public, max-age=600"); /* 与 github.io 原行为一致：10 分钟 */
    const out = new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });

    if (resp.status === 200 && request.method === "GET" && !url.search.includes("nocache")) {
      ctx.waitUntil(cache.put(request, out.clone())); /* 边缘缓存 600s，网站 30 分钟 cron 的更新最迟 10 分钟可见 */
    }
    return out;
  },
};
