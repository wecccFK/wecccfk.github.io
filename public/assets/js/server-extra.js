/* 服务器页 ·「其他服务器」：不在我们面板里的服务器（如简幻欢），只能 Ping，看在线、人数、版本、MOTD + 24 小时在线条 */
(function () {
  'use strict';
  const API = 'https://mcapi.web-tools.top';
  const sec = document.getElementById('otherServers');
  const grid = document.getElementById('xsrvGrid');
  if (!sec || !grid) return;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  function ago(t) {
    if (!t) return '';
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 120) return '刚刚';
    if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
    if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
    return `${Math.floor(s / 86400)} 天前`;
  }
  const hist = {};          /* id -> rows [ts, up, players] */
  let last = [];

  function strip(id) {
    const rows = hist[id];
    if (!rows) return '<div class="xsrv-strip" aria-hidden="true"></div><div class="xsrv-strip-cap"><span>读取在线记录…</span></div>';
    const N = 48, span = 24 * 3600000, now = Date.now(), seg = span / N;   /* 24 小时，每格 30 分钟 */
    const cells = Array.from({ length: N }, () => ({ up: 0, n: 0, max: 0 }));
    rows.forEach(([ts, up, pl]) => {
      const i = Math.floor((ts - (now - span)) / seg);
      if (i < 0 || i >= N) return;
      cells[i].n += 1; if (up) cells[i].up += 1; cells[i].max = Math.max(cells[i].max, pl || 0);
    });
    const total = rows.filter((r) => r[0] >= now - span).length;
    const upCnt = rows.filter((r) => r[0] >= now - span && r[1]).length;
    const html = cells.map((c, i) => {
      const t0 = now - span + i * seg;
      const cls = !c.n ? '' : c.up ? 'up' : 'down';
      const tip = !c.n ? `${hm(t0)} 没有记录` : c.up ? `${hm(t0)} 在线${c.max ? ' · 最多 ' + c.max + ' 人' : ''}` : `${hm(t0)} 离线`;
      return `<i class="${cls}" title="${tip}"></i>`;
    }).join('');
    const pct = total ? Math.round((upCnt / total) * 100) : null;
    return `<div class="xsrv-strip" role="img" aria-label="最近 24 小时在线情况">${html}</div>
      <div class="xsrv-strip-cap"><span>24 小时前</span><span>${pct == null ? '记录刚开始' : `在线 ${pct}% 的时间`}</span><span>现在</span></div>`;
  }

  function card(x) {
    const up = !!x.reachable;
    const sub = up ? (x.motd ? '' : '可以进服') : x.lastSeen ? `上次看到在线：${ago(x.lastSeen)}` : '连不上，可能还没开服';
    const players = up ? `${x.online || 0} / ${x.max || '?'}` : '—';
    let plist = '';
    if (up) {
      if ((x.list || []).length) plist = x.list.map((n) => `<span class="chip ok">${esc(n)}</span>`).join('');
      else if (x.online > 0) plist = `<span class="dim" style="font-size:13px">有 ${x.online} 人在线（服务器没有公开名单）</span>`;
      else plist = '<span class="dim" style="font-size:13px">现在没人在线</span>';
    }
    return `<article class="srv-card xsrv-card">
      <div class="srv-state" data-s="${up ? 'running' : 'offline'}">
        <i class="srv-lamp"></i>
        <h2>${esc(x.name)}${x.panel ? `<span class="xsrv-tag">${esc(x.panel)}</span>` : ''}<small>${up ? '在线' : '离线'}${sub ? ' · ' + esc(sub) : ''}</small></h2>
      </div>
      <div class="srv-addr">
        <code>${esc(x.address)}</code>
        <button class="btn ghost sm" type="button" data-copy="${esc(x.address)}" data-copy-label="服务器地址已复制">复制地址</button>
      </div>
      <div class="srv-kv">
        <div><span>在线玩家</span><b>${players}</b></div>
        <div><span>游戏版本</span><b title="${esc(x.version || '')}">${up && x.version ? esc(x.version) : '—'}</b></div>
      </div>
      ${up && x.motd ? `<div class="xsrv-motd">${esc(x.motd)}</div>` : ''}
      ${plist ? `<div class="srv-players">${plist}</div>` : ''}
      <div>${strip(x.id)}</div>
    </article>`;
  }

  function render() {
    if (!last.length) return;
    sec.hidden = false;
    grid.innerHTML = last.map(card).join('');
  }

  let timer = null;
  async function poll() {
    clearTimeout(timer);
    try {
      const r = await fetch(API + '/api/servers', { cache: 'no-store' });
      const d = await r.json();
      if (r.ok && Array.isArray(d)) { last = d; render(); }
    } catch (e) { /* 网络问题：保留上次的显示 */ }
    timer = setTimeout(poll, document.hidden ? 120000 : 20000);
  }
  async function loadHist() {
    await Promise.all(last.map(async (x) => {
      try {
        const r = await fetch(`${API}/api/servers/history?id=${encodeURIComponent(x.id)}&hours=24`);
        const d = await r.json();
        if (r.ok && Array.isArray(d.rows)) hist[x.id] = d.rows;
      } catch (e) { /* ignore */ }
    }));
    render();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  poll().then(loadHist);
  setInterval(() => { if (!document.hidden) loadHist(); }, 120000);
})();
