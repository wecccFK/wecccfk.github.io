/* ============================================================
 * 在线地图（把麦块联机公开地图的功能搬到我们网站里，自己用 Leaflet 画）
 *   - 地图配置 / 区域 / 玩家位置 / 时光机时间轴：经 mcserver Worker 转发（麦块公开 API 没开 CORS）
 *   - 瓦片图片：浏览器直接从 api.minekuai.cn 加载
 * 功能：维度切换、实时玩家（朝向、跟随、飞到）、延迟/离线状态、坐标读数与复制、比例尺、
 *       回到全图、分享（带当前视角）、全屏、按高度查看（服主开启时）、时光机（服主开启时）、
 *       访问太频繁/断网自动重试
 * ============================================================ */
(function () {
  'use strict';
  const API = 'https://mcapi.web-tools.top';
  const H = 10, TILE = 512, EXTRA = 2;     /* 缩放 10 级时 1 格 = 1 像素；瓦片 512px；最多再放大 2 级 */
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = (n) => (Math.round(n)).toLocaleString('zh-CN');
  const pad = (n) => String(n).padStart(2, '0');
  const fmtT = (sec, full) => { const d = new Date(sec * 1000); return (full ? `${d.getFullYear()}/` : '') + `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const ago = (sec) => { const s = Math.max(0, Math.floor(Date.now() / 1000 - sec)); return s < 60 ? '刚刚' : s < 3600 ? `${Math.floor(s / 60)} 分钟前` : `${Math.floor(s / 3600)} 小时前`; };

  function toast(msg, kind) {
    let el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = 'toast show' + (kind ? ' ' + kind : ''); el.textContent = msg;
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove(); return ok;
    }
  }

  class ApiError extends Error { constructor(status, msg, retry) { super(msg); this.status = status; this.retry = retry; } }
  async function api(p) {
    let r;
    try { r = await fetch(API + p, { cache: 'no-store' }); }
    catch (e) { throw new ApiError(0, '网络连接断开了'); }
    let d = {}; try { d = await r.json(); } catch (e) { d = {}; }
    if (r.status === 404) throw new ApiError(404, '这个地图链接不存在或已关闭');
    if (!r.ok) throw new ApiError(r.status, typeof d.error === 'string' ? d.error : r.status === 429 ? '访问太频繁' : '加载失败', Number(d.retry_after) || 0);
    return d && typeof d === 'object' && 'data' in d ? d.data : d;
  }

  /* ---------- 状态遮罩 ---------- */
  const stateEl = $('#mapState');
  let retryTimer = null;
  function showState(title, desc, opts = {}) {
    stateEl.hidden = false;
    stateEl.classList.toggle('err', !!opts.err);
    $('#stateTitle').textContent = title;
    $('#stateDesc').textContent = desc || '';
    const btn = $('#stateRetry');
    btn.hidden = !opts.retry;
    clearInterval(retryTimer);
    if (opts.retry && opts.wait) {
      let w = opts.wait;
      $('#stateDesc').textContent = `${desc} ${w} 秒后自动重试`;
      retryTimer = setInterval(() => {
        w -= 1;
        if (w <= 0) { clearInterval(retryTimer); opts.retry(); }
        else $('#stateDesc').textContent = `${desc} ${w} 秒后自动重试`;
      }, 1000);
    }
    btn.onclick = () => { clearInterval(retryTimer); opts.retry && opts.retry(); };
  }
  const hideState = () => { stateEl.hidden = true; clearInterval(retryTimer); };

  if (!window.L) { showState('地图组件没加载出来', '请刷新页面', { err: true }); return; }

  const CRS = L.Util.extend({}, L.CRS.Simple, { scale: (z) => Math.pow(2, z - H), zoom: (s) => Math.log(s) / Math.LN2 + H });
  const ll = (x, z) => L.latLng(-z, x);

  /* ---------- 全局状态 ---------- */
  let cfg = null, dims = [], dim = 0, map = null, layer = null;
  let regions = new Map(), regionSig = '', regionLatest = 0;
  let live = { players: [], status: 'offline', updated_at: 0 }, liveErr = null;
  let follow = null;                       /* 正在跟随的玩家 key */
  let liveLoaded = false, pendingFollow = null;  /* 网址里带的跟随对象：等玩家位置第一次到了再生效 */
  const markers = new Map();
  let shownT = null;                        /* 时光机：正在回看的时刻（秒），null = 现在 */
  let ymax = null;                          /* 按高度查看：只显示 y ≤ ymax，null = 全部 */
  let srv = null;                           /* 服务器面板状态 */

  /* ---------- 瓦片 ---------- */
  function tileVersion(tz, x, y) {
    const n = 1 << tz;
    let v = 0;
    if (n * n <= regions.size) {
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const k = regions.get((x * n + i) + ',' + (y * n + j)); if (k > v) v = k; }
    } else {
      regions.forEach((ver, key) => {
        const c = key.indexOf(','); const rx = +key.slice(0, c), rz = +key.slice(c + 1);
        if (Math.floor(rx / n) === x && Math.floor(rz / n) === y && ver > v) v = ver;
      });
    }
    return v;
  }
  const Tiles = L.TileLayer.extend({
    getTileUrl(c) {
      const tz = H - c.z;
      const v = tileVersion(tz, c.x, c.y);
      if (!v) return BLANK;
      const path = cfg.tile_url.replace('{slug}', '').replace('{d}', dim).replace('{z}', tz).replace('{x}', c.x).replace('{y}', c.y);
      const q = new URLSearchParams(); q.set('v', v);
      if (shownT) q.set('t', Math.floor(shownT));
      else if (ymax != null) q.set('ymax', Math.round(ymax));
      return (cfg.tile_base || 'https://api.minekuai.cn') + path + (path.includes('?') ? '&' : '?') + q.toString();
    },
  });
  function regionBounds() {
    if (!regions.size) return null;
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    regions.forEach((_, k) => { const [x, z] = k.split(',').map(Number); a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); });
    return L.latLngBounds(ll(a * 512, b * 512), ll((c + 1) * 512, (d + 1) * 512));
  }

  async function loadRegions(first) {
    try {
      const list = (await api('/api/map/regions?d=' + dim)) || [];
      const sig = JSON.stringify(list);
      if (sig === regionSig && !first) return;
      regionSig = sig;
      regions = new Map(list.map((r) => [r[0] + ',' + r[1], r[2]]));
      regionLatest = Math.max(0, ...list.map((r) => r[2]));
      if (layer) layer.redraw();
      drawDiff();
      renderLive();
    } catch (e) {
      if (first) throw e;
    }
  }

  /* ---------- 玩家 ---------- */
  const COLORS = ['#e07a3f', '#3f9be0', '#5bb85b', '#c75bd1', '#d1a33f', '#3fc2b5', '#e05b7a', '#7a7ae0'];
  const colorOf = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const firstChar = (s) => Array.from(String(s))[0] || '?';

  function playerRows() {
    const named = [], anon = [], cnt = new Map();
    (live.players || []).forEach((p) => {
      const yaw = Number.isFinite(p.yaw) ? p.yaw : 0;
      const name = (p.name || '').trim();
      if (!name) { anon.push({ x: p.x, z: p.z, yaw }); return; }
      const n = (cnt.get(name) || 0) + 1; cnt.set(name, n);
      named.push({ key: n === 1 ? 'n:' + name : `n:${name}#${n}`, label: name, anonymous: false, x: p.x, z: p.z, yaw });
    });
    const rows = named.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
    anon.forEach((p, i) => rows.push({ key: 'a:' + (i + 1), label: `玩家 ${i + 1}`, anonymous: true, x: p.x, z: p.z, yaw: p.yaw }));
    return rows;
  }

  function renderMarkers(rows) {
    const seen = new Set();
    const hide = !!shownT;
    rows.forEach((r) => {
      seen.add(r.key);
      let m = markers.get(r.key);
      const html = `<div class="pm${r.anonymous ? ' anon' : ''}${follow === r.key ? ' follow' : ''}">
        <div class="pm-dir" style="transform:rotate(${(r.yaw + 180) % 360}deg)"></div>
        <div class="pm-head" style="background:${colorOf(r.label)}">${esc(firstChar(r.label))}</div>
        <div class="pm-name">${esc(r.label)}</div></div>`;
      if (!m) {
        m = L.marker(ll(r.x, r.z), { icon: L.divIcon({ className: '', html, iconSize: [0, 0] }), keyboard: false, riseOnHover: true });
        m.on('click', () => setFollow(follow === r.key ? null : r.key));
        markers.set(r.key, m);
      } else {
        m.setLatLng(ll(r.x, r.z));
        const el = m.getElement();
        if (el) el.innerHTML = html; else m.setIcon(L.divIcon({ className: '', html, iconSize: [0, 0] }));
      }
      if (hide) { if (map.hasLayer(m)) map.removeLayer(m); } else if (!map.hasLayer(m)) m.addTo(map);
    });
    markers.forEach((m, k) => { if (!seen.has(k)) { map.removeLayer(m); markers.delete(k); } });
    if (pendingFollow && liveLoaded) { const k = pendingFollow; pendingFollow = null; if (seen.has(k)) { setFollow(k, true); return; } }
    if (follow && liveLoaded && !seen.has(follow)) setFollow(null, true);
    if (follow && !hide) { const r = rows.find((x) => x.key === follow); if (r) map.panTo(ll(r.x, r.z), { animate: true, duration: 0.4 }); }
  }

  function renderList(rows) {
    const ul = $('#pList');
    $('#pCount').textContent = rows.length && !shownT ? rows.length : '';
    const empty = (t, d) => { ul.innerHTML = `<li class="map-empty"><b>${t}</b><span>${d}</span></li>`; };
    if (shownT) return empty('回看时不显示玩家', '点时光机里的「回到现在」就能看到在线玩家。');
    if (live.status === 'offline' && !rows.length) return empty('服务器未运行', '地形仍可查看，开服后这里会显示在线玩家。' + (srv && srv.state === 'offline' ? ' 可以去 <a href="server.html">服务器页</a> 一键启动。' : ''));
    if (liveErr === 'hidden') return empty('服主没有公开玩家位置', '地形照常可以查看。');
    if (!rows.length) {
      const others = srv && srv.players && srv.players.online > 0;
      return empty('暂时没有玩家', others ? `服务器里有 ${srv.players.online} 人在线，但不在这个维度。` : '有玩家上线后会显示在这里。');
    }
    ul.innerHTML = '';
    rows.forEach((r) => {
      const li = document.createElement('li');
      li.className = 'map-prow' + (follow === r.key ? ' is-follow' : '');
      li.innerHTML = `<button type="button" class="map-pbtn" title="在地图上找到这名玩家">
          <span class="map-ava${r.anonymous ? ' anon' : ''}" style="background:${colorOf(r.label)}">${r.anonymous ? '?' : esc(firstChar(r.label))}</span>
          <span class="map-pmain"><span class="map-pname">${esc(r.label)}</span><span class="map-pmeta">X ${fmtN(r.x)} · Z ${fmtN(r.z)}</span></span>
        </button>
        <button type="button" class="map-fbtn" aria-pressed="${follow === r.key}" title="${follow === r.key ? '停止跟随' : '跟随：地图随这名玩家移动'}">◎</button>`;
      li.querySelector('.map-pbtn').onclick = () => { map.flyTo(ll(r.x, r.z), Math.max(map.getZoom(), H), { duration: 0.8 }); if (matchMedia('(max-width: 760px)').matches) $('#mapPanel').classList.add('closed'); };
      li.querySelector('.map-fbtn').onclick = () => setFollow(follow === r.key ? null : r.key);
      ul.appendChild(li);
    });
  }

  function setFollow(key, silent) {
    follow = key;
    const note = $('#followNote');
    if (key) {
      const r = playerRows().find((x) => x.key === key);
      note.hidden = false;
      note.innerHTML = `正在跟随 <b>${esc(r ? r.label : '')}</b>，拖动地图即可取消`;
      if (r) map.flyTo(ll(r.x, r.z), Math.max(map.getZoom(), H), { duration: 0.6 });
    } else {
      note.hidden = true;
      if (!silent) toast('已停止跟随');
    }
    renderLive();
  }

  function renderLive() {
    if (!map) return;
    const rows = playerRows();
    renderMarkers(rows);
    renderList(rows);
    renderPill(rows);
  }

  /* 顶部状态胶囊 */
  function renderPill(rows) {
    const el = $('#liveBtn'), tx = $('#liveText');
    const n = rows ? rows.length : 0;
    const dimLabel = (dims.find((d) => d.index === dim) || {}).label || '';
    const where = dims.length > 1 ? `${n} 人在${dimLabel}` : `${n} 人在线`;
    let cls = '', text = '', title = '';
    if (shownT) { cls = 'is-past'; text = '回看 ' + fmtT(shownT); title = '回看时不显示玩家'; }
    else if (liveErr === 'rate') { cls = 'is-warn'; text = '访问太频繁，位置暂停更新'; }
    else if (liveErr === 'network') { cls = 'is-warn'; text = '网络不稳，位置暂停更新'; }
    else if (liveErr === 'hidden') { cls = ''; text = '未公开玩家位置'; }
    else if (live.status === 'offline') { cls = 'is-offline'; text = '服务器未运行'; title = '地形仍可查看'; }
    else if (live.status === 'delayed') { cls = 'is-delayed'; text = '位置有延迟 · ' + where; title = live.updated_at ? `显示的是约 ${ago(live.updated_at)} 的位置（服主设置了延迟显示）` : '服主设置了延迟显示'; }
    else { cls = 'is-live'; text = '实时 · ' + where; title = regionLatest ? '地形更新于 ' + fmtT(regionLatest, true) : ''; }
    el.className = 'map-live ' + cls; tx.textContent = text; el.title = title;
  }

  /* 轮询玩家位置：实时 3 秒、延迟 10 秒、离线 15 秒；出错时退避 */
  let liveTimer = null, liveFail = 0;
  async function pollLive() {
    clearTimeout(liveTimer);
    let next = 3000;
    if (!document.hidden && !shownT) {
      try {
        const d = await api('/api/map/live?d=' + dim);
        live = { players: Array.isArray(d && d.players) ? d.players : [], status: ['live', 'delayed', 'offline'].includes(d && d.status) ? d.status : 'offline', updated_at: (d && d.updated_at) || 0 };
        liveErr = null; liveFail = 0; liveLoaded = true;
        next = live.status === 'live' ? 3000 : live.status === 'offline' ? 15000 : 10000;
      } catch (e) {
        liveFail += 1;
        if (e.status === 403) { liveErr = 'hidden'; live.players = []; next = 60000; }
        else if (e.status === 429) { liveErr = 'rate'; next = Math.max(5, e.retry || 30) * 1000; }
        else { liveErr = 'network'; next = Math.min(60000, 5000 * Math.pow(2, Math.min(liveFail - 1, 3))); }
      }
      renderLive();
    } else next = 5000;
    liveTimer = setTimeout(pollLive, next);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && map) pollLive(); });

  /* 服务器面板状态（用来区分「服务器没开」和「没人在线」） */
  async function pollServer() {
    try { const r = await fetch(API + '/api/status', { cache: 'no-store' }); const s = await r.json(); if (r.ok && !s.error) srv = s; } catch (e) { /* ignore */ }
    if (map) renderList(playerRows());
    setTimeout(pollServer, document.hidden ? 60000 : 20000);
  }

  /* ---------- 坐标读数 / 比例尺 ---------- */
  let pointer = null;
  function readout() {
    if (!map) return;
    const p = pointer || map.getCenter();
    const x = Math.floor(p.lng), z = Math.floor(-p.lat);
    $('#coordK').hidden = !!pointer;
    $('#coordX').textContent = 'X ' + fmtN(x);
    $('#coordZ').textContent = 'Z ' + fmtN(z);
    $('#coordBtn').dataset.xz = `${x} ${z}`;
    /* 比例尺：找一个 1/2/5×10^n 格、不超过 100 像素的长度 */
    const ppb = Math.pow(2, map.getZoom() - H);
    let blocks = 1;
    for (let s = 0; s < 9; s++) [1, 2, 5].forEach((k) => { const b = k * Math.pow(10, s); if (b * ppb <= 100) blocks = Math.max(blocks, b); });
    $('#scaleBar').style.width = Math.max(1, Math.round(blocks * ppb)) + 'px';
    $('#scaleText').textContent = blocks >= 10000 ? `${blocks / 10000} 万格` : `${blocks} 格`;
    $('#zIn').disabled = map.getZoom() >= map.getMaxZoom();
    $('#zOut').disabled = map.getZoom() <= map.getMinZoom();
  }

  /* ---------- 视角写进网址（分享时别人打开就是同一个位置） ---------- */
  function writeHash() {
    if (!map) return;
    const c = map.getCenter();
    const h = `#${Math.round(c.lng)},${Math.round(-c.lat)},${map.getZoom()}` + (follow && follow.startsWith('n:') ? ',' + encodeURIComponent(follow.slice(2)) : '');
    history.replaceState(null, '', location.pathname + location.search + h);
  }
  function readHash() {
    const m = location.hash.slice(1).split(',');
    if (m.length < 3) return null;
    const [x, z, zoom] = m.map(Number);
    if (![x, z, zoom].every(Number.isFinite)) return null;
    return { x, z, zoom, follow: m[3] ? 'n:' + decodeURIComponent(m[3]) : null };
  }

  /* ---------- 按高度查看（只有服主开启、配置里带 y_slice 时出现） ---------- */
  function setupYcut() {
    const dd = dims.find((d) => d.index === dim) || {};
    const ys = dd.y_slice || cfg.y_slice;
    const box = $('#ycut');
    if (!ys || !Number.isFinite(ys.min) || !Number.isFinite(ys.max) || ys.max < ys.min) { box.hidden = true; ymax = null; return; }
    box.hidden = false;
    const key = `rcsk:map:ycut:${dim}`;
    const range = $('#ycutRange');
    range.min = ys.min; range.max = ys.max; range.step = 1;
    try { const v = Number(localStorage.getItem(key)); ymax = Number.isFinite(v) && v >= ys.min && v < ys.max && localStorage.getItem(key) !== null ? v : null; } catch (e) { ymax = null; }
    const show = () => {
      range.value = ymax == null ? ys.max : ymax;
      $('#ycutVal').textContent = ymax == null ? `${ys.max}（全部）` : ymax;
      $('#ycutLabel').textContent = ymax == null ? '全部高度' : `Y ≤ ${ymax}`;
    };
    show();
    $('#ycutBtn').onclick = () => { $('#ycutPop').hidden = !$('#ycutPop').hidden; };
    let t = null;
    range.oninput = () => {
      const v = Number(range.value);
      ymax = v >= ys.max ? null : v; show();
      clearTimeout(t); t = setTimeout(() => { layer && layer.redraw(); try { ymax == null ? localStorage.removeItem(key) : localStorage.setItem(key, ymax); } catch (e) { /* ignore */ } }, 250);
    };
    $('#ycutReset').onclick = () => { ymax = null; show(); layer && layer.redraw(); try { localStorage.removeItem(key); } catch (e) { /* ignore */ } };
  }

  /* ---------- 时光机（只有服主开启时出现） ---------- */
  let frames = [], fIdx = -1, playing = null, diffLayer = null;
  async function setupTime() {
    const box = $('#timeBox');
    if (!cfg.time_machine) { box.hidden = true; return; }
    let tl;
    try { tl = await api('/api/map/timeline?d=' + dim); } catch (e) { box.hidden = true; return; }
    const set = new Set();
    [...(tl.daily || []), ...(tl.epochs || [])].forEach((e) => { if (Number.isFinite(e.t) && (!tl.first || e.t >= tl.first) && (!tl.last || e.t <= tl.last)) set.add(e.t); });
    frames = [...set].sort((a, b) => a - b);
    box.hidden = false;
    const range = $('#tRange');
    if (!frames.length) {
      $('#timePill').innerHTML = '🕘 时光机 <small>还没有记录到任何画面</small>';
      $('#timePill').title = '开启时光机后，地图的变化会从现在开始记录';
      $('#timePill').disabled = true;
      return;
    }
    range.min = 0; range.max = frames.length; range.value = frames.length;   /* 最后一格 = 现在 */
    $('#tFirst').textContent = fmtT(frames[0], true);
    $('#tLast').textContent = '现在';
    $('#timePill').onclick = () => { $('#timePill').hidden = true; $('#timePanel').hidden = false; };
    $('#tFold').onclick = () => { $('#timePanel').hidden = true; $('#timePill').hidden = false; };
    range.oninput = () => goFrame(Number(range.value));
    $('#tPrev').onclick = () => goFrame(Math.max(0, (fIdx < 0 ? frames.length : fIdx) - 1));
    $('#tNext').onclick = () => goFrame(fIdx < 0 ? frames.length : fIdx + 1);
    $('#tNow').onclick = () => { stopPlay(); goFrame(frames.length); };
    $('#tPlay').onclick = () => (playing ? stopPlay() : startPlay());
    $('#tDiff').onchange = drawDiff;
    document.addEventListener('keydown', (e) => {
      if ($('#timePanel').hidden || /input|select|textarea/i.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); $('#tPrev').click(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); $('#tNext').click(); }
    });
  }
  function goFrame(i) {
    const now = i >= frames.length;
    fIdx = now ? -1 : i;
    shownT = now ? null : frames[i];
    $('#tRange').value = now ? frames.length : i;
    $('#tLabel').textContent = now ? '现在' : `第 ${i + 1} / ${frames.length} 帧 · ${fmtT(frames[i], true)}`;
    $('#timePanel').classList.toggle('past', !now);
    layer && layer.redraw();
    drawDiff();
    renderLive();
    if (now) pollLive();
  }
  function startPlay() {
    if (fIdx < 0 || fIdx >= frames.length - 1) goFrame(0);
    $('#tPlay').textContent = '⏸'; $('#tPlay').title = '暂停';
    const step = () => {
      if (fIdx < 0 || fIdx >= frames.length - 1) { stopPlay(); goFrame(frames.length); return; }
      goFrame(fIdx + 1);
      playing = setTimeout(step, 1600 / Number($('#tSpeed').value));
    };
    playing = setTimeout(step, 1600 / Number($('#tSpeed').value));
  }
  function stopPlay() { clearTimeout(playing); playing = null; $('#tPlay').textContent = '▶'; $('#tPlay').title = '播放'; }
  /* 变化高亮：标出「正在看的时刻」到现在之间更新过的区域 */
  function drawDiff() {
    if (diffLayer) { map.removeLayer(diffLayer); diffLayer = null; }
    if (!map || !shownT || !$('#tDiff').checked) return;
    diffLayer = L.layerGroup();
    regions.forEach((ver, k) => {
      if (ver <= shownT) return;
      const [x, z] = k.split(',').map(Number);
      L.rectangle([ll(x * 512, z * 512), ll((x + 1) * 512, (z + 1) * 512)], { className: 'map-diff-rect', weight: 1, fillOpacity: 0.15, interactive: false }).addTo(diffLayer);
    });
    diffLayer.addTo(map);
  }

  /* ---------- 头部按钮 ---------- */
  function setupHeader() {
    const dd = dims.find((d) => d.index === dim) || dims[0] || {};
    const t = (cfg.title || '在线地图') + (dims.length > 1 ? ` · ${dd.label || ''}` : '');
    $('#mapTitle').textContent = t;
    document.title = `${t} · 在线地图 · 重生之搞机之王`;
    if (dims.length > 1) {
      const go = (v) => { location.href = location.pathname + '?d=' + v; };
      if (dims.length <= 4 && innerWidth > 760) {
        const seg = $('#dimSeg'); seg.hidden = false;
        seg.innerHTML = dims.map((d) => `<button type="button" data-d="${d.index}" aria-pressed="${d.index === dim}">${esc(d.label)}</button>`).join('');
        seg.onclick = (e) => { const b = e.target.closest('[data-d]'); if (b && Number(b.dataset.d) !== dim) go(b.dataset.d); };
      } else {
        const sel = $('#dimSel'); sel.hidden = false;
        sel.innerHTML = dims.map((d) => `<option value="${d.index}">${esc(d.label)}</option>`).join('');
        sel.value = dim; sel.onchange = () => go(sel.value);
      }
    }
  }
  /* ---------- 纬度定位：输入 Z，地图移动到该纬度（保持当前经度 X） ---------- */
  function setupGoto() {
    const group = $('#gotoGroup');
    if (!group) return;
    const inp = $('#latIn'), btn = $('#gotoBtn');
    const move = () => {
      if (!map) return;
      const v = Number(inp.value);
      if (!Number.isFinite(v) || inp.value.trim() === '') { toast('请输入一个纬度（Z 坐标）数字', 'warn'); return; }
      if (Math.abs(v) > 30000000) { toast('纬度超出世界范围了', 'warn'); return; }
      const c = map.getCenter();
      map.flyTo(ll(c.lng, -v), Math.max(map.getZoom(), map.getMinZoom()), { duration: 0.8 });
      toast(`已移动到纬度 Z ${fmtN(Math.round(v))}`, 'ok');
    };
    btn.addEventListener('click', move);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); move(); } });
    /* 输入框里默认显示当前纬度，方便直接改 */
    const sync = () => { if (map && inp.value === '') inp.placeholder = '纬度 Z ' + Math.round(-map.getCenter().lat); };
    map && map.on('move', sync);
  }

  $('#shareBtn').addEventListener('click', async () => {
    writeHash();
    const url = location.href;
    const title = `来看看「${(cfg && cfg.title) || '重生之搞机之王'}」的在线地图`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, text: title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    toast((await copyText(url)) ? '链接已复制，发给朋友就能看' : '复制失败，请手动复制地址栏里的链接', 'ok');
  });
  const page = $('#mapPage');
  function setFs(on) {
    document.body.classList.toggle('map-immersive', on);
    $('#fsBtn').setAttribute('aria-pressed', String(on));
    $('#fsText').textContent = on ? '退出全屏' : '全屏';
    setTimeout(() => map && map.invalidateSize(), 60);
  }
  $('#fsBtn').addEventListener('click', async () => {
    const on = !document.body.classList.contains('map-immersive');
    if (on) { try { if (page.requestFullscreen) await page.requestFullscreen(); } catch (e) { /* iOS 不支持也没关系，用沉浸模式 */ } setFs(true); }
    else { try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { /* ignore */ } setFs(false); }
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('map-immersive')) setFs(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('map-immersive') && !document.fullscreenElement) setFs(false); });

  $('#panelToggle').addEventListener('click', () => {
    const p = $('#mapPanel'); p.classList.toggle('closed');
    $('#panelToggle').setAttribute('aria-expanded', String(!p.classList.contains('closed')));
  });
  if (matchMedia('(max-width: 760px)').matches) $('#mapPanel').classList.add('closed');
  $('#coordBtn').addEventListener('click', async () => {
    const t = $('#coordBtn').dataset.xz; if (!t) return;
    toast((await copyText(t)) ? '已复制坐标 ' + t : '复制失败', 'ok');
  });

  /* ---------- 启动 ---------- */
  async function init() {
    showState('正在打开地图…', '');
    try { cfg = await api('/api/map'); }
    catch (e) {
      if (e.status === 404) return showState('这个地图链接不存在或已关闭', '可能是服主关闭了分享，或者换了新链接。', { err: true });
      if (e.status === 429) return showState('访问太频繁', '看这张地图的人有点多，稍等一下就好。', { err: true, retry: init, wait: Math.max(5, e.retry || 30) });
      if (e.status === 0) return showState('网络连接断开了', '连上网络后会自动重试。', { err: true, retry: init, wait: 10 });
      return showState('地图暂时打不开', '请检查网络后重试，或者过一会儿再来。', { err: true, retry: init, wait: 20 });
    }
    dims = cfg.dims || [];
    if (!dims.length) return showState('这张地图暂时没有可看的内容', '服主还没有公开任何维度，过一会儿再来看看。', { err: true });
    const q = Number(new URLSearchParams(location.search).get('d'));
    dim = dims.some((d) => d.index === q) ? q : dims[0].index;
    setupHeader();

    const minZ = Math.max(0, H - Math.max(cfg.min_zoom, cfg.max_zoom));
    const maxN = H - Math.min(cfg.min_zoom, cfg.max_zoom);
    map = L.map('map', { crs: CRS, minZoom: minZ, maxZoom: H + EXTRA, zoomSnap: 1, zoomControl: false, attributionControl: true, worldCopyJump: false, keyboard: true });
    map.attributionControl.setPrefix(false).addAttribution('地图数据 © <a href="https://minekuai.com" target="_blank" rel="noopener">麦块联机</a>');
    const c = (dims.find((d) => d.index === dim) || dims[0]).center || { x: 0, z: 0 };
    const hv = readHash();
    map.setView(hv ? ll(hv.x, hv.z) : ll(c.x, c.z), hv ? Math.min(H + EXTRA, Math.max(minZ, hv.zoom)) : H + 1);

    try { await loadRegions(true); }
    catch (e) {
      map.remove(); map = null;
      if (e.status === 429) return showState('访问太频繁', '看这张地图的人有点多，稍等一下就好。', { err: true, retry: init, wait: Math.max(5, e.retry || 30) });
      return showState('地图数据暂时取不到', '稍后会自动重试。', { err: true, retry: init, wait: 15 });
    }
    setupYcut();
    layer = new Tiles('', { tileSize: TILE, noWrap: true, minNativeZoom: minZ, maxNativeZoom: maxN, maxZoom: H + EXTRA, minZoom: minZ, keepBuffer: 2, className: 'map-tile', updateWhenIdle: false, updateWhenZooming: false });
    layer.addTo(map);
    if (!regions.size) showState('这里还没有可以显示的地形', '有人进服跑一跑之后才会生成。', { err: true });
    else hideState();

    map.on('mousemove', (e) => { pointer = e.latlng; readout(); });
    map.on('mouseout', () => { pointer = null; readout(); });
    map.on('move zoomend', readout);
    map.on('moveend', writeHash);
    map.on('dragstart', () => { if (follow) setFollow(null); });
    $('#zIn').onclick = () => map.zoomIn();
    $('#zOut').onclick = () => map.zoomOut();
    $('#zFit').onclick = () => { const b = regionBounds(); if (b) map.fitBounds(b, { padding: [30, 30] }); };
    setupGoto();
    readout();

    if (hv && hv.follow) pendingFollow = hv.follow;
    /* 站内搜索跳转（只改了 # 后面的部分）：移动地图 / 跟随玩家 */
    addEventListener('hashchange', () => {
      const h = readHash(); if (!h) return;
      if (follow) setFollow(null, true);
      map.setView(ll(h.x, h.z), Math.min(H + EXTRA, Math.max(map.getMinZoom(), h.zoom)));
      if (h.follow) { if (liveLoaded) { pendingFollow = null; const r = playerRows().find((x) => x.key === h.follow); if (r) setFollow(h.follow, true); } else pendingFollow = h.follow; }
    });
    pollLive();
    pollServer();
    setupTime();
    setInterval(() => { if (!document.hidden && !shownT) loadRegions(false); }, 30000);
  }
  init();
})();
