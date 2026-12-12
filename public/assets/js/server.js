/* ============================================================
 * 服务器页：实时状态 / 负载 / 历史曲线 / 一键启动
 * 数据来自 mcserver Worker（mcapi.web-tools.top），面板密钥只在 Worker 里
 * ============================================================ */
(function () {
  'use strict';
  const API = 'https://mcapi.web-tools.top';
  const $ = (s) => document.querySelector(s);
  const POLL_MS = 5000, POLL_HIDDEN_MS = 30000;

  const fmtBytes = (b) => {
    if (b == null || isNaN(b)) return '—';
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = b;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
  };
  const fmtRate = (b) => (b == null || isNaN(b) ? '—' : fmtBytes(b) + '/s');
  const fmtDur = (ms) => {
    if (!ms) return '—';
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    if (d) return `${d} 天 ${h} 小时`;
    if (h) return `${h} 小时 ${m} 分`;
    return `${m} 分钟`;
  };
  const pad = (n) => String(n).padStart(2, '0');
  const fmtTime = (ts, withDate) => {
    const d = new Date(ts);
    return (withDate ? `${d.getMonth() + 1}/${d.getDate()} ` : '') + `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const setBar = (el, pct) => {
    if (!el) return;
    const p = Math.max(0, Math.min(100, pct || 0));
    el.style.width = p + '%';
    el.className = p >= 85 ? 'hi' : p >= 60 ? 'mid' : '';
  };
  const toast = (msg, kind) => {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = 'toast show' + (kind ? ' ' + kind : ''); el.textContent = msg;
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2800);
  };

  const STATE = {
    running: ['运行中', '可以进服了'],
    starting: ['启动中…', '大约 2～3 分钟，页面会自动刷新'],
    stopping: ['正在关闭…', '稍等片刻'],
    offline: ['已关闭', '点右边的按钮就能启动'],
    unknown: ['状态未知', '暂时读不到服务器面板'],
  };

  /* ---------- 实时状态 ---------- */
  let last = null;           /* 上一次状态（用来算网络速率） */
  let lastRate = { rx: null, tx: null };
  let failCount = 0;
  let timer = null;

  function render(s) {
    const st = STATE[s.state] ? s.state : 'unknown';
    $('#srvState').dataset.s = st;
    $('#stateText').innerHTML = `${STATE[st][0]}<small id="stateSub">${STATE[st][1]}</small>`;
    const pill = $('#apiPill');
    pill.className = 'status-pill ' + (st === 'running' ? 'ok' : st === 'offline' ? 'warn' : '');
    pill.querySelector('span').textContent = st === 'running' ? '服务器在线' : st === 'offline' ? '服务器已关闭' : STATE[st][0];
    $('#updAt').textContent = '更新于 ' + new Date(s.ts).toLocaleTimeString('zh-CN', { hour12: false });

    if (s.address) { $('#addr').textContent = s.address; $('#addrCopy').dataset.copy = s.address; }
    const p = s.players || {};
    $('#kvPlayers').textContent = st === 'running' ? `${p.online || 0} / ${p.max || 10}` : '—';
    $('#kvPing').textContent = (st === 'running' || st === 'starting') && s.uptime ? fmtTime(s.ts - s.uptime, new Date(s.ts - s.uptime).toDateString() !== new Date().toDateString()) : '—';
    $('#kvUptime').textContent = st === 'running' || st === 'starting' ? fmtDur(s.uptime) : '—';
    if (p.version) $('#kvVer').textContent = p.version;
    const pl = $('#plist');
    pl.innerHTML = '';
    if (st === 'running') {
      if ((p.list || []).length) {
        p.list.forEach((n) => { const c = document.createElement('span'); c.className = 'chip ok'; c.textContent = n; pl.appendChild(c); });
      } else if ((p.online || 0) > 0) {
        pl.innerHTML = `<span class="dim" style="font-size:13px">有 ${p.online} 人在线（服务器没有公开名单）</span>`;
      } else {
        pl.innerHTML = '<span class="dim" style="font-size:13px">现在没人在线，快来当第一个～</span>';
      }
    }

    /* CPU：面板给的是「100 = 1 个核心」，换成占总算力的百分比 */
    const cores = (s.cpuLimit || 400) / 100;
    const cpuPct = s.cpuLimit ? (s.cpu / s.cpuLimit) * 100 : s.cpu;
    $('#cpuCores').textContent = `${cores} 核`;
    const ccs = $('#cpuChartSub'); if (ccs) ccs.textContent = `% · 满载 = ${cores} 核`;
    $('#cpuVal').innerHTML = st === 'offline' ? '—' : `${cpuPct.toFixed(1)}<small>%</small>`;
    $('#cpuSub').textContent = st === 'offline' ? '服务器没开' : `约等于用了 ${(s.cpu / 100).toFixed(2)} 个核心`;
    setBar($('#cpuBar'), st === 'offline' ? 0 : cpuPct);

    const memPct = s.memLimit ? (s.mem / s.memLimit) * 100 : 0;
    $('#memLim').textContent = '上限 ' + fmtBytes(s.memLimit);
    if (s.memLimit) {
      const gb = Math.round(s.memLimit / 1073741824);
      CHARTS.mem.max = gb;
      const mcs = $('#memChartSub'); if (mcs) mcs.textContent = `GB · 上限 ${gb} GB`;
    }
    $('#memVal').innerHTML = st === 'offline' ? '—' : `${(s.mem / 1073741824).toFixed(2)}<small>GB</small>`;
    $('#memSub').textContent = st === 'offline' ? '服务器没开' : `${memPct.toFixed(0)}%（含 Java 预留的内存）`;
    setBar($('#memBar'), st === 'offline' ? 0 : memPct);

    const diskPct = s.diskLimit ? (s.disk / s.diskLimit) * 100 : 0;
    $('#diskLim').textContent = '上限 ' + fmtBytes(s.diskLimit);
    $('#diskVal').innerHTML = `${(s.disk / 1073741824).toFixed(2)}<small>GB</small>`;
    $('#diskSub').textContent = `已用 ${diskPct.toFixed(0)}% · 存档 + 模组 + 备份`;
    setBar($('#diskBar'), diskPct);

    /* 网络：面板给的是开机以来的累计字节，两次相减算实时速率 */
    if (last && s.ts > last.ts && s.rx >= last.rx && s.tx >= last.tx && st !== 'offline') {
      const dt = (s.ts - last.ts) / 1000;
      if (s.rx !== last.rx || s.tx !== last.tx || dt >= 10) lastRate = { rx: (s.rx - last.rx) / dt, tx: (s.tx - last.tx) / dt };
    } else if (st === 'offline') { lastRate = { rx: null, tx: null }; }
    if (lastRate.rx == null && hist && hist.rows && hist.rows.length) {
      const hr = hist.rows[hist.rows.length - 1];
      if (hr[4] != null && Date.now() - hr[0] < 3 * 60000) lastRate = { rx: hr[4], tx: hr[5] };
    }
    $('#rxRate').textContent = st === 'offline' ? '—' : (lastRate.rx == null ? '测量中…' : fmtRate(lastRate.rx));
    $('#txRate').textContent = st === 'offline' ? '—' : (lastRate.tx == null ? '测量中…' : fmtRate(lastRate.tx));
    $('#netSub').textContent = st === 'offline' ? '服务器没开' : `本次开机累计 ↓${fmtBytes(s.rx)} ↑${fmtBytes(s.tx)}`;
    last = s;

    /* 启动按钮 */
    const btn = $('#startBtn');
    if (!btn.dataset.busy) {
      btn.disabled = st !== 'offline' || s.suspended;
      btn.textContent = st === 'offline' ? '▶ 启动服务器' : st === 'running' ? '✓ 服务器已在运行' : st === 'starting' ? '⏳ 正在启动…' : st === 'stopping' ? '正在关闭，请稍等' : '暂时不能启动';
    }
    if (st === 'running') { const m = $('#startMsg'); if (m.dataset.kind === 'ok') m.hidden = true; }
  }

  async function poll() {
    clearTimeout(timer);
    try {
      const r = await fetch(API + '/api/status', { cache: 'no-store' });
      const s = await r.json();
      if (!r.ok || s.error) throw new Error(s.msg || 'HTTP ' + r.status);
      failCount = 0;
      render(s);
    } catch (e) {
      failCount++;
      if (failCount >= 2) {
        const pill = $('#apiPill');
        pill.className = 'status-pill warn';
        pill.querySelector('span').textContent = '暂时连不上服务器面板';
        $('#srvState').dataset.s = 'unknown';
        $('#stateText').innerHTML = `${STATE.unknown[0]}<small>${STATE.unknown[1]}，稍后自动重试</small>`;
      }
    }
    const fast = $('#srvState').dataset.s === 'starting' || $('#startBtn').dataset.busy;
    timer = setTimeout(poll, document.hidden ? POLL_HIDDEN_MS : fast ? 3000 : POLL_MS);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });

  /* ---------- 一键启动 ---------- */
  $('#startBtn').addEventListener('click', async () => {
    const btn = $('#startBtn'), msg = $('#startMsg');
    if (btn.disabled) return;
    btn.disabled = true; btn.dataset.busy = '1'; btn.textContent = '发送中…';
    try {
      const r = await fetch(API + '/api/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      msg.hidden = false;
      msg.className = 'srv-msg ' + (d.ok ? 'ok' : 'warn');
      msg.dataset.kind = d.ok ? 'ok' : 'warn';
      msg.textContent = d.msg || (d.ok ? '启动指令已发送' : '启动失败，请稍后再试');
      toast(msg.textContent, d.ok ? 'ok' : 'warn');
    } catch (e) {
      msg.hidden = false; msg.className = 'srv-msg warn'; msg.dataset.kind = 'warn';
      msg.textContent = '网络出错了，请稍后再试';
    } finally {
      delete btn.dataset.busy;
      setTimeout(poll, 1500);
    }
  });

  /* ---------- 历史曲线（纯 canvas，无第三方库） ---------- */
  let hist = null, hours = 24;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  const CHARTS = {
    cpu: { series: [{ idx: 2, color: '--green', map: (v) => v == null ? null : v / (((last && last.cpuLimit) || 400) / 100) }], fmt: (v) => v.toFixed(1) + '%', min: 0, max: 100 },
    mem: { series: [{ idx: 3, color: '--teal', map: (v) => v == null ? null : v / 1073741824 }], fmt: (v) => v.toFixed(2) + ' GB', min: 0, max: 12 },
    net: { series: [{ idx: 4, color: '--teal', name: '下行' }, { idx: 5, color: '--accent', name: '上行' }], fmt: (v) => fmtRate(v), min: 0 },
    players: { series: [{ idx: 6, color: '--accent' }], fmt: (v) => Math.round(v) + ' 人', min: 0, minMax: 4, step: true },
  };

  function drawChart(box, key) {
    const cfg = CHARTS[key];
    let cv = box.querySelector('canvas'), tip = box.querySelector('.chart-tip'), empty = box.querySelector('.chart-empty');
    if (!cv) {
      cv = document.createElement('canvas'); box.appendChild(cv);
      tip = document.createElement('div'); tip.className = 'chart-tip'; box.appendChild(tip);
      empty = document.createElement('div'); empty.className = 'chart-empty'; box.appendChild(empty);
      cv.addEventListener('mousemove', (e) => hover(box, key, e));
      cv.addEventListener('touchstart', (e) => hover(box, key, e.touches[0]), { passive: true });
      cv.addEventListener('mouseleave', () => { tip.style.display = 'none'; drawChart(box, key); });
    }
    const rows = (hist && hist.rows) || [];
    const W = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (rows.length < 2) {
      empty.textContent = hist ? '数据还在积累中，每分钟记录一次，过一会儿再来看' : '读取中…';
      empty.style.display = 'flex'; return;
    }
    empty.style.display = 'none';
    const L = 46, R = 8, T = 8, B = 22, pw = W - L - R, ph = H - T - B;
    const t1 = Date.now(), t0 = t1 - hours * 3600000;
    const vals = [];
    cfg.series.forEach((s) => rows.forEach((r) => { const v = s.map ? s.map(r[s.idx], r) : r[s.idx]; if (v != null) vals.push(v); }));
    let max = cfg.max != null ? cfg.max : Math.max(...vals, cfg.minMax || 0) * 1.15 || 1;
    if (key === 'cpu') max = Math.max(10, Math.min(100, Math.ceil(Math.max(...vals, 5) * 1.3 / 10) * 10));
    if (key === 'net') max = Math.max(max, 1024);
    if (key === 'players') max = Math.max(4, Math.ceil(Math.max(...vals, 0) / 4) * 4);
    const min = cfg.min || 0;
    const X = (ts) => L + ((ts - t0) / (t1 - t0)) * pw;
    const Y = (v) => T + ph - ((v - min) / (max - min)) * ph;
    /* 网格 + 刻度 */
    g.strokeStyle = css('--border'); g.fillStyle = css('--muted'); g.font = '11px ' + css('--font'); g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const v = min + (max - min) * i / 4, y = Y(v);
      g.beginPath(); g.moveTo(L, y + .5); g.lineTo(W - R, y + .5); g.stroke();
      g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(key === 'net' ? fmtBytes(v).replace(' ', '') : key === 'mem' ? v.toFixed(1) : key === 'players' ? Math.round(v) : (Number.isInteger(v) ? v : v.toFixed(1)) + '%', L - 6, y);
    }
    g.textAlign = 'center'; g.textBaseline = 'top';
    const ticks = hours <= 1 ? 4 : hours <= 6 ? 6 : hours <= 24 ? 6 : 6;
    for (let i = 0; i <= ticks; i++) { const ts = t0 + (t1 - t0) * i / ticks; g.fillText(fmtTime(ts, hours > 24), Math.min(W - R - 16, Math.max(L + 16, X(ts))), H - B + 6); }
    /* 关机时段画浅红底 */
    g.fillStyle = 'rgba(238,107,95,.08)';
    rows.forEach((r, i) => { if (r[1] !== 'running') { const n = rows[i + 1]; g.fillRect(X(r[0]), T, Math.max(1, X(n ? n[0] : r[0] + 60000) - X(r[0])), ph); } });
    /* 曲线 */
    cfg.series.forEach((s) => {
      const color = css(s.color);
      g.strokeStyle = color; g.lineWidth = 1.8; g.lineJoin = 'round';
      g.beginPath(); let pen = false, prevTs = 0, lastY = 0;
      const pts = [];
      rows.forEach((r) => {
        const v = s.map ? s.map(r[s.idx], r) : r[s.idx];
        if (v == null || r[0] < t0) { pen = false; return; }
        const x = X(r[0]), y = Y(Math.min(v, max));
        if (pen && r[0] - prevTs > 5 * 60000) pen = false;
        if (!pen) { g.moveTo(x, y); pen = true; } else if (cfg.step) { g.lineTo(x, lastY); g.lineTo(x, y); } else g.lineTo(x, y);
        prevTs = r[0]; lastY = y; pts.push([x, y]);
      });
      g.stroke();
      if (cfg.series.length === 1 && pts.length > 1) {
        const grad = g.createLinearGradient(0, T, 0, T + ph);
        grad.addColorStop(0, color + '55'); grad.addColorStop(1, color + '00');
        g.fillStyle = grad; g.beginPath(); g.moveTo(pts[0][0], T + ph);
        pts.forEach((p) => g.lineTo(p[0], p[1])); g.lineTo(pts[pts.length - 1][0], T + ph); g.closePath(); g.fill();
      }
    });
    box._geo = { X, Y, L, R, T, B, W, H, t0, t1, max };
  }

  function hover(box, key, e) {
    const geo = box._geo; if (!geo || !hist) return;
    const rect = box.getBoundingClientRect(); const x = e.clientX - rect.left;
    const ts = geo.t0 + ((x - geo.L) / (geo.W - geo.L - geo.R)) * (geo.t1 - geo.t0);
    let best = null, bd = Infinity;
    hist.rows.forEach((r) => { const d = Math.abs(r[0] - ts); if (d < bd) { bd = d; best = r; } });
    if (!best || bd > 10 * 60000) { box.querySelector('.chart-tip').style.display = 'none'; return; }
    drawChart(box, key);
    const cfg = CHARTS[key], g = box.querySelector('canvas').getContext('2d');
    const bx = geo.X(best[0]);
    g.strokeStyle = css('--border-strong'); g.beginPath(); g.moveTo(bx, geo.T); g.lineTo(bx, geo.H - geo.B); g.stroke();
    const lines = [fmtTime(best[0], true) + (best[1] !== 'running' ? ' · 未运行' : '')];
    cfg.series.forEach((s) => {
      const v = s.map ? s.map(best[s.idx], best) : best[s.idx];
      lines.push((s.name ? s.name + ' ' : '') + (v == null ? '—' : cfg.fmt(v)));
    });
    const tip = box.querySelector('.chart-tip');
    tip.innerHTML = lines.map((l, i) => i ? `<b>${l}</b>` : `<span class="dim">${l}</span>`).join('<br>');
    tip.style.display = 'block';
    tip.style.left = Math.min(geo.W - 60, Math.max(60, bx)) + 'px'; tip.style.top = '30px';
  }

  function drawAll() { document.querySelectorAll('[data-chart]').forEach((b) => drawChart(b, b.dataset.chart)); }

  async function loadHistory() {
    try {
      const r = await fetch(`${API}/api/history?hours=${hours}`, { cache: 'no-store' });
      hist = await r.json();
    } catch (e) { hist = { rows: [] }; }
    drawAll();
  }
  $('#rangeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-h]'); if (!b) return;
    document.querySelectorAll('#rangeSeg [data-h]').forEach((x) => x.classList.toggle('on', x === b));
    hours = Number(b.dataset.h); hist = null; drawAll(); loadHistory();
  });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(drawAll, 120); });
  new MutationObserver(drawAll).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  poll();
  drawAll();
  loadHistory();
  setInterval(() => { if (!document.hidden) loadHistory(); }, 60000);
})();
