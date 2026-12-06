/* ============================================================
 * AI 助手「大鹏鸟」悬浮窗（数据与回复来自 packmate Worker）
 * ============================================================ */
(function () {
  'use strict';
  const CHAT_URL = 'https://chat.web-tools.top';
  const UI = window.UI;
  if (document.getElementById('chatFab')) return;

  const fab = document.createElement('button');
  fab.id = 'chatFab';
  fab.className = 'chat-fab';
  fab.type = 'button';
  fab.title = 'AI 助手 · 大鹏鸟';
  fab.setAttribute('aria-label', '打开 AI 助手');
  fab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16a1 1 0 011 1v10a1 1 0 01-1 1H9l-5 4v-4H4a1 1 0 01-1-1V6a1 1 0 011-1zm3 4a1 1 0 100 2h10a1 1 0 100-2H7zm0 4a1 1 0 100 2h6a1 1 0 100-2H7z"/></svg>';
  document.body.appendChild(fab);

  const panel = document.createElement('section');
  panel.id = 'chatPanel';
  panel.className = 'chat-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'AI 助手大鹏鸟');
  panel.innerHTML = `
    <header class="chat-head">
      <strong>🦅 大鹏鸟 · AI 助手</strong>
      <span class="status-pill" id="chatStatus"><i class="dot"></i><span>连接中…</span></span>
      <button class="icon-btn" id="chatClose" aria-label="关闭">✕</button>
    </header>
    <div class="chat-msgs" id="chatMsgs" aria-live="polite"></div>
    <div class="chat-chips" id="chatChips"></div>
    <form class="chat-input" id="chatForm">
      <input id="chatText" maxlength="300" placeholder="问点什么…（Enter 发送）" autocomplete="off">
      <button class="btn primary sm" type="submit" id="chatSend">发送</button>
    </form>`;
  document.body.appendChild(panel);

  const msgs = panel.querySelector('#chatMsgs');
  const status = panel.querySelector('#chatStatus');
  const input = panel.querySelector('#chatText');
  const hist = [];
  const CHIPS = ['最低配置？', '怎么安装？', '最新版本？', '有哪些模组？', '光影怎么开？'];
  panel.querySelector('#chatChips').innerHTML = CHIPS
    .map((c) => `<button type="button" class="chip-btn sm" data-q="${c}">${c}</button>`).join('');

  const scroll = () => { msgs.scrollTop = msgs.scrollHeight; };
  function bubble(who, text) {
    const b = document.createElement('div');
    b.className = 'chat-bubble ' + (who === 'me' ? 'me' : 'bot');
    b.textContent = text || '';
    msgs.appendChild(b);
    scroll();
    return b;
  }
  const setStatus = (text, kind) => {
    status.className = 'status-pill' + (kind ? ' ' + kind : '');
    status.innerHTML = `<i class="dot"></i><span>${text}</span>`;
  };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const label = (u) => {
    if (/\.mrpack([?#]|$)/i.test(u)) return '⬇ 直接下载整合包';
    if (/\/mods\.html/i.test(u)) return '模组图鉴 ↗';
    if (/\/download\.html/i.test(u)) return '下载页 ↗';
    if (/\/changelog\.html/i.test(u)) return '更新日志 ↗';
    if (/github\.com\/[^/]+\/[^/]+\/releases/i.test(u)) return 'Releases 页 ↗';
    if (/github\.com\/[^/]+\/[^/]+\/issues/i.test(u)) return '去 Issues 反馈 ↗';
    if (/space\.bilibili\.com/i.test(u)) return 'B站主页 ↗';
    return '打开链接 ↗';
  };
  function renderRich(el, text) {
    let html = esc(text || '');
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => `\u0000L|${t}|${u}\u0000`);
    html = html.replace(/https?:\/\/[^\s<>"'）」』。，；！？、]+/g, (m) => {
      const u = m.replace(/[.,;:!?)\]]+$/, '');
      return `\u0000L|${label(u)}|${u}\u0000`;
    });
    html = html.replace(/\u0000L\|([^|\u0000]+)\|([^\u0000]+)\u0000/g,
      (m, t, u) => `<a class="chat-link" href="${u}" target="_blank" rel="noopener noreferrer"${/\.mrpack([?#]|$)/i.test(u) ? ' download' : ''}>${t}</a>`);
    el.innerHTML = html.replace(/\n/g, '<br>');
    scroll();
  }

  bubble('bot', '你好！我是整合包官网助手大鹏鸟 🦅\n版本、安装、模组、配置都可以问我～');

  fetch(CHAT_URL + '/health')
    .then((r) => { if (!r.ok) throw 0; setStatus('已连接', 'ok'); })
    .catch(() => setStatus('暂不可用', 'warn'));

  const toggle = (v) => {
    panel.hidden = typeof v === 'boolean' ? v : !panel.hidden;
    fab.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) { input.focus(); scroll(); }
  };
  fab.addEventListener('click', () => toggle());
  panel.querySelector('#chatClose').addEventListener('click', () => toggle(true));
  panel.querySelector('#chatChips').addEventListener('click', (e) => {
    const c = e.target.closest('[data-q]');
    if (!c) return;
    input.value = c.dataset.q;
    send();
  });

  let busy = false;
  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    bubble('me', text);
    const bot = bubble('bot', '…');
    busy = true;
    setStatus('思考中…');
    hist.push({ role: 'user', content: text });
    try {
      const res = await fetch(CHAT_URL + '/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: hist.slice(-8), stream: true }),
      });
      if (!res.ok) {
        let m = 'AI 服务暂时不可用，稍后再试～';
        try { const j = await res.json(); if (j.message) m = j.message; } catch (e) { /* ignore */ }
        throw new Error(m);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '', reply = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const p = line.slice(5).trim();
          if (p === '[DONE]') continue;
          try {
            const j = JSON.parse(p);
            const d = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
            if (d) { reply += d; bot.textContent = reply; scroll(); }
          } catch (e) { /* 忽略半包 */ }
        }
      }
      if (!reply) reply = '（这次没想出回答，换个问法试试？）';
      renderRich(bot, reply);
      hist.push({ role: 'assistant', content: reply.slice(0, 600) });
      setStatus('已连接', 'ok');
    } catch (err) {
      const netFail = /Failed to fetch|NetworkError|Load failed/i.test(String(err && err.message));
      bot.textContent = netFail
        ? '⚠️ 连不上 AI 服务。稍后再试，或去 GitHub Issues 提问。'
        : '⚠️ ' + (err.message || '连接失败');
      setStatus('暂不可用', 'warn');
      hist.pop();
    } finally {
      busy = false;
      scroll();
    }
  }
  panel.querySelector('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) toggle(true); });
})();
