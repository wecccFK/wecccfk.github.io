/* ===== 共享脚本：主题切换（方块扩张）· 全局搜索 · 贡献者 · 滚动动效 ===== */
(function(){
"use strict";
const REPO = "benshaokkkkk/MC-CODE";
const THEME_KEY = "rcsk-theme";

/* ---------- 主题 ---------- */
window.__applyTheme = function(t){
  document.documentElement.dataset.theme = t;
  try{ localStorage.setItem(THEME_KEY, t); }catch(e){}
  const btn = document.getElementById("themeBtn");
  if(btn) btn.textContent = t === "dark" ? "☀️" : "🌙";
};
window.__applyTheme(document.documentElement.dataset.theme || "dark");

function pixelAvatar(letter){
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="#8a5a20"/><text x="25" y="34" font-size="24" font-family="monospace" font-weight="bold" fill="#fff" text-anchor="middle">${letter}</text></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
window.__pixelAvatar = pixelAvatar;

/* 方块扩张式切换 */
function blockySwitch(x, y){
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  if(matchMedia("(prefers-reduced-motion: reduce)").matches){ __applyTheme(next); return; }
  const bg = next === "light" ? "#f3e7c9" : "#1c1610";
  const accent = next === "light" ? "#e2701a" : "#ffb84d";
  const cell = 54;
  const cols = Math.ceil(innerWidth / cell), rows = Math.ceil(innerHeight / cell);
  const ov = document.createElement("div");
  ov.id = "themeReveal";
  ov.style.gridTemplateColumns = `repeat(${cols},1fr)`;
  ov.style.gridTemplateRows = `repeat(${rows},1fr)`;
  const maxD = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) || 1;
  const frag = document.createDocumentFragment();
  for(let r = 0; r < rows; r++) for(let c = 0; c < cols; c++){
    const d = document.createElement("div");
    const cx = c * cell + cell / 2, cy = r * cell + cell / 2;
    d.style.transitionDelay = `${Math.round(Math.hypot(cx - x, cy - y) / maxD * 400)}ms`;
    d.style.background = (r + c) % 2 === 0 ? bg : accent;
    frag.appendChild(d);
  }
  ov.appendChild(frag);
  document.body.appendChild(ov);
  requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add("go")));
  setTimeout(() => {
    __applyTheme(next);
    ov.classList.add("fade");
    setTimeout(() => ov.remove(), 620);
  }, 690);
}
document.getElementById("themeBtn")?.addEventListener("click", e =>
  blockySwitch(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2));

/* ---------- 全局搜索 ---------- */
const PAGES = [
  {g:"页面", t:"首页", d:"特性 · 画廊 · FAQ", url:"index.html", k:"home 首页 主页 特性 画廊"},
  {g:"页面", t:"模组图鉴", d:"全部模组浏览与筛选", url:"mods.html", k:"mods 模组 图鉴 列表 机械"},
  {g:"页面", t:"更新日志", d:"版本历史 · 自动同步 Releases", url:"changelog.html", k:"changelog 更新 日志 版本 release"},
  {g:"页面", t:"下载整合包", d:"mrpack 下载 · 安装教程", url:"download.html", k:"download 下载 安装 mrpack PCL2 HMCL"},
  {g:"页面", t:"常见问题 FAQ", d:"配置 · 光影 · 材质包 · 存档", url:"index.html#faq", k:"faq 问题 帮助 配置 光影 材质包 存档"},
];
const FAQ = [
  {t:"最低配置要求是多少？", d:"建议 4 核 + 8GB 内存，核显也能流畅运行", url:"index.html#faq"},
  {t:"光影怎么开？会闪退吗？", d:"内置 Colorwheel，光影与 Create 渲染完全兼容", url:"index.html#faq"},
  {t:"材质包去哪里下载？", d:"零雾构想 / cym PBR / CozyUI 需自行下载", url:"index.html#faq"},
  {t:"1.0.0 的存档能继续玩吗？", d:"能，1.1.0-by 不改变玩法与存档结构", url:"index.html#faq"},
  {t:"启动时下载模组很慢？", d:"PCL2 可切换 Modrinth 镜像下载源", url:"index.html#faq"},
  {t:"遇到问题去哪反馈？", d:"GitHub 仓库 Issues 提交反馈", url:"index.html#faq"},
].map(x => ({g:"FAQ", url:x.url, k:"", ...x}));
let VERSIONS = null;
async function loadVersions(){
  if(VERSIONS) return VERSIONS;
  try{
    const res = await fetch("https://api.github.com/repos/"+REPO+"/releases?per_page=30");
    if(res.ok){
      const list = await res.json();
      VERSIONS = list.map(r=>({g:"版本", t:r.tag_name,
        d:(r.published_at?r.published_at.slice(0,10):"")+(r.prerelease?" · 预发布":""),
        url:"changelog.html", k:r.tag_name}));
    }
  }catch(e){}
  if(!VERSIONS){
    try{
      const res=await fetch("site_data.json?t="+Date.now());
      if(res.ok){ const d=await res.json();
        VERSIONS=(d.releases||[]).map(r=>{const dd=r.published_at?new Date(r.published_at):null;const ds=dd?dd.getFullYear()+"-"+String(dd.getMonth()+1).padStart(2,"0")+"-"+String(dd.getDate()).padStart(2,"0"):(r.date||"");return {g:"版本",t:r.tag,d:ds,url:"changelog.html",k:r.tag};});
      }
    }catch(e){}
  }
  return VERSIONS||[];
}

/* ---------- 模组数据：实时拉取 MC-CODE 仓库清单，失败回退本地快照 ---------- */
window.__classifyMod = function(m){
  const n = (m.name||"") + (m.file||"");
  if(/钠|锂|FerriteCore|ModernFix|Lithium|ImmediatelyFast|Clumps|实体渲染|Sodium/i.test(n)) return "性能优化";
  if(/JEI|小地图|世界地图|苹果皮|键位冲突|输入法|鼠标手势|玉|Jade|Cozy|渲染机制优化|transition/i.test(n)) return "界面显示";
  if(/FTB|ftb/.test(n)) return "FTB 系列";
  if(/architectury|cloth|curios|kotlin|KotlinForForge|mezz|Searchables|犀牛|Rhino|kubejs|KubeJS|Flywheel|flywheel|ponder|Ponder|Polymorph|配方多态|Colorwheel|色轮/i.test(n)) return "前置库";
  return "机械生态";
};
let MODS = null;
const __modsCache = {};
window.__loadMods = async function(branch){
  branch = branch || "main";
  if(__modsCache[branch]) return __modsCache[branch];
  let out = [];
  try{
    const res = await fetch("https://raw.githubusercontent.com/benshaokkkkk/MC-CODE/refs/heads/"
      + encodeURIComponent(branch) + "/source/mods.manifest.json");
    if(res.ok){
      const man = await res.json();
      out = (man.mods||[]).map(m => ({
        name:m.name, file:(m.file||"").replace("mods/",""),
        src:m.source==="bundled"?"内置":"Modrinth",
        url:m.url||"", cat:__classifyMod({name:m.name,file:m.file}),
      }));
    }
  }catch(e){}
  /* 仅 main 分支失败时回退到本地构建快照 */
  if(!out.length && branch === "main"){
    try{
      const res = await fetch("mods_data.json?t="+Date.now());
      out = res.ok ? await res.json() : [];
    }catch(e){ out = []; }
  }
  __modsCache[branch] = out;
  return out;
};

let INDEX = null;
async function buildIndex(){
  if(INDEX) return INDEX;
  const [mods, versions] = await Promise.all([loadMods(), loadVersions()]);
  INDEX = [
    ...PAGES,
    ...FAQ,
    ...versions,
    ...mods.map(m => ({g:"模组", t:m.name, d:m.file, k:(m.cat||"")+" "+(m.src||""),
      url:"mods.html?q=" + encodeURIComponent(m.name)})),
  ];
  return INDEX;
}

const ov = document.createElement("div");
ov.id = "searchOverlay"; ov.hidden = true;
ov.innerHTML = `<div id="searchPanel" class="panel">
  <div style="display:flex;gap:10px;align-items:center">
    <input id="searchInput" placeholder="搜索模组 / 页面 / FAQ / 版本…" autocomplete="off">
    <button class="fbtn" id="searchClose">✕</button>
  </div>
  <div id="searchResults"></div>
  <div class="srchhint">↑↓ 选择 · Enter 跳转 · Esc 关闭 · Ctrl+K 呼出</div>
</div>`;
document.body.appendChild(ov);

const input = ov.querySelector("#searchInput");
const box = ov.querySelector("#searchResults");
let items = [], sel = 0, shown = [];

function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;"); }
function render(q){
  const s = q.trim().toLowerCase();
  shown = s ? items.filter(it =>
    (it.t + " " + (it.d||"") + " " + (it.k||"")).toLowerCase().includes(s)).slice(0, 24) : [];
  if(!s){ box.innerHTML = `<p class="srchhint">输入关键词开始搜索，支持 模组名 / 页面 / FAQ / 版本号</p>`; return; }
  let html = "", lastG = null;
  shown.forEach((it, i) => {
    if(it.g !== lastG){ html += `<div class="sgroup">${it.g}</div>`; lastG = it.g; }
    html += `<a class="sres${i === sel ? " sel" : ""}" href="${it.url}" data-i="${i}">
      <span class="t">${esc(it.t)}</span><span class="d">${esc(it.d||"")}</span></a>`;
  });
  box.innerHTML = html || `<p class="srchhint">没有匹配的结果…</p>`;
}
async function openSearch(){
  ov.hidden = false;
  input.value = ""; sel = 0; shown = [];
  items = await buildIndex();
  render(""); input.focus();
}
function closeSearch(){ ov.hidden = true; }
function move(d){
  if(!shown.length) return;
  sel = (sel + d + shown.length) % shown.length;
  render(input.value);
  box.querySelector(".sel")?.scrollIntoView({block:"nearest"});
}
document.getElementById("searchBtn")?.addEventListener("click", openSearch);
ov.querySelector("#searchClose").addEventListener("click", closeSearch);
ov.addEventListener("click", e => { if(e.target === ov) closeSearch(); });
input.addEventListener("input", () => { sel = 0; render(input.value); });
input.addEventListener("keydown", e => {
  if(e.key === "ArrowDown"){ e.preventDefault(); move(1); }
  else if(e.key === "ArrowUp"){ e.preventDefault(); move(-1); }
  else if(e.key === "Enter"){
    const it = shown[sel]; if(it) location.href = it.url;
  }
});
document.addEventListener("keydown", e => {
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"){ e.preventDefault(); ov.hidden ? openSearch() : closeSearch(); }
  else if(e.key === "Escape" && !ov.hidden) closeSearch();
  else if(e.key === "/" && ov.hidden && !e.target.matches("input,textarea")){ e.preventDefault(); openSearch(); }
});

/* ---------- 贡献者（仅首页） ---------- */
const cgrid = document.getElementById("contribGrid");
if(cgrid){
  const FALLBACK = [
    {login:"wecccFK", sub:"网站建设与发布", url:"https://github.com/wecccFK",
     avatar:"https://avatars.githubusercontent.com/u/177392384?v=4"},
    {login:"benshaokkkkk", sub:"作者 · 仓库所有者", url:"https://github.com/benshaokkkkk",
     bili:"https://space.bilibili.com/3493107360336704", avatar:"https://avatars.githubusercontent.com/u/168234660?v=4"},
    {login:"AI Assistant", sub:"特邀 · by版本 性能优化", url:null, avatar:null},
  ];
  function renderContrib(list, live){
    cgrid.innerHTML = list.map(c => {
      const inner = c.avatar
        ? `<img src="${c.avatar}" alt="" onerror="this.outerHTML=__pixelAvatar('${esc(c.login[0].toUpperCase())}')">`
        : `<span class="cavatar">${esc(c.login[0].toUpperCase())}</span>`;
      const extra = c.contributions ? `<small>${c.contributions} 次提交</small>` : "";
      const biliLink = c.bili ? `<small><a class="bili-link" href="${c.bili}" target="_blank" rel="noopener">B站主页 ↗</a></small>` : "";
      if(c.bili && c.url) return `<span class="ccard panel">
        ${inner}<span><b><a href="${c.url}" target="_blank" rel="noopener">${esc(c.login)}</a></b><small>${esc(c.sub)}</small>${extra}${biliLink}</span></span>`;
      return `<a class="ccard panel" ${c.url ? `href="${c.url}" target="_blank" rel="noopener"` : ""}>
        ${inner}<span><b>${esc(c.login)}</b><small>${esc(c.sub)}</small>${extra}</span></a>`;
    }).join("");
    document.getElementById("contribNote").textContent = live
      ? "✅ 实时同步自 GitHub Contributors API" : "静态列表（预览环境无外网，部署后自动实时同步）";
  }
  renderContrib(FALLBACK, false);
  fetch(`https://api.github.com/repos/${REPO}/contributors?per_page=50`)
    .then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(list => {
      if(!Array.isArray(list) || !list.length) throw 0;
      renderContrib(list.map(c => ({
        login:c.login, url:c.html_url, avatar:c.avatar_url, contributions:c.contributions,
        sub: c.login === "wecccFK" ? "网站建设与发布" : (c.login === "benshaokkkkk" ? "作者 · 仓库所有者" : "仓库贡献者"),
        bili: c.login === "benshaokkkkk" ? "https://space.bilibili.com/3493107360336704" : null,
      })), true);
    }).catch(() => {});
}

/* ---------- 滚动浮现 ---------- */
const io2 = new IntersectionObserver(es => es.forEach(e => {
  if(e.isIntersecting){ e.target.classList.add("show"); io2.unobserve(e.target); }
}), {threshold:.12});
document.querySelectorAll(".rv").forEach(el => io2.observe(el));

/* ---------- 数字滚动（首页统计） ---------- */
const io1 = new IntersectionObserver(es => es.forEach(e => {
  if(!e.isIntersecting) return; io1.unobserve(e.target);
  const el = e.target, n = +el.dataset.n, t0 = performance.now();
  (function tick(t){
    const p = Math.min((t - t0) / 900, 1);
    el.textContent = Math.round(n * (1 - Math.pow(1 - p, 3)));
    if(p < 1) requestAnimationFrame(tick);
  })(t0);
}), {threshold:.6});
document.querySelectorAll(".stat b").forEach(el => io1.observe(el));

/* ---------- 导航高亮 ---------- */
const here = location.pathname.split("/").pop() || "index.html";
document.querySelectorAll("nav a.l").forEach(a => {
  const href = a.getAttribute("href");
  const p = href.split("#")[0];
  if(p && p === here && !href.includes("#")) a.classList.add("on");
});
})();

/* ---------- AI 助手「大鹏鸟」（全站悬浮，代理: packmate Worker） ---------- */
const CHAT_URL = "https://chat.web-tools.top"; /* packmate Worker（Cloudflare） */
(function(){
  if(CHAT_URL.includes("CHANGEME")) return; /* Worker 未部署前不激活 */
  if(document.getElementById("chatFab")) return;

  const fab=document.createElement("button");
  fab.id="chatFab"; fab.className="chat-fab"; fab.title="AI 助手 大鹏鸟"; fab.textContent="🦅";
  document.body.appendChild(fab);

  const panel=document.createElement("div");
  panel.id="chatPanel"; panel.className="chat-panel"; panel.hidden=true;
  panel.innerHTML=`
    <div class="chat-head"><b>🦅 大鹏鸟 · AI 助手</b><span class="tag brass" id="chatStatus">连接中…</span>
      <button class="chat-x" id="chatClose" title="关闭">✕</button></div>
    <div class="chat-msgs" id="chatMsgs"></div>
    <div class="chat-chips" id="chatChips"></div>
    <div class="chat-input"><input id="chatText" maxlength="300" placeholder="问点什么…（Enter 发送）"><button class="chat-send" id="chatSend">➤</button></div>`;
  document.body.appendChild(panel);

  const msgs=panel.querySelector("#chatMsgs"), status=panel.querySelector("#chatStatus"),
        input=panel.querySelector("#chatText"), hist=[];
  const CHIPS=["最低配置？","怎么安装？","最新版本？","有哪些模组？"];
  panel.querySelector("#chatChips").innerHTML=CHIPS.map(c=>`<button class="chip" data-q="${c}">${c}</button>`).join("");

  const scroll=()=>{ msgs.scrollTop=msgs.scrollHeight; };
  const bubble=(who,text)=>{
    const b=document.createElement("div");
    b.className="chat-bubble "+(who==="me"?"chat-me":"chat-bot");
    b.textContent=text||""; msgs.appendChild(b); scroll(); return b;
  };
  /* 富文本：AI 回复里的链接 → 像素按钮（先转义防注入，再识别 URL） */
  const _esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const _label=u=>{
    if(/\.mrpack([?#]|$)/i.test(u)) return "⬇ 直接下载整合包";
    if(/(wecccfk\.github\.io|mc\.web-tools\.top)\/mods\.html/i.test(u)) return "模组图鉴 ↗";
    if(/(wecccfk\.github\.io|mc\.web-tools\.top)\/download\.html/i.test(u)) return "下载页 ↗";
    if(/(wecccfk\.github\.io|mc\.web-tools\.top)\/changelog\.html/i.test(u)) return "更新日志 ↗";
    if(/^https:\/\/wecccfk\.github\.io\/?$/i.test(u)) return "官网首页 ↗";
    if(/^https:\/\/mc\.web-tools\.top\/?$/i.test(u)) return "官网镜像 ↗";
    if(/github\.com\/[^/]+\/[^/]+\/releases/i.test(u)) return "Releases 页 ↗";
    if(/github\.com\/[^/]+\/[^/]+\/issues/i.test(u)) return "去 Issues 反馈 ↗";
    if(/space\.bilibili\.com/i.test(u)) return "B站主页 ↗";
    return "打开链接 ↗";
  };
  function renderRich(el, text){
    let html=_esc(text||"");
    /* Markdown 链接 [文字](url) → 按钮 */
    html=html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (mm,t,u)=>`\u0000L|${t}|${u}\u0000`);
    /* 裸 URL → 按钮（排除中文标点尾部；句尾 ASCII 点按是否为域名/扩展名判断） */
    html=html.replace(/https?:\/\/[^\s<>"'）」』。，；！？、]+/g, mm=>{
      const u=mm.replace(/[.,;:!?)\]]+$/, ""); /* 句尾 ASCII 标点一律是句子的一部分，剥离 */
      return `\u0000L|${_label(u)}|${u}\u0000`;
    });
    html=html.replace(/\u0000L\|([^|\u0000]+)\|([^\u0000]+)\u0000/g,
      (mm,t,u)=>`<a class="chat-link" href="${u}" target="_blank" rel="noopener noreferrer"${/\.mrpack([?#]|$)/i.test(u)?' download':''}>${t}</a>`);
    el.innerHTML=html; scroll();
  }
  bubble("bot","你好！我是整合包官网助手大鹏鸟 🦅\n版本、安装、模组、配置都可以问我～");

  /* 连接状态探测 */
  fetch(CHAT_URL+"/health").then(r=>r.ok?(status.textContent="✅ 已连接",status.className="tag green")
                                       :Promise.reject()).catch(()=>{ status.textContent="⚠️ 暂不可用"; status.className="tag red"; });

  const toggle=v=>{ panel.hidden=typeof v==="boolean"?v:!panel.hidden;
    if(!panel.hidden){ input.focus(); scroll(); } };
  fab.addEventListener("click",()=>toggle());
  panel.querySelector("#chatClose").addEventListener("click",()=>toggle(true));
  panel.querySelectorAll(".chip").forEach(ch=>ch.addEventListener("click",()=>{ input.value=ch.dataset.q; send(); }));

  let busy=false;
  async function send(){
    const text=input.value.trim();
    if(!text||busy) return;
    input.value="";
    bubble("me",text);
    const bot=bubble("bot","…");
    busy=true; status.textContent="思考中…"; status.className="tag brass";
    hist.push({role:"user",content:text});
    try{
      const res=await fetch(CHAT_URL+"/api/chat",{
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({messages:hist.slice(-8),stream:true})});
      if(!res.ok){
        let m="AI 服务暂时不可用，稍后再试～";
        try{ const j=await res.json(); if(j.message) m=j.message; }catch(e){}
        throw new Error(m);
      }
      /* SSE 流式打字机（跳过 reasoning_content，只渲染正式回答） */
      const reader=res.body.getReader(), dec=new TextDecoder();
      let buf="", reply="";
      while(true){
        const {done,value}=await reader.read(); if(done) break;
        buf+=dec.decode(value,{stream:true});
        const lines=buf.split("\n"); buf=lines.pop();
        for(const line of lines){
          if(!line.startsWith("data:")) continue;
          const p=line.slice(5).trim();
          if(p==="[DONE]") continue;
          try{
            const j=JSON.parse(p);
            const d=j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content;
            if(d){ reply+=d; bot.textContent=reply; scroll(); }
          }catch(e){}
        }
      }
      if(!reply) reply="（这次没想出回答，换个问法试试？）";
      renderRich(bot, reply); hist.push({role:"assistant",content:reply.slice(0,600)});
      status.textContent="✅ 已连接"; status.className="tag green";
    }catch(err){
      const netFail = /Failed to fetch|NetworkError|Load failed/i.test(String(err&&err.message));
      bot.textContent = netFail
        ? "⚠️ 连不上 AI 服务。如果你在预览/本地环境打开，部署后从官网访问即可；官网直连也失败的话稍后再试，或去 GitHub Issues 提问。"
        : "⚠️ "+(err.message||"连接失败，可以去 GitHub Issues 提问");
      status.textContent="⚠️ 暂不可用"; status.className="tag red";
      hist.pop();
    }finally{ busy=false; scroll(); }
  }
  panel.querySelector("#chatSend").addEventListener("click",send);
  input.addEventListener("keydown",e=>{ if(e.key==="Enter") send(); });
})();
