/* ============================================================
 * 首页：实时徽章 / 统计 / 版本卡片 / 贡献者 / 画廊 / FAQ
 * ============================================================ */
(function () {
  'use strict';
  const R = window.RCSK, UI = window.UI;
  const $ = UI.$, $$ = UI.$$;

  /* ---------- Hero 徽章 + 统计 ---------- */
  const setText = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };

  async function loadPack() {
    const [pack, man] = await Promise.all([
      R.api.pack('main').catch(() => null),
      R.api.manifest('main').catch(() => null),
    ]);
    const mods = R.normalizeMods(man, 'main');
    const dep = (pack && pack.dependencies) || {};

    setText('[data-badge="mc"]', dep.minecraft ? `Minecraft ${dep.minecraft}` : 'Minecraft 1.21.1');
    setText('[data-badge="nf"]', dep.neoforge ? `NeoForge ${dep.neoforge}` : 'NeoForge 21.1.x');

    const create = mods.find((m) => /^create-1\.21/i.test(m.jar) || m.name === '机械动力');
    setText('[data-badge="create"]', create && create.version ? `Create ${create.version.split('+')[0]}` : 'Create 6.x');
    setText('[data-badge="count"]', mods.length ? `${mods.length} 个模组` : '模组清单');

    const count = (k) => mods.filter((m) => m.cat === k).length;
    const totalSize = mods.reduce((s, m) => s + (m.size || 0), 0);
    const stats = [
      ['#stat-total', mods.length, '模组总数'],
      ['#stat-addon', count('addon'), '机械动力附属'],
      ['#stat-perf', count('perf'), '性能优化模组'],
      ['#stat-size', R.fmt.size(totalSize), '模组总体积'],
    ];
    stats.forEach(([sel, val, label]) => {
      const el = $(sel);
      if (!el) return;
      if (typeof val === 'number') {
        el.dataset.n = String(val);
        el.textContent = String(val);
      } else {
        el.classList.add('static');
        el.textContent = val;
      }
      const lb = el.parentElement.querySelector('span');
      if (lb) lb.textContent = label;
    });
    UI.statusFromSource(`${mods.length} 个模组`);
    return { pack, mods };
  }

  /* ---------- 数字滚动 ---------- */
  function countUp() {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const io = new IntersectionObserver((es) => {
      es.forEach((en) => {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        const el = en.target, n = +el.dataset.n;
        if (!n || reduce) { el.textContent = String(n); return; }
        const t0 = performance.now();
        (function tick(t) {
          const p = Math.min((t - t0) / 900, 1);
          el.textContent = String(Math.round(n * (1 - Math.pow(1 - p, 3))));
          if (p < 1) requestAnimationFrame(tick);
        })(t0);
      });
    }, { threshold: 0.5 });
    $$('.stat b[data-n]').forEach((el) => io.observe(el));
  }

  /* ---------- 版本卡片 ---------- */
  function versionCard(r, kind) {
    if (!r) return '';
    const asset = r.mrpack || r.asset;
    const dl = r.hasPack
      ? `<a class="btn primary" href="${R.esc(asset.url)}" download>下载 .mrpack</a>`
      : `<a class="btn ghost" href="${R.esc(r.pageUrl)}" target="_blank" rel="noopener">到 Release 页下载</a>`;
    const note = r.hasPack
      ? `${R.esc(asset.name)} · ${R.fmt.size(asset.size)}`
      : '该版本未附带 .mrpack（仅有压缩包），请到 Release 页查看';
    return `
      <article class="vcard ${kind}">
        <header>
          <span class="chip ${kind === 'test' ? 'warn' : 'ok'}">${kind === 'test' ? '测试版' : '正式版'}</span>
          <h3>${R.esc(r.tag)}</h3>
          <time datetime="${R.esc(r.date)}">${R.fmt.date(r.date)}</time>
        </header>
        <p class="vname">${R.esc(r.name)}</p>
        <p class="vmeta">${note}</p>
        <div class="vactions">${dl}
          <a class="btn ghost" href="changelog.html#${encodeURIComponent(r.tag)}">更新内容</a>
        </div>
      </article>`;
  }

  async function loadReleases() {
    const box = $('#versionCards');
    if (!box) return;
    const rels = R.normalizeReleases(await R.api.releases().catch(() => []));
    const stable = rels.find((r) => !r.isTest && r.hasPack) || rels.find((r) => !r.isTest);
    const test = rels.find((r) => r.isTest);
    box.innerHTML = versionCard(stable, 'stable') + (test ? versionCard(test, 'test') : '');
    if (!rels.length) box.innerHTML = '<p class="muted">暂时读不到版本数据，稍后刷新重试。</p>';

    const heroBtn = $('#heroDownload');
    if (heroBtn && stable && stable.hasPack) {
      heroBtn.href = stable.mrpack.url;
      heroBtn.setAttribute('download', '');
      const v = $('#heroVersion');
      if (v) v.textContent = stable.tag;
    }
    const heroVer = $('#heroVersion');
    if (heroVer && !stable) heroVer.textContent = '';
  }

  /* ---------- 贡献者 ---------- */
  const ROLE = {
    wecccFK: '网站建设与发布',
    benshaokkkkk: '作者 · 仓库所有者',
  };
  async function loadContrib() {
    const grid = $('#contribGrid');
    if (!grid) return;
    let list = [];
    try {
      list = await R.api.contributors();
    } catch (e) { list = []; }
    if (!Array.isArray(list) || !list.length) {
      grid.innerHTML = '<p class="muted">暂时读不到贡献者数据。</p>';
      return;
    }
    grid.innerHTML = list.slice(0, 12).map((c) => {
      const role = ROLE[c.login] || '仓库贡献者';
      const bili = c.login === 'benshaokkkkk'
        ? '<a class="link-bili" href="https://space.bilibili.com/3493107360336704" target="_blank" rel="noopener">B站主页 ↗</a>' : '';
      return `
        <a class="ccard" href="${R.esc(c.html_url)}" target="_blank" rel="noopener">
          <img loading="lazy" src="${R.esc(c.avatar_url)}" alt="" width="48" height="48">
          <span class="cmeta">
            <strong>${R.esc(c.login)}</strong>
            <small>${role}</small>
            <small class="dim">${R.fmt.num(c.contributions)} 次提交</small>
            ${bili}
          </span>
        </a>`;
    }).join('');
  }

  /* ---------- 画廊灯箱 ---------- */
  function gallery() {
    const lb = $('#lightbox');
    if (!lb) return;
    const img = $('#lightboxImg'), cap = $('#lightboxCap'), close = $('#lightboxClose');
    let idx = 0;
    const figs = $$('.gal-item');
    const open = (i) => {
      idx = (i + figs.length) % figs.length;
      const f = figs[idx];
      img.src = f.dataset.full || f.querySelector('img').src;
      img.alt = f.dataset.alt || '';
      cap.textContent = f.dataset.alt || '';
      lb.hidden = false;
      document.body.classList.add('nav-open');
      close.focus();
    };
    const shut = () => { lb.hidden = true; document.body.classList.remove('nav-open'); };
    figs.forEach((f, i) => {
      f.addEventListener('click', () => open(i));
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i); } });
    });
    lb.addEventListener('click', (e) => { if (e.target === lb || e.target === close) shut(); });
    document.addEventListener('keydown', (e) => {
      if (lb.hidden) return;
      if (e.key === 'Escape') shut();
      if (e.key === 'ArrowRight') open(idx + 1);
      if (e.key === 'ArrowLeft') open(idx - 1);
    });
  }

  /* ---------- FAQ ---------- */
  function faq() {
    const box = $('#faqList');
    if (!box) return;
    const q = new URLSearchParams(location.search).get('faq');
    box.innerHTML = R.FAQ.map((f, i) => `
      <details class="faq-item"${i === 0 || (q && f.q.includes(q)) ? ' open' : ''}>
        <summary><span>${R.esc(f.q)}</span><i aria-hidden="true"></i></summary>
        <div class="faq-a">${R.inline(f.a)}</div>
      </details>`).join('');
  }

  /* ---------- 启动 ---------- */
  faq();
  gallery();
  countUp();
  Promise.allSettled([loadPack(), loadReleases(), loadContrib()]);
})();
