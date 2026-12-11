// Astra Chat — 1:1 Discord UI, Live Typing, Markdown, Role Colors, GIFs, Pins & Profile Popouts (/chat)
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

const SVG_HASH = (sz = 18) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="currentColor"><path d="M5.88657 21C5.57547 21 5.3399 20.7189 5.39427 20.4126L6.00001 17H2.59511C2.28449 17 2.04905 16.7198 2.10259 16.4138L2.27759 15.4138C2.31946 15.1746 2.52722 15 2.77011 15H6.35001L7.41001 9H4.00511C3.69449 9 3.45905 8.71977 3.51259 8.41381L3.68759 7.41381C3.72946 7.17456 3.93722 7 4.18011 7H7.76001L8.39677 3.41262C8.43914 3.17391 8.64664 3 8.88907 3H9.87344C10.1845 3 10.4201 3.28107 10.3657 3.58738L9.76001 7H15.76L16.3968 3.41262C16.4391 3.17391 16.6466 3 16.8891 3H17.8734C18.1845 3 18.4201 3.28107 18.3657 3.58738L17.76 7H21.1649C21.4755 7 21.711 7.28023 21.6574 7.58619L21.4824 8.58619C21.4406 8.82544 21.2328 9 20.9899 9H17.41L16.35 15H19.7549C20.0655 15 20.301 15.2802 20.2474 15.5862L20.0724 16.5862C20.0306 16.8254 19.8228 17 19.5799 17H16L15.3632 20.5874C15.3209 20.8261 15.1134 21 14.8709 21H13.8866C13.5755 21 13.3399 20.7189 13.3943 20.4126L14 17H8.00001L7.36325 20.5874C7.32088 20.8261 7.11337 21 6.87094 21H5.88657ZM9.41045 9L8.35045 15H14.3504L15.4104 9H9.41045Z"/></svg>`;
const SVG_SPEAKER = (sz = 18) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="currentColor"><path d="M11.383 3.07904C11.009 2.92504 10.579 3.01004 10.293 3.29604L6 8.00204H3C2.45 8.00204 2 8.45304 2 9.00204V15.002C2 15.552 2.45 16.002 3 16.002H6L10.293 20.71C10.579 20.996 11.009 21.082 11.383 20.927C11.757 20.772 12 20.407 12 20.002V4.00204C12 3.59904 11.757 3.23204 11.383 3.07904Z"/><path d="M14 9.00204C14 9.00204 15.5 10.2 15.5 12.002C15.5 13.804 14 15.002 14 15.002" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M17.5 6.5C17.5 6.5 20 8.8 20 12C20 15.2 17.5 17.5 17.5 17.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const SVG_CHEVRON = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;
const SVG_PIN = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H14.5C13.67 3 13 3.67 13 4.5V5L10.5 7.5C9.5 7.2 8.1 7.3 7.2 8.2L6.5 8.9L10.3 12.7L6 17V18H7L11.3 13.7L15.1 17.5L15.8 16.8C16.7 15.9 16.8 14.5 16.5 13.5L19 11H19.5C20.33 11 21 10.33 21 9.5V5C21 3.9 20.1 3 19 3Z"/></svg>`;
const SVG_BELL = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>`;
const SVG_MEMBERS = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M14 8.006C14 5.792 12.209 4 10 4C7.791 4 6 5.792 6 8.006C6 10.22 7.791 12.012 10 12.012C12.209 12.012 14 10.22 14 8.006ZM14 14.012H6C3.791 14.012 2 15.804 2 18.018V20H18V18.018C18 15.804 16.209 14.012 14 14.012Z"/><path d="M18.3 12.1C19.8 11.4 20.8 9.8 20.8 8C20.8 5.8 19 4 16.8 4C16.1 4 15.5 4.2 14.9 4.5C15.6 5.5 16 6.7 16 8C16 9.3 15.6 10.5 14.9 11.5C15.5 11.8 16.1 12 16.8 12C17.3 12 17.8 11.9 18.3 12.1ZM22 18V20H20V18C20 16.4 19 15 17.6 14.4C20.1 14.6 22 16.1 22 18Z"/></svg>`;
const SVG_GEAR = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.31-.07.63-.07.94s.02.63.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/></svg>`;
const SVG_MIC = (muted) => muted
  ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f23f42" stroke-width="2" stroke-linecap="round"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`
  : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;
const SVG_HEADPHONES = (deaf) => deaf
  ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f23f42" stroke-width="2" stroke-linecap="round"><line x1="2" y1="2" x2="22" y2="22"/><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>`
  : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>`;
const SVG_CLOSE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
const SVG_REPLY = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M10 8.26667V4L3 11.4667L10 18.9333V14.56C15 14.56 18.5 16.2667 21 20C20 14.6667 17 9.33333 10 8.26667Z"/></svg>`;
const SVG_PLUS_CIRCLE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z"/></svg>`;

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/chat.css');

  let activeChannel = 'general';
  let channels = [];
  let messages = [];
  let pinnedMessages = [];
  let members = [];
  let memberMap = new Map();
  let unreadCounts = {};
  let dmPeers = [];
  let replyTarget = null;
  let mentionStartIdx = -1;
  let micMuted = false;
  let deafened = false;
  let voicePeers = [];
  let activeVoiceChannel = '';
  let hasMoreMessages = false;
  let oldestTs = 0;
  let collapseState = { text: false, dm: false, voice: false };
  const typingPeers = new Map(); // username -> { displayName, until }

  try {
    dmPeers = JSON.parse(localStorage.getItem('astra.chat.dms') || '[]');
    if (!Array.isArray(dmPeers)) dmPeers = [];
  } catch { dmPeers = []; }

  container.innerHTML = `
    <div class="chat-shell" id="chatShellGrid">
      <aside class="chat-channels-col">
        <div class="chat-srv-head" id="chatSrvHead" title="Astra Server · Roles & Channels">
          <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Astra</span>
          <div class="chat-srv-actions">
            <button type="button" class="dc-icon-btn" id="chatRolesBtn" title="Roles" style="width:26px;height:26px;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z"/></svg>
            </button>
            <span style="color:#b5bac1;display:inline-flex;">${SVG_CHEVRON}</span>
          </div>
        </div>
        <div class="chat-ch-scroll" id="chatChList"></div>
        <div id="chatVoiceBar" style="display:none;padding:8px 10px;background:#232428;border-bottom:1px solid rgba(255,255,255,0.06);align-items:center;justify-content:space-between;gap:8px;">
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:700;color:#23a55a;">Voice Connected</div>
            <div id="chatVoiceName" style="font-size:11px;color:#949ba4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Voice Lounge</div>
          </div>
          <button type="button" class="dc-icon-btn" id="chatVoiceLeaveBtn" title="Disconnect" style="color:#f23f42;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.956.956 0 0 1-.29-.7c0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/></svg>
          </button>
        </div>
        <div class="chat-me-bar">
          <div class="chat-me-card" id="chatMeBar" title="Click to edit profile, PFP, banner &amp; decorations">
            <div id="chatMeAv" class="chat-av-wrap" style="width:32px;height:32px;"></div>
            <div style="min-width:0;flex:1;">
              <div style="font-size:13px;font-weight:700;color:var(--dc-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;" id="chatMeName">${ctx.escapeHtml(ctx.appState.user?.displayName || ctx.appState.user?.username || 'user')}</div>
              <div style="font-size:11px;color:var(--dc-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;" id="chatMeStatus">Online</div>
            </div>
          </div>
          <div class="chat-me-actions">
            <button type="button" class="dc-icon-btn" id="chatMicBtn" title="Mute">${SVG_MIC(false)}</button>
            <button type="button" class="dc-icon-btn" id="chatDeafBtn" title="Deafen">${SVG_HEADPHONES(false)}</button>
            <button type="button" class="dc-icon-btn" id="chatEditProfileBtn" title="User Settings &amp; Profile">${SVG_GEAR}</button>
          </div>
        </div>
      </aside>

      <section class="chat-main-col">
        <div class="chat-head-bar">
          <div class="chat-head-left">
            <span id="chatChIcon" style="color:#80848e;display:inline-flex;flex-shrink:0;">${SVG_HASH(22)}</span>
            <span id="chatChTitle" style="font-size:15.5px;font-weight:700;color:var(--dc-bright);white-space:nowrap;">general</span>
            <span class="chat-head-divider"></span>
            <span id="chatChTopic" class="chat-head-topic"></span>
          </div>
          <div class="chat-head-right">
            <button type="button" class="dc-icon-btn" id="chatPinsBtn" title="Pinned Messages">${SVG_PIN}</button>
            <button type="button" class="dc-icon-btn" id="chatAlertsBtn" title="Notification Settings">${SVG_BELL}</button>
            <button type="button" class="dc-icon-btn active" id="chatMembersToggleBtn" title="Hide Member List">${SVG_MEMBERS}</button>
            <input type="text" id="chatSearchInput" class="dc-search-box" placeholder="Search" autocomplete="off" />
            <span id="chatWsPill" class="badge-pill" style="margin-left:4px;font-size:10px;">connecting</span>
          </div>
        </div>

        <div class="chat-pin-bar" id="chatPinBar" title="Click to view all pinned messages">
          <span style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
            <span style="color:#949ba4;display:inline-flex;flex-shrink:0;">${SVG_PIN}</span>
            <span id="chatPinText" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Pinned</span>
          </span>
          <span style="font-size:11px;color:#5865f2;font-weight:700;">View Pins</span>
        </div>

        <div class="chat-feed" id="chatFeed"></div>

        <div class="dc-typing-bar" id="chatTypingBar"></div>

        <div class="chat-reply-strip" id="chatReplyStrip">
          <span id="chatReplyLabel">Replying to...</span>
          <button type="button" class="chat-act-btn" id="chatCancelReply">${SVG_CLOSE}</button>
        </div>

        <div class="chat-composer-wrap">
          <div class="chat-mention-pop" id="chatMentionPop"></div>
          <div class="chat-emoji-pop" id="chatEmojiPop"></div>
          <div class="dc-gif-pop" id="chatGifPop">
            <input type="text" id="chatGifSearch" class="dc-search-box" style="width:100%;height:30px;" placeholder="Search Tenor GIFs..." />
            <div class="dc-gif-grid" id="chatGifGrid"></div>
          </div>
          <div class="chat-pending-attach" id="chatPendingAttach">
            <span id="chatPendingName">Attachment ready</span>
            <button type="button" class="chat-act-btn" id="chatPendingRm">${SVG_CLOSE}</button>
          </div>
          <form class="chat-composer" id="chatForm">
            <input type="file" id="chatFileInput" accept="image/*,video/mp4,video/webm,.pdf,.txt" style="display:none;" />
            <button type="button" class="dc-icon-btn" id="chatUploadBtn" title="Upload a file">${SVG_PLUS_CIRCLE}</button>
            <input type="text" id="chatInput" placeholder="Message #general" autocomplete="off" />
            <button type="button" class="dc-gif-tag" id="chatGifBtn" title="Send a GIF">GIF</button>
            <button type="button" class="dc-icon-btn" id="chatPingBtn" title="Mention @user" style="width:30px;height:30px;">@</button>
            <button type="button" class="dc-icon-btn" id="chatEmojiBtn" title="Emoji" style="width:30px;height:30px;">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm3.5 6c.83 0 1.5.67 1.5 1.5S16.33 11 15.5 11 14 10.33 14 9.5 14.67 8 15.5 8zm-7 0c.83 0 1.5.67 1.5 1.5S9.33 11 8.5 11 7 10.33 7 9.5 7.67 8 8.5 8zm3.5 9.5c-2.33 0-4.31-1.46-5.11-3.5h10.22c-.8 2.04-2.78 3.5-5.11 3.5z"/></svg>
            </button>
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
  const typingBar = container.querySelector('#chatTypingBar');
  const replyStrip = container.querySelector('#chatReplyStrip');
  const replyLabel = container.querySelector('#chatReplyLabel');
  const mentionPop = container.querySelector('#chatMentionPop');
  const chatInput = container.querySelector('#chatInput');
  const emojiPop = container.querySelector('#chatEmojiPop');
  const gifPop = container.querySelector('#chatGifPop');
  const gifGrid = container.querySelector('#chatGifGrid');
  const gifSearch = container.querySelector('#chatGifSearch');

  function cleanDisplay(m) {
    return String(m?.displayName || m?.username || 'user').replace(/^admin\s+/i, '').trim() || 'user';
  }

  function rebuildMemberMap() {
    memberMap = new Map(members.map((x) => [x.username, x]));
  }

  function primaryRoleColor(m) {
    if (m?.isBot) return '#99aab5';
    const roles = Array.isArray(m?.visualRoles) ? m.visualRoles : [];
    const hit = roles.find((r) => r && r.color);
    if (hit) return hit.color;
    if (m?.role === 'admin') return '#f0b232';
    return '';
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
      ? `<img src="${ctx.escapeHtml(opts.avatar)}" alt="" loading="lazy" decoding="async" />`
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
    if (stEl) stEl.textContent = meObj.customStatus || 'Online';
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

  function formatInlineSegment(seg) {
    let h = ctx.escapeHtml(seg);
    h = h.replace(/`([^`\n]+)`/g, '<code class="chat-code-inline">$1</code>');
    h = h.replace(/\|\|([^|]+)\|\|/g, '<span class="dc-spoiler" data-spoiler="1">$1</span>');
    h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/__([^_\n]+)__/g, '<u>$1</u>');
    h = h.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
    h = h.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    h = h.replace(/(^|\s)(@(?:[a-zA-Z0-9_.-]{2,24}|everyone))/g, '$1<span class="chat-mention" data-ping-user="$2">$2</span>');
    return h;
  }

  function formatChatText(raw) {
    const text = String(raw || '');
    // Extract fenced ```code blocks``` first
    const parts = text.split(/(```[\s\S]*?```)/g);
    return parts.map((part) => {
      if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
        const inner = part.slice(3, -3).replace(/^[a-z0-9_-]+\n/i, '');
        return `<pre class="dc-codeblock"><code>${ctx.escapeHtml(inner.trim())}</code></pre>`;
      }
      // Line-by-line for > blockquotes, preserving URLs
      const lines = part.split('\n');
      return lines.map((line) => {
        const isQuote = line.startsWith('> ');
        const cleanLine = isQuote ? line.slice(2) : line;
        const re = /(https?:\/\/[^\s<>"']+)/gi;
        let out = '';
        let last = 0;
        let m;
        while ((m = re.exec(cleanLine)) !== null) {
          out += formatInlineSegment(cleanLine.slice(last, m.index));
          const url = m[1];
          out += `<a href="#" class="chat-link" data-open-proxy="${ctx.escapeHtml(url)}">${ctx.escapeHtml(url)}</a>`;
          last = m.index + m[0].length;
        }
        out += formatInlineSegment(cleanLine.slice(last));
        return isQuote ? `<div class="dc-blockquote"><div>${out}</div></div>` : out;
      }).join('\n');
    }).join('');
  }

  function formatDiscordTimestamp(tsNum) {
    const d = new Date(tsNum || Date.now());
    const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return `Today at ${timeStr}`;
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return `Yesterday at ${timeStr}`;
    return `${d.toLocaleDateString([], { month: '2-digit', day: '2-digit', year: 'numeric' })} ${timeStr}`;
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

  /* ---------------------------------------------------------------- */
  /* Modals: User Profile Popout, Edit Profile, Pins, Custom Roles    */
  /* ---------------------------------------------------------------- */

  function openUserCard(username) {
    const u = members.find((m) => m.username === username);
    if (!u) return;
    const isMe = ctx.appState.user?.username === u.username;
    const decoMeta = DECO_MAP.get(u.decoration || '');
    const bannerStyle = u.banner
      ? (u.banner.startsWith('linear-gradient') ? `background:${u.banner};` : `background-image:url("${ctx.escapeHtml(u.banner)}");`)
      : '';
    const rolesHtml = Array.isArray(u.visualRoles) && u.visualRoles.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">${u.visualRoles.map((r) => `<span style="display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:4px;font-size:11.5px;font-weight:600;background:#1e1f22;color:#dbdee1;"><span style="width:10px;height:10px;border-radius:50%;background:${ctx.escapeHtml(r.color || '#5865f2')};flex-shrink:0;"></span>${ctx.escapeHtml(r.name)}</span>`).join('')}</div>`
      : '';
    ctx.openModal(`
      <div class="chat-profile-banner" style="${bannerStyle}"></div>
      <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-top:-38px;margin-bottom:8px;">
        <div style="padding:4px;border-radius:50%;background:#111214;">
          ${renderAvatarHtml({ size: 76, name: cleanDisplay(u), avatar: u.avatar, decoration: u.decoration, showDot: true, online: u.online, uid: 'card_' + u.username })}
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;background:#1e1f22;color:${u.online ? '#23a55a' : '#949ba4'};">${u.online ? 'Online' : 'Offline'}</span>
          <button type="button" class="dc-icon-btn" id="mClose">${SVG_CLOSE}</button>
        </div>
      </div>
      <div style="background:#111214;border-radius:8px;padding:12px;display:flex;flex-direction:column;gap:10px;">
        <div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span style="font-size:19px;font-weight:800;color:#f2f3f5;">${ctx.escapeHtml(cleanDisplay(u))}</span>
            ${u.isBot ? `<span class="dc-app-tag">APP</span>` : ''}
          </div>
          <div style="font-size:13px;color:#b5bac1;">${ctx.escapeHtml(u.username)}${u.role === 'admin' ? ' · Admin' : ''}</div>
          ${u.customStatus ? `<div style="margin-top:8px;padding:6px 10px;border-radius:6px;background:#1e1f22;font-size:12.5px;color:#dbdee1;">${ctx.escapeHtml(u.customStatus)}</div>` : ''}
        </div>
        <div style="border-top:1px solid rgba(255,255,255,0.06);padding-top:10px;">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.04em;color:#b5bac1;margin-bottom:4px;">ABOUT ME</div>
          <div style="font-size:13px;color:#dbdee1;line-height:1.45;">${ctx.escapeHtml(u.bio || 'No bio set yet.')}</div>
        </div>
        ${rolesHtml ? `<div style="border-top:1px solid rgba(255,255,255,0.06);padding-top:10px;"><div style="font-size:11px;font-weight:800;letter-spacing:0.04em;color:#b5bac1;margin-bottom:2px;">ROLES</div>${rolesHtml}</div>` : ''}
        ${decoMeta && decoMeta.id ? `<div style="font-size:11.5px;color:#949ba4;">Decoration: <strong style="color:#f2f3f5;">${ctx.escapeHtml(decoMeta.label)}</strong></div>` : ''}
        ${!isMe && !u.isBot ? `
          <form id="uCardQuickDmForm" style="display:flex;gap:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.06);">
            <input type="text" id="uCardQuickDmInput" class="dc-search-box" style="flex:1;width:auto;height:36px;padding:0 12px;border-radius:6px;" placeholder="Message @${ctx.escapeHtml(u.username)}" />
          </form>
        ` : ''}
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;">
        ${isMe
          ? `<button type="button" class="btn btn-accent" id="uCardEdit" style="flex:1;justify-content:center;">Edit Profile</button>`
          : `
            <button type="button" class="btn" id="uCardPing" style="flex:1;justify-content:center;">Mention @${ctx.escapeHtml(u.username)}</button>
            ${!u.isBot ? `<button type="button" class="btn btn-accent" id="uCardDm" style="flex:1;justify-content:center;">Open DM</button>` : ''}
          `}
      </div>
    `);
    document.getElementById('mClose')?.addEventListener('click', ctx.closeModal);
    document.getElementById('uCardEdit')?.addEventListener('click', () => { ctx.closeModal(); openEditProfileModal(); });
    document.getElementById('uCardPing')?.addEventListener('click', () => { ctx.closeModal(); insertPing(u.username); });
    document.getElementById('uCardDm')?.addEventListener('click', () => { ctx.closeModal(); openDmWith(u.username); });
    document.getElementById('uCardQuickDmForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const txt = (document.getElementById('uCardQuickDmInput')?.value || '').trim();
      if (!txt) return;
      const dmCh = dmChannelId(ctx.appState.user?.username, u.username);
      await fetch('/api/chat/messages', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: dmCh, text: txt })
      });
      ctx.closeModal();
      openDmWith(u.username);
    });
  }

  function openPinnedModal() {
    const pins = pinnedMessages.length ? pinnedMessages : messages.filter((m) => m.pinned);
    ctx.openModal(`
      <div class="modal-head"><span>Pinned Messages (${pins.length})</span><button type="button" class="dc-icon-btn" id="mClose">${SVG_CLOSE}</button></div>
      <div style="display:flex;flex-direction:column;gap:10px;max-height:420px;overflow-y:auto;">
        ${pins.length ? pins.map((p) => `
          <div style="padding:10px 12px;border-radius:8px;background:#2b2d31;border:1px solid #1e1f22;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <strong style="font-size:13px;color:#f2f3f5;">${ctx.escapeHtml(cleanDisplay(p))}</strong>
              <div style="display:flex;align-items:center;gap:6px;">
                <span style="font-size:11px;color:#949ba4;">${formatDiscordTimestamp(p.ts)}</span>
                <button type="button" class="btn" data-jump-pin="${ctx.escapeHtml(p.id)}" style="height:22px;padding:0 8px;font-size:11px;">Jump</button>
              </div>
            </div>
            <div style="font-size:13px;color:#dbdee1;">${formatChatText(p.text || '[Media]')}</div>
          </div>
        `).join('') : '<div style="padding:20px;text-align:center;color:#949ba4;">No pinned messages in this channel yet.</div>'}
      </div>
    `);
    document.getElementById('mClose')?.addEventListener('click', ctx.closeModal);
    document.querySelectorAll('[data-jump-pin]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.jumpPin;
        ctx.closeModal();
        const row = feedEl.querySelector(`[data-msg-id="${CSS.escape(id)}"]`);
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          row.classList.add('flash-jump');
          setTimeout(() => row.classList.remove('flash-jump'), 1600);
        }
      };
    });
  }

  async function openRolesModal() {
    try {
      const r = await fetch('/api/chat/roles', { credentials: 'same-origin' });
      const j = await r.json();
      if (!r.ok || !j.ok) return ctx.showToast(j.error || 'Could not load roles');
      const roles = Array.isArray(j.roles) ? j.roles : [];
      const myIds = new Set(Array.isArray(j.myRoleIds) ? j.myRoleIds : []);
      ctx.openModal(`
        <div class="modal-head"><span>Server Visual Roles</span><button type="button" class="dc-icon-btn" id="mClose">${SVG_CLOSE}</button></div>
        <div style="display:flex;flex-direction:column;gap:8px;max-height:280px;overflow-y:auto;" id="dcRolesList">
          ${roles.map((role) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:8px;background:#2b2d31;">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:12px;height:12px;border-radius:50%;background:${ctx.escapeHtml(role.color || '#5865f2')};"></span>
                <span style="font-size:13px;font-weight:700;color:#f2f3f5;">${ctx.escapeHtml(role.name)}</span>
              </div>
              <button type="button" class="btn ${myIds.has(role.id) ? 'btn-accent' : ''}" data-toggle-role="${ctx.escapeHtml(role.id)}" style="height:26px;font-size:11.5px;">${myIds.has(role.id) ? 'Equipped' : 'Equip'}</button>
            </div>
          `).join('')}
        </div>
        <form id="dcNewRoleForm" style="display:flex;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08);">
          <input type="text" id="dcNewRoleName" class="dc-search-box" style="flex:1;height:34px;width:auto;" placeholder="Create custom role..." maxlength="24" />
          <input type="color" id="dcNewRoleColor" value="#5865f2" style="width:36px;height:34px;border:none;border-radius:6px;background:transparent;cursor:pointer;" />
          <button type="submit" class="btn btn-accent" style="height:34px;">Create</button>
        </form>
      `);
      document.getElementById('mClose')?.addEventListener('click', ctx.closeModal);
      document.querySelectorAll('[data-toggle-role]').forEach((b) => {
        b.onclick = async () => {
          const res = await fetch('/api/chat/roles', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'toggle', roleId: b.dataset.toggleRole })
          });
          const dj = await res.json();
          if (res.ok && dj.ok) {
            if (Array.isArray(dj.members)) { members = dj.members; rebuildMemberMap(); renderMembers(); renderMessages(); }
            openRolesModal();
          }
        };
      });
      document.getElementById('dcNewRoleForm')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const name = (document.getElementById('dcNewRoleName')?.value || '').trim();
        const color = document.getElementById('dcNewRoleColor')?.value || '#5865f2';
        if (!name) return;
        const res = await fetch('/api/chat/roles', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create', name, color })
        });
        const dj = await res.json();
        if (res.ok && dj.ok) {
          if (Array.isArray(dj.members)) { members = dj.members; rebuildMemberMap(); renderMembers(); renderMessages(); }
          openRolesModal();
        } else {
          ctx.showToast(dj.error || 'Could not create role');
        }
      });
    } catch { ctx.showToast('Failed to load roles'); }
  }

  const BANNER_PRESETS = [
    'linear-gradient(135deg, #5865f2, #1e1f22)',
    'linear-gradient(135deg, #eb459e, #4c1d95)',
    'linear-gradient(135deg, #23a55a, #0f172a)',
    'linear-gradient(135deg, #f97316, #7f1d1d)',
    'linear-gradient(135deg, #06b6d4, #1e1b4b)',
    'linear-gradient(135deg, #2b2d31, #111214)'
  ];

  function openEditProfileModal() {
    const me = ctx.appState.user || {};
    const meObj = members.find((m) => m.username === me.username) || me;
    let draftAvatar = meObj.avatar || '';
    let draftDeco = meObj.decoration || '';
    let draftBanner = meObj.banner || BANNER_PRESETS[0];

    ctx.openModal(`
      <div class="modal-head"><span>User Profile &amp; Decorations</span><button type="button" class="dc-icon-btn" id="mClose">${SVG_CLOSE}</button></div>
      <div style="display:flex;align-items:center;gap:14px;padding:4px 0 8px;">
        <div id="epPreviewAv">${renderAvatarHtml({ size: 64, name: cleanDisplay(meObj), avatar: draftAvatar, decoration: draftDeco, showDot: true, online: true, uid: 'ep_prev' })}</div>
        <div style="display:flex;flex-direction:column;gap:6px;flex:1;min-width:0;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <input type="file" id="epPfpFile" accept="image/*" style="display:none;" />
            <button type="button" class="btn" id="epUploadPfpBtn" style="height:28px;font-size:11.5px;">Change Avatar</button>
            <button type="button" class="btn" id="epClearPfpBtn" style="height:28px;font-size:11.5px;">Remove</button>
          </div>
          <input type="text" class="field-input" id="epPfpUrl" placeholder="Or paste image / GIF URL..." value="${ctx.escapeHtml(draftAvatar.startsWith('/api/chat/user-media') || draftAvatar.startsWith('data:') ? '' : draftAvatar)}" style="height:30px;font-size:11.5px;" />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div>
          <label style="font-size:11px;color:#b5bac1;display:block;margin-bottom:4px;">Display Name</label>
          <input type="text" class="field-input" id="epDisplay" maxlength="32" value="${ctx.escapeHtml(cleanDisplay(meObj))}" style="height:32px;font-size:12.5px;" />
        </div>
        <div>
          <label style="font-size:11px;color:#b5bac1;display:block;margin-bottom:4px;">Custom Status</label>
          <input type="text" class="field-input" id="epStatus" maxlength="48" placeholder="Playing, studying, AFK..." value="${ctx.escapeHtml(meObj.customStatus || '')}" style="height:32px;font-size:12.5px;" />
        </div>
      </div>
      <div>
        <label style="font-size:11px;color:#b5bac1;display:block;margin-bottom:4px;">About Me</label>
        <input type="text" class="field-input" id="epBio" maxlength="140" placeholder="Tell people about yourself..." value="${ctx.escapeHtml(meObj.bio || '')}" style="height:32px;font-size:12.5px;" />
      </div>

      <div>
        <label style="font-size:11px;color:#b5bac1;display:block;margin-bottom:4px;">Profile Banner</label>
        <div class="chat-profile-banner" id="epBannerPreview" style="margin:0 0 8px;border-radius:10px;height:56px;${draftBanner ? (draftBanner.startsWith('linear-gradient') ? `background:${draftBanner};` : `background-image:url('${ctx.escapeHtml(draftBanner)}');`) : ''}"></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">
          ${BANNER_PRESETS.map((g) => `<button type="button" class="chat-banner-swatch ${draftBanner === g ? 'active' : ''}" data-pick-banner="${ctx.escapeHtml(g)}" style="background:${g};"></button>`).join('')}
          <input type="file" id="epBannerFile" accept="image/*" style="display:none;" />
          <button type="button" class="btn" id="epUploadBannerBtn" style="height:24px;padding:0 9px;font-size:11px;">Upload Banner</button>
        </div>
        <input type="text" class="field-input" id="epBannerUrl" placeholder="Or paste banner image / GIF URL..." value="${ctx.escapeHtml(draftBanner && !draftBanner.startsWith('data:') && !draftBanner.startsWith('/api/chat/user-media') && !draftBanner.startsWith('linear-gradient') ? draftBanner : '')}" style="height:30px;font-size:11.5px;" />
      </div>

      <div>
        <label style="font-size:11px;color:#b5bac1;display:block;margin-bottom:6px;">Avatar Decorations</label>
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
        <button type="button" class="btn btn-accent" id="epSave">Save Changes</button>
      </div>
    `);

    const refreshPreview = () => {
      const prev = document.getElementById('epPreviewAv');
      const disp = document.getElementById('epDisplay')?.value.trim() || cleanDisplay(meObj);
      if (prev) prev.innerHTML = renderAvatarHtml({ size: 64, name: disp, avatar: draftAvatar, decoration: draftDeco, showDot: true, online: true, uid: 'ep_prev' });
    };
    const refreshBannerPreview = () => {
      const bp = document.getElementById('epBannerPreview');
      if (!bp) return;
      if (!draftBanner) { bp.style.background = ''; bp.style.backgroundImage = ''; return; }
      if (draftBanner.startsWith('linear-gradient')) {
        bp.style.backgroundImage = '';
        bp.style.background = draftBanner;
      } else {
        bp.style.background = '#1e1f22';
        bp.style.backgroundImage = `url("${draftBanner}")`;
      }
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
          if (rawUrl.length > 3.6 * 1024 * 1024) return ctx.showToast('GIF too large');
          draftAvatar = rawUrl; refreshPreview(); return;
        }
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas'); c.width = 160; c.height = 160;
          const x = c.getContext('2d'); const m = Math.min(img.width, img.height);
          x.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 160, 160);
          draftAvatar = c.toDataURL('image/webp', 0.88);
          refreshPreview();
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(f);
    });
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
          if (rawUrl.length > 3.6 * 1024 * 1024) return ctx.showToast('GIF too large');
          draftBanner = rawUrl; refreshBannerPreview(); return;
        }
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas'); c.width = 600; c.height = 180;
          const x = c.getContext('2d');
          const sc = Math.max(600 / img.width, 180 / img.height);
          const w = img.width * sc, h = img.height * sc;
          x.drawImage(img, (600 - w) / 2, (180 - h) / 2, w, h);
          draftBanner = c.toDataURL('image/webp', 0.86);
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
        if (!draftAvatar.startsWith('/api/chat/user-media')) {
          const avRes = await fetch('/api/chat/avatar', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ avatar: draftAvatar })
          });
          const avJ = await avRes.json();
          if (!avRes.ok || !avJ.ok) return ctx.showToast(avJ.error || 'Avatar save failed');
        }
        const decPayload = { decoration: draftDeco, customStatus, bio, displayName };
        if (!draftBanner.startsWith('/api/chat/user-media')) decPayload.banner = draftBanner;
        const decRes = await fetch('/api/chat/decoration', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(decPayload)
        });
        const decJ = await decRes.json();
        if (!decRes.ok || !decJ.ok) return ctx.showToast(decJ.error || 'Profile save failed');
        if (Array.isArray(decJ.members)) { members = decJ.members; rebuildMemberMap(); }
        if (ctx.appState.user) {
          const updatedMe = memberMap.get(ctx.appState.user.username);
          if (updatedMe) {
            ctx.appState.user.avatar = updatedMe.avatar;
            ctx.appState.user.banner = updatedMe.banner;
          }
          ctx.appState.user.decoration = draftDeco;
          ctx.appState.user.customStatus = customStatus;
          ctx.appState.user.bio = bio;
          if (displayName) ctx.appState.user.displayName = displayName;
        }
        syncMeBar();
        renderMembers();
        renderMessages();
        ctx.closeModal();
        ctx.showToast('Profile saved');
      } catch {
        ctx.showToast('Failed to save profile');
      }
    });
  }

  /* ---------------------------------------------------------------- */
  /* Channels, Members, Messages (Delegated & Virtualized)            */
  /* ---------------------------------------------------------------- */

  function renderChannels() {
    const meName = ctx.appState.user?.username || '';
    const textChannels = (channels || []).filter((c) => c.type !== 'voice');
    const voiceChannels = (channels || []).filter((c) => c.type === 'voice');

    const chBtn = (c) => {
      const uc = Number(unreadCounts[c.id] || 0);
      const isAct = c.id === activeChannel;
      const canDel = !c.locked && (ctx.appState.user?.role === 'admin' || c.createdBy === meName);
      return `
        <button type="button" class="chat-ch-btn ${isAct ? 'active' : ''} ${!isAct && uc > 0 ? 'unread' : ''}" data-ch="${ctx.escapeHtml(c.id)}">
          <span class="chat-ch-left">
            <span class="chat-ch-hash">${c.type === 'voice' ? SVG_SPEAKER(17) : SVG_HASH(17)}</span>
            <span class="chat-ch-name">${ctx.escapeHtml(c.name)}</span>
          </span>
          <span style="display:inline-flex;align-items:center;gap:4px;">
            ${!isAct && uc > 0 ? `<span class="chat-unread-pill">${uc > 99 ? '99+' : uc}</span>` : ''}
            ${canDel ? `<span data-del-ch="${ctx.escapeHtml(c.id)}" title="Delete channel" style="opacity:0.55;font-size:13px;padding:0 3px;line-height:1;">&times;</span>` : ''}
          </span>
        </button>
      `;
    };

    const textHtml = `
      <div class="chat-cat-row">
        <button type="button" class="chat-cat-toggle ${collapseState.text ? 'collapsed' : ''}" data-cat="text">${SVG_CHEVRON}<span>Text Channels</span></button>
        <button type="button" class="chat-cat-add" id="chatNewChBtn" title="Create Channel">+</button>
      </div>
      ${collapseState.text ? '' : textChannels.map(chBtn).join('')}
    `;

    const dmHtml = dmPeers.length ? `
      <div class="chat-cat-row">
        <button type="button" class="chat-cat-toggle ${collapseState.dm ? 'collapsed' : ''}" data-cat="dm">${SVG_CHEVRON}<span>Direct Messages</span></button>
      </div>
      ${collapseState.dm ? '' : dmPeers.map((peer) => {
        const chId = dmChannelId(meName, peer);
        const mObj = memberMap.get(peer) || { username: peer, displayName: peer };
        return `<button type="button" class="chat-ch-btn ${chId === activeChannel ? 'active' : ''}" data-ch="${ctx.escapeHtml(chId)}">
          <span class="chat-ch-left">
            ${renderAvatarHtml({ size: 22, name: cleanDisplay(mObj), avatar: mObj.avatar, decoration: mObj.decoration, showDot: true, online: mObj.online, uid: 'dm_' + peer })}
            <span class="chat-ch-name">${ctx.escapeHtml(cleanDisplay(mObj))}</span>
          </span>
        </button>`;
      }).join('')}
    ` : '';

    const voiceHtml = voiceChannels.length ? `
      <div class="chat-cat-row">
        <button type="button" class="chat-cat-toggle ${collapseState.voice ? 'collapsed' : ''}" data-cat="voice">${SVG_CHEVRON}<span>Voice Channels</span></button>
      </div>
      ${collapseState.voice ? '' : voiceChannels.map((v) => {
        const peersHere = voicePeers.filter((p) => (p.voiceChannel || 'voice-lounge') === v.id);
        return `
          <button type="button" class="chat-ch-btn ${activeVoiceChannel === v.id ? 'active' : ''}" data-voice-join="${ctx.escapeHtml(v.id)}">
            <span class="chat-ch-left"><span class="chat-ch-hash">${SVG_SPEAKER(17)}</span><span class="chat-ch-name">${ctx.escapeHtml(v.name)}</span></span>
          </button>
          ${peersHere.map((p) => `
            <div style="display:flex;align-items:center;gap:7px;padding:3px 8px 3px 28px;font-size:12.5px;color:#b5bac1;">
              ${renderAvatarHtml({ size: 20, name: cleanDisplay(p), avatar: memberMap.get(p.username)?.avatar || '', showDot: true, online: true, uid: 'vp_' + p.peerId })}
              <span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(cleanDisplay(p))}</span>
              ${p.muted ? '<span style="color:#f23f42;font-size:10px;">MUTED</span>' : ''}
            </div>
          `).join('')}
        `;
      }).join('')}
    ` : '';

    chListEl.innerHTML = textHtml + voiceHtml + dmHtml;
  }

  function syncVoiceBar() {
    const vb = container.querySelector('#chatVoiceBar');
    const vn = container.querySelector('#chatVoiceName');
    if (!vb) return;
    vb.style.display = activeVoiceChannel ? 'flex' : 'none';
    if (vn && activeVoiceChannel) {
      const vc = channels.find((c) => c.id === activeVoiceChannel);
      vn.textContent = vc?.name || activeVoiceChannel;
    }
  }

  chListEl.addEventListener('click', async (e) => {
    const delCh = e.target.closest('[data-del-ch]');
    if (delCh) {
      e.stopPropagation();
      const targetId = delCh.dataset.delCh;
      if (!confirm(`Delete #${targetId}?`)) return;
      const r = await fetch(`/api/chat/channels?id=${encodeURIComponent(targetId)}`, { method: 'DELETE', credentials: 'same-origin' });
      const j = await r.json();
      if (r.ok && j.ok) {
        channels = j.channels || channels;
        if (activeChannel === targetId) await loadChannel('general');
        else renderChannels();
      } else ctx.showToast(j.error || 'Delete failed');
      return;
    }
    const newBtn = e.target.closest('#chatNewChBtn');
    if (newBtn) {
      const name = prompt('Channel name (e.g. study-group):');
      if (!name || !name.trim()) return;
      const r = await fetch('/api/chat/channels', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), type: 'text' })
      });
      const j = await r.json();
      if (r.ok && j.ok && j.channel) await loadChannel(j.channel.id);
      else ctx.showToast(j.error || 'Could not create channel');
      return;
    }
    const catBtn = e.target.closest('[data-cat]');
    if (catBtn) {
      const k = catBtn.dataset.cat;
      collapseState[k] = !collapseState[k];
      renderChannels();
      return;
    }
    const voiceBtn = e.target.closest('[data-voice-join]');
    if (voiceBtn) {
      const vId = voiceBtn.dataset.voiceJoin;
      activeVoiceChannel = activeVoiceChannel === vId ? '' : vId;
      syncVoiceBar();
      if (chatWs && chatWs.readyState === 1) {
        chatWs.send(JSON.stringify(activeVoiceChannel
          ? { type: 'voice-join', channel: activeVoiceChannel, muted: micMuted, deafened }
          : { type: 'voice-leave' }));
      }
      renderChannels();
      return;
    }
    const b = e.target.closest('[data-ch]');
    if (b) loadChannel(b.dataset.ch);
  });

  function renderMembers() {
    const online = members.filter((m) => m.online);
    const offline = members.filter((m) => !m.online);
    const rowHtml = (m, isOff) => {
      const roleCol = primaryRoleColor(m);
      return `
        <div class="chat-member-row ${isOff ? 'offline' : ''}" data-member-user="${ctx.escapeHtml(m.username)}">
          ${renderAvatarHtml({ size: 32, name: cleanDisplay(m), avatar: m.avatar, decoration: m.decoration, showDot: true, online: m.online, uid: 'mem_' + m.username })}
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:5px;">
              <span style="font-size:13.5px;font-weight:600;color:${roleCol || (m.online ? '#f2f3f5' : '#949ba4')};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(cleanDisplay(m))}</span>
              ${m.isBot ? `<span class="dc-app-tag">APP</span>` : ''}
            </div>
            ${m.customStatus ? `<div style="font-size:11px;color:#949ba4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(m.customStatus)}</div>` : ''}
          </div>
        </div>
      `;
    };
    membersEl.innerHTML =
      `<div class="chat-cat-row" style="padding:4px 8px 6px;">Online — ${online.length}</div>` +
      online.map((m) => rowHtml(m, false)).join('') +
      (offline.length ? `<div class="chat-cat-row" style="padding:14px 8px 6px;">Offline — ${offline.length}</div>` + offline.map((m) => rowHtml(m, true)).join('') : '');
    syncMeBar();
  }

  membersEl.addEventListener('click', (e) => {
    const el = e.target.closest('[data-member-user]');
    if (el) openUserCard(el.dataset.memberUser);
  });

  let lastRenderedDay = '';
  let lastRenderedMsg = null;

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
      dividerHtml = `<div class="chat-date-divider"><span>${ctx.escapeHtml(dayLbl)}</span></div>`;
    }
    const isGrouped = !!(basePrev && basePrev.username === m.username && !m.replyTo && (tsNum - (basePrev.ts || 0)) < 5 * 60 * 1000);
    const mem = memberMap.get(m.username) || m;
    const avUrl = m.avatar || mem?.avatar || '';
    const deco = m.decoration || mem?.decoration || '';
    const roleColor = primaryRoleColor(mem);
    const fullTs = formatDiscordTimestamp(tsNum);
    const shortTs = new Date(tsNum).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const canMod = me && (me.role === 'admin' || me.username === m.username);
    const txtLower = String(m.text || '').toLowerCase();
    const isMentioned = (myHandle && txtLower.includes(myHandle)) || txtLower.includes('@everyone');

    let replyHdr = '';
    if (m.replyTo) {
      const refMem = memberMap.get(m.replyTo.username);
      const refAv = refMem?.avatar ? `<img class="chat-reply-mini-av" src="${ctx.escapeHtml(refMem.avatar)}" alt="" />` : '';
      replyHdr = `<div class="chat-reply-ref" data-jump-msg="${ctx.escapeHtml(m.replyTo.id || '')}"><span class="chat-reply-spine"></span>${refAv}<strong style="color:${primaryRoleColor(refMem) || '#f2f3f5'};">@${ctx.escapeHtml(m.replyTo.displayName || m.replyTo.username)}</strong><span>${ctx.escapeHtml(String(m.replyTo.text || '').slice(0, 75))}</span></div>`;
    }

    const embedHtml = m.embed
      ? `<div class="dc-embed"><div class="dc-embed-title">${ctx.escapeHtml(m.embed.title || 'Update')}</div>${Array.isArray(m.embed.highlights) && m.embed.highlights.length ? `<ul class="dc-embed-list">${m.embed.highlights.map((h) => `<li>${ctx.escapeHtml(h)}</li>`).join('')}</ul>` : ''}</div>`
      : '';

    const mediaSrc = m.mediaUrl && /^https:\/\/(?:media\.tenor\.com|media\.giphy\.com)/i.test(m.mediaUrl)
      ? `/api/img?url=${encodeURIComponent(m.mediaUrl)}`
      : (m.mediaUrl || '');
    const mediaHtml = mediaSrc
      ? `<img class="chat-attach-img" src="${ctx.escapeHtml(mediaSrc)}" alt="GIF" loading="lazy" decoding="async" />`
      : '';
    const attachHtml = Array.isArray(m.attachments) && m.attachments.length
      ? m.attachments.map((a) => {
          if (!a || !a.url) return '';
          if (/^image\//i.test(a.mimeType || '')) {
            return `<img class="chat-attach-img" src="${ctx.escapeHtml(a.url)}" alt="${ctx.escapeHtml(a.filename || 'image')}" loading="lazy" decoding="async" />`;
          }
          if (/^video\//i.test(a.mimeType || '')) {
            return `<video class="chat-attach-img" controls playsinline preload="metadata" src="${ctx.escapeHtml(a.url)}"></video>`;
          }
          return `<a href="${ctx.escapeHtml(a.url)}" target="_blank" rel="noopener" class="chat-link" style="display:inline-flex;align-items:center;gap:5px;margin-top:6px;font-size:13px;">${ctx.escapeHtml(a.filename || 'Attachment')}</a>`;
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
      <div class="chat-msg ${isGrouped ? 'grouped' : ''} ${m.replyTo ? 'has-reply' : ''} ${isMentioned ? 'mentioned' : ''}" data-msg-id="${ctx.escapeHtml(m.id)}">
        ${isGrouped
          ? `<div class="chat-msg-gutter-time">${shortTs}</div>`
          : `<div class="chat-msg-pfp" data-open-user="${ctx.escapeHtml(m.username)}">${renderAvatarHtml({ size: 40, name, avatar: avUrl, decoration: deco, uid: m.id })}</div>`}
        <div class="chat-msg-body">
          ${replyHdr}
          ${isGrouped ? '' : `
            <div class="chat-msg-head">
              <span class="chat-msg-author" data-open-user="${ctx.escapeHtml(m.username)}" ${roleColor ? `style="color:${ctx.escapeHtml(roleColor)};"` : ''}>${ctx.escapeHtml(name)}</span>
              ${m.isBot ? `<span class="dc-app-tag">APP</span>` : (m.role === 'admin' ? `<span class="dc-role-pill">Admin</span>` : '')}
              <span class="chat-msg-time">${fullTs}</span>
            </div>
          `}
          <div class="chat-msg-text">${formatChatText(m.text || '')}${m.editedAt ? '<span class="chat-msg-edited">(edited)</span>' : ''}</div>
          ${embedHtml}
          ${mediaHtml}
          ${attachHtml}
          ${reactHtml}
        </div>
        <div class="chat-msg-actions">
          ${['👍', '❤️', '😂', '🔥'].map((em) => `<button type="button" class="chat-act-btn" data-quick-react="${em}" title="React ${em}">${em}</button>`).join('')}
          <button type="button" class="chat-act-btn" data-act="reply" title="Reply">${SVG_REPLY}</button>
          <button type="button" class="chat-act-btn" data-act="ping" title="Mention">@</button>
          ${canMod ? `<button type="button" class="chat-act-btn" data-act="pin">${m.pinned ? 'Unpin' : 'Pin'}</button>` : ''}
          ${canMod ? `<button type="button" class="chat-act-btn" data-act="edit">Edit</button>` : ''}
          ${canMod ? `<button type="button" class="chat-act-btn danger" data-act="del">Del</button>` : ''}
        </div>
      </div>`;
    return { html, nextDay, nextPrev: m };
  }

  function renderWelcomeHero() {
    const isDm = activeChannel.startsWith('dm:');
    const chObj = channels.find((c) => c.id === activeChannel);
    const title = isDm ? `@${activeChannel.slice(3).split(':').find((x) => x !== (ctx.appState.user?.username || '').toLowerCase()) || 'DM'}` : `#${chObj?.name || activeChannel}`;
    return `
      <div class="dc-welcome-hero">
        <div class="dc-welcome-circle">${SVG_HASH(36)}</div>
        <h2 class="dc-welcome-title">Welcome to ${ctx.escapeHtml(title)}!</h2>
        <p class="dc-welcome-sub">${isDm ? 'This is the beginning of your direct message history.' : `This is the start of the ${ctx.escapeHtml(title)} channel.${chObj?.topic ? ' ' + ctx.escapeHtml(chObj.topic) : ''}`}</p>
        ${activeChannel === 'roles' ? `<button type="button" class="btn btn-accent" id="chatHeroRolesBtn" style="margin-top:10px;height:32px;font-size:12.5px;">Browse &amp; Equip Visual Roles</button>` : ''}
        ${hasMoreMessages ? `<button type="button" class="btn" id="chatLoadMoreBtn" style="margin-top:10px;height:30px;font-size:12px;">Load older messages</button>` : ''}
      </div>
    `;
  }

  function renderMessages() {
    rebuildMemberMap();
    const pins = messages.filter((m) => m.pinned);
    if (pins.length) {
      pinBar.classList.add('visible');
      pinText.textContent = `${cleanDisplay(pins[pins.length - 1])}: ${pins[pins.length - 1].text || '[Media]'}`;
    } else {
      pinBar.classList.remove('visible');
    }

    const searchQ = (container.querySelector('#chatSearchInput')?.value || '').trim().toLowerCase();
    const visibleMessages = searchQ
      ? messages.filter((m) => String(m.text || '').toLowerCase().includes(searchQ) || cleanDisplay(m).toLowerCase().includes(searchQ))
      : messages;
    let lastDay = '';
    let prevMsg = null;
    const chunks = searchQ ? [] : [renderWelcomeHero()];
    for (const m of visibleMessages) {
      const built = buildMsgHtml(m, prevMsg, lastDay);
      lastDay = built.nextDay;
      prevMsg = built.nextPrev;
      chunks.push(built.html);
    }
    lastRenderedDay = lastDay;
    lastRenderedMsg = prevMsg;
    feedEl.innerHTML = chunks.join('');
    requestAnimationFrame(() => { feedEl.scrollTop = feedEl.scrollHeight; });
  }

  function appendSingleMessage(m) {
    if (!m) return;
    const searchQ = (container.querySelector('#chatSearchInput')?.value || '').trim();
    if (searchQ) return renderMessages();
    rebuildMemberMap();
    const atBottom = (feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight) < 160;
    const built = buildMsgHtml(m, lastRenderedMsg, lastRenderedDay);
    lastRenderedDay = built.nextDay;
    lastRenderedMsg = built.nextPrev;
    feedEl.insertAdjacentHTML('beforeend', built.html);
    if (atBottom) requestAnimationFrame(() => { feedEl.scrollTop = feedEl.scrollHeight; });
  }

  const toggleReact = async (messageId, emoji) => {
    const r = await fetch('/api/chat/react', {
      method: 'POST', credentials: 'same-origin',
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
    if (e.target.closest('#chatHeroRolesBtn')) { openRolesModal(); return; }
    if (e.target.closest('#chatLoadMoreBtn')) {
      const btn = e.target.closest('#chatLoadMoreBtn');
      btn.disabled = true; btn.textContent = 'Loading...';
      try {
        const r = await fetch(`/api/chat/messages?channel=${encodeURIComponent(activeChannel)}&limit=120&before=${oldestTs}`, { credentials: 'same-origin' });
        const j = await r.json();
        if (j && j.ok && Array.isArray(j.messages) && j.messages.length) {
          const prevH = feedEl.scrollHeight;
          messages = [...j.messages, ...messages];
          hasMoreMessages = !!j.hasMore;
          oldestTs = j.oldestTs || oldestTs;
          renderMessages();
          requestAnimationFrame(() => { feedEl.scrollTop = Math.max(0, feedEl.scrollHeight - prevH); });
        } else { hasMoreMessages = false; renderMessages(); }
      } catch { btn.disabled = false; btn.textContent = 'Load older messages'; }
      return;
    }
    const imgClick = e.target.closest('img.chat-attach-img');
    if (imgClick) {
      ctx.openModal(`
        <div class="modal-head"><span>Image Preview</span><button type="button" class="dc-icon-btn" id="mClose">${SVG_CLOSE}</button></div>
        <img src="${ctx.escapeHtml(imgClick.src)}" alt="" style="max-width:100%;max-height:74vh;border-radius:8px;object-fit:contain;display:block;margin:0 auto;" />
      `);
      document.getElementById('mClose')?.addEventListener('click', ctx.closeModal);
      return;
    }
    const spoiler = e.target.closest('[data-spoiler]');
    if (spoiler) { spoiler.classList.toggle('revealed'); return; }
    const jumpRef = e.target.closest('[data-jump-msg]');
    if (jumpRef && jumpRef.dataset.jumpMsg) {
      const row = feedEl.querySelector(`[data-msg-id="${CSS.escape(jumpRef.dataset.jumpMsg)}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('flash-jump');
        setTimeout(() => row.classList.remove('flash-jump'), 1600);
      }
      return;
    }
    const proxyLink = e.target.closest('[data-open-proxy]');
    if (proxyLink) { e.preventDefault(); ctx.openExternalUrl(proxyLink.dataset.openProxy); return; }
    const userEl = e.target.closest('[data-open-user]');
    if (userEl) { openUserCard(userEl.dataset.openUser); return; }
    const pingEl = e.target.closest('[data-ping-user]');
    if (pingEl) {
      const handle = pingEl.dataset.pingUser.replace(/^@/, '').toLowerCase();
      if (handle !== 'everyone') openUserCard(handle);
      return;
    }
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
      replyLabel.innerHTML = `Replying to <strong style="color:#f2f3f5;">${ctx.escapeHtml(cleanDisplay(msg))}</strong>`;
      replyStrip.classList.add('visible');
      chatInput?.focus();
    } else if (act === 'del') {
      await fetch(`/api/chat/messages?channel=${encodeURIComponent(activeChannel)}&messageId=${encodeURIComponent(msgId)}`, { method: 'DELETE', credentials: 'same-origin' });
      messages = messages.filter((x) => x.id !== msgId);
      renderMessages();
    } else if (act === 'pin') {
      const r = await fetch('/api/chat/pin', {
        method: 'POST', credentials: 'same-origin',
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
        method: 'PATCH', credentials: 'same-origin',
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
    unreadCounts[ch] = 0;
    const isDm = ch.startsWith('dm:');
    let titleText = ch;
    let topicText = '';
    if (isDm) {
      const meName = (ctx.appState.user?.username || '').toLowerCase();
      const peer = ch.slice(3).split(':').find((x) => x !== meName) || 'DM';
      const peerObj = memberMap.get(peer);
      titleText = peerObj ? cleanDisplay(peerObj) : peer;
      topicText = peerObj?.customStatus || 'Direct Message';
      container.querySelector('#chatChIcon').innerHTML = '<span style="font-size:20px;font-weight:700;">@</span>';
      if (chatInput) chatInput.placeholder = `Message @${peer}`;
    } else {
      container.querySelector('#chatChIcon').innerHTML = SVG_HASH(22);
      if (chatInput) chatInput.placeholder = `Message #${ch}`;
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
        pinnedMessages = j.pinnedMessages || [];
        hasMoreMessages = !!j.hasMore;
        oldestTs = j.oldestTs || 0;
        if (Array.isArray(j.voicePeers)) voicePeers = j.voicePeers;
        members = j.members || members;
        if (j.unreadCounts) {
          unreadCounts = j.unreadCounts;
          const meLower = (ctx.appState.user?.username || '').toLowerCase();
          for (const k of Object.keys(unreadCounts)) {
            if (k.startsWith('dm:') && Number(unreadCounts[k]) > 0) {
              const peer = k.slice(3).split(':').find((x) => x !== meLower);
              if (peer && !dmPeers.includes(peer)) { dmPeers.unshift(peer); saveDmPeers(); }
            }
          }
        }
        unreadCounts[ch] = 0;
        const canPost = j.canPost !== false;
        if (chatInput) {
          chatInput.disabled = !canPost;
          if (!canPost) chatInput.placeholder = `You do not have permission to message #${ch}`;
        }
        if (!isDm) {
          const curObj = channels.find((x) => x.id === ch);
          container.querySelector('#chatChTitle').textContent = curObj?.name || ch;
          container.querySelector('#chatChTopic').textContent = curObj?.topic || '';
        }
        rebuildMemberMap();
        renderChannels();
        renderMembers();
        renderMessages();
      }
    } catch {}
  }

  /* ---------------------------------------------------------------- */
  /* Typing Indicator & Mention Autocomplete                          */
  /* ---------------------------------------------------------------- */

  function renderTypingIndicator() {
    const now = Date.now();
    const active = [];
    for (const [uname, info] of typingPeers.entries()) {
      if (info.until <= now || info.channel !== activeChannel) { typingPeers.delete(uname); continue; }
      active.push(info.displayName || uname);
    }
    if (!active.length) { typingBar.innerHTML = ''; return; }
    const label = active.length === 1
      ? `<strong>${ctx.escapeHtml(active[0])}</strong> is typing...`
      : active.length === 2
        ? `<strong>${ctx.escapeHtml(active[0])}</strong> and <strong>${ctx.escapeHtml(active[1])}</strong> are typing...`
        : 'Several people are typing...';
    typingBar.innerHTML = `<span class="dc-typing-dots"><span></span><span></span><span></span></span><span>${label}</span>`;
  }

  let lastTypingSent = 0;
  function sendTypingFrame() {
    const now = Date.now();
    if (now - lastTypingSent < 2200) return;
    if (!chatWs || chatWs.readyState !== 1) return;
    lastTypingSent = now;
    try { chatWs.send(JSON.stringify({ type: 'typing', channel: activeChannel })); } catch {}
  }

  function updateMentionAutocomplete() {
    if (!chatInput || !mentionPop) return;
    const val = chatInput.value;
    const caret = chatInput.selectionStart ?? val.length;
    const before = val.slice(0, caret);
    const m = before.match(/(^|\s)@([a-zA-Z0-9_.-]*)$/);
    if (!m) { mentionStartIdx = -1; mentionPop.classList.remove('visible'); return; }
    mentionStartIdx = before.length - m[2].length - 1;
    const q = m[2].toLowerCase();
    const hits = members.filter((u) => u.username.toLowerCase().includes(q) || cleanDisplay(u).toLowerCase().includes(q)).slice(0, 6);
    if (!hits.length) { mentionPop.classList.remove('visible'); return; }
    mentionPop.innerHTML = hits.map((u) => `
      <button type="button" class="chat-mention-opt" data-pick-mention="${ctx.escapeHtml(u.username)}">
        ${renderAvatarHtml({ size: 22, name: cleanDisplay(u), avatar: u.avatar, decoration: u.decoration, uid: 'mp_' + u.username })}
        <span style="font-weight:700;">${ctx.escapeHtml(cleanDisplay(u))}</span>
        <span style="color:#949ba4;font-size:12px;">@${ctx.escapeHtml(u.username)}</span>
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
  chatInput?.addEventListener('input', () => {
    updateMentionAutocomplete();
    if (chatInput.value.trim()) sendTypingFrame();
  });
  chatInput?.addEventListener('keydown', (e) => {
    if (mentionPop?.classList.contains('visible') && (e.key === 'Tab' || e.key === 'Enter')) {
      const firstOpt = mentionPop.querySelector('[data-pick-mention]');
      if (firstOpt) { e.preventDefault(); firstOpt.click(); }
    } else if (e.key === 'Escape') {
      mentionPop?.classList.remove('visible');
      emojiPop?.classList.remove('visible');
      gifPop?.classList.remove('visible');
      if (replyTarget) { replyTarget = null; replyStrip.classList.remove('visible'); }
    }
  });
  container.querySelector('#chatPingBtn')?.addEventListener('click', () => {
    if (!chatInput) return;
    const cur = chatInput.value;
    chatInput.value = cur + (cur && !cur.endsWith(' ') ? ' @' : '@');
    chatInput.focus();
    updateMentionAutocomplete();
  });

  /* ---------------------------------------------------------------- */
  /* WebSocket Live Loop                                              */
  /* ---------------------------------------------------------------- */

  let unmounted = false;
  let wsRetryTimer = null;
  const typingPruneTimer = setInterval(renderTypingIndicator, 1200);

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
          typingPeers.delete(d.message.username);
          renderTypingIndicator();
          const meLower = (ctx.appState.user?.username || '').toLowerCase();
          if (d.channel && d.channel.startsWith('dm:') && d.channel.toLowerCase().split(':').includes(meLower)) {
            const peer = d.channel.slice(3).split(':').find((x) => x !== meLower);
            if (peer && !dmPeers.includes(peer)) { dmPeers.unshift(peer); saveDmPeers(); renderChannels(); }
          }
          if (d.channel === activeChannel && !messages.some((m) => m.id === d.message.id)) {
            messages.push(d.message);
            appendSingleMessage(d.message);
          } else if (d.channel && d.channel !== activeChannel) {
            unreadCounts[d.channel] = (Number(unreadCounts[d.channel] || 0)) + 1;
            renderChannels();
          }
        } else if ((d.type === 'welcome' || d.type === 'voice-peers') && Array.isArray(d.voicePeers)) {
          voicePeers = d.voicePeers;
          renderChannels();
        } else if (d.type === 'typing' && d.username && d.username !== ctx.appState.user?.username) {
          typingPeers.set(d.username, { displayName: d.displayName || d.username, channel: d.channel, until: Date.now() + 3500 });
          renderTypingIndicator();
        } else if (d.type === 'message-update' && d.channel === activeChannel && d.message) {
          const i = messages.findIndex((m) => m.id === d.message.id);
          if (i !== -1) { messages[i] = d.message; renderMessages(); }
        } else if (d.type === 'message-delete' && d.channel === activeChannel) {
          messages = messages.filter((m) => m.id !== d.messageId);
          renderMessages();
        } else if ((d.type === 'members-update' || d.type === 'roles-update') && Array.isArray(d.members)) {
          members = d.members;
          rebuildMemberMap();
          renderMembers();
        } else if (d.type === 'channels-update' && Array.isArray(d.channels)) {
          channels = d.channels;
          renderChannels();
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

  /* ---------------------------------------------------------------- */
  /* Attachments, Search, Emojis, GIFs & Submit                       */
  /* ---------------------------------------------------------------- */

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
          method: 'POST', credentials: 'same-origin',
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

  const EMOJI_GRID = ['😂', '🔥', '💀', '👍', '❤️', '👀', '😭', '💯', '✨', '🎮', '🚀', '⚡', '🎉', '🤔', '💜', '😎', '🙌', '🤝', '🗿', '🫡', '✅'];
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
    gifPop?.classList.remove('visible');
    emojiPop?.classList.toggle('visible');
  });

  let gifTimer = null;
  async function loadGifs(q = '') {
    if (!gifGrid) return;
    gifGrid.innerHTML = '<div style="grid-column:1/-1;padding:18px;text-align:center;color:#949ba4;font-size:12px;">Loading GIFs...</div>';
    try {
      const r = await fetch(`/api/chat/gifs?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' });
      const j = await r.json();
      const urls = Array.isArray(j.gifs) ? j.gifs : [];
      if (!urls.length) {
        gifGrid.innerHTML = '<div style="grid-column:1/-1;padding:18px;text-align:center;color:#949ba4;font-size:12px;">No GIFs found</div>';
        return;
      }
      gifGrid.innerHTML = urls.map((u) => `<img src="/api/img?url=${encodeURIComponent(u)}" data-send-gif="${ctx.escapeHtml(u)}" loading="lazy" decoding="async" alt="GIF" onerror="this.style.display='none';" />`).join('');
    } catch {
      gifGrid.innerHTML = '<div style="grid-column:1/-1;padding:18px;text-align:center;color:#949ba4;font-size:12px;">Failed to load GIFs</div>';
    }
  }
  gifGrid?.addEventListener('click', async (e) => {
    const img = e.target.closest('[data-send-gif]');
    if (!img) return;
    const mediaUrl = img.dataset.sendGif;
    gifPop?.classList.remove('visible');
    const r = await fetch('/api/chat/messages', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: activeChannel, text: '', mediaUrl, mediaType: 'gif' })
    });
    const j = await r.json();
    if (r.ok && j.ok && j.message && !messages.some((m) => m.id === j.message.id)) {
      messages.push(j.message);
      appendSingleMessage(j.message);
    }
  });
  gifSearch?.addEventListener('input', () => {
    clearTimeout(gifTimer);
    gifTimer = setTimeout(() => loadGifs(gifSearch.value.trim()), 320);
  });
  container.querySelector('#chatGifBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    emojiPop?.classList.remove('visible');
    const vis = gifPop?.classList.toggle('visible');
    if (vis && !gifGrid?.children.length) loadGifs('');
    if (vis) gifSearch?.focus();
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
      method: 'POST', credentials: 'same-origin',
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
    if (j.cleared) {
      await loadChannel(activeChannel);
      return;
    }
    if (j.message && !messages.some((m) => m.id === j.message.id)) {
      messages.push(j.message);
      appendSingleMessage(j.message);
    }
    if (j.botMessage && !messages.some((m) => m.id === j.botMessage.id)) {
      messages.push(j.botMessage);
      appendSingleMessage(j.botMessage);
    }
  };

  const closePopoversOnOutside = (e) => {
    if (gifPop && !e.target.closest('#chatGifPop') && !e.target.closest('#chatGifBtn')) {
      gifPop.classList.remove('visible');
    }
    if (emojiPop && !e.target.closest('#chatEmojiPop') && !e.target.closest('#chatEmojiBtn')) {
      emojiPop.classList.remove('visible');
    }
  };
  document.addEventListener('click', closePopoversOnOutside);

  container.querySelector('#chatMeBar')?.addEventListener('click', () => openEditProfileModal());
  container.querySelector('#chatEditProfileBtn')?.addEventListener('click', () => openEditProfileModal());
  container.querySelector('#chatRolesBtn')?.addEventListener('click', (e) => { e.stopPropagation(); openRolesModal(); });
  container.querySelector('#chatSrvHead')?.addEventListener('click', () => openRolesModal());
  container.querySelector('#chatPinsBtn')?.addEventListener('click', openPinnedModal);
  pinBar?.addEventListener('click', openPinnedModal);

  const micBtn = container.querySelector('#chatMicBtn');
  const deafBtn = container.querySelector('#chatDeafBtn');
  const sendVoiceState = () => {
    if (activeVoiceChannel && chatWs && chatWs.readyState === 1) {
      chatWs.send(JSON.stringify({ type: 'voice-state', muted: micMuted, deafened }));
    }
  };
  micBtn?.addEventListener('click', () => { micMuted = !micMuted; micBtn.innerHTML = SVG_MIC(micMuted); sendVoiceState(); });
  deafBtn?.addEventListener('click', () => { deafened = !deafened; deafBtn.innerHTML = SVG_HEADPHONES(deafened); sendVoiceState(); });
  container.querySelector('#chatVoiceLeaveBtn')?.addEventListener('click', () => {
    activeVoiceChannel = '';
    syncVoiceBar();
    if (chatWs && chatWs.readyState === 1) chatWs.send(JSON.stringify({ type: 'voice-leave' }));
    renderChannels();
  });

  container.querySelector('#chatCancelReply').onclick = () => {
    replyTarget = null;
    replyStrip.classList.remove('visible');
  };
  const membersToggleBtn = container.querySelector('#chatMembersToggleBtn');
  membersToggleBtn?.addEventListener('click', () => {
    const off = container.querySelector('#chatShellGrid')?.classList.toggle('no-members');
    membersToggleBtn.classList.toggle('active', !off);
  });

  const alertsBtn = container.querySelector('#chatAlertsBtn');
  if (alertsBtn) {
    const syncAlerts = () => {
      if (typeof Notification === 'undefined') { alertsBtn.style.display = 'none'; return; }
      alertsBtn.classList.toggle('active', Notification.permission === 'granted');
      alertsBtn.title = Notification.permission === 'granted' ? 'Desktop Ping Alerts On' : 'Click to Enable Desktop Ping Alerts';
    };
    syncAlerts();
    alertsBtn.onclick = async () => {
      if (typeof Notification === 'undefined') return;
      try {
        const perm = await Notification.requestPermission();
        syncAlerts();
        ctx.showToast(perm === 'granted' ? 'Ping notifications enabled!' : 'Notifications ' + perm);
      } catch {}
    };
  }

  connectWs();
  await loadChannel('general');

  return () => {
    unmounted = true;
    document.removeEventListener('click', closePopoversOnOutside);
    clearTimeout(wsRetryTimer);
    clearTimeout(gifTimer);
    clearInterval(typingPruneTimer);
    try { if (chatWs) chatWs.close(); } catch {}
    chatWs = null;
  };
}
