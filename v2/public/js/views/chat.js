// Lazy-loaded Persistent Chat & Voice Room View (/chat)
let chatWs = null;

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/chat.css');

  let activeChannel = 'general';
  let channels = [];
  let messages = [];
  let members = [];
  let replyTarget = null;

  container.innerHTML = `
    <div class="chat-shell" id="chatShellGrid">
      <aside class="chat-channels-col">
        <div class="chat-srv-head">
          <span>astra server</span>
          <button type="button" class="tb-icon-btn" id="chatNewChBtn" title="New channel">+</button>
        </div>
        <div class="chat-ch-scroll" id="chatChList"></div>
        <div class="chat-me-bar">
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="chatMeName">${ctx.escapeHtml(ctx.appState.user?.displayName || ctx.appState.user?.username || 'user')}</div>
            <div style="font-size:10.5px;color:var(--text-muted);">online</div>
          </div>
          <button type="button" class="tb-icon-btn" id="chatMembersToggleBtn" title="Toggle Members">👥</button>
        </div>
      </aside>

      <section class="chat-main-col">
        <div class="chat-head-bar">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span style="color:var(--accent);font-weight:800;">#</span>
            <span id="chatChTitle" style="font-weight:700;color:var(--bright-text);">general</span>
            <span id="chatChTopic" style="font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <button type="button" class="btn" id="chatLinksBtn" style="height:26px;padding:0 10px;font-size:11.5px;" title="Auto-collect &amp; extract non-social website links">🔗 Links</button>
            <span id="chatWsPill" class="badge-pill">connecting</span>
          </div>
        </div>

        <div class="chat-pin-bar" id="chatPinBar">
          <span id="chatPinText">📌 Pinned</span>
        </div>

        <div class="chat-feed" id="chatFeed"></div>

        <div class="chat-reply-strip" id="chatReplyStrip">
          <span id="chatReplyLabel">Replying...</span>
          <button type="button" class="chat-act-btn" id="chatCancelReply">✕</button>
        </div>

        <div class="chat-composer-wrap">
          <form class="chat-composer" id="chatForm">
            <input type="text" id="chatInput" placeholder="Message #general" autocomplete="off" />
            <button type="submit" class="btn btn-accent" style="height:30px;padding:0 12px;font-size:12px;">Send</button>
          </form>
        </div>
      </section>

      <aside class="chat-members-col" id="chatMembersCol"></aside>
    </div>
  `;

  const chListEl = container.querySelector('#chatChList');
  const feedEl = container.querySelector('#chatFeed');
  const membersEl = container.querySelector('#chatMembersCol');
  const wsPill = container.querySelector('#chatWsPill');
  const pinBar = container.querySelector('#chatPinBar');
  const pinText = container.querySelector('#chatPinText');
  const replyStrip = container.querySelector('#chatReplyStrip');
  const replyLabel = container.querySelector('#chatReplyLabel');

  const BLOCKED_SOCIAL_HOSTS = [
    'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com',
    'fb.com', 'fb.watch', 'twitter.com', 'x.com', 't.co', 'reddit.com', 'redd.it',
    'discord.com', 'discord.gg', 'discordapp.com', 'twitch.tv', 'snapchat.com',
    'pinterest.com', 'pin.it', 'linkedin.com', 'threads.net', 'bsky.app', 'tumblr.com'
  ];

  function isSocialUrl(raw) {
    try {
      const h = new URL(raw).hostname.toLowerCase();
      return BLOCKED_SOCIAL_HOSTS.some((d) => h === d || h.endsWith('.' + d));
    } catch { return false; }
  }

  function extractSiteUrls(text) {
    const matches = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
    return [...new Set(matches.filter((u) => !isSocialUrl(u)))];
  }

  function formatChatText(raw) {
    const text = String(raw || '');
    const re = /(https?:\/\/[^\s<>"']+)/gi;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      out += ctx.escapeHtml(text.slice(last, m.index));
      const url = m[1];
      if (isSocialUrl(url)) {
        out += `<span style="color:var(--text-muted);">${ctx.escapeHtml(url)}</span>`;
      } else {
        out += `<a href="#" class="chat-link" data-open-proxy="${ctx.escapeHtml(url)}" style="color:var(--accent);text-decoration:underline;">${ctx.escapeHtml(url)}</a>`;
      }
      last = m.index + m[0].length;
    }
    out += ctx.escapeHtml(text.slice(last));
    return out;
  }

  async function openLinksModal(initialUrl = '') {
    const channelLinks = [];
    const seen = new Set();
    for (let i = messages.length - 1; i >= 0; i--) {
      for (const u of extractSiteUrls(messages[i].text)) {
        if (!seen.has(u)) {
          seen.add(u);
          channelLinks.push({ url: u, author: cleanDisplay(messages[i]) });
        }
      }
    }
    ctx.openModal(`
      <div class="modal-head"><span>Website Links (No Social Media)</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="font-size:12px;color:var(--text-muted);">Automatically collects website links from chat &amp; extracts links from any site (YouTube &amp; social media filtered out).</div>
      <form id="chatExtractForm" style="display:flex;gap:8px;margin-top:4px;">
        <input type="text" class="field-input" id="chatExtractUrl" placeholder="https://exam.127broadband.net/" value="${ctx.escapeHtml(initialUrl || 'https://exam.127broadband.net/')}" style="flex:1;" />
        <button type="submit" class="btn btn-accent" id="chatExtractGo">Get Links</button>
      </form>
      <div id="chatExtractOut" style="display:flex;flex-direction:column;gap:6px;max-height:280px;overflow-y:auto;margin-top:6px;">
        ${channelLinks.length
          ? channelLinks.map((item) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:var(--bg-2-base);border:1px solid var(--border-3);">
              <div style="min-width:0;flex:1;">
                <div style="font-size:12.5px;font-weight:600;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(item.url)}</div>
                <div style="font-size:11px;color:var(--text-muted);">Shared by ${ctx.escapeHtml(item.author)}</div>
              </div>
              <button type="button" class="btn" data-scan-site="${ctx.escapeHtml(item.url)}" style="height:26px;padding:0 8px;font-size:11px;">Scan</button>
              <button type="button" class="btn btn-accent" data-open-site="${ctx.escapeHtml(item.url)}" style="height:26px;padding:0 10px;font-size:11px;">Open</button>
            </div>
          `).join('')
          : `<div style="font-size:12.5px;color:var(--text-muted);padding:12px 4px;">No non-social links in #${ctx.escapeHtml(activeChannel)} yet. Paste a website URL above to scan its links.</div>`
        }
      </div>
    `, (card) => {
      card.querySelector('#mClose').onclick = ctx.closeModal;
      const outEl = card.querySelector('#chatExtractOut');
      const urlInput = card.querySelector('#chatExtractUrl');

      const bindOutBtns = () => {
        outEl.querySelectorAll('[data-open-site]').forEach((b) => {
          b.onclick = () => { ctx.closeModal(); ctx.openExternalUrl(b.dataset.openSite); };
        });
        outEl.querySelectorAll('[data-scan-site]').forEach((b) => {
          b.onclick = () => runExtract(b.dataset.scanSite);
        });
      };
      bindOutBtns();

      async function runExtract(raw) {
        const clean = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        urlInput.value = clean;
        outEl.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted);padding:10px 4px;">Scanning ${ctx.escapeHtml(clean)}...</div>`;
        try {
          const r = await fetch(`/api/chat/extract-links?url=${encodeURIComponent(clean)}`, { credentials: 'same-origin' });
          const j = await r.json();
          if (!r.ok || !j.ok) {
            outEl.innerHTML = `<div style="font-size:12.5px;color:#fda4af;padding:10px 4px;">${ctx.escapeHtml(j.error || 'Could not scan site')}</div>`;
            return;
          }
          if (!j.links || !j.links.length) {
            outEl.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted);padding:10px 4px;">No non-social-media links found on this page.</div>`;
            return;
          }
          outEl.innerHTML = j.links.map((lk) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:var(--bg-2-base);border:1px solid var(--border-3);">
              <div style="min-width:0;flex:1;">
                <div style="font-size:12.5px;font-weight:600;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(lk.text)}</div>
                <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(lk.url)}</div>
              </div>
              <button type="button" class="btn btn-accent" data-open-site="${ctx.escapeHtml(lk.url)}" style="height:26px;padding:0 10px;font-size:11px;">Open</button>
            </div>
          `).join('');
          bindOutBtns();
        } catch {
          outEl.innerHTML = `<div style="font-size:12.5px;color:#fda4af;padding:10px 4px;">Network error scanning site.</div>`;
        }
      }

      card.querySelector('#chatExtractForm').onsubmit = (e) => {
        e.preventDefault();
        const v = urlInput.value.trim();
        if (v) runExtract(v);
      };
      if (initialUrl) runExtract(initialUrl);
    });
  }

  container.querySelector('#chatLinksBtn')?.addEventListener('click', () => openLinksModal(''));

  function cleanDisplay(m) {
    const raw = String(m.displayName || m.username || 'user');
    if (m.username === 'coolbacon' || /Luis\s*\(coolbacon\)/i.test(raw)) return 'coolbacon';
    return raw;
  }

  function renderChannels() {
    chListEl.innerHTML = channels.filter((c) => c.type !== 'voice').map((c) => `
      <button type="button" class="chat-ch-btn ${c.id === activeChannel ? 'active' : ''}" data-ch="${ctx.escapeHtml(c.id)}">
        <span><span style="opacity:0.6;">#</span> ${ctx.escapeHtml(c.name || c.id)}</span>
      </button>
    `).join('');
    chListEl.querySelectorAll('[data-ch]').forEach((b) => {
      b.onclick = () => loadChannel(b.dataset.ch);
    });
  }

  function renderMembers() {
    membersEl.innerHTML = `<div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;padding:0 6px;">Members (${members.length})</div>` +
      members.map((m) => `
        <div class="chat-member-row">
          <span class="chat-dot ${m.online ? 'online' : ''}"></span>
          <span style="font-size:12.5px;font-weight:600;color:${m.online ? 'var(--bright-text)' : 'var(--text-muted)'};">${ctx.escapeHtml(cleanDisplay(m))}</span>
        </div>
      `).join('');
  }

  function renderMessages() {
    const pins = messages.filter((m) => m.pinned);
    if (pins.length) {
      pinBar.classList.add('visible');
      pinText.textContent = `📌 ${cleanDisplay(pins[pins.length - 1])}: ${pins[pins.length - 1].text || ''}`;
    } else {
      pinBar.classList.remove('visible');
    }

    const me = ctx.appState.user;
    feedEl.innerHTML = messages.map((m) => {
      const name = cleanDisplay(m);
      const av = m.avatar ? `<img src="${ctx.escapeHtml(m.avatar)}" alt="" />` : ctx.escapeHtml(name[0].toUpperCase());
      const ts = new Date(m.ts || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const canMod = me && (me.role === 'admin' || me.username === m.username);
      const replyHdr = m.replyTo ? `<div style="font-size:11px;color:var(--text-muted);margin-bottom:2px;">↳ ${ctx.escapeHtml(m.replyTo.displayName || m.replyTo.username)}: ${ctx.escapeHtml(String(m.replyTo.text || '').slice(0, 60))}</div>` : '';
      return `
        <div class="chat-msg" data-msg-id="${ctx.escapeHtml(m.id)}">
          <div class="chat-msg-pfp">${av}</div>
          <div class="chat-msg-body">
            ${replyHdr}
            <div class="chat-msg-head">
              <span class="chat-msg-author">${ctx.escapeHtml(name)}</span>
              ${m.role === 'admin' ? `<span class="chat-role-badge" style="color:var(--accent);">Admin</span>` : ''}
              <span class="chat-msg-time">${ts}${m.editedAt ? ' (edited)' : ''}</span>
            </div>
            <div class="chat-msg-text">${formatChatText(m.text || '')}</div>
          </div>
          <div class="chat-msg-actions">
            ${extractSiteUrls(m.text).length ? `<button type="button" class="chat-act-btn" data-scan-msg="${ctx.escapeHtml(extractSiteUrls(m.text)[0])}">Scan Links</button>` : ''}
            <button type="button" class="chat-act-btn" data-act="reply">Reply</button>
            ${canMod ? `<button type="button" class="chat-act-btn" data-act="edit">Edit</button>` : ''}
            ${canMod ? `<button type="button" class="chat-act-btn" data-act="del">Delete</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
    feedEl.scrollTop = feedEl.scrollHeight;

    feedEl.querySelectorAll('[data-open-proxy]').forEach((a) => {
      a.onclick = (e) => { e.preventDefault(); ctx.openExternalUrl(a.dataset.openProxy); };
    });
    feedEl.querySelectorAll('[data-scan-msg]').forEach((b) => {
      b.onclick = () => openLinksModal(b.dataset.scanMsg);
    });

    feedEl.querySelectorAll('[data-act]').forEach((btn) => {
      btn.onclick = async () => {
        const msgId = btn.closest('[data-msg-id]')?.dataset.msgId;
        const msg = messages.find((x) => x.id === msgId);
        if (!msg) return;
        const act = btn.dataset.act;
        if (act === 'reply') {
          replyTarget = msg;
          replyLabel.textContent = `Replying to ${cleanDisplay(msg)}`;
          replyStrip.classList.add('visible');
        } else if (act === 'del') {
          await fetch(`/api/chat/messages?channel=${encodeURIComponent(activeChannel)}&id=${encodeURIComponent(msgId)}`, { method: 'DELETE', credentials: 'same-origin' });
          messages = messages.filter((x) => x.id !== msgId);
          renderMessages();
        } else if (act === 'edit') {
          const next = prompt('Edit message:', msg.text || '');
          if (next === null || !next.trim()) return;
          const r = await fetch('/api/chat/messages', {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel: activeChannel, id: msgId, text: next.trim() })
          });
          if (r.ok) {
            const j = await r.json();
            const idx = messages.findIndex((x) => x.id === msgId);
            if (idx !== -1 && j.message) messages[idx] = j.message;
            renderMessages();
          }
        }
      };
    });
  }

  async function loadChannel(ch) {
    activeChannel = ch;
    container.querySelector('#chatChTitle').textContent = ch;
    container.querySelector('#chatInput').placeholder = `Message #${ch}`;
    renderChannels();
    try {
      const r = await fetch(`/api/chat/messages?channel=${encodeURIComponent(ch)}&limit=120`, { credentials: 'same-origin' });
      const j = await r.json();
      if (j && j.ok) {
        channels = j.channels || channels;
        messages = j.messages || [];
        members = j.members || members;
        const curObj = channels.find((x) => x.id === ch);
        container.querySelector('#chatChTopic').textContent = curObj?.topic || '';
        renderChannels();
        renderMembers();
        renderMessages();
      }
    } catch {}
  }

  function connectWs() {
    if (chatWs && (chatWs.readyState === 0 || chatWs.readyState === 1)) return;
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    chatWs = new WebSocket(`${proto}${location.host}/chat-ws`);
    chatWs.onopen = () => {
      if (wsPill) { wsPill.textContent = 'live'; wsPill.className = 'badge-pill ok'; }
    };
    chatWs.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if (d.type === 'message' && d.channel === activeChannel && d.message) {
          if (!messages.some((m) => m.id === d.message.id)) {
            messages.push(d.message);
            renderMessages();
          }
        } else if (d.type === 'message-update' && d.channel === activeChannel && d.message) {
          const i = messages.findIndex((m) => m.id === d.message.id);
          if (i !== -1) { messages[i] = d.message; renderMessages(); }
        } else if (d.type === 'message-delete' && d.channel === activeChannel) {
          messages = messages.filter((m) => m.id !== d.messageId);
          renderMessages();
        } else if (d.type === 'members-update' && Array.isArray(d.members)) {
          members = d.members;
          renderMembers();
        }
      } catch {}
    };
    chatWs.onclose = () => {
      if (wsPill) { wsPill.textContent = 'reconnecting'; wsPill.className = 'badge-pill warn'; }
    };
  }

  container.querySelector('#chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const inp = container.querySelector('#chatInput');
    const text = inp.value.trim();
    if (!text) return;
    inp.value = '';
    const tempId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const r = await fetch('/api/chat/messages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: activeChannel,
        text,
        clientTempId: tempId,
        replyToId: replyTarget?.id || null
      })
    });
    replyTarget = null;
    replyStrip.classList.remove('visible');
    const j = await r.json();
    if (!r.ok || !j.ok) return ctx.showToast(j.error || 'Failed to save message');
    if (j.message && !messages.some((m) => m.id === j.message.id)) {
      messages.push(j.message);
      renderMessages();
    }
  };

  container.querySelector('#chatCancelReply').onclick = () => {
    replyTarget = null;
    replyStrip.classList.remove('visible');
  };
  container.querySelector('#chatMembersToggleBtn').onclick = () => {
    container.querySelector('#chatShellGrid')?.classList.toggle('no-members');
  };
  container.querySelector('#chatNewChBtn').onclick = async () => {
    const name = prompt('New channel name:');
    if (!name || !name.trim()) return;
    const r = await fetch('/api/chat/channels', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), type: 'text' })
    });
    const j = await r.json();
    if (r.ok && j.ok && j.channel) {
      await loadChannel(j.channel.id);
    }
  };

  connectWs();
  await loadChannel('general');

  return () => {
    try { if (chatWs) chatWs.close(); } catch {}
    chatWs = null;
  };
}
