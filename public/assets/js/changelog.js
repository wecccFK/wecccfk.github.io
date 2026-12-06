/* ============================================================
 * 更新日志：完整 Release 说明（Markdown）+ 渠道筛选 + SHA1
 * ============================================================ */
(function () {
  'use strict';
  const R = window.RCSK, UI = window.UI;
  const $ = UI.$, $$ = UI.$$;

  const box = $('#tlBox');
  let rels = [];
  let filter = 'all';

  function item(r, i) {
    const asset = r.mrpack || r.asset;
    const dl = r.hasPack
      ? `<a class="btn primary sm" href="${R.esc(asset.url)}" download>下载 ${R.fmt.size(asset.size)}</a>`
      : (r.asset ? `<a class="btn ghost sm" href="${R.esc(r.asset.url)}" download>下载 ${R.esc(r.asset.name)}</a>` : '');
    const sha = r.sha1
      ? `<button class="sha" data-copy="${R.esc(r.sha1)}" data-copy-label="SHA1 已复制">
           <span class="k">SHA1</span><code>${R.esc(r.sha1)}</code><span class="copy">复制</span>
         </button>` : '';
    return `
      <article class="tl-item" id="${encodeURIComponent(r.tag)}">
        <div class="tl-dot" aria-hidden="true"></div>
        <div class="tl-card">
          <header class="tl-head">
            <button class="tl-toggle" aria-expanded="${i === 0}">
              <span class="tl-tag">${R.esc(r.tag)}</span>
              <span class="chip ${r.isTest ? 'warn' : 'ok'}">${r.channelLabel}</span>
              <time datetime="${R.esc(r.date)}">${R.fmt.date(r.date)}${r.date ? ' · ' + R.fmt.ago(r.date) : ''}</time>
              <i class="caret" aria-hidden="true"></i>
            </button>
          </header>
          <div class="tl-body"${i === 0 ? '' : ' hidden'}>
            <p class="tl-name">${R.esc(r.name)}</p>
            <div class="prose">${R.markdown(r.body) || '<p class="muted">该版本没有填写说明。</p>'}</div>
            <div class="tl-actions">
              ${dl}
              <a class="btn ghost sm" href="${R.esc(r.pageUrl)}" target="_blank" rel="noopener">Release 页 ↗</a>
              ${sha}
            </div>
          </div>
        </div>
      </article>`;
  }

  function render() {
    const list = rels.filter((r) => filter === 'all' || (filter === 'test' ? r.isTest : !r.isTest));
    if (!list.length) {
      box.innerHTML = '<p class="muted">这个筛选条件下没有版本。</p>';
      return;
    }
    box.innerHTML = list.map(item).join('');
    const n = $('#tlCount');
    if (n) n.textContent = `共 ${list.length} 个版本`;
    // 深链定位
    if (location.hash) {
      const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (el) {
        const body = el.querySelector('.tl-body');
        const btn = el.querySelector('.tl-toggle');
        if (body && btn) { body.hidden = false; btn.setAttribute('aria-expanded', 'true'); }
        setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
      }
    }
  }

  box?.addEventListener('click', (e) => {
    const t = e.target.closest('.tl-toggle');
    if (!t) return;
    const body = t.closest('.tl-card').querySelector('.tl-body');
    const open = body.hidden;
    body.hidden = !open;
    t.setAttribute('aria-expanded', String(open));
  });
  $('#expandAll')?.addEventListener('click', (e) => {
    const all = $$('.tl-body');
    const anyClosed = all.some((b) => b.hidden);
    all.forEach((b) => { b.hidden = !anyClosed; b.closest('.tl-card').querySelector('.tl-toggle').setAttribute('aria-expanded', String(anyClosed)); });
    e.target.textContent = anyClosed ? '全部收起' : '全部展开';
  });
  $$('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.filter;
    $$('[data-filter]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    render();
  }));

  (async () => {
    try {
      rels = R.normalizeReleases(await R.api.releases());
    } catch (e) { rels = []; }
    if (!rels.length) {
      box.innerHTML = '<p class="muted">暂时无法读取版本数据，请稍后刷新重试。</p>';
      UI.setStatus('读取失败', 'warn');
      return;
    }
    const st = rels.filter((r) => !r.isTest).length;
    const te = rels.length - st;
    const s = $('#tlStable'), t = $('#tlTest');
    if (s) s.textContent = String(st);
    if (t) t.textContent = String(te);
    render();
    UI.statusFromSource(`最新 ${rels[0].tag}`);
  })();
})();
