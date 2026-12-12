/* ============================================================
 * 在线地图：自己用 Leaflet 画麦块联机的公开地图
 * - 地图配置 / 区域列表 / 玩家位置：经 mcserver Worker 转发（麦块公开 API 没开 CORS）
 * - 瓦片图片：浏览器直接从 api.minekuai.cn 加载
 * 不用 iframe 是因为麦块主站有人机验证，放进别的网站里会被浏览器拦掉 Cookie、一直刷新
 * ============================================================ */
(function () {
  'use strict';
  const API = 'https://mcapi.web-tools.top';
  const H = 10;          /* 缩放等级 10 时 1 格 = 1 像素 */
  const TILE = 512;      /* 一张瓦片 512 像素 */
  const EXTRA = 2;       /* 允许再放大 2 级 */
  const $ = (s) => document.querySelector(s);
  const loading = $('#mapLoading');

  if (!window.L) { loading.innerHTML = '<span>地图组件没加载出来，请刷新页面</span>'; return; }

  const CRS = L.Util.extend({}, L.CRS.Simple, {
    scale: (z) => Math.pow(2, z - H),
    zoom: (s) => Math.log(s) / Math.LN2 + H,
  });
  const ll = (x, z) => L.latLng(-z, x);

  const getJSON = async (p) => {
    const r = await fetch(API + p, { cache: 'no-store' });
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || 'HTTP ' + r.status);
    return d.data;
  };

  let cfg = null, dim = 0, map = null, layer = null;
  let regions = new Map();       /* "rx,rz" -> version */
  let regionSig = '';
  const markers = new Map();
  let follow = null;

  /* 某张瓦片覆盖了哪些区域：tz 级瓦片覆盖 2^tz × 2^tz 个区域，取最新版本号做缓存刷新 */
  function tileVersion(tz, x, y) {
    const n = 1 << tz;
    if (n * n <= regions.size) {
      let v = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const k = regions.get((x * n + i) + ',' + (y * n + j)); if (k > v) v = k; }
      return v;
    }
    let v = 0;
    regions.forEach((ver, key) => {
      const [rx, rz] = key.split(',').map(Number);
      if (Math.floor(rx / n) === x && Math.floor(rz / n) === y && ver > v) v = ver;
    });
    return v;
  }

  const Tiles = L.TileLayer.extend({
    getTileUrl(c) {
      const tz = H - c.z;
      const v = tileVersion(tz, c.x, c.y);
      if (!v) return 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      const path = cfg.tile_url.replace('{slug}', '').replace('{d}', dim).replace('{z}', tz).replace('{x}', c.x).replace('{y}', c.y);
      return (cfg.tile_base || 'https://api.minekuai.cn') + path + '?v=' + v;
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
      const list = await getJSON('/api/map/regions?d=' + dim);
      const sig = JSON.stringify(list);
      if (sig === regionSig && !first) return;
      regionSig = sig;
      regions = new Map((list || []).map((r) => [r[0] + ',' + r[1], r[2]]));
      const latest = Math.max(0, ...(list || []).map((r) => r[2]));
      $('#mapUpd').textContent = latest ? '地图更新于 ' + new Date(latest * 1000).toLocaleString('zh-CN', { hour12: false }) : '地图还没有数据';
      if (layer) layer.redraw();
      if (first) {
        const b = regionBounds();
        if (b) map.setMaxBounds(b.pad(0.5));
        if (!regions.size) loading.innerHTML = '<span>地图还没有数据</span><span class="dim" style="font-size:12.5px">有人进服跑一跑之后才会生成</span>';
      }
    } catch (e) {
      if (first) loading.innerHTML = '<span>地图数据读取失败</span><span class="dim" style="font-size:12.5px">可以点右上角「麦块原版地图」看看</span>';
    }
  }

  /* ---------- 玩家 ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function loadLive() {
    try {
      const live = await getJSON('/api/map/live?d=' + dim);
      const ps = (live && live.players) || [];
      const seen = new Set();
      let anon = 0;
      ps.forEach((p) => {
        const name = p.name || ('玩家 ' + (++anon));
        seen.add(name);
        const pos = ll(p.x, p.z);
        let m = markers.get(name);
        if (!m) {
          m = L.marker(pos, { icon: L.divIcon({ className: '', html: `<div class="pmark"><b>${esc(name)}</b><i></i></div>`, iconSize: [0, 0] }), keyboard: false }).addTo(map);
          markers.set(name, m);
        } else m.setLatLng(pos);
        m._p = p;
      });
      markers.forEach((m, k) => { if (!seen.has(k)) { map.removeLayer(m); markers.delete(k); } });
      $('#pCount').textContent = ps.length;
      const list = $('#pList');
      if (!ps.length) list.innerHTML = '<p class="dim">现在没人在这个维度</p>';
      else {
        list.innerHTML = '';
        markers.forEach((m, name) => {
          const b = document.createElement('button');
          b.innerHTML = `<span>${esc(name)}</span><small>${Math.round(m._p.x)}, ${Math.round(m._p.z)}</small>`;
          b.onclick = () => { follow = name; map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 10)); };
          list.appendChild(b);
        });
      }
      if (follow && markers.has(follow)) map.panTo(markers.get(follow).getLatLng(), { animate: true });
    } catch (e) { /* 下一轮再试 */ }
  }

  /* ---------- 服务器状态 ---------- */
  const TXT = { running: '服务器在线', starting: '服务器启动中', stopping: '服务器正在关闭', offline: '服务器已关闭 · 地图不更新' };
  async function pollStatus() {
    const pill = $('#mapPill');
    try {
      const r = await fetch(API + '/api/status', { cache: 'no-store' });
      const s = await r.json();
      if (!r.ok || s.error) throw new Error();
      const n = s.state === 'running' && s.players ? ` · ${s.players.online || 0} 人在线` : '';
      pill.className = 'status-pill ' + (s.state === 'running' ? 'ok' : s.state === 'offline' ? 'warn' : '');
      pill.innerHTML = `<i class="dot"></i><span>${TXT[s.state] || '状态未知'}${n}</span>` + (s.state === 'offline' ? ' <a href="server.html" style="margin-left:4px">去启动 →</a>' : '');
    } catch (e) {
      pill.className = 'status-pill'; pill.innerHTML = '<i class="dot"></i><span>状态读取失败</span>';
    }
  }

  /* ---------- 启动 ---------- */
  async function init() {
    try { cfg = await getJSON('/api/map'); }
    catch (e) { loading.innerHTML = '<span>地图读取失败</span><span class="dim" style="font-size:12.5px">可以点右上角「麦块原版地图」看看</span>'; return; }
    const dims = cfg.dims || [{ index: 0, label: '主世界', center: { x: 0, z: 0 } }];
    const q = Number(new URLSearchParams(location.search).get('d'));
    dim = dims.some((d) => d.index === q) ? q : dims[0].index;
    if (dims.length > 1) {
      const sel = $('#dimSel'); sel.hidden = false;
      sel.innerHTML = dims.map((d) => `<option value="${d.index}">${esc(d.label)}</option>`).join('');
      sel.value = dim;
      sel.onchange = () => { location.search = '?d=' + sel.value; };
    }
    const c = (dims.find((d) => d.index === dim) || dims[0]).center || { x: 0, z: 0 };
    const minZ = Math.max(0, H - Math.max(cfg.min_zoom, cfg.max_zoom));
    const maxN = H - Math.min(cfg.min_zoom, cfg.max_zoom);
    map = L.map('map', { crs: CRS, minZoom: minZ, maxZoom: H + EXTRA, zoomSnap: 1, attributionControl: true, worldCopyJump: false });
    map.attributionControl.setPrefix(false).addAttribution('地图 © <a href="https://minekuai.com" target="_blank" rel="noopener">麦块联机</a>');
    map.setView(ll(c.x, c.z), H + 1);
    await loadRegions(true);
    layer = new Tiles('', { tileSize: TILE, noWrap: true, minNativeZoom: minZ, maxNativeZoom: maxN, maxZoom: H + EXTRA, minZoom: minZ, keepBuffer: 2, className: 'map-tile', updateWhenIdle: false });
    layer.on('load', () => { if (regions.size) loading.style.display = 'none'; });
    layer.addTo(map);
    setTimeout(() => { if (regions.size) loading.style.display = 'none'; }, 6000);
    map.on('mousemove', (e) => { $('#coord').textContent = `x ${Math.floor(e.latlng.lng)}, z ${Math.floor(-e.latlng.lat)}`; });
    map.on('dragstart', () => { follow = null; });
    loadLive();
    setInterval(() => { if (!document.hidden) loadLive(); }, 5000);
    setInterval(() => { if (!document.hidden) loadRegions(false); }, 30000);
  }

  $('#panelToggle').addEventListener('click', () => {
    const p = $('#mapPanel'); p.classList.toggle('closed');
    $('#panelToggle').setAttribute('aria-expanded', String(!p.classList.contains('closed')));
  });
  if (matchMedia('(max-width: 640px)').matches) $('#mapPanel').classList.add('closed');

  init();
  pollStatus();
  setInterval(() => { if (!document.hidden) pollStatus(); }, 15000);
})();
