/* ============================================================
 * 下载页：正式版 / 测试版、文件信息、SHA1 校验、安装步骤、自动刷新
 * ============================================================ */
(function () {
  'use strict';
  const R = window.RCSK, UI = window.UI;
  const $ = UI.$, $$ = UI.$$;

  function fillCard(r, prefix) {
    if (!r) return;
    const asset = r.mrpack || r.asset;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set(`#${prefix}Tag`, r.tag);
    set(`#${prefix}Name`, r.name);
    set(`#${prefix}Date`, R.fmt.date(r.date) + (r.date ? ' · ' + R.fmt.ago(r.date) : ''));
    set(`#${prefix}File`, asset ? asset.name : '未附带可下载文件');
    set(`#${prefix}Size`, asset ? R.fmt.size(asset.size) : '—');
    const sha = $(`#${prefix}Sha`);
    if (sha) {
      sha.textContent = r.sha1 || '发布说明里没有 SHA1';
      sha.parentElement.classList.toggle('na', !r.sha1);
    }
    const copyBtn = $(`#${prefix}Copy`);
    if (copyBtn) {
      copyBtn.disabled = !r.sha1;
      copyBtn.dataset.copy = r.sha1 || '';
      copyBtn.dataset.copyLabel = 'SHA1 已复制';
    }
    const dl = $(`#${prefix}Dl`);
    if (dl) {
      if (r.hasPack) {
        dl.href = r.mrpack.url; dl.setAttribute('download', '');
        dl.querySelector('span').textContent = `下载 ${r.tag}`;
      } else {
        dl.href = r.pageUrl; dl.removeAttribute('download');
        dl.removeAttribute('target');
        dl.querySelector('span').textContent = '到 Release 页下载';
      }
    }
    const page = $(`#${prefix}Page`);
    if (page) page.href = r.pageUrl || '#';
    const log = $(`#${prefix}Log`);
    if (log) log.href = `changelog.html#${encodeURIComponent(r.tag)}`;
    const body = $(`#${prefix}Notes`);
    if (body) {
      const items = String(r.body || '').split(/\r?\n/).filter((l) => /^\s*[-*]\s+/.test(l)).slice(0, 5);
      body.innerHTML = items.length
        ? `<ul>${items.map((l) => `<li>${R.inline(l.trim().replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`
        : '<p class="muted">发布说明见更新日志。</p>';
    }
  }

  /* 服务器版：仅当最新正式版 Release 附带 *-server.zip 时显示 */
  function fillServer(r) {
    const card = $('#svCard');
    if (!card) return;
    const sv = r && r.server;
    card.hidden = !sv;
    if (!sv) return;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('#svTag', r.tag);
    set('#svFile', sv.name);
    set('#svSize', R.fmt.size(sv.size));
    const sha = $('#svSha');
    if (sha) {
      sha.textContent = r.serverSha1 || '发布说明里没有服务器版 SHA1';
      sha.parentElement.classList.toggle('na', !r.serverSha1);
    }
    const copyBtn = $('#svCopy');
    if (copyBtn) {
      copyBtn.disabled = !r.serverSha1;
      copyBtn.dataset.copy = r.serverSha1 || '';
      copyBtn.dataset.copyLabel = '服务器版 SHA1 已复制';
    }
    const dl = $('#svDl');
    if (dl) {
      dl.href = sv.url; dl.setAttribute('download', '');
      dl.querySelector('span').textContent = `下载服务器版 ${r.tag}`;
    }
  }

  async function load(manual) {
    let rels = [];
    try {
      rels = R.normalizeReleases(await R.api.releases(manual));
    } catch (e) { rels = []; }
    if (!rels.length) {
      UI.setStatus('读取失败，请稍后重试', 'warn');
      return;
    }
    const stable = rels.find((r) => !r.isTest && r.hasPack) || rels.find((r) => !r.isTest);
    const test = rels.find((r) => r.isTest && r !== stable);
    fillCard(stable, 'st');
    const testCard = $('#testCard');
    if (testCard) {
      testCard.hidden = !test;
      if (test) fillCard(test, 'te');
    }
    fillServer(stable);
    const heroBtn = $('#heroDownload');
    if (heroBtn && stable && stable.hasPack) {
      heroBtn.href = stable.mrpack.url;
      heroBtn.setAttribute('download', '');
    }
    const ver = $('#heroVersion');
    if (ver && stable) ver.textContent = stable.tag;

    const prev = window.__lastTag;
    if (prev && stable && prev !== stable.tag) UI.toast(`已同步新版本 ${stable.tag}`, 'ok');
    window.__lastTag = stable ? stable.tag : prev;
    UI.statusFromSource(stable ? `最新正式版 ${stable.tag}` : '已同步');
  }

  /* 安装步骤：启动器切换 */
  $$('[data-launcher]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.launcher;
    $$('[data-launcher]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    $$('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== k; });
  }));

  $('#refreshBtn')?.addEventListener('click', () => load(true).then(() => UI.toast('已同步最新数据', 'ok')));
  $('#verifyCmd')?.addEventListener('click', (e) => {
    const cmd = e.currentTarget.dataset.cmd;
    if (cmd) UI.copy(cmd, '校验命令已复制');
  });

  load(false);
  setInterval(() => load(false), 5 * 60 * 1000);
})();
