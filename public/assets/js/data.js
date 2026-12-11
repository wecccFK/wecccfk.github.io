/* ============================================================
 * 数据层：统一读取整合包仓库数据（本地代理优先，直连 GitHub 兜底）
 * 所有业务规则（分类、稳定/测试版判定、名称清洗）集中在这里。
 * ============================================================ */
(function () {
  'use strict';

  const REPO = 'benshaokkkkk/MC-CODE';
  const RAW = `https://raw.githubusercontent.com/${REPO}/refs/heads`;
  const API = `https://api.github.com/repos/${REPO}`;
  const TEST_RE = /(-by|-beta|-alpha|-test|-yp|-rc\d*|-dev)$/i;
  const LS_KEY = 'rcsk:cache:v3';
  const PROXY_KEY = 'rcsk:proxy-down';

  /* ---------- 持久缓存（localStorage，跨标签页/跨次访问，静态部署时限流保护的关键） ---------- */
  const store = (() => {
    let obj = {};
    try { obj = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { obj = {}; }
    const save = () => {
      try { localStorage.setItem(LS_KEY, JSON.stringify(obj)); } catch (e) {
        /* 配额满：丢掉最旧的一半再试一次 */
        try {
          const keys = Object.keys(obj).sort((a, b) => obj[a].t - obj[b].t);
          keys.slice(0, Math.ceil(keys.length / 2)).forEach((k) => delete obj[k]);
          localStorage.setItem(LS_KEY, JSON.stringify(obj));
        } catch (e2) { /* 仍然失败就只保留内存缓存 */ }
      }
    };
    return {
      get(k, ttl) {
        const it = obj[k];
        if (!it) return null;
        if (ttl && Date.now() - it.t > ttl) return null;
        return it.v;
      },
      set(k, v) { obj[k] = { t: Date.now(), v }; save(); },
    };
  })();

  /* ---------- 取数：本地代理 → 直连 ---------- */
  async function jget(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  /* 代理不可用时记 5 分钟，避免每次都白打一次 404（纯静态部署下省一半请求） */
  const proxyDown = () => {
    try { return Date.now() < (+sessionStorage.getItem(PROXY_KEY) || 0); } catch (e) { return false; }
  };
  const markProxyDown = () => {
    try { sessionStorage.setItem(PROXY_KEY, String(Date.now() + 5 * 60e3)); } catch (e) { /* 忽略 */ }
  };
  /* 每个会话只探测一次 /api/health：有代理走代理，没有就直接直连（纯静态部署只多 1 次 404） */
  /* 已知的纯静态托管域名直接跳过探测，连那 1 次 404 都不发 */
  const STATIC_HOST = /(^|\.)(github\.io|web-tools\.top|pages\.dev|netlify\.app|vercel\.app)$/i;
  let probeP = null;
  const canProxy = () => {
    if (STATIC_HOST.test(location.hostname) || proxyDown()) return Promise.resolve(false);
    if (!probeP) {
      probeP = jget('/api/health')
        .then(() => true)
        .catch(() => { markProxyDown(); return false; });
    }
    return probeP;
  };

  const inflight = new Map();   /* 同一 key 的并发请求合并成一次 */

  /**
   * @param {string} key      缓存键
   * @param {string} local    本地代理路径（可带 query）
   * @param {string} remote   直连地址（兜底）
   * @param {object} [opt]    { ttl, refresh }
   */
  async function get(key, local, remote, opt = {}) {
    const ttl = opt.ttl || 0;
    if (!opt.refresh) {
      const hit = store.get(key, ttl);
      if (hit) return hit;
      if (inflight.has(key)) return inflight.get(key);
    }

    const run = (async () => {
      let data, source = 'live', got = false;
      if (await canProxy()) {
        try {
          data = await jget(local + (opt.refresh ? (local.includes('?') ? '&' : '?') + 'refresh=1' : ''));
          source = 'proxy'; got = true;
        } catch (e) { markProxyDown(); probeP = null; }
      }
      if (!got) {
        try {
          data = await jget(remote);
          source = 'direct'; got = true;
        } catch (e2) {
          const stale = store.get(key);
          if (stale) { data = stale; source = 'stale'; }
          else throw e2;
        }
      }
      store.set(key, data);
      get.lastSource = source;
      return data;
    })();

    if (!opt.refresh) {
      inflight.set(key, run);
      run.finally(() => inflight.delete(key)).catch(() => {});
    }
    return run;
  }

  const api = {
    repo: () => get('repo', '/api/repo', API, { ttl: 10 * 60e3 }),
    releases: (refresh) => get('releases', '/api/releases', `${API}/releases?per_page=50`, { ttl: 2 * 60e3, refresh }),
    branches: () => get('branches', '/api/branches', `${API}/branches?per_page=100`, { ttl: 10 * 60e3 }),
    contributors: () => get('contrib', '/api/contributors', `${API}/contributors?per_page=100`, { ttl: 30 * 60e3 }),
    pack: (branch = 'main', refresh) => get(`pack:${branch}`, `/api/pack?branch=${encodeURIComponent(branch)}`,
      `${RAW}/${encodeURIComponent(branch)}/source/pack.json`, { ttl: 5 * 60e3, refresh }),
    manifest: (branch = 'main', refresh) => get(`man:${branch}`, `/api/manifest?branch=${encodeURIComponent(branch)}`,
      `${RAW}/${encodeURIComponent(branch)}/source/mods.manifest.json`, { ttl: 5 * 60e3, refresh }),
    modrinth: (id) => get(`mr:${id}`, `/api/modrinth/${id}`, `https://api.modrinth.com/v2/project/${id}`, { ttl: 24 * 3600e3 }),
    lastSource: null,
  };

  /* ---------- 分类规则 ---------- */
  const CATS = [
    { key: 'core', label: '机械动力本体', hint: 'Create 本体' },
    { key: 'addon', label: '机械动力附属', hint: 'Create 生态扩展' },
    { key: 'perf', label: '性能优化', hint: '帧率 / 内存 / 加载速度' },
    { key: 'ui', label: '界面与工具', hint: 'JEI、地图、提示、按键' },
    { key: 'render', label: '光影与渲染', hint: 'Iris、渲染兼容' },
    { key: 'world', label: '地形与世界', hint: '地形生成与世界构建' },
    { key: 'lib', label: '前置与库', hint: '运行库、脚本引擎' },
    { key: 'ftb', label: 'FTB 系列', hint: 'FTB 团队模组' },
  ];
  const RULES = [
    ['core', /(^|[\/_-])create-1\.21|^create-\d|机械动力$/],
    ['perf', /sodium|lithium|ferrite|modernfix|immediatelyfast|clumps|entityculling|钠|锂|铁氧体|现代修复|即时加速|经验球合并|实体渲染/],
    ['render', /iris|colorwheel|色轮|光影/],
    ['world', /tectonic|lithostitched|地形/],
    ['ftb', /ftb|连锁破坏/],
    ['addon', /create|kubejs-create|copycats|trading_floor|fluidlogistics|createsifter|createultimine|mechanicals|机械动力/],
    ['ui', /jei|xaero|appleskin|jade|imblocker|tooltips|keybind|mouse|gesture|polymorph|物品管理器|世界地图|小地图|苹果皮|玉|输入法|键位|鼠标手势|配方多态/],
    ['lib', /architectury|cloth|curios|kotlin|rhino|searchables|mezz|kubejs|犀牛|前置|库/],
  ];
  function classify(mod) {
    const s = `${mod.file || ''} ${mod.name || ''}`.toLowerCase();
    for (const [key, re] of RULES) if (re.test(s)) return key;
    return 'lib';
  }
  const catLabel = (k) => (CATS.find((c) => c.key === k) || { label: '其他' }).label;

  /* ---------- 模组清洗 ---------- */
  const titleCase = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
  const NAME_FIX = {
    'ftb library': 'FTB Library', 'ftb ultimine': 'FTB Ultimine', kotlinforforge: 'KotlinForForge',
    kubejs: 'KubeJS', 'kubejs create': 'KubeJS Create', fxntstorage: 'FXNT Storage',
    createultimine: 'Create Ultimine', 'mezz config': 'Mezz Config', 'cloth config': 'Cloth Config',
    'create ultimate factory': 'Create Ultimate Factory', architectury: 'Architectury',
    'better advanced tooltips': 'Better Advanced Tooltips', 'jei物品管理器': 'JEI 物品管理器',
    'xaero的世界地图': "Xaero's World Map", 'xaero的小地图': "Xaero's Minimap",
  };
  /** 去掉名字尾部的版本号 / 加载器片段，如「现代修复 ModernFix 5.28.0+mc1.21.1」 */
  function stripVersionTail(name) {
    const isJunk = (t) => /^(neoforge|forge|fabric|quilt)$/i.test(t) || (/\d/.test(t) && /\d+\.\d+/.test(t));
    const parts = name.split(/\s+/);
    while (parts.length > 1 && isJunk(parts[parts.length - 1].replace(/[（）()]/g, ''))) parts.pop();
    return parts.join(' ').trim();
  }
  function prettyName(mod) {
    const n = (mod.name || '').trim();
    if (n && !/\.jar$/i.test(n)) {
      const cleaned = stripVersionTail(n.replace(/\s*🔍\s*$/, '').trim());
      return NAME_FIX[cleaned.toLowerCase()] || cleaned;
    }
    const f = (mod.originalName || mod.file || '').replace(/^mods\//, '').replace(/\.jar$/i, '');
    const base = f
      .replace(/[-_]+(neoforge|forge|fabric|quilt)([-_].*)?$/i, '')
      .replace(/[-_]+(mc)?1\.21(\.1)?([-_].*)?$/i, '')
      .replace(/[-_]?\d[\d.]*([-_+].*)?$/, '')
      .replace(/[-_]+/g, ' ')
      .trim() || f;
    const out = /[\u4e00-\u9fa5]/.test(base) ? base : titleCase(base);
    return NAME_FIX[out.toLowerCase()] || out;
  }
  /** 去掉加载器名、MC 版本号与纯字母片段，只留模组自身版本号 */
  function cleanVersion(mod) {
    let v = (mod.version || '').trim();
    if (!v) {
      const m = (mod.originalName || mod.file || '').match(/(\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?)/);
      v = m ? m[1] : '';
    }
    const DROP = /^(neoforge|forge|fabric|quilt|standalone|mc|all)$/i;
    const MCVER = /^(mc[._]?)?1\.(1[6-9]|2[0-1])(\.\d+)?$/i;   // 1.16 ~ 1.21.x
    const NFVER = /^(neoforge[-_]?)?2[01]\.\d+(\.\d+)?$/i;      // NeoForge 20.x / 21.x
    const keep = v.split(/[-+_]/).filter((t) => t && !DROP.test(t) && !MCVER.test(t) && !NFVER.test(t) && /\d/.test(t));
    return keep.join('-');
  }
  function projectUrl(mod) {
    if (mod.source === 'modrinth' && mod.project) return `https://modrinth.com/mod/${mod.project}`;
    if (mod.source === 'curseforge') {
      const slug = (mod.originalName || mod.file || '').replace(/^mods\//, '').replace(/[-_]?neoforge.*$/i, '').replace(/[-_]?\d.*$/, '');
      return `https://www.curseforge.com/minecraft/search?page=1&pageSize=20&search=${encodeURIComponent(slug || mod.name)}&class=mc-mods`;
    }
    if (mod.source === 'github' && mod.url) {
      const m = String(mod.url).match(/^https:\/\/github\.com\/[^/]+\/[^/]+/);
      return m ? m[0] : '';
    }
    if (mod.source === 'bundled') return 'https://github.com/benshaokkkkk/MC-CODE/tree/main/compat-mod';
    return '';
  }

  function normalizeMods(manifest, branch) {
    // 只统计模组：材质包 / 光影（file 以 resourcepacks/ 或 shaderpacks/ 开头）不算进模组图鉴
    const list = ((manifest && manifest.mods) || []).filter((m) => !/^(resourcepacks|shaderpacks)\//.test(m.file || ''));
    return list.map((m, i) => {
      const cat = classify(m);
      const file = (m.file || '').replace(/^mods\//, '');
      return {
        id: `${branch || 'main'}:${i}`,
        name: prettyName(m),
        rawName: m.name || file,
        file,
        jar: (m.originalName || file).replace(/^mods\//, ''),
        version: cleanVersion(m),
        size: m.size || 0,
        sha1: m.sha1 || '',
        source: m.source || 'modrinth',
        sourceLabel: ({ curseforge: 'CurseForge', github: 'GitHub', bundled: '整合包自带' })[m.source] || 'Modrinth',
        project: m.project || '',
        projectUrl: projectUrl(m),
        downloadUrl: m.url || '',
        cat,
        catLabel: catLabel(cat),
      };
    });
  }

  /* ---------- Release 清洗 ---------- */
  // 整合包 SHA1：取第一条不属于服务器版的 SHA1 行
  function shaOf(body) {
    for (const line of String(body || '').split(/\r?\n/)) {
      if (/服务器|server/i.test(line)) continue;
      const m = line.match(/SHA1[：:]\s*`?([0-9a-f]{40})`?/i);
      if (m) return m[1];
    }
    return '';
  }
  // 服务器版 SHA1：含「服务器 / server」字样的 SHA1 行
  function serverShaOf(body) {
    for (const line of String(body || '').split(/\r?\n/)) {
      if (!/服务器|server/i.test(line)) continue;
      const m = line.match(/SHA1[：:]\s*`?([0-9a-f]{40})`?/i);
      if (m) return m[1];
    }
    return '';
  }
  function normalizeReleases(list) {
    return (list || [])
      .filter((r) => !r.draft)
      .map((r) => {
        const assets = r.assets || [];
        const mrpack = assets.find((a) => /\.mrpack$/i.test(a.name));
        const server = assets.find((a) => /-server\.zip$/i.test(a.name));
        const zip = assets.find((a) => /\.zip$/i.test(a.name) && a !== server) || null;
        const main = mrpack || zip || null;
        const isTest = TEST_RE.test(r.tag_name || '') || !!r.prerelease;
        return {
          tag: r.tag_name,
          name: r.name || r.tag_name,
          date: r.published_at || r.created_at || '',
          isTest,
          channel: isTest ? 'test' : 'stable',
          channelLabel: isTest ? '测试版' : '正式版',
          body: r.body || '',
          sha1: shaOf(r.body),
          pageUrl: r.html_url || '',
          mrpack: mrpack ? { name: mrpack.name, size: mrpack.size, url: mrpack.browser_download_url } : null,
          zip: zip ? { name: zip.name, size: zip.size, url: zip.browser_download_url } : null,
          asset: main ? { name: main.name, size: main.size, url: main.browser_download_url } : null,
          server: server ? { name: server.name, size: server.size, url: server.browser_download_url } : null,
          serverSha1: server ? serverShaOf(r.body) : '',
          hasPack: !!mrpack,
          downloads: assets.reduce((s, a) => s + (a.download_count || 0), 0),
        };
      })
      .sort((a, b) => Date.parse(b.date || 0) - Date.parse(a.date || 0));
  }

  /* ---------- 格式化 ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = {
    date(t) {
      if (!t) return '—';
      const d = new Date(t);
      if (isNaN(d)) return '—';
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    },
    dateTime(t) {
      if (!t) return '—';
      const d = new Date(t);
      if (isNaN(d)) return '—';
      return `${fmt.date(t)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    },
    size(bytes) {
      if (!bytes) return '—';
      const u = ['B', 'KB', 'MB', 'GB'];
      let i = 0, v = bytes;
      while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
      return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
    },
    ago(t) {
      const s = (Date.now() - Date.parse(t)) / 1000;
      if (isNaN(s)) return '';
      if (s < 90) return '刚刚';
      if (s < 3600) return `${Math.round(s / 60)} 分钟前`;
      if (s < 86400) return `${Math.round(s / 3600)} 小时前`;
      if (s < 86400 * 30) return `${Math.round(s / 86400)} 天前`;
      return fmt.date(t);
    },
    num(n) { return (n || 0).toLocaleString('zh-CN'); },
  };

  /* ---------- 极简 Markdown（先转义再渲染） ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\.{1,2}\/[^)\s]*)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)"']+)/g, (m, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  }
  function markdown(src) {
    const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let list = null;
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) { closeList(); continue; }
      let m;
      if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
        closeList();
        const lv = Math.min(m[1].length + 2, 5);
        out.push(`<h${lv}>${inline(m[2])}</h${lv}>`);
      } else if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) {
        if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
        out.push(`<li>${inline(m[1])}</li>`);
      } else if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) {
        if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
        out.push(`<li>${inline(m[2])}</li>`);
      } else if (/^---+$/.test(line.trim())) {
        closeList(); out.push('<hr>');
      } else if ((m = line.match(/^>\s?(.*)$/))) {
        closeList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`);
      } else {
        closeList(); out.push(`<p>${inline(line)}</p>`);
      }
    }
    closeList();
    return out.join('');
  }

  window.RCSK = {
    REPO, API, TEST_RE, CATS, api, classify, catLabel, normalizeMods, normalizeReleases,
    shaOf, fmt, esc, inline, markdown, store,
    get source() { return api.lastSource; },
  };
})();
