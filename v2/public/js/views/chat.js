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
          <button type="button" class="tb-icon-btn" id="chatMembersToggleBtn" title="Toggle Members"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></button>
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
            <button type="button" class="btn" id="chatLinksBtn" style="height:26px;padding:0 10px;font-size:11.5px;gap:5px;" title="Auto-collect &amp; extract non-social website links"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg><span>Links</span></button>
            <span id="chatWsPill" class="badge-pill">connecting</span>
          </div>
        </div>

        <div class="chat-pin-bar" id="chatPinBar">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;color:var(--accent);"><line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/></svg>
          <span id="chatPinText">Pinned</span>
        </div>

        <div class="chat-feed" id="chatFeed"></div>

        <div class="chat-reply-strip" id="chatReplyStrip">
          <span id="chatReplyLabel">Replying...</span>
          <button type="button" class="chat-act-btn" id="chatCancelReply">✕</button>
        </div>

        <div class="chat-composer-wrap">
          <div class="chat-pending-attach" id="chatPendingAttach">
            <span id="chatPendingName">Attachment ready</span>
            <button type="button" class="chat-act-btn" id="chatPendingRm">✕</button>
          </div>
          <form class="chat-composer" id="chatForm">
            <input type="file" id="chatFileInput" accept="image/*,video/mp4,video/webm,.pdf,.txt" style="display:none;" />
            <button type="button" class="tb-icon-btn" id="chatUploadBtn" title="Upload image or file" style="width:30px;height:30px;font-size:16px;font-weight:800;">+</button>
            <input type="text" id="chatInput" placeholder="Message #general" autocomplete="off" />
            <button type="button" class="tb-icon-btn" id="chatEmojiBtn" title="Insert emoji" style="width:30px;height:30px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg></button>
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

  function formatSegment(seg) {
    let h = ctx.escapeHtml(seg);
    h = h.replace(/`([^`]+)`/g, '<code class="chat-code-inline">$1</code>');
    h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    h = h.replace(/(^|\s)(@[a-zA-Z0-9_.-]{2,24})/g, '$1<span class="chat-mention">$2</span>');
    return h;
  }

  function formatChatText(raw) {
    const text = String(raw || '');
    const re = /(https?:\/\/[^\s<>"']+)/gi;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      out += formatSegment(text.slice(last, m.index));
      const url = m[1];
      if (isSocialUrl(url)) {
        out += `<span style="color:var(--text-muted);">${ctx.escapeHtml(url)}</span>`;
      } else {
        out += `<a href="#" class="chat-link" data-open-proxy="${ctx.escapeHtml(url)}" style="color:var(--accent);text-decoration:underline;">${ctx.escapeHtml(url)}</a>`;
      }
      last = m.index + m[0].length;
    }
    out += formatSegment(text.slice(last));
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
    chListEl.innerHTML = `<div class="chat-cat-head">Text Channels</div>` + channels.filter((c) => c.type !== 'voice').map((c) => `
      <button type="button" class="chat-ch-btn ${c.id === activeChannel ? 'active' : ''}" data-ch="${ctx.escapeHtml(c.id)}">
        <span><span style="opacity:0.6;">#</span> ${ctx.escapeHtml(c.name || c.id)}</span>
      </button>
    `).join('');
    chListEl.querySelectorAll('[data-ch]').forEach((b) => {
      b.onclick = () => loadChannel(b.dataset.ch);
    });
  }

  function renderMembers() {
    const online = members.filter((m) => m.online);
    const offline = members.filter((m) => !m.online);
    const rowHtml = (m) => `
      <div class="chat-member-row">
        <span class="chat-dot ${m.online ? 'online' : ''}"></span>
        <span style="font-size:12.5px;font-weight:600;color:${m.online ? 'var(--bright-text)' : 'var(--text-muted)'};">${ctx.escapeHtml(cleanDisplay(m))}</span>
        ${m.role === 'admin' ? `<span class="chat-role-badge" style="color:var(--accent);margin-left:auto;font-size:9.5px;">ADMIN</span>` : ''}
      </div>
    `;
    membersEl.innerHTML =
      `<div class="chat-cat-head">Online — ${online.length}</div>` +
      online.map(rowHtml).join('') +
      (offline.length ? `<div class="chat-cat-head" style="margin-top:8px;">Offline — ${offline.length}</div>` + offline.map(rowHtml).join('') : '');
  }

  function formatDayLabel(ts) {
    const d = new Date(ts || Date.now());
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });
  }

  function renderMessages() {
    const pins = messages.filter((m) => m.pinned);
    if (pins.length) {
      pinBar.classList.add('visible');
      pinText.textContent = `${cleanDisplay(pins[pins.length - 1])}: ${pins[pins.length - 1].text || ''}`;
    } else {
      pinBar.classList.remove('visible');
    }

    const me = ctx.appState.user;
    let lastDay = '';
    let prevMsg = null;
    feedEl.innerHTML = messages.map((m) => {
      const name = cleanDisplay(m);
      const tsNum = m.ts || Date.now();
      const dayLbl = formatDayLabel(tsNum);
      let dividerHtml = '';
      if (dayLbl !== lastDay) {
        lastDay = dayLbl;
        prevMsg = null;
        dividerHtml = `<div class="chat-date-divider">${ctx.escapeHtml(dayLbl)}</div>`;
      }
      const isGrouped = !!(prevMsg && prevMsg.username === m.username && !m.replyTo && (tsNum - (prevMsg.ts || 0)) < 5 * 60 * 1000);
      prevMsg = m;

      const av = m.avatar ? `<img src="${ctx.escapeHtml(m.avatar)}" alt="" />` : ctx.escapeHtml(name[0].toUpperCase());
      const ts = new Date(tsNum).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const canMod = me && (me.role === 'admin' || me.username === m.username);
      const replyHdr = m.replyTo
        ? `<div class="chat-reply-ref"><span class="chat-reply-spine"></span><span><strong>@${ctx.escapeHtml(m.replyTo.displayName || m.replyTo.username)}</strong> ${ctx.escapeHtml(String(m.replyTo.text || '').slice(0, 60))}</span></div>`
        : '';
      const attachHtml = Array.isArray(m.attachments) && m.attachments.length
        ? m.attachments.map((a) => {
            if (!a || !a.url) return '';
            if (/^image\//i.test(a.mimeType || '')) {
              return `<img class="chat-attach-img" src="${ctx.escapeHtml(a.url)}" alt="${ctx.escapeHtml(a.filename || 'image')}" loading="lazy" />`;
            }
            return `<a href="${ctx.escapeHtml(a.url)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:5px;margin-top:6px;font-size:12px;color:var(--accent);"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg><span>${ctx.escapeHtml(a.filename || 'Attachment')}</span></a>`;
          }).join('')
        : '';
      const reactEntries = Object.entries(m.reactions || {}).filter(([, users]) => Array.isArray(users) && users.length);
      const reactHtml = reactEntries.length
        ? `<div class="chat-reactions">${reactEntries.map(([emoji, users]) => {
            const mine = me && users.includes(me.username);
            return `<button type="button" class="chat-react-pill ${mine ? 'me' : ''}" data-react-msg="${ctx.escapeHtml(m.id)}" data-emoji="${ctx.escapeHtml(emoji)}">${ctx.escapeHtml(emoji)} <span>${users.length}</span></button>`;
          }).join('')}</div>`
        : '';

      return `${dividerHtml}
        <div class="chat-msg ${isGrouped ? 'grouped' : ''}" data-msg-id="${ctx.escapeHtml(m.id)}">
          ${isGrouped
            ? `<div class="chat-msg-gutter-time">${ts}</div>`
            : `<div class="chat-msg-pfp">${av}</div>`}
          <div class="chat-msg-body">
            ${replyHdr}
            ${isGrouped ? '' : `
              <div class="chat-msg-head">
                <span class="chat-msg-author">${ctx.escapeHtml(name)}</span>
                ${m.role === 'admin' ? `<span class="chat-role-badge" style="color:var(--accent);">Admin</span>` : ''}
                <span class="chat-msg-time">${ts}${m.editedAt ? ' (edited)' : ''}</span>
              </div>
            `}
            <div class="chat-msg-text">${formatChatText(m.text || '')}</div>
            ${attachHtml}
            ${reactHtml}
          </div>
          <div class="chat-msg-actions">
            ${['👍', '❤️', '😂', '🔥'].map((em) => `<button type="button" class="chat-act-btn" data-quick-react="${em}" title="React ${em}">${em}</button>`).join('')}
            ${extractSiteUrls(m.text).length ? `<button type="button" class="chat-act-btn" data-scan-msg="${ctx.escapeHtml(extractSiteUrls(m.text)[0])}">Scan Links</button>` : ''}
            <button type="button" class="chat-act-btn" data-act="reply">Reply</button>
            ${canMod ? `<button type="button" class="chat-act-btn" data-act="pin">${m.pinned ? 'Unpin' : 'Pin'}</button>` : ''}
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
    const toggleReact = async (messageId, emoji) => {
      const r = await fetch('/api/chat/react', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: activeChannel, messageId, emoji })
      });
      if (r.ok) {
        const j = await r.json();
        const idx = messages.findIndex((x) => x.id === messageId);
        if (idx !== -1 && j.message) { messages[idx] = j.message; renderMessages(); }
      }
    };
    feedEl.querySelectorAll('[data-quick-react]').forEach((b) => {
      b.onclick = () => {
        const msgId = b.closest('[data-msg-id]')?.dataset.msgId;
        if (msgId) toggleReact(msgId, b.dataset.quickReact);
      };
    });
    feedEl.querySelectorAll('[data-react-msg]').forEach((b) => {
      b.onclick = () => toggleReact(b.dataset.reactMsg, b.dataset.emoji);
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
        } else if (act === 'pin') {
          const r = await fetch('/api/chat/pin', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel: activeChannel, messageId: msgId, pinned: !msg.pinned })
          });
          if (r.ok) {
            const j = await r.json();
            const idx = messages.findIndex((x) => x.id === msgId);
            if (idx !== -1 && j.message) messages[idx] = j.message;
            renderMessages();
          }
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

  let pendingAttachment = null;
  const pendingAttachEl = container.querySelector('#chatPendingAttach');
  const pendingNameEl = container.querySelector('#chatPendingName');
  const fileInput = container.querySelector('#chatFileInput');
  container.querySelector('#chatUploadBtn')?.addEventListener('click', () => fileInput?.click());
  container.querySelector('#chatPendingRm')?.addEventListener('click', () => {
    pendingAttachment = null;
    pendingAttachEl?.classList.remove('visible');
    if (fileInput) fileInput.value = '';
  });
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (pendingNameEl) pendingNameEl.textContent = `Uploading ${f.name}...`;
      pendingAttachEl?.classList.add('visible');
      try {
        const r = await fetch('/api/chat/upload', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: f.name, dataBase64: String(reader.result || '') })
        });
        const j = await r.json();
        if (r.ok && j.ok && j.attachment) {
          pendingAttachment = j.attachment;
          if (pendingNameEl) pendingNameEl.textContent = `Attached: ${j.attachment.filename}`;
        } else {
          pendingAttachment = null;
          pendingAttachEl?.classList.remove('visible');
          ctx.showToast((j && j.error) || 'Upload failed');
        }
      } catch {
        pendingAttachment = null;
        pendingAttachEl?.classList.remove('visible');
        ctx.showToast('Upload failed');
      }
    };
    reader.readAsDataURL(f);
  });
  container.querySelector('#chatEmojiBtn')?.addEventListener('click', () => {
    const inp = container.querySelector('#chatInput');
    if (!inp) return;
    const emojis = ['😂', '🔥', '💀', '👍', '❤️', '👀', '😭', '💯'];
    inp.value = (inp.value ? inp.value + ' ' : '') + emojis[Math.floor(Math.random() * emojis.length)];
    inp.focus();
  });

  container.querySelector('#chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const inp = container.querySelector('#chatInput');
    const text = inp.value.trim();
    if (!text && !pendingAttachment) return;
    inp.value = '';
    const attachPayload = pendingAttachment ? [pendingAttachment] : [];
    pendingAttachment = null;
    pendingAttachEl?.classList.remove('visible');
    if (fileInput) fileInput.value = '';
    const tempId = 'c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const r = await fetch('/api/chat/messages', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: activeChannel,
        text,
        attachments: attachPayload,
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
