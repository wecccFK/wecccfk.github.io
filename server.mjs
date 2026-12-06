#!/usr/bin/env node
/**
 * 重生之搞机之王 · 官网本地服务
 * ------------------------------------------------------------
 * 1. 静态托管 public/
 * 2. GitHub / Modrinth 数据代理（带内存 + 磁盘缓存、过期兜底）
 * 3. Token 只存在于服务端进程环境变量，浏览器永远拿不到
 *
 * 启动：  GITHUB_TOKEN=ghp_xxx node server.mjs
 *        或在项目根目录放 .env（见 .env.example）
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');
const CACHE_DIR = path.join(__dirname, '.cache');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const REPO = process.env.REPO || 'benshaokkkkk/MC-CODE';
const TOKEN = (process.env.GITHUB_TOKEN || '').trim();

/* ---------- .env 加载（不依赖第三方包） ---------- */
function loadDotEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const val = m[2].replace(/^["']|["']$/g, '');
    if (!(m[1] in process.env)) process.env[m[1]] = val;
  }
}
loadDotEnv();

/* ---------- 缓存 ---------- */
const TTL = {
  releases: 120, repo: 600, branches: 600, contributors: 1800,
  manifest: 300, pack: 300, modrinth: 86400,
};
const mem = new Map(); // key -> { t, data }

function cacheFile(key) {
  const safe = key.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);
  return path.join(CACHE_DIR, safe + '.json');
}
async function readCache(key) {
  if (mem.has(key)) return mem.get(key);
  try {
    const raw = await fsp.readFile(cacheFile(key), 'utf8');
    const obj = JSON.parse(raw);
    mem.set(key, obj);
    return obj;
  } catch { return null; }
}
async function writeCache(key, data) {
  const obj = { t: Date.now(), data };
  mem.set(key, obj);
  try {
    await fsp.mkdir(CACHE_DIR, { recursive: true });
    await fsp.writeFile(cacheFile(key), JSON.stringify(obj));
  } catch { /* 磁盘写失败不影响服务 */ }
}

/* ---------- 上游请求 ---------- */
async function fetchUpstream(url, { accept = 'application/vnd.github+json', kind } = {}) {
  const headers = { 'User-Agent': 'rcsk-site/2.0', Accept: accept };
  if (TOKEN && url.includes('api.github.com')) headers.Authorization = `Bearer ${TOKEN}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) {
      const err = new Error(`upstream ${res.status}`);
      err.status = res.status;
      err.rate = res.headers.get('x-ratelimit-remaining');
      throw err;
    }
    const text = await res.text();
    try { return JSON.parse(text); } catch { return text; }
  } finally { clearTimeout(timer); }
}

/**
 * 取数据：优先新鲜缓存 → 回源 → 回源失败用过期缓存兜底
 * @returns {{data:any, source:'live'|'cache'|'stale', age:number, key:string}}
 */
async function getData(key, kind, url, opts = {}) {
  const ttl = TTL[kind] ?? 300;
  const cached = await readCache(key);
  const now = Date.now();
  if (cached && !opts.refresh && now - cached.t < ttl * 1000) {
    return { data: cached.data, source: 'cache', age: Math.round((now - cached.t) / 1000), key };
  }
  try {
    const data = await fetchUpstream(url, opts);
    await writeCache(key, data);
    return { data, source: 'live', age: 0, key };
  } catch (e) {
    if (cached) return { data: cached.data, source: 'stale', age: Math.round((now - cached.t) / 1000), key, error: String(e.message) };
    throw e;
  }
}

/* ---------- 路由表 ---------- */
const routes = {
  '/api/repo': () => getData('repo', 'repo', `https://api.github.com/repos/${REPO}`),
  '/api/releases': (q) => getData('releases', 'releases', `https://api.github.com/repos/${REPO}/releases?per_page=50`, { refresh: q.refresh }),
  '/api/branches': () => getData('branches', 'branches', `https://api.github.com/repos/${REPO}/branches?per_page=100`),
  '/api/contributors': () => getData('contributors', 'contributors', `https://api.github.com/repos/${REPO}/contributors?per_page=100`),
  '/api/pack': (q) => {
    const b = q.branch || 'main';
    return getData(`pack:${b}`, 'pack',
      `https://raw.githubusercontent.com/${REPO}/refs/heads/${encodeURIComponent(b)}/source/pack.json`, { refresh: q.refresh });
  },
  '/api/manifest': (q) => {
    const b = q.branch || 'main';
    return getData(`manifest:${b}`, 'manifest',
      `https://raw.githubusercontent.com/${REPO}/refs/heads/${encodeURIComponent(b)}/source/mods.manifest.json`, { refresh: q.refresh });
  },
};

/* ---------- HTTP ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  const buf = typeof body === 'string' ? Buffer.from(body) : body;
  res.writeHead(status, { 'Content-Length': buf.length, ...headers });
  res.end(buf);
}
function sendJson(res, status, obj, extra = {}) {
  send(res, status, JSON.stringify(obj), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extra,
  });
}

async function handleApi(req, res, url) {
  const q = Object.fromEntries(url.searchParams);
  const p = url.pathname;

  if (p === '/api/health') {
    let rate = null;
    try {
      rate = await fetchUpstream('https://api.github.com/rate_limit');
    } catch { /* ignore */ }
    return sendJson(res, 200, {
      ok: true, repo: REPO, token: TOKEN ? '已配置（仅服务端）' : '未配置（匿名 60 次/小时）',
      rate: rate && rate.resources ? rate.resources.core : null,
      cacheEntries: mem.size,
    });
  }

  if (p.startsWith('/api/modrinth/')) {
    const id = p.slice('/api/modrinth/'.length);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) return sendJson(res, 400, { error: 'bad id' });
    try {
      const r = await getData(`modrinth:${id}`, 'modrinth', `https://api.modrinth.com/v2/project/${id}`);
      return sendJson(res, 200, r.data, { 'X-Data-Source': r.source, 'X-Cache-Age': String(r.age) });
    } catch (e) {
      return sendJson(res, 502, { error: String(e.message) });
    }
  }

  const handler = routes[p];
  if (!handler) return sendJson(res, 404, { error: 'not found' });
  try {
    const r = await handler({ ...q, refresh: q.refresh === '1' });
    return sendJson(res, 200, r.data, {
      'X-Data-Source': r.source,
      'X-Cache-Age': String(r.age),
      'X-Cache-Key': encodeURIComponent(r.key),
    });
  } catch (e) {
    return sendJson(res, 502, { error: String(e.message), status: e.status || null, rateRemaining: e.rate || null });
  }
}

async function handleStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'forbidden');
  try {
    const st = await fsp.stat(file);
    if (st.isDirectory()) return send(res, 302, '', { Location: url.pathname + '/' });
    const ext = path.extname(file).toLowerCase();
    const etag = `W/"${crypto.createHash('sha1').update(String(st.size) + st.mtimeMs).digest('hex').slice(0, 16)}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
    const body = await fsp.readFile(file);
    const isHtml = ext === '.html';
    send(res, 200, body, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      ETag: etag,
      'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=3600',
    });
  } catch {
    // 404 页面
    try {
      const body = await fsp.readFile(path.join(PUBLIC, '404.html'));
      send(res, 404, body, { 'Content-Type': MIME['.html'] });
    } catch { send(res, 404, 'Not found'); }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return await handleStatic(req, res, url);
  } catch (e) {
    console.error('[error]', e);
    if (!res.headersSent) sendJson(res, 500, { error: String(e.message) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  重生之搞机之王 · 官网已启动`);
  console.log(`  ➜  http://${HOST}:${PORT}/`);
  console.log(`  数据源 ${REPO} · Token：${TOKEN ? '已加载（仅服务端可见）' : '未配置，GitHub API 匿名限流 60 次/小时'}`);
  console.log(`  缓存目录 ${CACHE_DIR}\n`);
});
