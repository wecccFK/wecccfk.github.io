/* 服务器页 ·「其他服务器」：不在我们面板里的服务器（如简幻欢），只显示在线状态和人数 */
(function () {
  'use strict';
  const API = 'https://mcapi.web-tools.top';
  const sec = document.getElementById('otherServers');
  const grid = document.getElementById('xsrvGrid');
  if (!sec || !grid) return;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function card(x) {
    const up = !!x.reachable;
    return `<article class="srv-card xsrv-card">
      <div class="srv-state" data-s="${up ? 'running' : 'offline'}">
        <i class="srv-lamp"></i>
        <h2>${esc(x.name)}<small>${up ? '在线' : '离线'}</small></h2>
        <div class="xsrv-count"><span>在线人数</span><b>${up ? `${x.online || 0} / ${x.max || '?'}` : '—'}</b></div>
      </div>
      <div class="srv-addr">
        <code>${esc(x.address)}</code>
        <button class="btn ghost sm" type="button" data-copy="${esc(x.address)}" data-copy-label="服务器地址已复制">复制地址</button>
      </div>
    </article>`;
  }

  let timer = null;
  async function poll() {
    clearTimeout(timer);
    try {
      const r = await fetch(API + '/api/servers', { cache: 'no-store' });
      const d = await r.json();
      if (r.ok && Array.isArray(d) && d.length) {
        const first = sec.hidden;
        sec.hidden = false; grid.innerHTML = d.map(card).join('');
        if (first && location.hash === '#otherServers') sec.scrollIntoView({ block: 'start' });
      }
    } catch (e) { /* 网络问题：保留上次的显示 */ }
    timer = setTimeout(poll, document.hidden ? 120000 : 20000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  poll();
})();
