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
  ];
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

  const ov = document.createElement('div');
  ov.id = 'searchOverlay';
  ov.hidden = true;
  ov.innerHTML = `
    <div class="search-panel" role="dialog" aria-modal="true" aria-label="全局搜索">
      <div class="search-head">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4a6 6 0 104.47 10.02l4.25 4.26 1.42-1.42-4.26-4.25A6 6 0 0010 4zm0 2a4 4 0 110 8 4 4 0 010-8z"/></svg>
        <input id="searchInput" placeholder="搜索模组 / 版本 / 常见问题 / 页面…" autocomplete="off" spellcheck="false">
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
    shown = s
      ? items.filter((it) => `${it.t} ${it.d || ''} ${it.k || ''}`.toLowerCase().includes(s)).slice(0, 30)
      : items.filter((it) => it.g === '页面').slice(0, 8);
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
    items = await buildIndex();
    render();
    input.focus();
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
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { const it = shown[sel]; if (it) location.href = it.url; }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ov.hidden ? openSearch() : closeSearch(); }
    else if (e.key === 'Escape' && !ov.hidden) closeSearch();
  });

  /* ---------- 导出 ---------- */
  window.UI = { toast, copy, setStatus, statusFromSource, openSearch, $, $$ };
})();
