/* ============================================================
 * 模组图鉴：搜索 / 分类 / 排序 / 视图 / 分支对比 / 详情抽屉
 * ============================================================ */
(function () {
  'use strict';
  const R = window.RCSK, UI = window.UI;
  const $ = UI.$, $$ = UI.$$;

  const state = {
    branch: 'main',
    cmp: null,          // 对比分支，null = 关闭
    cat: 'all',
    q: '',
    sort: 'default',
    view: 'grid',
    mods: [],
    other: [],
    branches: [],
  };

  const grid = $('#modGrid');
  const countEl = $('#modCount');
  const catBox = $('#catBar');
  const sumBox = $('#cmpSummary');
  const searchEl = $('#modSearch');

  /* ---------- URL 同步 ---------- */
  function readUrl() {
    const q = new URLSearchParams(location.search);
    if (q.get('branch')) state.branch = q.get('branch');
    if (q.get('cat')) state.cat = q.get('cat');
    if (q.get('q')) state.q = q.get('q');
    if (q.get('view')) state.view = q.get('view');
    if (q.get('cmp')) state.cmp = q.get('cmp');
  }
  function writeUrl() {
    const q = new URLSearchParams();
    if (state.branch !== 'main') q.set('branch', state.branch);
    if (state.cat !== 'all') q.set('cat', state.cat);
    if (state.q) q.set('q', state.q);
    if (state.view !== 'grid') q.set('view', state.view);
    if (state.cmp) q.set('cmp', state.cmp);
    const s = q.toString();
    history.replaceState(null, '', s ? `?${s}` : location.pathname);
  }

  /* ---------- 卡片 ---------- */
  function card(m) {
    return `
      <article class="mod-card" tabindex="0" role="button" data-id="${R.esc(m.id)}" aria-label="查看 ${R.esc(m.name)} 详情">
        <h3 class="mod-name">${R.esc(m.name)}</h3>
        <p class="mod-jar">${R.esc(m.jar)}</p>
        <div class="mod-foot">
          <span class="chip cat-${m.cat}">${R.esc(m.catLabel)}</span>
          <span class="chip ghost">${R.esc(m.sourceLabel)}</span>
          <span class="mod-right">${m.version ? `<span class="mod-ver">${R.esc(m.version)}</span>` : ''}<span class="mod-size">${R.fmt.size(m.size)}</span></span>
        </div>
      </article>`;
  }

  function filtered(list) {
    const q = state.q.trim().toLowerCase();
    let out = list.filter((m) => (state.cat === 'all' || m.cat === state.cat)
      && (!q || m.name.toLowerCase().includes(q) || m.jar.toLowerCase().includes(q) || m.catLabel.includes(q)));
    if (state.sort === 'name') out = out.slice().sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    if (state.sort === 'size') out = out.slice().sort((a, b) => b.size - a.size);
    return out;
  }

  /* ---------- 分类条 ---------- */
  function renderCats() {
    const counts = {};
    state.mods.forEach((m) => { counts[m.cat] = (counts[m.cat] || 0) + 1; });
    const items = [{ key: 'all', label: '全部', n: state.mods.length }]
      .concat(R.CATS.filter((c) => counts[c.key]).map((c) => ({ key: c.key, label: c.label, n: counts[c.key] })));
    catBox.innerHTML = items.map((c) => `
      <button class="chip-btn${state.cat === c.key ? ' on' : ''}" data-cat="${c.key}" aria-pressed="${state.cat === c.key}">
        ${R.esc(c.label)}<b>${c.n}</b>
      </button>`).join('');
  }

  /* ---------- 渲染 ---------- */
  function render() {
    const list = filtered(state.mods);
    if (countEl) countEl.textContent = state.cmp
      ? `对比模式 · ${state.branch} ↔ ${state.cmp}`
      : `显示 ${list.length} / ${state.mods.length} 个模组`;

    if (!state.cmp) {
      sumBox.hidden = true;
      grid.className = `mod-grid ${state.view}`;
      grid.innerHTML = list.length
        ? list.map(card).join('')
        : `<div class="empty"><p>没有匹配的模组</p><button class="btn ghost sm" id="resetFilter">重置筛选</button></div>`;
      $('#resetFilter')?.addEventListener('click', () => {
        state.q = ''; state.cat = 'all';
        if (searchEl) searchEl.value = '';
        renderCats(); render(); writeUrl();
      });
      return;
    }

    /* 对比模式 */
    const key = (m) => m.jar;
    const a = new Map(state.mods.map((m) => [key(m), m]));
    const b = new Map(state.other.map((m) => [key(m), m]));
    const onlyA = state.mods.filter((m) => !b.has(key(m)));
    const onlyB = state.other.filter((m) => !a.has(key(m)));
    const common = state.mods.filter((m) => b.has(key(m)));

    sumBox.hidden = false;
    sumBox.innerHTML = `
      <span class="chip ghost">基准 ${R.esc(state.branch)}：${state.mods.length}</span>
      <span class="chip ghost">对比 ${R.esc(state.cmp)}：${state.other.length}</span>
      <span class="chip ok">共有 ${common.length}</span>
      <span class="chip warn">仅 ${R.esc(state.branch)}：${onlyA.length}</span>
      <span class="chip warn">仅 ${R.esc(state.cmp)}：${onlyB.length}</span>
      <span class="dim">按 jar 文件名匹配</span>`;

    const sec = (title, hint, list) => `
      <section class="cmp-sec">
        <h3 class="cmp-title">${title}<small>${hint}</small></h3>
        <div class="mod-grid ${state.view}">${filtered(list).map(card).join('') || '<p class="muted">无</p>'}</div>
      </section>`;
    grid.className = 'cmp-wrap';
    grid.innerHTML = `
      ${sec(`只在「${R.esc(state.branch)}」`, `${onlyA.length} 个`, onlyA)}
      ${sec(`只在「${R.esc(state.cmp)}」`, `${onlyB.length} 个`, onlyB)}
      <section class="cmp-sec">
        <details class="cmp-common">
          <summary><span>两个分支共有</span><small>${common.length} 个 · 点击展开</small></summary>
          <div class="mod-grid ${state.view}" style="margin-top:14px">${filtered(common).map(card).join('')}</div>
        </details>
      </section>`;
  }

  /* ---------- 数据 ---------- */
  async function load() {
    grid.className = 'mod-grid';
    grid.innerHTML = Array.from({ length: 8 }, () => '<div class="mod-card sk"></div>').join('');
    try {
      const man = await R.api.manifest(state.branch);
      state.mods = R.normalizeMods(man, state.branch);
    } catch (e) {
      grid.innerHTML = `<div class="empty"><p>分支「${R.esc(state.branch)}」没有 source/mods.manifest.json</p>
        <button class="btn ghost sm" id="backMain">回到 main 分支</button></div>`;
      $('#backMain')?.addEventListener('click', () => { state.branch = 'main'; syncControls(); load(); });
      if (countEl) countEl.textContent = '';
      return;
    }
    if (state.cmp) {
      try {
        const man2 = await R.api.manifest(state.cmp);
        state.other = R.normalizeMods(man2, state.cmp);
      } catch (e) { state.other = []; }
    }
    renderCats();
    render();
    writeUrl();
    UI.statusFromSource(`分支 ${state.branch} · ${state.mods.length} 个模组`);
    const total = state.mods.reduce((s, m) => s + m.size, 0);
    const st = $('#modStats');
    if (st) st.innerHTML = `<b>${state.mods.length}</b> 个模组 · 合计 <b>${R.fmt.size(total)}</b> · 来自 ${R.esc(state.mods[0]?.sourceLabel || 'Modrinth')} 等平台`;
  }

  /* ---------- 详情抽屉 ---------- */
  const drawer = $('#modDrawer');
  function openDetail(m) {
    if (!drawer) return;
    $('#mdName').textContent = m.name;
    $('#mdJar').textContent = m.jar;
    $('#mdVersion').textContent = m.version || '—';
    $('#mdSize').textContent = R.fmt.size(m.size);
    $('#mdCat').textContent = m.catLabel;
    $('#mdSource').textContent = m.sourceLabel;
    const sha = $('#mdSha');
    sha.textContent = m.sha1 || '—';
    sha.dataset.copy = m.sha1 || '';
    $('#mdCopy')?.setAttribute('data-copy', m.sha1 || '');
    const links = $('#mdLinks');
    links.innerHTML = [
      m.downloadUrl ? `<a class="btn primary sm" href="${R.esc(m.downloadUrl)}" target="_blank" rel="noopener">下载 jar</a>` : '',
      m.projectUrl ? `<a class="btn ghost sm" href="${R.esc(m.projectUrl)}" target="_blank" rel="noopener">${m.sourceLabel} 项目页 ↗</a>` : '',
    ].join('');
    const extra = $('#mdExtra');
    extra.innerHTML = m.source === 'modrinth' && m.project ? '<p class="muted">正在读取 Modrinth 项目信息…</p>' : '';
    drawer.hidden = false;
    document.body.classList.add('nav-open');
    $('#mdClose')?.focus();
    if (m.source === 'modrinth' && m.project) {
      R.api.modrinth(m.project).then((p) => {
        extra.innerHTML = `
          <div class="md-proj">
            ${p.icon_url ? `<img src="${R.esc(p.icon_url)}" alt="" width="56" height="56">` : ''}
            <div>
              <strong>${R.esc(p.title || m.name)}</strong>
              <p>${R.esc(p.description || '')}</p>
              <small class="dim">下载 ${R.fmt.num(p.downloads)} · 关注 ${R.fmt.num(p.followers)}${p.categories ? ' · ' + R.esc(p.categories.slice(0, 4).join(' / ')) : ''}</small>
            </div>
          </div>`;
      }).catch(() => { extra.innerHTML = ''; });
    }
  }
  function closeDetail() {
    if (!drawer) return;
    drawer.hidden = true;
    document.body.classList.remove('nav-open');
  }
  grid?.addEventListener('click', (e) => {
    const c = e.target.closest('.mod-card[data-id]');
    if (!c) return;
    const id = c.dataset.id;
    const m = state.mods.find((x) => x.id === id) || state.other.find((x) => x.id === id);
    if (m) openDetail(m);
  });
  grid?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const c = e.target.closest('.mod-card[data-id]');
    if (!c) return;
    e.preventDefault();
    c.click();
  });
  $('#mdClose')?.addEventListener('click', closeDetail);
  drawer?.addEventListener('click', (e) => { if (e.target === drawer) closeDetail(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer && !drawer.hidden) closeDetail(); });

  /* ---------- 控件 ---------- */
  function syncControls() {
    const b1 = $('#branchSel'), b2 = $('#branchSel2');
    if (b1) b1.value = state.branch;
    if (b2 && state.cmp) b2.value = state.cmp;
    if (searchEl) searchEl.value = state.q;
    const cmpBtn = $('#cmpBtn');
    if (cmpBtn) { cmpBtn.classList.toggle('on', !!state.cmp); cmpBtn.setAttribute('aria-pressed', String(!!state.cmp)); }
    if (b2) b2.hidden = !state.cmp;
    $$('[data-view]').forEach((b) => {
      b.classList.toggle('on', b.dataset.view === state.view);
      b.setAttribute('aria-pressed', String(b.dataset.view === state.view));
    });
    $$('[data-sort]').forEach((b) => b.classList.toggle('on', b.dataset.sort === state.sort));
  }

  let timer = null;
  searchEl?.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = searchEl.value; render(); writeUrl(); }, 140);
  });
  catBox?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    state.cat = b.dataset.cat;
    renderCats(); render(); writeUrl();
  });
  $('#branchSel')?.addEventListener('change', (e) => { state.branch = e.target.value; load(); });
  $('#branchSel2')?.addEventListener('change', (e) => { state.cmp = e.target.value; load(); });
  $('#cmpBtn')?.addEventListener('click', () => {
    state.cmp = state.cmp ? null : ($('#branchSel2')?.value || null);
    syncControls(); load();
  });
  $$('[data-view]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.view; syncControls(); render(); writeUrl(); }));
  $$('[data-sort]').forEach((b) => b.addEventListener('click', () => { state.sort = b.dataset.sort; syncControls(); render(); }));
  $('#refreshBtn')?.addEventListener('click', async () => {
    UI.toast('正在重新读取仓库数据…');
    try { await R.api.manifest(state.branch, true); await load(); UI.toast('已同步最新数据', 'ok'); }
    catch (e) { UI.toast('同步失败：' + e.message, 'warn'); }
  });

  /* ---------- 分支列表 ---------- */
  async function init() {
    readUrl();
    let names = ['main', 'by版本', 'YP'];
    try {
      const list = await R.api.branches();
      const fromApi = list.map((b) => b.name).filter((n) => n !== 'gh-pages');
      names = Array.from(new Set(['main', ...fromApi]));
    } catch (e) { /* 用默认分支列表 */ }
    state.branches = names;
    if (!names.includes(state.branch)) state.branch = 'main';
    const b1 = $('#branchSel'), b2 = $('#branchSel2');
    if (b1) b1.innerHTML = names.map((n) => `<option value="${R.esc(n)}">${R.esc(n)}${n === 'main' ? '（正式线）' : ''}</option>`).join('');
    const others = names.filter((n) => n !== 'main');
    if (b2) b2.innerHTML = (others.length ? others : ['by版本']).map((n) => `<option value="${R.esc(n)}">${R.esc(n)}</option>`).join('');
    if (state.cmp && !others.includes(state.cmp)) state.cmp = others[0] || null;
    if (!state.cmp && others.length) state.cmp = null;
    syncControls();
    await load();
    // 预填对比分支默认值
    if (b2 && others.length) b2.value = others.includes('by版本') ? 'by版本' : others[0];
  }

  init();
})();
