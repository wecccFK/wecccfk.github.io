/**
 * mcserver — 重生之搞机之王 服务器状态 / 一键启动 API
 * 部署在 Cloudflare Workers（免费版），自定义域名 mcapi.web-tools.top
 *
 * 职责：
 *   - 保管麦块面板 API 密钥（Secret: MKC_KEY），浏览器永远拿不到
 *   - GET  /api/status   实时状态：运行状态、CPU、内存、硬盘、网络累计流量、在线玩家（Server List Ping）
 *   - GET  /api/history  最近 N 小时的采样（每分钟一次，cron 写入 D1，保留 3 天）
 *   - POST /api/start    一键启动：只在服务器「已关闭」时才会真正发启动指令；全站冷却 + 每 IP 限流
 *   - GET  /api/servers  其他服务器（如简幻欢）的公开状态：在不在线、人数、版本、MOTD（只能 Ping，没有面板权限）
 *   - GET  /api/servers/history?id=&hours=  其他服务器的在线记录（cron 每分钟 Ping 一次）
 *   - 只开放「启动」，不开放关服 / 重启 / 控制台，避免被人恶意关服
 *
 * 绑定：
 *   MKC_KEY   (secret)  麦块面板 client-api 密钥
 *   DB        (D1)      采样表 samples
 *   MKC_SERVER / MC_HOST / MC_PORT (plain vars，可选，见下方默认值)
 */
import { connect } from 'cloudflare:sockets';

const MKC_BASE = 'https://api.minekuai.cn/panel/client-api';
const DEF_SERVER = '89d1fdf7';
const DEF_HOST = 'k1.minekuai.com';
const DEF_PORT = 20266;
const KEEP_DAYS = 3;
const DEF_MAP_SLUG = 'u3lddmnbzi';          /* 麦块公开地图分享码 */
const MKC_PUBLIC = 'https://api.minekuai.cn/panel/public';
/* 其他服务器：只做 Server List Ping（可用 env.EXTRA_SERVERS 覆盖，JSON 数组） */
const DEF_EXTRA = [{ id: 'sf', name: '简幻欢服务器', host: 'play.simpfun.cn', port: 26049, panel: '简幻欢' }];
const START_COOLDOWN_MS = 90 * 1000;      /* 全站：两次启动指令至少隔 90 秒 */
const START_PER_IP = 3;                   /* 每 IP：30 分钟内最多点 3 次 */
const START_IP_WINDOW_MS = 30 * 60 * 1000;

function originAllowed(o) {
  if (!o || o === 'null') return true;
  try {
    const h = new URL(o).hostname;
    if (h === 'mc.web-tools.top' || h === 'wecccfk.github.io') return true;
    if (/^(localhost|127\.0\.0\.1)$/.test(h)) return true;
    if (/\.e2b\.app$/.test(h)) return true;
  } catch (e) { return false; }
  return false;
}
function cors(req) {
  const o = req.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': o && originAllowed(o) ? o : 'https://mc.web-tools.top',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
function json(req, data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req), ...extra },
  });
}

/* ---------- 麦块面板 ---------- */
async function mkc(env, path, init = {}) {
  const sid = env.MKC_SERVER || DEF_SERVER;
  const r = await fetch(`${MKC_BASE}/servers/${sid}${path}`, {
    ...init,
    headers: {
      'Authorization': `Bearer ${env.MKC_KEY}`,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (mcserver-worker)',
      ...(init.headers || {}),
    },
  });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* 非 JSON */ }
  return { ok: r.ok, status: r.status, data, text };
}

async function panelStats(env) {
  const r = await mkc(env, '');
  if (!r.ok || !r.data || !r.data.stats) throw new Error('panel ' + r.status);
  const d = r.data;
  const a = d.stats.attributes || {};
  const res = a.resources || {};
  const lim = d.limits || {};
  return {
    name: d.name || '',
    state: a.current_state || 'unknown',           /* running / starting / stopping / offline */
    suspended: !!a.is_suspended,
    cpu: Number(res.cpu_absolute || 0),             /* 100 = 1 个核心 */
    cpuLimit: Number(lim.cpu || 0),                 /* 200 = 2 核 */
    mem: Number(res.memory_bytes || 0),
    memLimit: Number(lim.memory || 0) * 1024 * 1024,
    disk: Number(res.disk_bytes || 0),
    diskLimit: Number(lim.disk || 0) * 1024 * 1024,
    rx: Number(res.network_rx_bytes || 0),          /* 累计（容器启动以来） */
    tx: Number(res.network_tx_bytes || 0),
    uptime: Number(res.uptime || 0),                /* 毫秒 */
  };
}

/* ---------- Minecraft Server List Ping ---------- */
function varint(n) {
  const out = [];
  n >>>= 0;
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return out;
}
function mcString(s) { const b = new TextEncoder().encode(s); return [...varint(b.length), ...b]; }
function packet(id, body) { const p = [...varint(id), ...body]; return new Uint8Array([...varint(p.length), ...p]); }

async function slp(host, port, timeoutMs = 3500) {
  const t0 = Date.now();
  const sock = connect({ hostname: host, port });
  const timer = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs));
  const work = (async () => {
    const w = sock.writable.getWriter();
    const hs = packet(0, [...varint(767), ...mcString(host), (port >> 8) & 255, port & 255, ...varint(1)]);
    await w.write(hs);
    await w.write(packet(0, []));
    const reader = sock.readable.getReader();
    let buf = new Uint8Array(0);
    const readVar = (b, off) => {
      let v = 0, s = 0, i = off;
      while (true) {
        if (i >= b.length) return null;
        const c = b[i++]; v |= (c & 0x7f) << s;
        if (!(c & 0x80)) return [v, i];
        s += 7; if (s > 35) throw new Error('varint');
      }
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error('closed');
      const nb = new Uint8Array(buf.length + value.length); nb.set(buf); nb.set(value, buf.length); buf = nb;
      const L = readVar(buf, 0); if (!L) continue;
      const [len, o1] = L;
      if (buf.length < o1 + len) continue;
      const P = readVar(buf, o1); const S = readVar(buf, P[1]);
      const str = new TextDecoder().decode(buf.slice(S[1], S[1] + S[0]));
      try { reader.releaseLock(); w.releaseLock(); } catch (e) { /* ignore */ }
      return { data: JSON.parse(str), ping: Date.now() - t0 };
    }
  })();
  try { return await Promise.race([work, timer]); }
  finally { try { sock.close(); } catch (e) { /* ignore */ } }
}
function motdText(desc) {
  if (!desc) return '';
  if (typeof desc === 'string') return desc;
  let s = desc.text || '';
  (desc.extra || []).forEach((e) => { s += typeof e === 'string' ? e : motdText(e); });
  return s;
}

async function players(env) { return pingServer(env.MC_HOST || DEF_HOST, Number(env.MC_PORT || DEF_PORT)); }
async function pingServer(host, port, timeoutMs) {
  try {
    const { data, ping } = await slp(host, port, timeoutMs);
    const p = data.players || {};
    return {
      reachable: true,
      online: p.online || 0,
      max: p.max || 0,
      list: (p.sample || []).map((x) => x.name).filter((n) => n && !/§/.test(n)).slice(0, 20),
      version: (data.version || {}).name || '',
      motd: motdText(data.description).replace(/§./g, '').trim(),
      ping,
    };
  } catch (e) {
    return { reachable: false, online: 0, max: 0, list: [], error: String(e.message || e) };
  }
}

/* ---------- 状态（带 4 秒缓存，保护面板 API） ---------- */
let statusCache = { ts: 0, data: null };
async function getStatus(env, ctx, fresh = false) {
  if (!fresh && statusCache.data && Date.now() - statusCache.ts < 4000) return statusCache.data;
  const panel = await panelStats(env);
  const pl = panel.state === 'running' ? await players(env) : { reachable: false, online: 0, max: 0, list: [] };
  const data = {
    ...panel,
    players: pl,
    address: `${env.MC_HOST || DEF_HOST}:${env.MC_PORT || DEF_PORT}`,
    ts: Date.now(),
    startCooldown: Math.max(0, START_COOLDOWN_MS - (Date.now() - lastStartAt)),
  };
  statusCache = { ts: Date.now(), data };
  return data;
}

/* ---------- 一键启动 ---------- */
let lastStartAt = 0;
let startIp = new Map();
async function doStart(req, env, ctx) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const arr = (startIp.get(ip) || []).filter((t) => now - t < START_IP_WINDOW_MS);
  if (arr.length >= START_PER_IP) return json(req, { ok: false, code: 'ip_limit', msg: '你点得太频繁了，30 分钟后再试' }, 429);

  /* D1 里也记一下全站冷却（多个 Worker 实例之间共享） */
  let dbLast = 0;
  try {
    const row = await env.DB.prepare("SELECT v FROM kv WHERE k='last_start'").first();
    dbLast = row ? Number(row.v) : 0;
  } catch (e) { /* 表不存在时忽略 */ }
  const last = Math.max(lastStartAt, dbLast);
  if (now - last < START_COOLDOWN_MS) {
    const wait = Math.ceil((START_COOLDOWN_MS - (now - last)) / 1000);
    return json(req, { ok: false, code: 'cooldown', msg: `刚有人点过启动，${wait} 秒后再试`, wait }, 429);
  }

  const st = await panelStats(env);
  if (st.suspended) return json(req, { ok: false, code: 'suspended', msg: '服务器被面板暂停了，请联系服主' }, 409);
  if (st.state !== 'offline') {
    const map = { running: '服务器已经在运行了', starting: '服务器正在启动中，请稍等', stopping: '服务器正在关闭，稍后再试' };
    return json(req, { ok: false, code: 'not_offline', state: st.state, msg: map[st.state] || '服务器当前状态不能启动' }, 409);
  }

  const r = await mkc(env, '/power', { method: 'POST', body: JSON.stringify({ signal: 'start' }) });
  if (!r.ok || (r.data && r.data.success === false)) {
    return json(req, { ok: false, code: 'panel_error', msg: '面板没有接受启动指令，请稍后再试' }, 502);
  }
  arr.push(now); startIp.set(ip, arr);
  if (startIp.size > 5000) startIp = new Map();
  lastStartAt = now;
  statusCache = { ts: 0, data: null };
  ctx.waitUntil((async () => {
    try {
      await env.DB.prepare("INSERT INTO kv(k,v) VALUES('last_start',?1) ON CONFLICT(k) DO UPDATE SET v=?1").bind(String(now)).run();
      await env.DB.prepare('INSERT INTO events(ts,kind,ip) VALUES(?1,?2,?3)').bind(now, 'start', ip.replace(/\.\d+$/, '.x').replace(/:[0-9a-f]*$/i, ':x')).run();
    } catch (e) { /* ignore */ }
  })());
  return json(req, { ok: true, msg: '启动指令已发送，大约 2～3 分钟后就能进服' });
}

/* ---------- 在线地图（麦块公开地图 API 没有 CORS，这里转一手；瓦片图片浏览器直连） ---------- */
const mapCache = new Map();
async function mapProxy(req, env, sub) {
  const u = new URL(req.url);
  const slug = env.MAP_SLUG || DEF_MAP_SLUG;
  const d = u.searchParams.get('d');
  const qs = sub && d != null && /^-?\d+$/.test(d) ? `?d=${d}` : '';
  const target = `${MKC_PUBLIC}/map/${encodeURIComponent(slug)}${sub}${qs}`;
  const ttl = sub === '/live' ? 2500 : sub === '/regions' ? 20000 : sub === '/timeline' ? 60000 : 60000;
  const hit = mapCache.get(target);
  if (hit && Date.now() - hit.ts < ttl) return json(req, hit.data);
  const r = await fetch(target, { headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (mcserver-worker)' } });
  let data = null;
  try { data = await r.json(); } catch (e) { data = { error: 'bad_upstream' }; }
  if (!sub && data && data.data && data.data.tile_url) data.data.tile_base = 'https://api.minekuai.cn';
  if (r.ok) { mapCache.set(target, { ts: Date.now(), data }); if (mapCache.size > 50) mapCache.clear(); }
  const extra = {};
  const ra = r.headers.get('Retry-After');
  if (ra) { extra['Retry-After'] = ra; if (data && typeof data === 'object' && data.retry_after == null) data.retry_after = Number(ra) || 30; }
  return json(req, data, r.ok ? 200 : r.status, extra);
}

/* ---------- 其他服务器（只 Ping） ---------- */
function extraList(env) {
  try { const a = JSON.parse(env.EXTRA_SERVERS || ''); if (Array.isArray(a) && a.length) return a; } catch (e) { /* 用默认 */ }
  return DEF_EXTRA;
}
let extraCache = { ts: 0, data: null };
async function extraStatus(env, fresh = false) {
  if (!fresh && extraCache.data && Date.now() - extraCache.ts < 15000) return extraCache.data;
  const list = extraList(env);
  const res = await Promise.all(list.map((x) => pingServer(x.host, Number(x.port), 6000)));
  let seen = {};
  try {
    const r = await env.DB.prepare("SELECT k,v FROM kv WHERE k LIKE 'xseen:%'").all();
    (r.results || []).forEach((row) => { seen[row.k.slice(6)] = Number(row.v); });
  } catch (e) { seen = {}; }
  const now = Date.now();
  const data = list.map((x, i) => {
    const p = res[i];
    if (p.reachable) seen[x.id] = now;
    return { id: x.id, name: x.name, panel: x.panel || '', address: `${x.host}:${x.port}`, ...p, ping: undefined, lastSeen: seen[x.id] || 0, ts: now };
  });
  try {
    const ups = data.filter((d) => d.reachable).map((d) => env.DB.prepare('INSERT OR REPLACE INTO kv(k,v) VALUES(?1,?2)').bind('xseen:' + d.id, String(now)));
    if (ups.length) await env.DB.batch(ups);
  } catch (e) { /* 表还没建好时忽略 */ }
  extraCache = { ts: now, data };
  return data;
}
async function extraHistory(req, env) {
  const u = new URL(req.url);
  const id = String(u.searchParams.get('id') || '');
  const hours = Math.min(72, Math.max(1, Number(u.searchParams.get('hours') || 24)));
  let rows = [];
  try {
    const r = await env.DB.prepare('SELECT ts,up,players FROM xsamples WHERE id = ?1 AND ts >= ?2 ORDER BY ts').bind(id, Date.now() - hours * 3600000).all();
    rows = (r.results || []).map((a) => [a.ts, a.up, a.players]);
  } catch (e) { rows = []; }
  return json(req, { id, hours, fields: ['ts', 'up', 'players'], rows }, 200, { 'Cache-Control': 'public, max-age=30' });
}

/* ---------- 采样 / 历史 ---------- */
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS samples (ts INTEGER PRIMARY KEY, state TEXT, cpu REAL, mem INTEGER, rx INTEGER, tx INTEGER, players INTEGER)',
  'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)',
  'CREATE TABLE IF NOT EXISTS xsamples (id TEXT, ts INTEGER, up INTEGER, players INTEGER, PRIMARY KEY (id, ts))',
  'CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, kind TEXT, ip TEXT)',
];
async function ensureSchema(env) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); }

async function sample(env) {
  await ensureSchema(env);
  const s = await getStatus(env, null, true);
  const ts = Math.floor(Date.now() / 60000) * 60000;
  await env.DB.prepare('INSERT OR REPLACE INTO samples(ts,state,cpu,mem,rx,tx,players) VALUES(?1,?2,?3,?4,?5,?6,?7)')
    .bind(ts, s.state, s.cpu, s.mem, s.rx, s.tx, s.players.online || 0).run();
  await env.DB.prepare('DELETE FROM samples WHERE ts < ?1').bind(Date.now() - KEEP_DAYS * 86400000).run();
}
async function sampleExtra(env) {
  await ensureSchema(env);
  const ts = Math.floor(Date.now() / 60000) * 60000;
  const xs = await extraStatus(env, true);
  const st = xs.map((x) => env.DB.prepare('INSERT OR REPLACE INTO xsamples(id,ts,up,players) VALUES(?1,?2,?3,?4)').bind(x.id, ts, x.reachable ? 1 : 0, x.online || 0));
  st.push(env.DB.prepare('DELETE FROM xsamples WHERE ts < ?1').bind(Date.now() - KEEP_DAYS * 86400000));
  await env.DB.batch(st);
}

async function history(req, env) {
  const u = new URL(req.url);
  const hours = Math.min(72, Math.max(1, Number(u.searchParams.get('hours') || 24)));
  const since = Date.now() - hours * 3600000;
  let rows = [];
  try {
    const r = await env.DB.prepare('SELECT ts,state,cpu,mem,rx,tx,players FROM samples WHERE ts >= ?1 ORDER BY ts').bind(since).all();
    rows = r.results || [];
  } catch (e) { rows = []; }
  /* 把累计流量换成每秒速率（容器重启时计数器归零，跳过负值） */
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i], p = rows[i - 1];
    let rxs = null, txs = null;
    if (p && a.ts - p.ts <= 5 * 60000 && a.rx >= p.rx && a.tx >= p.tx) {
      const dt = (a.ts - p.ts) / 1000;
      rxs = Math.round((a.rx - p.rx) / dt); txs = Math.round((a.tx - p.tx) / dt);
    }
    out.push([a.ts, a.state, a.cpu, a.mem, rxs, txs, a.players]);
  }
  return json(req, { hours, fields: ['ts', 'state', 'cpu', 'mem', 'rxRate', 'txRate', 'players'], rows: out }, 200, { 'Cache-Control': 'public, max-age=30' });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    const origin = req.headers.get('Origin');
    if (origin && !originAllowed(origin)) return json(req, { error: 'origin_not_allowed' }, 403);
    try {
      if (url.pathname === '/api/status' && req.method === 'GET') return json(req, await getStatus(env, ctx));
      if (url.pathname === '/api/history' && req.method === 'GET') return await history(req, env);
      if (url.pathname === '/api/start' && req.method === 'POST') return await doStart(req, env, ctx);
      if (url.pathname === '/api/servers' && req.method === 'GET') return json(req, await extraStatus(env), 200, { 'Cache-Control': 'public, max-age=10' });
      if (url.pathname === '/api/servers/history' && req.method === 'GET') return await extraHistory(req, env);
      if (url.pathname === '/api/map' && req.method === 'GET') return await mapProxy(req, env, '');
      if (url.pathname === '/api/map/regions' && req.method === 'GET') return await mapProxy(req, env, '/regions');
      if (url.pathname === '/api/map/live' && req.method === 'GET') return await mapProxy(req, env, '/live');
      if (url.pathname === '/api/map/timeline' && req.method === 'GET') return await mapProxy(req, env, '/timeline');
      if (url.pathname === '/' || url.pathname === '/health') return json(req, { ok: true, service: 'mcserver' });
      return json(req, { error: 'not_found' }, 404);
    } catch (e) {
      return json(req, { error: 'upstream', msg: '暂时连不上服务器面板，请稍后刷新' }, 502);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sample(env).catch(() => {}));
    ctx.waitUntil(sampleExtra(env).catch(() => {}));
  },
};
