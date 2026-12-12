/* ============================================================
 * 核心交互：主题 / 导航 / 抽屉菜单 / 全局搜索 / 提示 / 复制 / 滚动动效
 * ============================================================ */
(function () {
  'use strict';
  const R = window.RCSK;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const root = document.documentElement;

  /* ---------- 主题 ---------- */
  const THEME_KEY = 'rcsk-theme';
  const metaTheme = $('meta[name="theme-color"]');
  function applyTheme(t, persist) {
    root.dataset.theme = t;
    if (persist) { try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* 隐私模式 */ } }
    const btn = $('#themeBtn');
    if (btn) {
      btn.setAttribute('aria-label', t === 'dark' ? '切换到浅色主题' : '切换到深色主题');
      btn.dataset.state = t;
    }
    if (metaTheme) metaTheme.setAttribute('content', t === 'dark' ? '#12100d' : '#f7f3ea');
  }
  applyTheme(root.dataset.theme || 'dark', false);
  $('#themeBtn')?.addEventListener('click', () => {
    applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });
  // 未手动选择过时跟随系统
  try {
    if (!localStorage.getItem(THEME_KEY)) {
      matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => applyTheme(e.matches ? 'light' : 'dark', false));
    }
  } catch (e) { /* ignore */ }

  /* ---------- 导航高亮 ---------- */
  const here = (location.pathname.split('/').pop() || 'index.html').replace(/\?.*$/, '');
  $$('header.site-nav a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href.includes('#')) return;
    const p = href.split('?')[0];
    if (p && p === here) { a.classList.add('on'); a.setAttribute('aria-current', 'page'); }
  });

  /* ---------- 移动端抽屉 ---------- */
  const drawer = $('#navDrawer');
  const menuBtn = $('#menuBtn');
  function setDrawer(open) {
    if (!drawer || !menuBtn) return;
    drawer.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-open', open);
    if (open) drawer.querySelector('a')?.focus();
  }
  menuBtn?.addEventListener('click', () => setDrawer(drawer.hidden));
  drawer?.addEventListener('click', (e) => { if (e.target === drawer || e.target.closest('a')) setDrawer(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer && !drawer.hidden) setDrawer(false); });

  /* ---------- 提示条 ---------- */
  let toastTimer = null;
  function toast(msg, kind) {
    let el = $('#toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      toast(label || '已复制到剪贴板', 'ok');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(label || '已复制到剪贴板', 'ok'); }
      catch (e2) { toast('复制失败，请手动选择', 'warn'); }
      ta.remove();
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    copy(b.dataset.copy, b.dataset.copyLabel);
  });

  /* ---------- 滚动浮现 ---------- */
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) {
    $$('.rv').forEach((el) => el.classList.add('in'));
  } else {
    const io = new IntersectionObserver((es) => {
      es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px' });
    $$('.rv').forEach((el) => io.observe(el));
  }

  /* ---------- 返回顶部 ---------- */
  const top = $('#backTop');
  if (top) {
    const onScroll = () => top.classList.toggle('show', window.scrollY > 520);
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    top.addEventListener('click', () => scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }));
  }

  /* ---------- 数据状态条 ---------- */
  const statusEl = $('[data-status]');
  function setStatus(text, kind) {
    if (!statusEl) return;
    statusEl.className = 'status-pill' + (kind ? ' ' + kind : '');
    statusEl.innerHTML = `<i class="dot"></i><span>${R.esc(text)}</span>`;
  }
  const srcLabel = { proxy: '实时数据', direct: '实时数据（直连 GitHub）', stale: '缓存数据（上游暂不可用）', live: '实时数据' };
  function statusFromSource(extra) {
    const s = R.source || 'live';
    setStatus((srcLabel[s] || '实时数据') + (extra ? ' · ' + extra : ''), s === 'stale' ? 'warn' : 'ok');
  }

  /* ---------- 全局搜索 ---------- */
  const PAGES = [
    { g: '页面', t: '首页', d: '特性 · 画廊 · 安装 · FAQ', url: 'index.html', k: 'home 首页 主页 特性 画廊' },
    { g: '页面', t: '模组图鉴', d: '全部模组 · 分类筛选 · 分支对比', url: 'mods.html', k: 'mods 模组 图鉴 列表 分类' },
    { g: '页面', t: '更新日志', d: '版本历史 · 完整 Release 说明', url: 'changelog.html', k: 'changelog 更新 日志 版本 release' },
    { g: '页面', t: '下载整合包', d: 'mrpack 下载 · 校验 · 安装教程', url: 'download.html', k: 'download 下载 安装 mrpack pcl2 hmcl 校验' },
    { g: '页面', t: '联机服务器', d: '在线状态 · 一键启动 · CPU / 内存 / 网络', url: 'server.html', k: 'server 服务器 联机 开服 启动 状态 麦块 简幻欢 多人' },
    { g: '页面', t: '在线地图', d: '世界地形 · 玩家实时位置', url: 'map.html', k: 'map 地图 在线地图 世界 玩家 位置 坐标' },
    { g: '页面', t: '一键启动服务器', d: '服务器关着时谁都能叫醒它', url: 'server.html#startBtn', k: 'start 启动 开服 叫醒 唤醒 一键' },
    { g: '页面', t: '服务器实时负载', d: 'CPU · 内存 · 网络 · 硬盘', url: 'server.html#cpuVal', k: 'cpu 内存 网络 硬盘 负载 性能 卡 tps' },
    { g: '页面', t: '服务器历史曲线', d: '最近 1 小时 ~ 3 天', url: 'server.html#rangeSeg', k: 'history 历史 曲线 图表 在线人数' },
    { g: '页面', t: '怎么进服', d: '装整合包 → 添加服务器 → 进服', url: 'server.html#joinSteps', k: 'join 进服 加入 地址 ip 怎么玩 联机教程' },
    { g: '页面', t: '其他服务器', d: '简幻欢服务器的在线状态', url: 'server.html#otherServers', k: '简幻欢 simpfun 二服 其他' },
  ];
  const MCAPI = 'https://mcapi.web-tools.top';
  let INDEX = null;
  async function buildIndex() {
    if (INDEX) return INDEX;
    const [mods, rels] = await Promise.all([
      R.api.manifest('main').then((m) => R.normalizeMods(m, 'main')).catch(() => []),
      R.api.releases().then((r) => R.normalizeReleases(r)).catch(() => []),
    ]);
    INDEX = [
      ...PAGES,
      ...(R.FAQ || []).map((f) => ({ g: '常见问题', t: f.q, d: f.a.slice(0, 40), url: 'index.html#faq', k: f.k || '' })),
      ...rels.map((r) => ({ g: '版本', t: r.tag, d: `${r.channelLabel} · ${R.fmt.date(r.date)}`, url: `changelog.html#${encodeURIComponent(r.tag)}`, k: r.name })),
      ...mods.map((m) => ({ g: '模组', t: m.name, d: `${m.catLabel} · ${m.version || m.jar}`, url: `mods.html?q=${encodeURIComponent(m.name)}`, k: `${m.jar} ${m.catLabel} ${m.sourceLabel}` })),
    ];
    return INDEX;
  }
  /* 实时部分（服务器 / 在线玩家）：每次打开搜索都重新取，最多等 3 秒，取不到就跳过 */
  const getJSON = (u) => Promise.race([
    fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    new Promise((res) => setTimeout(() => res(null), 3000)),
  ]).catch(() => null);
  async function liveIndex() {
    const [st, xs, lv] = await Promise.all([getJSON(MCAPI + '/api/status'), getJSON(MCAPI + '/api/servers'), getJSON(MCAPI + '/api/map/live?d=0')]);
    const out = [];
    const stName = { running: '在线', offline: '已关闭', starting: '启动中', stopping: '正在关闭' };
    const mkAddr = (st && st.address) || 'k1.minekuai.com:20266';
    const mkOn = st && st.state === 'running';
    out.push({ g: '服务器', t: '麦块服务器', d: `${mkAddr} · ${st ? (stName[st.state] || '状态未知') : '状态未知'}${mkOn && st.players ? ` · ${st.players.online || 0} 人在线` : ''}`, url: 'server.html', k: `${mkAddr} 麦块 minekuai 主服 服务器 地址 ip` });
    (Array.isArray(xs) ? xs : []).forEach((x) => out.push({ g: '服务器', t: x.name, d: `${x.address} · ${x.reachable ? `在线 · ${x.online || 0} 人` : '离线'}`, url: 'server.html#otherServers', k: `${x.address} ${x.panel || ''} 服务器 地址 ip` }));
    const seen = new Set();
    const pls = (lv && lv.data && Array.isArray(lv.data.players)) ? lv.data.players : [];
    pls.forEach((p) => {
      const n = (p.name || '').trim(); if (!n || seen.has(n)) return; seen.add(n);
      out.push({ g: '在线玩家', t: n, d: `在地图上看他在哪 · X ${Math.round(p.x)} Z ${Math.round(p.z)}`, url: `map.html#${Math.round(p.x)},${Math.round(p.z)},10,${encodeURIComponent(n)}`, k: 'player 玩家 在线' });
    });
    ((st && st.players && st.players.list) || []).forEach((n) => {
      if (seen.has(n)) return; seen.add(n);
      out.push({ g: '在线玩家', t: n, d: '在麦块服务器里（地图上暂时没有位置）', url: 'server.html', k: 'player 玩家 在线' });
    });
    return out;
  }
  /* 输入两个数字（如「100 -250」「x100 z-250」）= 在地图上前往这个坐标 */
  function coordItem(q) {
    const m = q.replace(/[xXzZ:：=，,]/g, ' ').trim().match(/^(-?\d{1,7})\s+(-?\d{1,7})$/);
    if (!m) return null;
    const x = +m[1], z = +m[2];
    return { g: '坐标', t: `前往 X ${x}，Z ${z}`, d: '在在线地图上打开这个位置', url: `map.html#${x},${z},10` };
  }

  const ov = document.createElement('div');
  ov.id = 'searchOverlay';
  ov.hidden = true;
  ov.innerHTML = `
    <div class="search-panel" role="dialog" aria-modal="true" aria-label="全局搜索">
      <div class="search-head">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4a6 6 0 104.47 10.02l4.25 4.26 1.42-1.42-4.26-4.25A6 6 0 0010 4zm0 2a4 4 0 110 8 4 4 0 010-8z"/></svg>
        <input id="searchInput" placeholder="搜索模组 / 版本 / 玩家 / 服务器 / 坐标…" autocomplete="off" spellcheck="false">
        <button class="ghost-btn sm" id="searchClose" aria-label="关闭搜索">Esc</button>
      </div>
      <div id="searchResults" class="search-results"></div>
      <div class="search-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>Enter</kbd> 打开</span><span><kbd>Esc</kbd> 关闭</span></div>
    </div>`;
  document.body.appendChild(ov);
  const input = ov.querySelector('#searchInput');
  const box = ov.querySelector('#searchResults');
  let items = [], shown = [], sel = 0;

  function hl(text, q) {
    const t = R.esc(text);
    if (!q) return t;
    const i = t.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return t;
    return `${t.slice(0, i)}<mark>${t.slice(i, i + q.length)}</mark>${t.slice(i + q.length)}`;
  }
  function render() {
    const q = input.value.trim();
    const s = q.toLowerCase();
    const words = s.split(/\s+/).filter(Boolean);
    const score = (it) => {
      const t = it.t.toLowerCase(), all = `${t} ${it.d || ''} ${it.k || ''}`.toLowerCase();
      if (!words.every((w) => all.includes(w))) return -1;
      return t === s ? 0 : t.startsWith(s) ? 1 : t.includes(s) ? 2 : 3;
    };
    const ORDER = ['坐标', '在线玩家', '服务器', '页面', '常见问题', '版本', '模组'];
    if (s) {
      shown = items.map((it) => [it, score(it)]).filter((a) => a[1] >= 0)
        .sort((a, b) => (ORDER.indexOf(a[0].g) - ORDER.indexOf(b[0].g)) || (a[1] - b[1]))
        .map((a) => a[0]).slice(0, 30);
      const c = coordItem(q); if (c) shown.unshift(c);
    } else {
      shown = items.filter((it) => it.g === '在线玩家' || it.g === '服务器').slice(0, 6)
        .concat(items.filter((it) => it.g === '页面').slice(0, 6));
    }
    if (!shown.length) {
      box.innerHTML = `<p class="search-empty">没有匹配「${R.esc(q)}」的结果</p>`;
      return;
    }
    let html = '', last = null;
    shown.forEach((it, i) => {
      if (it.g !== last) { html += `<div class="search-group">${it.g}</div>`; last = it.g; }
      html += `<a class="search-item${i === sel ? ' sel' : ''}" href="${it.url}" data-i="${i}">
        <span class="t">${hl(it.t, q)}</span><span class="d">${hl(it.d || '', q)}</span></a>`;
    });
    box.innerHTML = html;
  }
  async function openSearch() {
    ov.hidden = false;
    document.body.classList.add('nav-open');
    input.value = ''; sel = 0; shown = [];
    box.innerHTML = '<p class="search-empty">正在建立索引…</p>';
    input.focus();
    items = await buildIndex();
    render();
    liveIndex().then((lv) => {
      if (ov.hidden) return;
      items = [...lv, ...items.filter((it) => it.g !== '服务器' && it.g !== '在线玩家')];
      render();
    }).catch(() => {});
  }
  function closeSearch() {
    ov.hidden = true;
    document.body.classList.remove('nav-open');
  }
  function move(d) {
    if (!shown.length) return;
    sel = (sel + d + shown.length) % shown.length;
    render();
    box.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }
  $('#searchBtn')?.addEventListener('click', openSearch);
  $$('[data-open-search]').forEach((b) => b.addEventListener('click', openSearch));
  ov.querySelector('#searchClose').addEventListener('click', closeSearch);
  ov.addEventListener('click', (e) => { if (e.target === ov) closeSearch(); });
  input.addEventListener('input', () => { sel = 0; render(); });
  box.addEventListener('click', (e) => { if (e.target.closest('.search-item')) closeSearch(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { const it = shown[sel]; if (it) { closeSearch(); location.href = it.url; } }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ov.hidden ? openSearch() : closeSearch(); }
    else if (e.key === 'Escape' && !ov.hidden) closeSearch();
  });

  /* ---------- 导出 ---------- */
  window.UI = { toast, copy, setStatus, statusFromSource, openSearch, $, $$ };
})();
