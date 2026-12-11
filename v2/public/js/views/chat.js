// Lazy-loaded Persistent Chat, Direct Messages, Profiles & Discord Decorations (/chat)
let chatWs = null;

const DECORATIONS = [
  { id: '', label: 'None', c1: 'transparent', c2: 'transparent', kind: 'none' },
  { id: 'dc-phoenix', label: 'Phoenix', asset: 'a_0e839cd79500e7b68e2bbbed54790c28' },
  { id: 'dc-flaming-sword', label: 'Flaming Sword', asset: 'a_0f5d6c4dd8ae74662ee9c40722a56cbd' },
  { id: 'dc-akuma', label: 'Akuma', asset: 'a_1e8cb6070b13f775a41384c84c5a53e1' },
  { id: 'dc-black-hole', label: 'Black Hole', asset: 'a_6d16b27d9415cafe3b289053644337c4' },
  { id: 'dc-sakura-warrior', label: 'Sakura Warrior', asset: 'a_7cf09c7e78d6eb35ae354acc1d5cc676' },
  { id: 'dc-cat-ears', label: 'Cat Ears', asset: 'a_1acbe609daec21fa5b866df9e5a42cb7' },
  { id: 'dc-straw-hat', label: 'Straw Hat', asset: 'a_3d1e6078b2e4c8865e0ad0f429d651b1' },
  { id: 'dc-potion', label: 'Magical Potion', asset: 'a_1dbc603c181999b9815cb426dfec71a6' },
  { id: 'dc-ramen', label: 'Ramen Bowl', asset: 'a_001e956faa73bd0410c455234c62818f' },
  { id: 'dc-butterflies', label: 'Butterflies', asset: 'a_4cd9ae5a8d103c219eacd3674d7730cd' },
  { id: 'dc-bubble-tea', label: 'Bubble Tea', asset: 'a_5b1319abfc9f928479b68a73635f591d' },
  { id: 'dc-witch-hat', label: 'Witch Hat', asset: 'a_5e8abacc7a7454d6b08b5cc84cac1d80' },
  { id: 'dc-ufo', label: 'UFO', asset: 'a_6fdbddb6229453eac3bbb212edf5cd1c' },
  { id: 'dc-snowglobe', label: 'Snowglobe', asset: 'a_2ca5fb1ecf0dac410b38d76cb4aae7f9' },
  { id: 'dc-rainbow', label: 'Hugh Rainbow', asset: 'a_0c0eeb351ae2cf48c6e1eee2cae49d40' },
  { id: 'dc-candlelight', label: 'Candlelight', asset: 'a_3f29e6edfe1cff43736f644cf1d01278' },
  { id: 'dc-heartbloom', label: 'Heartbloom', asset: 'a_3e1fc3c7ee2e34e8176f4737427e8f4f' },
  { id: 'dc-mirage', label: 'Mirage', asset: 'a_6d99f670de3fcee669660fe262e896ea' },
  { id: 'dc-firecrackers', label: 'Firecrackers', asset: 'a_0f4f1b40921ce680b60007e94427d1f2' },
  { id: 'dc-owlbear', label: 'Owlbear Cub', asset: 'a_3c5743cedcb72131c58278278a97c143' },
  { id: 'astra-halo', label: 'Astra Halo', c1: '#818cf8', c2: '#38bdf8', kind: 'orbit' },
  { id: 'cyber-neon', label: 'Cyber Neon', c1: '#22d3ee', c2: '#e879f9', kind: 'orbit' },
  { id: 'crimson-flame', label: 'Crimson Flame', c1: '#ef4444', c2: '#f97316', kind: 'flame' },
  { id: 'emerald-matrix', label: 'Emerald Matrix', c1: '#22c55e', c2: '#10b981', kind: 'spark' },
  { id: 'starlight-orbit', label: 'Starlight Orbit', c1: '#fde047', c2: '#a855f7', kind: 'orbit' },
  { id: 'royal-crown', label: 'Royal Crown', c1: '#fbbf24', c2: '#f59e0b', kind: 'halo' },
  { id: 'void-prism', label: 'Void Prism', c1: '#a855f7', c2: '#1e1b4b', kind: 'horns' },
  { id: 'cherry-bloom', label: 'Cherry Bloom', c1: '#fb7185', c2: '#fbcfe8', kind: 'petals' }
];

const DECO_MAP = new Map(DECORATIONS.map((d) => [d.id, d]));

function renderDecoOverlay(decoId, uid = '') {
  const d = DECO_MAP.get(decoId || '');
  if (!d || !d.id) return '';
  if (d.asset) {
    return `<img class="chat-deco-discord-img" src="/api/chat/deco-asset?asset=${d.asset}" loading="lazy" decoding="async" onerror="this.style.display='none';" alt="" />`;
  }
  const gid = `dg_${d.id}_${uid}`.replace(/[^a-zA-Z0-9_]/g, '');
  let extra = '';
  if (d.kind === 'ears') {
    extra = `<path d="M9 12 L11 3 L19 9 Z" fill="${d.c1}" opacity="0.9"/><path d="M39 12 L37 3 L29 9 Z" fill="${d.c2}" opacity="0.9"/>`;
  } else if (d.kind === 'horns') {
    extra = `<path d="M10 13 Q6 4 14 6 L16 10 Z" fill="${d.c1}"/><path d="M38 13 Q42 4 34 6 L32 10 Z" fill="${d.c2}"/>`;
  } else if (d.kind === 'flame') {
    extra = `<path d="M24 2 Q28 7 24 10 Q20 7 24 2 Z" fill="${d.c2}"/><path d="M41 18 Q46 21 42 25" stroke="${d.c1}" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M7 18 Q2 21 6 25" stroke="${d.c2}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  } else if (d.kind === 'petals') {
    extra = `<circle cx="9" cy="11" r="3" fill="${d.c1}" opacity="0.9"/><circle cx="39" cy="12" r="2.8" fill="${d.c2}" opacity="0.9"/><circle cx="38" cy="37" r="2.5" fill="${d.c1}" opacity="0.85"/>`;
  } else if (d.kind === 'spark') {
    extra = `<path d="M10 6 L11 9 L14 10 L11 11 L10 14 L9 11 L6 10 L9 9 Z" fill="${d.c1}"/><path d="M38 32 L39 35 L42 36 L39 37 L38 40 L37 37 L34 36 L37 35 Z" fill="${d.c2}"/>`;
  } else if (d.kind === 'orbit') {
    extra = `<ellipse cx="24" cy="24" rx="22" ry="9" transform="rotate(-24 24 24)" fill="none" stroke="url(#${gid})" stroke-width="2" opacity="0.85"/>`;
  } else if (d.kind === 'halo') {
    extra = `<ellipse cx="24" cy="6" rx="12" ry="3.2" fill="none" stroke="${d.c1}" stroke-width="2.4"/>`;
  }
  const strokeDef = d.kind === 'rainbow'
    ? `<linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#f43f5e"/><stop offset="33%" stop-color="#facc15"/><stop offset="66%" stop-color="#4ade80"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient>`
    : `<linearGradient id="${gid}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${d.c1}"/><stop offset="100%" stop-color="${d.c2}"/></linearGradient>`;
  return `<span class="chat-av-deco"><svg viewBox="0 0 48 48"><defs>${strokeDef}</defs><circle cx="24" cy="24" r="20.5" fill="none" stroke="url(#${gid})" stroke-width="3"/>${extra}</svg></span>`;
}

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/chat.css');

  let activeChannel = 'general';
  let channels = [];
  let messages = [];
  let members = [];
  let dmPeers = [];
  let replyTarget = null;
  let mentionStartIdx = -1;

  try {
    dmPeers = JSON.parse(localStorage.getItem('astra.chat.dms') || '[]');
    if (!Array.isArray(dmPeers)) dmPeers = [];
  } catch { dmPeers = []; }

  const CLOSE_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  const EDIT_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
  const AT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>`;

  container.innerHTML = `
    <div class="chat-shell" id="chatShellGrid">
      <aside class="chat-channels-col">
        <div class="chat-srv-head">
          <span>astra server</span>
          <button type="button" class="tb-icon-btn" id="chatNewChBtn" title="New channel">+</button>
        </div>
        <div class="chat-ch-scroll" id="chatChList"></div>
        <div class="chat-me-bar" id="chatMeBar" title="Edit Profile, PFP, Status &amp; Discord Decorations">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1;">
            <div id="chatMeAv" class="chat-av-wrap" style="width:32px;height:32px;"></div>
            <div style="min-width:0;flex:1;">
              <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="chatMeName">${ctx.escapeHtml(ctx.appState.user?.displayName || ctx.appState.user?.username || 'user')}</div>
              <div style="font-size:10.5px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="chatMeStatus">online</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:2px;">
            <button type="button" class="tb-icon-btn" id="chatEditProfileBtn" title="Edit Profile">${EDIT_SVG}</button>
            <button type="button" class="tb-icon-btn" id="chatMembersToggleBtn" title="Toggle Members"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></button>
          </div>
        </div>
      </aside>

      <section class="chat-main-col">
        <div class="chat-head-bar">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span id="chatChIcon" style="color:var(--accent);font-weight:800;">#</span>
            <span id="chatChTitle" style="font-weight:700;color:var(--bright-text);">general</span>
            <span id="chatChTopic" style="font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <button type="button" id="chatAlertsBtn" class="btn" style="height:28px;font-size:11.5px;padding:0 10px;border-radius:999px;" title="Enable desktop ping alerts">Alerts</button>
            <input type="text" id="chatSearchInput" class="field-input" placeholder="Search messages..." style="width:160px;height:28px;font-size:11.5px;border-radius:999px;padding:0 11px;" />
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
          <button type="button" class="chat-act-btn" id="chatCancelReply">${CLOSE_SVG}</button>
        </div>

        <div class="chat-composer-wrap" style="position:relative;">
          <div class="chat-mention-pop" id="chatMentionPop"></div>
          <div class="chat-emoji-pop" id="chatEmojiPop"></div>
          <div class="chat-pending-attach" id="chatPendingAttach">
            <span id="chatPendingName">Attachment ready</span>
            <button type="button" class="chat-act-btn" id="chatPendingRm">${CLOSE_SVG}</button>
          </div>
          <form class="chat-composer" id="chatForm">
            <input type="file" id="chatFileInput" accept="image/*,video/mp4,video/webm,.pdf,.txt" style="display:none;" />
            <button type="button" class="tb-icon-btn" id="chatUploadBtn" title="Upload image or file" style="width:30px;height:30px;font-size:16px;font-weight:800;">+</button>
            <input type="text" id="chatInput" placeholder="Message #general (use @ to ping)" autocomplete="off" />
            <button type="button" class="tb-icon-btn" id="chatPingBtn" title="Ping someone" style="width:30px;height:30px;">${AT_SVG}</button>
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
  const mentionPop = container.querySelector('#chatMentionPop');
  const chatInput = container.querySelector('#chatInput');

  function cleanDisplay(m) {
    return String(m?.displayName || m?.username || 'user').replace(/^admin\s+/i, '').trim() || 'user';
  }

  function dmChannelId(userA, userB) {
    return `dm:${[String(userA).toLowerCase(), String(userB).toLowerCase()].sort().join(':')}`;
  }

  function saveDmPeers() {
    try { localStorage.setItem('astra.chat.dms', JSON.stringify(dmPeers.slice(0, 20))); } catch {}
  }

  function openDmWith(username) {
    const me = ctx.appState.user?.username;
    if (!me || !username || username === me) return;
    if (!dmPeers.includes(username)) {
      dmPeers.unshift(username);
      saveDmPeers();
    }
    loadChannel(dmChannelId(me, username));
  }

  function insertPing(username) {
    if (!chatInput || !username) return;
    const cur = chatInput.value;
    const sep = cur && !cur.endsWith(' ') ? ' ' : '';
    chatInput.value = `${cur}${sep}@${username} `;
    chatInput.focus();
  }

  function renderAvatarHtml(opts = {}) {
    const size = opts.size || 36;
    const name = String(opts.name || 'U');
    const initial = ctx.escapeHtml((name[0] || 'U').toUpperCase());
    const inner = opts.avatar
      ? `<img src="${ctx.escapeHtml(opts.avatar)}" alt="" />`
      : `<span>${initial}</span>`;
    const deco = opts.decoration ? renderDecoOverlay(opts.decoration, opts.uid || '') : '';
    const dot = opts.showDot ? `<span class="chat-av-status-dot ${opts.online ? 'online' : ''}"></span>` : '';
    return `<span class="chat-av-wrap" style="width:${size}px;height:${size}px;font-size:${Math.max(11, Math.round(size * 0.4))}px;"><span class="chat-av-core">${inner}</span>${deco}${dot}</span>`;
  }

  function syncMeBar() {
    const me = ctx.appState.user || {};
    const meObj = members.find((m) => m.username === me.username) || me;
    const nameEl = container.querySelector('#chatMeName');
    const stEl = container.querySelector('#chatMeStatus');
    const avEl = container.querySelector('#chatMeAv');
    if (nameEl) nameEl.textContent = cleanDisplay(meObj);
    if (stEl) stEl.textContent = meObj.customStatus || 'online';
    if (avEl) {
      avEl.outerHTML = `<div id="chatMeAv" class="chat-av-wrap" style="width:32px;height:32px;">${renderAvatarHtml({
        size: 32,
        name: cleanDisplay(meObj),
        avatar: meObj.avatar,
        decoration: meObj.decoration,
        showDot: true,
        online: true,
        uid: 'mebar'
      }).replace(/^<span class="chat-av-wrap"[^>]*>|<\/span>$/g, '')}</div>`;
    }
  }

  function formatSegment(seg) {
    let h = ctx.escapeHtml(seg);
    h = h.replace(/`([^`]+)`/g, '<code class="chat-code-inline">$1</code>');
    h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    h = h.replace(/(^|\s)(@[a-zA-Z0-9_.-]{2,24})/g, '$1<span class="chat-mention" data-ping-user="$2">$2</span>');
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
      out += `<a href="#" class="chat-link" data-open-proxy="${ctx.escapeHtml(url)}" style="color:var(--accent);text-decoration:underline;">${ctx.escapeHtml(url)}</a>`;
      last = m.index + m[0].length;
    }
    out += formatSegment(text.slice(last));
    return out;
  }

  function openUserCard(username) {
    const u = members.find((m) => m.username === username);
    if (!u) return;
    const isMe = ctx.appState.user?.username === u.username;
    const decoMeta = DECO_MAP.get(u.decoration || '');
    const bannerStyle = u.banner
      ? (u.banner.startsWith('linear-gradient') ? `background:${u.banner};` : `background-image:url("${ctx.escapeHtml(u.banner)}");`)
      : '';
    const rolesHtml = Array.isArray(u.visualRoles) && u.visualRoles.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">${u.visualRoles.map((r) => `<span style="padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;background:color-mix(in srgb,${ctx.escapeHtml(r.color || '#818cf8')} 18%,transparent);border:1px solid color-mix(in srgb,${ctx.escapeHtml(r.color || '#818cf8')} 45%,transparent);color:${ctx.escapeHtml(r.color || 'var(--bright-text)')};">${ctx.escapeHtml(r.name)}</span>`).join('')}</div>`
      : '';
    const statusText = u.online ? 'Online' : 'Offline';
    ctx.openModal(`
      <div class="chat-profile-banner" style="${bannerStyle}"></div>
      <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-top:-30px;margin-bottom:6px;">
        <div style="padding:3px;border-radius:50%;background:var(--bg-1-base);">
          ${renderAvatarHtml({ size: 68, name: cleanDisplay(u), avatar: u.avatar, decoration: u.decoration, showDot: true, online: u.online, uid: 'card_' + u.username })}
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(255,255,255,0.06);border:1px solid var(--border-4);color:${u.online ? '#4ade80' : 'var(--text-muted)'};">${statusText}</span>
          <button type="button" class="tb-icon-btn" id="mClose">${CLOSE_SVG}</button>
        </div>
      </div>
      <div>
        <div style="font-size:18px;font-weight:800;color:var(--bright-text);">${ctx.escapeHtml(cleanDisplay(u))}</div>
        <div style="font-size:12px;color:var(--text-muted);">@${ctx.escapeHtml(u.username)}${u.role === 'admin' ? ' · Admin' : u.isBot ? ' · Verified Bot' : ''}</div>
        ${u.customStatus ? `<div style="margin-top:6px;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--bg-2-base);border:1px solid var(--border-4);font-size:12px;color:var(--bright-text);">${ctx.escapeHtml(u.customStatus)}</div>` : ''}
        ${rolesHtml}
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-4);">
        <div>
          <div style="font-size:10.5px;font-weight:700;color:var(--text-muted);margin-bottom:2px;">About Me</div>
          <div style="font-size:12.5px;color:var(--text);line-height:1.45;">${ctx.escapeHtml(u.bio || 'No bio set yet.')}</div>
        </div>
        ${decoMeta && decoMeta.id ? `<div style="padding-top:6px;border-top:1px solid var(--border-4);font-size:11.5px;color:var(--text-muted);">Avatar Decoration: <strong style="color:var(--bright-text);">${ctx.escapeHtml(decoMeta.label)}</strong></div>` : ''}
      </div>
      <div style="display:flex;gap:8px;margin-top:4px;">
        ${isMe
          ? `<button type="button" class="btn btn-accent" id="uCardEdit" style="flex:1;justify-content:center;">Edit My Profile</button>`
          : `
            <button type="button" class="btn" id="uCardPing" style="flex:1;justify-content:center;">Ping @${ctx.escapeHtml(u.username)}</button>
            ${!u.isBot ? `<button type="button" class="btn btn-accent" id="uCardDm" style="flex:1;justify-content:center;">Direct Message</button>` : ''}
          `}
      </div>
    `);
    document.getElementById('mClose')?.addEventListener('click', ctx.closeModal);
    document.getElementById('uCardEdit')?.addEventListener('click', () => { ctx.closeModal(); openEditProfileModal(); });
    document.getElementById('uCardPing')?.addEventListener('click', () => { ctx.closeModal(); insertPing(u.username); });
    document.getElementById('uCardDm')?.addEventListener('click', () => { ctx.closeModal(); openDmWith(u.username); });
  }

  const BANNER_PRESETS = [
    'linear-gradient(135deg, #4f46e5, #0f172a)',
    'linear-gradient(135deg, #ec4899, #4c1d95)',
    'linear-gradient(135deg, #10b981, #0f172a)',
    'linear-gradient(135deg, #f97316, #7f1d1d)',
    'linear-gradient(135deg, #06b6d4, #1e1b4b)',
    'linear-gradient(135deg, #1f2937, #09090b)'
  ];

  function openEditProfileModal() {
    const me = ctx.appState.user || {};
    const meObj = members.find((m) => m.username === me.username) || me;
    let draftAvatar = meObj.avatar || '';
    let draftDeco = meObj.decoration || '';
    let draftBanner = meObj.banner || BANNER_PRESETS[0];

    ctx.openModal(`
      <div class="modal-head"><span>Edit Profile &amp; Decorations</span><button type="button" class="tb-icon-btn" id="mClose">${CLOSE_SVG}</button></div>
      <div style="display:flex;align-items:center;gap:14px;padding:4px 0 8px;">
        <div id="epPreviewAv">${renderAvatarHtml({ size: 64, name: cleanDisplay(meObj), avatar: draftAvatar, decoration: draftDeco, showDot: true, online: true, uid: 'ep_prev' })}</div>
        <div style="display:flex;flex-direction:column;gap:6px;flex:1;min-width:0;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <input type="file" id="epPfpFile" accept="image/*" style="display:none;" />
            <button type="button" class="btn" id="epUploadPfpBtn" style="height:28px;font-size:11.5px;">Upload PFP</button>
            <button type="button" class="btn" id="epClearPfpBtn" style="height:28px;font-size:11.5px;">Remove</button>
          </div>
          <input type="text" class="field-input" id="epPfpUrl" placeholder="Or paste image / GIF URL..." value="${ctx.escapeHtml(draftAvatar.startsWith('data:') ? '' : draftAvatar)}" style="height:30px;font-size:11.5px;" />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div>
          <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px;">Display Name</label>
          <input type="text" class="field-input" id="epDisplay" maxlength="32" value="${ctx.escapeHtml(cleanDisplay(meObj))}" style="height:32px;font-size:12.5px;" />
        </div>
        <div>
          <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px;">Custom Status</label>
          <input type="text" class="field-input" id="epStatus" maxlength="48" placeholder="Playing, studying, AFK..." value="${ctx.escapeHtml(meObj.customStatus || '')}" style="height:32px;font-size:12.5px;" />
        </div>
      </div>
      <div>
        <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px;">Bio</label>
        <input type="text" class="field-input" id="epBio" maxlength="140" placeholder="Tell people about yourself..." value="${ctx.escapeHtml(meObj.bio || '')}" style="height:32px;font-size:12.5px;" />
      </div>

      <div>
        <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:4px;">Profile Banner (Preset, Upload, or GIF URL)</label>
        <div class="chat-profile-banner" id="epBannerPreview" style="margin:0 0 8px;border-radius:10px;height:56px;${draftBanner ? (draftBanner.startsWith('linear-gradient') ? `background:${draftBanner};` : `background-image:url('${ctx.escapeHtml(draftBanner)}');`) : ''}"></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">
          ${BANNER_PRESETS.map((g) => `<button type="button" class="chat-banner-swatch ${draftBanner === g ? 'active' : ''}" data-pick-banner="${ctx.escapeHtml(g)}" style="background:${g};"></button>`).join('')}
          <input type="file" id="epBannerFile" accept="image/*" style="display:none;" />
          <button type="button" class="btn" id="epUploadBannerBtn" style="height:24px;padding:0 9px;font-size:11px;">Upload Banner</button>
        </div>
        <input type="text" class="field-input" id="epBannerUrl" placeholder="Or paste banner image / GIF URL (Discord, Tenor, Giphy)..." value="${ctx.escapeHtml(draftBanner && !draftBanner.startsWith('data:') && !draftBanner.startsWith('linear-gradient') ? draftBanner : '')}" style="height:30px;font-size:11.5px;" />
      </div>

      <div>
        <label style="font-size:11px;color:var(--text-muted);display:block;margin-bottom:6px;">Discord &amp; Astra Avatar Decorations</label>
        <div class="chat-deco-grid" id="epDecoGrid">
          ${DECORATIONS.map((d) => `
            <button type="button" class="chat-deco-card ${d.id === draftDeco ? 'active' : ''}" data-pick-deco="${ctx.escapeHtml(d.id)}">
              ${renderAvatarHtml({ size: 36, name: cleanDisplay(meObj), avatar: draftAvatar, decoration: d.id, uid: 'grid_' + d.id })}
              <span>${ctx.escapeHtml(d.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
        <button type="button" class="btn" id="epCancel">Cancel</button>
        <button type="button" class="btn btn-accent" id="epSave">Save Profile</button>
      </div>
    `);

    const refreshPreview = () => {
      const prev = document.getElementById('epPreviewAv');
      const disp = document.getElementById('epDisplay')?.value.trim() || cleanDisplay(meObj);
      if (prev) prev.innerHTML = renderAvatarHtml({ size: 64, name: disp, avatar: draftAvatar, decoration: draftDeco, showDot: true, online: true, uid: 'ep_prev' });
    };

    document.getElementById('mClose')?.addEventListener('click', ctx.closeModal);
    document.getElementById('epCancel')?.addEventListener('click', ctx.closeModal);
    document.getElementById('epUploadPfpBtn')?.addEventListener('click', () => document.getElementById('epPfpFile')?.click());
    document.getElementById('epClearPfpBtn')?.addEventListener('click', () => { draftAvatar = ''; document.getElementById('epPfpUrl').value = ''; refreshPreview(); });
    document.getElementById('epPfpUrl')?.addEventListener('input', (e) => { draftAvatar = e.target.value.trim(); refreshPreview(); });
    document.getElementById('epPfpFile')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        if (f.type === 'image/gif' || /\.gif$/i.test(f.name)) {
          if (rawUrl.length > 3.6 * 1024 * 1024) {
            ctx.showToast('GIF too large (max ~2.5MB)');
            return;
          }
          draftAvatar = rawUrl;
          refreshPreview();
          return;
        }
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 160;
          canvas.height = 160;
          const c2 = canvas.getContext('2d');
          const min = Math.min(img.width, img.height);
          c2.drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, 160, 160);
          draftAvatar = canvas.toDataURL('image/webp', 0.88);
          refreshPreview();
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(f);
    });
    const refreshBannerPreview = () => {
      const bp = document.getElementById('epBannerPreview');
      if (!bp) return;
      if (!draftBanner) { bp.style.background = ''; bp.style.backgroundImage = ''; return; }
      if (draftBanner.startsWith('linear-gradient')) {
        bp.style.backgroundImage = '';
        bp.style.background = draftBanner;
      } else {
        bp.style.background = '#12121a';
        bp.style.backgroundImage = `url("${draftBanner}")`;
      }
    };
    document.querySelectorAll('[data-pick-banner]').forEach((b) => {
      b.onclick = () => {
        draftBanner = b.dataset.pickBanner;
        const urlEl = document.getElementById('epBannerUrl');
        if (urlEl) urlEl.value = '';
        document.querySelectorAll('[data-pick-banner]').forEach((x) => x.classList.toggle('active', x === b));
        refreshBannerPreview();
      };
    });
    document.getElementById('epUploadBannerBtn')?.addEventListener('click', () => document.getElementById('epBannerFile')?.click());
    document.getElementById('epBannerUrl')?.addEventListener('input', (e) => {
      draftBanner = e.target.value.trim() || BANNER_PRESETS[0];
      document.querySelectorAll('[data-pick-banner]').forEach((x) => x.classList.remove('active'));
      refreshBannerPreview();
    });
    document.getElementById('epBannerFile')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        if (f.type === 'image/gif' || /\.gif$/i.test(f.name)) {
          if (rawUrl.length > 3.6 * 1024 * 1024) {
            ctx.showToast('GIF too large (max ~2.5MB)');
            return;
          }
          draftBanner = rawUrl;
          refreshBannerPreview();
          return;
        }
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 600;
          canvas.height = 180;
          const c2 = canvas.getContext('2d');
          const scale = Math.max(600 / img.width, 180 / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          c2.drawImage(img, (600 - w) / 2, (180 - h) / 2, w, h);
          draftBanner = canvas.toDataURL('image/webp', 0.86);
          refreshBannerPreview();
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(f);
    });
    document.querySelectorAll('[data-pick-deco]').forEach((b) => {
      b.onclick = () => {
        draftDeco = b.dataset.pickDeco;
        document.querySelectorAll('[data-pick-deco]').forEach((x) => x.classList.toggle('active', x === b));
        refreshPreview();
      };
    });
    document.getElementById('epSave')?.addEventListener('click', async () => {
      const displayName = document.getElementById('epDisplay')?.value.trim() || '';
      const customStatus = document.getElementById('epStatus')?.value.trim() || '';
      const bio = document.getElementById('epBio')?.value.trim() || '';
      try {
        const avRes = await fetch('/api/chat/avatar', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ avatar: draftAvatar })
        });
        const avJ = await avRes.json();
        if (!avRes.ok || !avJ.ok) return ctx.showToast(avJ.error || 'Avatar save failed');

        const decRes = await fetch('/api/chat/decoration', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decoration: draftDeco, customStatus, bio, displayName, banner: draftBanner })
        });
        const decJ = await decRes.json();
        if (!decRes.ok || !decJ.ok) return ctx.showToast(decJ.error || 'Profile save failed');

        if (Array.isArray(decJ.members)) members = decJ.members;
        if (ctx.appState.user) {
          ctx.appState.user.avatar = draftAvatar;
          ctx.appState.user.decoration = draftDeco;
          ctx.appState.user.customStatus = customStatus;
          ctx.appState.user.bio = bio;
          ctx.appState.user.banner = draftBanner;
          if (displayName) ctx.appState.user.displayName = displayName;
          try {
            localStorage.setItem(`astra.profile.${ctx.appState.user.username}`, JSON.stringify({
              avatar: draftAvatar,
              decoration: draftDeco,
              customStatus,
              bio,
              banner: draftBanner,
              displayName
            }));
          } catch {}
        }
        syncMeBar();
        renderMembers();
        renderMessages();
        ctx.closeModal();
        ctx.showToast('Profile updated');
      } catch {
        ctx.showToast('Failed to save profile');
      }
    });
  }

  function renderChannels() {
    const meName = ctx.appState.user?.username || '';
    const textChannels = (channels || []).filter((c) => c.type !== 'voice');
    const serverHtml = `<div class="chat-cat-head" style="padding:4px 8px;">Channels</div>` + textChannels.map((c) => `
      <button type="button" class="chat-ch-btn ${c.id === activeChannel ? 'active' : ''}" data-ch="${ctx.escapeHtml(c.id)}">
        <span># ${ctx.escapeHtml(c.name)}</span>
      </button>
    `).join('');

    const dmListHtml = dmPeers.length
      ? `<div class="chat-cat-head" style="padding:10px 8px 4px;">Direct Messages</div>` + dmPeers.map((peer) => {
          const chId = dmChannelId(meName, peer);
          const mObj = members.find((m) => m.username === peer) || { username: peer, displayName: peer };
          return `<button type="button" class="chat-ch-btn ${chId === activeChannel ? 'active' : ''}" data-ch="${ctx.escapeHtml(chId)}">
            <span style="display:flex;align-items:center;gap:7px;min-width:0;">
              ${renderAvatarHtml({ size: 20, name: cleanDisplay(mObj), avatar: mObj.avatar, decoration: mObj.decoration, showDot: true, online: mObj.online, uid: 'dm_' + peer })}
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${ctx.escapeHtml(cleanDisplay(mObj))}</span>
            </span>
          </button>`;
        }).join('')
      : '';

    chListEl.innerHTML = serverHtml + dmListHtml;
  }

  chListEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ch]');
    if (b) loadChannel(b.dataset.ch);
  });

  function renderMembers() {
    const online = members.filter((m) => m.online);
    const offline = members.filter((m) => !m.online);
    const rowHtml = (m) => `
      <div class="chat-member-row clickable" data-member-user="${ctx.escapeHtml(m.username)}">
        ${renderAvatarHtml({ size: 28, name: cleanDisplay(m), avatar: m.avatar, decoration: m.decoration, showDot: true, online: m.online, uid: 'mem_' + m.username })}
        <div style="min-width:0;flex:1;">
          <div style="font-size:12.5px;font-weight:600;color:${m.online ? 'var(--bright-text)' : 'var(--text-muted)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(cleanDisplay(m))}</div>
          ${m.customStatus ? `<div style="font-size:10.5px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(m.customStatus)}</div>` : ''}
        </div>
        ${m.role === 'admin' ? `<span class="chat-role-badge" style="color:var(--accent);font-size:9.5px;">Admin</span>` : ''}
      </div>
    `;
    membersEl.innerHTML =
      `<div class="chat-cat-head">Online — ${online.length}</div>` +
      online.map(rowHtml).join('') +
      (offline.length ? `<div class="chat-cat-head" style="margin-top:8px;">Offline — ${offline.length}</div>` + offline.map(rowHtml).join('') : '');
    syncMeBar();
  }

  membersEl.addEventListener('click', (e) => {
    const el = e.target.closest('[data-member-user]');
    if (el) openUserCard(el.dataset.memberUser);
  });

  function formatDayLabel(ts) {
    const d = new Date(ts || Date.now());
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return 'Today';
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });
  }

  let memberMap = new Map();
  let lastRenderedDay = '';
  let lastRenderedMsg = null;

  function rebuildMemberMap() {
    memberMap = new Map(members.map((x) => [x.username, x]));
  }

  function buildMsgHtml(m, prevMsg, lastDay) {
    const me = ctx.appState.user;
    const myHandle = me?.username ? `@${me.username.toLowerCase()}` : '';
    const name = cleanDisplay(m);
    const tsNum = m.ts || Date.now();
    const dayLbl = formatDayLabel(tsNum);
    let dividerHtml = '';
    let nextDay = lastDay;
    let basePrev = prevMsg;
    if (dayLbl !== lastDay) {
      nextDay = dayLbl;
      basePrev = null;
      dividerHtml = `<div class="chat-date-divider">${ctx.escapeHtml(dayLbl)}</div>`;
    }
    const isGrouped = !!(basePrev && basePrev.username === m.username && !m.replyTo && (tsNum - (basePrev.ts || 0)) < 5 * 60 * 1000);
    const mem = memberMap.get(m.username);
    const avUrl = m.avatar || mem?.avatar || '';
    const deco = m.decoration || mem?.decoration || '';
    const ts = new Date(tsNum).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const canMod = me && (me.role === 'admin' || me.username === m.username);
    const txtLower = String(m.text || '').toLowerCase();
    const isMentioned = (myHandle && txtLower.includes(myHandle)) || txtLower.includes('@everyone');

    const replyHdr = m.replyTo
      ? `<div class="chat-reply-ref"><span class="chat-reply-spine"></span><span><strong>@${ctx.escapeHtml(m.replyTo.displayName || m.replyTo.username)}</strong> ${ctx.escapeHtml(String(m.replyTo.text || '').slice(0, 60))}</span></div>`
      : '';
    const mediaHtml = m.mediaUrl
      ? `<img class="chat-attach-img" src="${ctx.escapeHtml(m.mediaUrl)}" alt="GIF" loading="lazy" decoding="async" />`
      : '';
    const attachHtml = Array.isArray(m.attachments) && m.attachments.length
      ? m.attachments.map((a) => {
          if (!a || !a.url) return '';
          if (/^image\//i.test(a.mimeType || '')) {
            return `<img class="chat-attach-img" src="${ctx.escapeHtml(a.url)}" alt="${ctx.escapeHtml(a.filename || 'image')}" loading="lazy" decoding="async" />`;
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

    const html = `${dividerHtml}
      <div class="chat-msg ${isGrouped ? 'grouped' : ''} ${isMentioned ? 'mentioned' : ''}" data-msg-id="${ctx.escapeHtml(m.id)}">
        ${isGrouped
          ? `<div class="chat-msg-gutter-time">${ts}</div>`
          : `<div class="chat-msg-pfp clickable" data-open-user="${ctx.escapeHtml(m.username)}">${renderAvatarHtml({ size: 36, name, avatar: avUrl, decoration: deco, uid: m.id })}</div>`}
        <div class="chat-msg-body">
          ${replyHdr}
          ${isGrouped ? '' : `
            <div class="chat-msg-head">
              <span class="chat-msg-author clickable" data-open-user="${ctx.escapeHtml(m.username)}">${ctx.escapeHtml(name)}</span>
              ${m.role === 'admin' ? `<span class="chat-role-badge" style="color:var(--accent);">Admin</span>` : ''}
              <span class="chat-msg-time">${ts}${m.editedAt ? ' (edited)' : ''}</span>
            </div>
          `}
          <div class="chat-msg-text">${formatChatText(m.text || '')}</div>
          ${mediaHtml}
          ${attachHtml}
          ${reactHtml}
        </div>
        <div class="chat-msg-actions">
          ${['👍', '❤️', '😂', '🔥'].map((em) => `<button type="button" class="chat-act-btn" data-quick-react="${em}" title="React ${em}">${em}</button>`).join('')}
          <button type="button" class="chat-act-btn" data-act="ping">Ping</button>
          <button type="button" class="chat-act-btn" data-act="reply">Reply</button>
          ${canMod ? `<button type="button" class="chat-act-btn" data-act="pin">${m.pinned ? 'Unpin' : 'Pin'}</button>` : ''}
          ${canMod ? `<button type="button" class="chat-act-btn" data-act="edit">Edit</button>` : ''}
          ${canMod ? `<button type="button" class="chat-act-btn" data-act="del">Delete</button>` : ''}
        </div>
      </div>`;
    return { html, nextDay, nextPrev: m };
  }

  function renderMessages() {
    rebuildMemberMap();
    const pins = messages.filter((m) => m.pinned);
    if (pins.length) {
      pinBar.classList.add('visible');
      pinText.textContent = `${cleanDisplay(pins[pins.length - 1])}: ${pins[pins.length - 1].text || ''}`;
    } else {
      pinBar.classList.remove('visible');
    }

    const searchQ = (container.querySelector('#chatSearchInput')?.value || '').trim().toLowerCase();
    const visibleMessages = searchQ
      ? messages.filter((m) => String(m.text || '').toLowerCase().includes(searchQ) || cleanDisplay(m).toLowerCase().includes(searchQ))
      : messages;
    let lastDay = '';
    let prevMsg = null;
    const chunks = [];
    for (const m of visibleMessages) {
      const built = buildMsgHtml(m, prevMsg, lastDay);
      lastDay = built.nextDay;
      prevMsg = built.nextPrev;
      chunks.push(built.html);
    }
    lastRenderedDay = lastDay;
    lastRenderedMsg = prevMsg;
    feedEl.innerHTML = chunks.join('');
    feedEl.scrollTop = feedEl.scrollHeight;
  }

  function appendSingleMessage(m) {
    if (!m) return;
    const searchQ = (container.querySelector('#chatSearchInput')?.value || '').trim();
    if (searchQ) return renderMessages();
    rebuildMemberMap();
    const atBottom = (feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight) < 120;
    const built = buildMsgHtml(m, lastRenderedMsg, lastRenderedDay);
    lastRenderedDay = built.nextDay;
    lastRenderedMsg = built.nextPrev;
    feedEl.insertAdjacentHTML('beforeend', built.html);
    if (atBottom) feedEl.scrollTop = feedEl.scrollHeight;
  }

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

  feedEl.addEventListener('click', async (e) => {
    const proxyLink = e.target.closest('[data-open-proxy]');
    if (proxyLink) { e.preventDefault(); ctx.openExternalUrl(proxyLink.dataset.openProxy); return; }
    const userEl = e.target.closest('[data-open-user]');
    if (userEl) { openUserCard(userEl.dataset.openUser); return; }
    const pingEl = e.target.closest('[data-ping-user]');
    if (pingEl) { openUserCard(pingEl.dataset.pingUser.replace(/^@/, '')); return; }
    const qReact = e.target.closest('[data-quick-react]');
    if (qReact) {
      const msgId = qReact.closest('[data-msg-id]')?.dataset.msgId;
      if (msgId) toggleReact(msgId, qReact.dataset.quickReact);
      return;
    }
    const rPill = e.target.closest('[data-react-msg]');
    if (rPill) { toggleReact(rPill.dataset.reactMsg, rPill.dataset.emoji); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const msgId = btn.closest('[data-msg-id]')?.dataset.msgId;
    const msg = messages.find((x) => x.id === msgId);
    if (!msg) return;
    const act = btn.dataset.act;
    if (act === 'ping') {
      insertPing(msg.username);
    } else if (act === 'reply') {
      replyTarget = msg;
      replyLabel.textContent = `Replying to ${cleanDisplay(msg)}`;
      replyStrip.classList.add('visible');
      chatInput?.focus();
    } else if (act === 'del') {
      await fetch(`/api/chat/messages?channel=${encodeURIComponent(activeChannel)}&messageId=${encodeURIComponent(msgId)}`, { method: 'DELETE', credentials: 'same-origin' });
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
        body: JSON.stringify({ channel: activeChannel, messageId: msgId, text: next.trim() })
      });
      if (r.ok) {
        const j = await r.json();
        const idx = messages.findIndex((x) => x.id === msgId);
        if (idx !== -1 && j.message) messages[idx] = j.message;
        renderMessages();
      }
    }
  });

  async function loadChannel(ch) {
    activeChannel = ch;
    const isDm = ch.startsWith('dm:');
    let titleText = ch;
    let topicText = '';
    if (isDm) {
      const meName = (ctx.appState.user?.username || '').toLowerCase();
      const peer = ch.slice(3).split(':').find((x) => x !== meName) || 'DM';
      const peerObj = members.find((m) => m.username === peer);
      titleText = peerObj ? cleanDisplay(peerObj) : peer;
      topicText = peerObj?.customStatus || 'Direct Message';
      container.querySelector('#chatChIcon').textContent = '@';
      if (chatInput) chatInput.placeholder = `Message @${peer}`;
    } else {
      container.querySelector('#chatChIcon').textContent = '#';
      if (chatInput) chatInput.placeholder = `Message #${ch} (use @ to ping)`;
    }
    container.querySelector('#chatChTitle').textContent = titleText;
    container.querySelector('#chatChTopic').textContent = topicText;
    renderChannels();
    try {
      const r = await fetch(`/api/chat/messages?channel=${encodeURIComponent(ch)}&limit=120`, { credentials: 'same-origin' });
      const j = await r.json();
      if (j && j.ok) {
        channels = j.channels || channels;
        messages = j.messages || [];
        members = j.members || members;
        if (!isDm) {
          const curObj = channels.find((x) => x.id === ch);
          container.querySelector('#chatChTopic').textContent = curObj?.topic || '';
        }
        renderChannels();
        renderMembers();
        renderMessages();
      }
    } catch {}
  }

  function updateMentionAutocomplete() {
    if (!chatInput || !mentionPop) return;
    const val = chatInput.value;
    const caret = chatInput.selectionStart ?? val.length;
    const before = val.slice(0, caret);
    const m = before.match(/(^|\s)@([a-zA-Z0-9_.-]*)$/);
    if (!m) {
      mentionStartIdx = -1;
      mentionPop.classList.remove('visible');
      return;
    }
    mentionStartIdx = before.length - m[2].length - 1;
    const q = m[2].toLowerCase();
    const hits = members.filter((u) => u.username.toLowerCase().includes(q) || cleanDisplay(u).toLowerCase().includes(q)).slice(0, 6);
    if (!hits.length) {
      mentionPop.classList.remove('visible');
      return;
    }
    mentionPop.innerHTML = hits.map((u) => `
      <button type="button" class="chat-mention-opt" data-pick-mention="${ctx.escapeHtml(u.username)}">
        ${renderAvatarHtml({ size: 22, name: cleanDisplay(u), avatar: u.avatar, decoration: u.decoration, uid: 'mp_' + u.username })}
        <span style="font-weight:700;">${ctx.escapeHtml(cleanDisplay(u))}</span>
        <span style="color:var(--text-muted);font-size:11.5px;">@${ctx.escapeHtml(u.username)}</span>
      </button>
    `).join('');
    mentionPop.classList.add('visible');
    mentionPop.querySelectorAll('[data-pick-mention]').forEach((b) => {
      b.onclick = () => {
        const handle = b.dataset.pickMention;
        const after = val.slice(caret);
        chatInput.value = `${val.slice(0, mentionStartIdx)}@${handle} ${after}`;
        mentionPop.classList.remove('visible');
        chatInput.focus();
      };
    });
  }
  chatInput?.addEventListener('input', updateMentionAutocomplete);
  container.querySelector('#chatPingBtn')?.addEventListener('click', () => {
    if (!chatInput) return;
    const cur = chatInput.value;
    chatInput.value = cur + (cur && !cur.endsWith(' ') ? ' @' : '@');
    chatInput.focus();
    updateMentionAutocomplete();
  });

  let unmounted = false;
  let wsRetryTimer = null;

  function connectWs() {
    if (unmounted) return;
    if (chatWs && (chatWs.readyState === 0 || chatWs.readyState === 1)) return;
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    chatWs = new WebSocket(`${proto}${location.host}/chat-ws`);
    chatWs.onopen = () => {
      if (wsPill) { wsPill.textContent = 'live'; wsPill.className = 'badge-pill ok'; }
    };
    chatWs.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data);
        if ((d.type === 'message' || d.type === 'chat-message') && d.message) {
          if (d.channel === activeChannel && !messages.some((m) => m.id === d.message.id)) {
            messages.push(d.message);
            appendSingleMessage(d.message);
          }
        } else if (d.type === 'message-update' && d.channel === activeChannel && d.message) {
          const i = messages.findIndex((m) => m.id === d.message.id);
          if (i !== -1) { messages[i] = d.message; renderMessages(); }
        } else if (d.type === 'message-delete' && d.channel === activeChannel) {
          messages = messages.filter((m) => m.id !== d.messageId);
          renderMessages();
        } else if (d.type === 'members-update' && Array.isArray(d.members)) {
          members = d.members;
          rebuildMemberMap();
          renderMembers();
        }
      } catch {}
    };
    chatWs.onclose = () => {
      if (wsPill) { wsPill.textContent = 'reconnecting'; wsPill.className = 'badge-pill warn'; }
      if (!unmounted) {
        clearTimeout(wsRetryTimer);
        wsRetryTimer = setTimeout(connectWs, 2500);
      }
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
  container.querySelector('#chatSearchInput')?.addEventListener('input', () => renderMessages());
  const emojiPop = container.querySelector('#chatEmojiPop');
  const EMOJI_GRID = ['😂', '🔥', '💀', '👍', '❤️', '👀', '😭', '💯', '✨', '🎮', '🚀', '⚡', '🎉', '🤔', '💜', '😎', '🙌', '🤝'];
  if (emojiPop) {
    emojiPop.innerHTML = EMOJI_GRID.map((em) => `<button type="button" class="chat-emoji-opt" data-ins-em="${em}">${em}</button>`).join('');
    emojiPop.querySelectorAll('[data-ins-em]').forEach((b) => {
      b.onclick = () => {
        if (!chatInput) return;
        chatInput.value = (chatInput.value ? chatInput.value + ' ' : '') + b.dataset.insEm + ' ';
        emojiPop.classList.remove('visible');
        chatInput.focus();
      };
    });
  }
  container.querySelector('#chatEmojiBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    emojiPop?.classList.toggle('visible');
  });

  container.querySelector('#chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text && !pendingAttachment) return;
    chatInput.value = '';
    mentionPop?.classList.remove('visible');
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
      appendSingleMessage(j.message);
    }
    if (j.botMessage && !messages.some((m) => m.id === j.botMessage.id)) {
      messages.push(j.botMessage);
      appendSingleMessage(j.botMessage);
    }
  };

  container.querySelector('#chatMeBar')?.addEventListener('click', (e) => {
    if (e.target.closest('#chatMembersToggleBtn')) return;
    openEditProfileModal();
  });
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

  const alertsBtn = container.querySelector('#chatAlertsBtn');
  if (alertsBtn) {
    const syncAlertsLabel = () => {
      if (typeof Notification === 'undefined') { alertsBtn.style.display = 'none'; return; }
      if (Notification.permission === 'granted') {
        alertsBtn.textContent = 'Alerts On';
        alertsBtn.style.borderColor = 'color-mix(in srgb, #22c55e 45%, transparent)';
        alertsBtn.style.color = '#4ade80';
      } else if (Notification.permission === 'denied') {
        alertsBtn.textContent = 'Blocked';
      } else {
        alertsBtn.textContent = 'Enable Alerts';
      }
    };
    syncAlertsLabel();
    alertsBtn.onclick = async () => {
      if (typeof Notification === 'undefined') return;
      try {
        await Notification.requestPermission();
        syncAlertsLabel();
      } catch {}
    };
  }

  connectWs();
  await loadChannel('general');

  return () => {
    unmounted = true;
    clearTimeout(wsRetryTimer);
    try { if (chatWs) chatWs.close(); } catch {}
    chatWs = null;
  };
}
