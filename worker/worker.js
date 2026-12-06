/**
 * packmate — 重生之搞机之王 官网 AI 助手代理
 * 部署在 Cloudflare Workers（免费版）
 * 职责：保管 NVIDIA key（Secret）· CORS 白名单 · 每 IP 限流 · 注入实时仓库上下文 · SSE 流式转发
 * 部署：见 worker/DEPLOY.md（key 一律用 secret 注入，绝不写进本文件）
 */

const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const REPO = "benshaokkkkk/MC-CODE";
const MODEL = "thinkingmachines/inkling-2-small";
const ALLOWED_ORIGINS = new Set(["https://wecccfk.github.io"]);

/* 每 IP 每小时 20 条（隔离实例内存级限流，够用） */
let rateMap = new Map();
function rateOk(ip) {
  const now = Date.now();
  const arr = (rateMap.get(ip) || []).filter(t => now - t < 3600 * 1000);
  if (arr.length >= 20) { rateMap.set(ip, arr); return false; }
  arr.push(now); rateMap.set(ip, arr);
  if (rateMap.size > 5000) rateMap = new Map();
  return true;
}

/* 实时仓库上下文缓存（30 分钟）——回答永远基于最新 Release/模组数据 */
let ctxCache = { data: null, ts: 0 };
async function buildContext() {
  if (ctxCache.data && Date.now() - ctxCache.ts < 30 * 60 * 1000) return ctxCache.data;
  const gh = (u, opt) => fetch(u, opt).then(r => r.ok ? r.json() : null).catch(() => null);
  const TEST_RE = /(-by|-beta|-alpha|-test|-rc[0-9]*|-dev)$/i;
  const [pack, manifest, sd, rels] = await Promise.all([
    gh(`https://raw.githubusercontent.com/${REPO}/main/source/pack.json`),
    gh(`https://raw.githubusercontent.com/${REPO}/main/source/mods.manifest.json`),
    gh("https://wecccfk.github.io/site_data.json"),
    gh(`https://api.github.com/repos/${REPO}/releases?per_page=10`, { headers: { Accept: "application/vnd.github+json" } }).catch(() => null),
  ]);
  /* 主源：site_data.json（cron 每 30 分钟同步，无限流）；兜底：GitHub API */
  const rel = (sd && Array.isArray(sd.releases) && sd.releases.length)
    ? sd.releases.map(r => ({ tag_name: r.tag, published_at: r.published_at || (r.date ? r.date + "T00:00:00Z" : null),
        prerelease: !!r.prerelease, draft: false,
        assets: r.url ? [{ name: "pack.mrpack", browser_download_url: r.url }] : [],
        html_url: r.release_url || `https://github.com/${REPO}/releases` }))
    : (Array.isArray(rels) ? rels.filter(r => r && !r.draft) : []);
  const stable = rel.find(r => !TEST_RE.test(r.tag_name) && !r.prerelease && (r.assets || []).some(a => a.name.endsWith(".mrpack")));
  const testing = rel.find(r => (TEST_RE.test(r.tag_name) || r.prerelease) && (r.assets || []).some(a => a.name.endsWith(".mrpack")));
  const mods = Array.isArray(manifest) ? manifest : [];
  const cats = {};
  mods.forEach(m => { cats[m.cat || "其他"] = (cats[m.cat || "其他"] || 0) + 1; });
  const keyMods = mods.map(m => m.name).filter(Boolean).slice(0, 40).join("、");
  const fd = t => t ? new Date(t).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }) : "—";
  const stableUrl = stable ? ((stable.assets || []).find(a => a.name.endsWith(".mrpack")) || {}).browser_download_url : null;

  ctxCache.data = [
    "你是 Minecraft 整合包「重生之搞机之王」官网的像素风 AI 助手「小机」。",
    `整合包作者: benshaokkkkk（B站: https://space.bilibili.com/3493107360336704 ）；网站与发布: wecccFK；仓库: https://github.com/${REPO}`,
    "以下实时数据每 30 分钟自动从代码仓库同步，回答必须以此为准，禁止编造版本号/数字/链接：",
    `- 整合包当前版本: v${(pack && pack.versionId) || "未知"}`,
    `- 最新正式版: ${stable ? stable.tag_name : "未知"}（发布于 ${fd(stable && stable.published_at)}）`,
    stableUrl ? `- 正式版下载直链: ${stableUrl}` : "- 正式版下载: 见仓库 Releases 页",
    `- 最新测试版: ${testing ? `${testing.tag_name}（发布于 ${fd(testing.published_at)}）` : "暂无"}`,
    `- 游戏环境: Minecraft ${((pack || {}).dependencies || {}).minecraft || "1.21.1"} + NeoForge ${((pack || {}).dependencies || {}).neoforge || "21.1.268"}`,
    `- 模组共 ${mods.length} 个（${Object.entries(cats).map(([k, v]) => `${k} ${v} 个`).join("，")}）`,
    `- 代表模组: ${keyMods}`,
    "- 材质包（零雾构想 / cym PBR / CozyUI）不随包分发，需自行下载放入 resourcepacks/",
    "- 启动器: PCL2 / HMCL 导入 .mrpack 即可，首次启动自动联网下载模组（FTB 相关模组已内置）",
    "回答规则：简体中文，简短口语化（一般 3~6 句）；只回答这个整合包与 Minecraft 相关的问题；下载链接只用上面给出的直链；bug 反馈引导到仓库 Issues；无关问题礼貌拒绝并拉回主题。",
  ].join("\n");
  ctxCache.ts = Date.now();
  return ctxCache.data;
}

const json = (o, status, cors) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function handle(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://wecccfk.github.io", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" };
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/health") return json({ ok: true, service: "packmate" }, 200, cors);

    if (url.pathname !== "/api/chat") return json({ ok: true, service: "packmate", hint: "POST /api/chat {messages:[{role:'user',content:'...'}], stream?:bool}" }, 200, cors);

    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, cors);
    if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "forbidden_origin" }, 403, cors);

    const ip = request.headers.get("CF-Connecting-IP") || "anon";
    if (!rateOk(ip)) return json({ error: "rate_limited", message: "提问太频繁啦，每小时最多 20 条，稍后再试～" }, 429, cors);

    let body;
    try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400, cors); }
    let msgs = Array.isArray(body.messages) ? body.messages
      .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-8).map(m => ({ role: m.role, content: m.content.slice(0, 600) })) : [];
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json({ error: "empty_message" }, 400, cors);

    const stream = !!body.stream;
    const system = await buildContext();

    let upstream;
    try {
      upstream = await fetch(NVIDIA_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.NVIDIA_API_KEY}`, "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" },
        body: JSON.stringify({ model: MODEL, messages: [{ role: "system", content: system }, ...msgs], temperature: 0.6, top_p: 0.9, max_tokens: 1024, stream }),
      });
    } catch { return json({ error: "upstream_unreachable", message: "AI 服务暂时连不上，稍后再试～" }, 502, cors); }

    if (!upstream.ok) return json({ error: "upstream_error", status: upstream.status, message: "AI 服务暂时不可用，稍后再试～" }, 502, cors);

    if (stream) return new Response(upstream.body, { headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });

    const d = await upstream.json().catch(() => null);
    const reply = (d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || "";
    return json({ reply }, 200, cors);
  };

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (e) { console.error("packmate internal:", e); return new Response(JSON.stringify({ error: "internal", message: "服务内部错误，稍后再试～" }), { status: 500, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "https://wecccfk.github.io" } }); }
  },
};
