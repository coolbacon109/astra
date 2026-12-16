const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { URL } = require('url');
const { scramjetPath } = require('@mercuryworkshop/scramjet/path');
const { uvPath } = require('@titaniumnetwork-dev/ultraviolet');
const { baremuxPath } = require('@mercuryworkshop/bare-mux/node');
const wisp = require('@mercuryworkshop/wisp-js/server');
const { WebSocketServer } = require('ws');

// One request with a malformed path used to throw out of the socket handler and
// take the whole process down mid-proxy. A dead process means every open tab
// sees a 500 and Scramjet paints its own error page, so nothing may throw up
// here without the server staying on its feet.
process.on('uncaughtException', (err) => {
  console.error('[astra] uncaught:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (err) => {
  console.error('[astra] unhandled:', err && err.stack ? err.stack : err);
});

// Resolves a Location header or a relative subresource against a base. Returns
// null instead of throwing, because upstreams do send garbage like '//%2e%2e/'.
function safeJoinUrl(location, base) {
  if (!location) return null;
  try {
    const out = new URL(location, base);
    if (out.protocol !== 'http:' && out.protocol !== 'https:') return null;
    return out.toString();
  } catch {
    return null;
  }
}

const PORT = Number(process.env.PORT) || 6740;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const IS_HOSTED_EPHEMERAL_ENV = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RENDER || process.env.FLY_APP_NAME || process.env.KOYEB_APP_NAME);
const DATA_DIR = (() => {
  const candidates = [
    process.env.ASTRA_DATA_DIR,
    process.env.RAILWAY_VOLUME_MOUNT_PATH,
    process.env.RENDER_DISK_PATH,
    process.env.DATA_DIR,
    fs.existsSync('/data') ? '/data' : null,
    fs.existsSync('/var/data') ? '/var/data' : null,
    fs.existsSync('/app/data') ? '/app/data' : null,
    path.join(ROOT_DIR, 'data')
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {}
  }
  return path.join(ROOT_DIR, 'data');
})();
const HAS_PERSISTENT_VOLUME = !IS_HOSTED_EPHEMERAL_ENV || DATA_DIR !== path.join(ROOT_DIR, 'data');
const CHAT_UPLOADS_DIR = path.join(DATA_DIR, 'chat-uploads');
try { fs.mkdirSync(CHAT_UPLOADS_DIR, { recursive: true }); } catch {}

// Shared HTTP/HTTPS Keep-Alive pools for faster upstream fetches & media streams
try {
  http.globalAgent = new http.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30000 });
  https.globalAgent = new https.Agent({ keepAlive: true, maxSockets: 64, keepAliveMsecs: 30000 });
} catch {}

function migrateLegacyStoreFile(filename) {
  const dest = path.join(DATA_DIR, filename);
  if (DATA_DIR !== ROOT_DIR && !fs.existsSync(dest)) {
    const legacy = path.join(ROOT_DIR, filename);
    try {
      if (fs.existsSync(legacy)) fs.copyFileSync(legacy, dest);
    } catch {}
  }
  return dest;
}

function readJsonStoreSafe(filePath, fallback = null) {
  for (const p of [filePath, filePath + '.bak']) {
    try {
      if (!fs.existsSync(p)) continue;
      const raw = fs.readFileSync(p, 'utf8');
      if (!raw || !raw.trim()) continue;
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }
  return fallback;
}

function writeJsonStoreAtomic(filePath, data) {
  const serialized = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, filePath);
    try {
      fs.writeFileSync(filePath + '.bak', serialized, 'utf8');
    } catch {}
  } catch {
    try { fs.unlinkSync(tmpPath); } catch {}
    fs.writeFileSync(filePath, serialized, 'utf8');
  }
}

const EPOXY_PATH = path.join(ROOT_DIR, 'node_modules', '@mercuryworkshop', 'epoxy-transport', 'dist');
const LIBCURL_PATH = path.join(ROOT_DIR, 'node_modules', '@mercuryworkshop', 'libcurl-transport', 'dist');
const SERVER_START_MS = Date.now();
const AUTH_FILE = migrateLegacyStoreFile('auth-store.json');
const CONFIG_FILE = migrateLegacyStoreFile('astra-server-config.json');
const CHAT_FILE = migrateLegacyStoreFile('chat-messages.json');
const CHAT_READ_FILE = migrateLegacyStoreFile('chat-read-states.json');
let chatStoreCache = null;
let chatReadStatesCache = null;

const musicStreamCache = new Map();
/* Lyrics lookups fan out to five providers; the answer for a given track does
 * not change minute to minute, so repeated opens are served from here. */
const lyricsCache = new Map();
const LYRICS_TTL_MS = 6 * 60 * 60 * 1000;
let ytdlInstancePromise = null;
let cachedSoundCloudClientId = { id: '', expiresAt: 0 };
let cachedInvidiousHosts = { hosts: [], expiresAt: 0 };

async function getYtdlInstance() {
  if (!ytdlInstancePromise) {
    ytdlInstancePromise = import('@distube/ytdl-core').then(({ Ytdl }) => new Ytdl()).catch((err) => {
      ytdlInstancePromise = null;
      throw err;
    });
  }
  return ytdlInstancePromise;
}

async function getSoundCloudClientId() {
  if (cachedSoundCloudClientId.id && Date.now() < cachedSoundCloudClientId.expiresAt) {
    return cachedSoundCloudClientId.id;
  }
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 5000);
    const html = await fetch('https://soundcloud.com', {
      signal: ac.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0' }
    }).then((r) => r.text());
    clearTimeout(timer);
    const scriptUrls = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)].map((m) => m[0]);
    for (const su of scriptUrls.slice(-4)) {
      const ac2 = new AbortController();
      const t2 = setTimeout(() => ac2.abort(), 4500);
      const js = await fetch(su, { signal: ac2.signal }).then((r) => r.text()).catch(() => '');
      clearTimeout(t2);
      const m = js.match(/client_id:"([A-Za-z0-9]{20,40})"/);
      if (m) {
        cachedSoundCloudClientId = { id: m[1], expiresAt: Date.now() + 6 * 3600 * 1000 };
        return m[1];
      }
    }
  } catch {}
  return '';
}

async function getLiveInvidiousHosts() {
  if (cachedInvidiousHosts.hosts.length && Date.now() < cachedInvidiousHosts.expiresAt) {
    return cachedInvidiousHosts.hosts;
  }
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 4000);
    const dir = await fetch('https://api.invidious.io/instances.json?sort_by=health', { signal: ac.signal }).then((r) => r.json());
    clearTimeout(t);
    const hosts = [];
    if (Array.isArray(dir)) {
      for (const row of dir.slice(0, 16)) {
        const meta = row && row[1];
        if (meta && meta.api && meta.uri && /^https:\/\//i.test(meta.uri)) {
          hosts.push(meta.uri.replace(/\/+$/, ''));
        }
      }
    }
    if (hosts.length) {
      cachedInvidiousHosts = { hosts: hosts.slice(0, 8), expiresAt: Date.now() + 15 * 60 * 1000 };
      return cachedInvidiousHosts.hosts;
    }
  } catch {}
  return [];
}

async function resolveSoundCloudStreamByQuery(query, cid) {
  if (!cid || !query) return null;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 4500);
  try {
    const sr = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&limit=10&client_id=${encodeURIComponent(cid)}`, { signal: ac.signal }).then((r) => r.json());
    clearTimeout(t);
    const items = Array.isArray(sr && sr.collection) ? sr.collection : [];
    for (const tr of items) {
      if (!tr || tr.policy === 'SNIP' || (tr.duration || 0) <= 35000) continue;
      const prog = tr.media && Array.isArray(tr.media.transcodings)
        ? tr.media.transcodings.find((x) => x && x.format && x.format.protocol === 'progressive' && x.url && !x.snipped)
        : null;
      if (prog) {
        const sj = await fetch(`${prog.url}?client_id=${encodeURIComponent(cid)}`).then((r) => r.json()).catch(() => null);
        if (sj && sj.url && !/\/preview\//i.test(sj.url)) {
          return { url: sj.url, mime: 'audio/mpeg', contentLength: 0, expiresAt: Date.now() + 20 * 60 * 1000 };
        }
      }
    }
  } catch { clearTimeout(t); }
  return null;
}

const musicInFlight = new Map();

async function resolveMusicAudioStreamUrl(videoId, forceRefresh = false, meta = {}) {
  const rawId = String(videoId || '').trim();
  const isSc = /^sc:[0-9]+$/i.test(rawId);
  const cleanId = isSc ? rawId : rawId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) throw new Error('Invalid track id');
  const cached = !forceRefresh && musicStreamCache.get(cleanId);
  if (cached && cached.expiresAt > Date.now() && cached.url) {
    return cached;
  }
  if (!forceRefresh && musicInFlight.has(cleanId)) {
    return musicInFlight.get(cleanId);
  }
  const job = (async () => {

  let entry = null;
  if (isSc) {
    const cid = await getSoundCloudClientId();
    if (cid) {
      const scNum = cleanId.slice(3);
      const tr = await fetch(`https://api-v2.soundcloud.com/tracks/${scNum}?client_id=${encodeURIComponent(cid)}`).then((r) => r.json()).catch(() => null);
      const prog = tr && tr.media && Array.isArray(tr.media.transcodings)
        ? tr.media.transcodings.find((x) => x && x.format && x.format.protocol === 'progressive' && x.url)
        : null;
      if (prog) {
        const sj = await fetch(`${prog.url}?client_id=${encodeURIComponent(cid)}`).then((r) => r.json()).catch(() => null);
        if (sj && sj.url) entry = { url: sj.url, mime: 'audio/mpeg', contentLength: 0, expiresAt: Date.now() + 20 * 60 * 1000 };
      }
    }
  } else {
    if (meta.prefer === 'sc' && (meta.title || meta.artist)) {
      const cid = await getSoundCloudClientId();
      const q = `${meta.title || ''} ${meta.artist || ''}`.trim();
      entry = await resolveSoundCloudStreamByQuery(q, cid);
    }

    if (!entry) {
      // Parallel fast race: SoundCloud progressive MP3 + ytdl-core (4s cap) + Invidious (2.5s cap)
      const candidates = [];
      if (meta.title || meta.artist) {
        candidates.push((async () => {
          const cid = await getSoundCloudClientId();
          const q = `${meta.title || ''} ${meta.artist || ''}`.trim();
          const sc = await resolveSoundCloudStreamByQuery(q, cid);
          if (!sc || !sc.url) throw new Error('no sc');
          return sc;
        })());
      }
      candidates.push((async () => {
        const ytdl = await getYtdlInstance();
        const info = await Promise.race([
          ytdl.getInfo(`https://www.youtube.com/watch?v=${cleanId}`),
          new Promise((_, rej) => setTimeout(() => rej(new Error('ytdl timeout')), 4200))
        ]);
        const audioFmts = (info.formats || []).filter((f) => f && f.hasAudio && !f.hasVideo && f.url);
        const mp4Fmts = audioFmts.filter((f) => /audio\/mp4/i.test(f.mimeType || '')).sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
        const chosen = mp4Fmts[0] || audioFmts.sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0))[0] || (info.formats || []).find((f) => f && f.hasAudio && f.url);
        if (!chosen || !chosen.url) throw new Error('no ytdl fmt');
        return {
          url: chosen.url,
          mime: String(chosen.mimeType || 'audio/mp4').split(';')[0].trim(),
          contentLength: chosen.contentLength ? Number(chosen.contentLength) : 0,
          expiresAt: Date.now() + 25 * 60 * 1000
        };
      })());
      candidates.push((async () => {
        const hosts = await getLiveInvidiousHosts();
        if (!hosts.length) throw new Error('no invidious');
        return Promise.any(hosts.slice(0, 4).map(async (h) => {
          const ac = new AbortController();
          const t = setTimeout(() => ac.abort(), 2500);
          try {
            const vr = await fetch(`${h}/api/v1/videos/${encodeURIComponent(cleanId)}`, { signal: ac.signal });
            if (!vr.ok) throw new Error('bad status');
            const vj = await vr.json();
            const fmts = (vj.adaptiveFormats || []).filter((f) => f && /audio/i.test(f.type || '') && f.url);
            const mp4 = fmts.find((f) => /audio\/mp4/i.test(f.type || '')) || fmts[0];
            if (!mp4 || !mp4.url) throw new Error('no audio');
            return {
              url: mp4.url,
              mime: String(mp4.type || 'audio/mp4').split(';')[0].trim(),
              contentLength: mp4.clen ? Number(mp4.clen) : 0,
              expiresAt: Date.now() + 20 * 60 * 1000
            };
          } finally {
            clearTimeout(t);
          }
        }));
      })());
      try {
        entry = await Promise.any(candidates);
      } catch {}
    }
  }

  if (!entry || !entry.url) {
    throw new Error('No playable audio format found');
  }
  if (musicStreamCache.size > 120) {
    const firstKey = musicStreamCache.keys().next().value;
    if (firstKey) musicStreamCache.delete(firstKey);
  }
  musicStreamCache.set(cleanId, entry);
  return entry;
  })();
  musicInFlight.set(cleanId, job);
  try {
    return await job;
  } finally {
    musicInFlight.delete(cleanId);
  }
}

// --- Video Wallpaper (Settings -> Wallpaper tab) -------------------------------
const wallpaperStreamCache = new Map();

async function resolveWallpaperVideoStreamUrl(videoId, forceRefresh = false) {
  const cleanId = String(videoId || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(cleanId)) throw new Error('Invalid video id');
  const cached = !forceRefresh && wallpaperStreamCache.get(cleanId);
  if (cached && cached.expiresAt > Date.now() && cached.url) return cached;

  const ytdl = await getYtdlInstance();
  const info = await ytdl.getInfo(`https://www.youtube.com/watch?v=${cleanId}`);
  // Background wallpaper is muted, so video-only DASH renditions are ideal
  // (YouTube stopped serving progressive video+audio files for most content).
  const withVideo = (info.formats || []).filter((f) => f && f.hasVideo && f.url);
  const mp4s = withVideo.filter((f) => /video\/mp4/i.test(f.mimeType || ''));
  const pool = (mp4s.length ? mp4s : withVideo).slice().sort((a, b) => (a.height || 0) - (b.height || 0));
  const pick = pool.find((f) => (f.height || 0) >= 480 && (f.height || 0) <= 720)
    || pool.find((f) => (f.height || 0) >= 480)
    || pool.find((f) => (f.height || 0) >= 360)
    || pool[0];
  if (!pick || !pick.url) throw new Error('No playable video format found');

  const entry = {
    url: pick.url,
    mime: String(pick.mimeType || 'video/mp4').split(';')[0].trim() || 'video/mp4',
    expiresAt: Date.now() + 25 * 60 * 1000
  };
  if (wallpaperStreamCache.size > 40) {
    const firstKey = wallpaperStreamCache.keys().next().value;
    if (firstKey) wallpaperStreamCache.delete(firstKey);
  }
  wallpaperStreamCache.set(cleanId, entry);
  return entry;
}

const chatWss = new WebSocketServer({ noServer: true });
const chatClients = new Set();
const voicePeers = new Map();

// Pure-WebSocket PC Viewer relay (/pc-ws): works even when WebRTC is disabled
const pcWss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
const pcHostsByCode = new Map(); // code -> { ws, name, viewers: Map<viewerId, { ws, approved }> }

pcWss.on('connection', (ws, _req, sessionUser) => {
  let role = ''; // 'host' | 'viewer'
  let hostCode = '';
  let viewerId = '';

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString('utf8'));
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'register-host') {
        const cleanCode = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9);
        if (!cleanCode || !sessionUser) return;
        const claimedUser = String(sessionUser.username || '').toLowerCase();
        const sentUser = String(msg.user || '').toLowerCase().slice(0, 40);
        const sentToken = String(msg.token || '');
        const expected = crypto.createHmac('sha256', serverConfig.sessionSecret)
          .update(`pc-host|${cleanCode}|${claimedUser}`)
          .digest('base64url')
          .slice(0, 32);
        const okToken = sentUser === claimedUser &&
          sentToken.length === expected.length &&
          (() => {
            try { return crypto.timingSafeEqual(Buffer.from(sentToken), Buffer.from(expected)); } catch { return false; }
          })();
        if (!okToken) {
          ws.send(JSON.stringify({ type: 'error', error: 'Invalid host key. Re-download the launcher from Astra.' }));
          ws.close();
          return;
        }
        role = 'host';
        hostCode = cleanCode;
        const prev = pcHostsByCode.get(cleanCode);
        if (prev && prev.ws !== ws) {
          try { prev.ws.close(); } catch {}
        }
        pcHostsByCode.set(cleanCode, {
          ws,
          name: String(msg.name || 'Home PC').slice(0, 48),
          viewers: new Map()
        });
        ws.send(JSON.stringify({ type: 'host-registered', code: cleanCode }));
        return;
      }

      if (msg.type === 'connect-viewer') {
        if (!sessionUser) {
          ws.send(JSON.stringify({ type: 'error', error: 'Sign in to Astra first' }));
          ws.close();
          return;
        }
        const cleanCode = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9);
        const host = pcHostsByCode.get(cleanCode);
        if (!host || host.ws.readyState !== 1) {
          ws.send(JSON.stringify({ type: 'error', error: 'PC not online or wrong code' }));
          return;
        }
        role = 'viewer';
        hostCode = cleanCode;
        viewerId = crypto.randomBytes(6).toString('hex');
        host.viewers.set(viewerId, { ws, approved: false });
        host.ws.send(JSON.stringify({
          type: 'viewer-request',
          viewerId,
          token: String(msg.token || '').slice(0, 64),
          user: sessionUser.username
        }));
        return;
      }

      if (role === 'host' && hostCode) {
        const host = pcHostsByCode.get(hostCode);
        if (!host) return;
        if (msg.type === 'approve-viewer' && msg.viewerId) {
          const v = host.viewers.get(msg.viewerId);
          if (!v || v.ws.readyState !== 1) return;
          if (msg.allow) {
            v.approved = true;
            v.ws.send(JSON.stringify({ type: 'approved', name: host.name }));
          } else {
            v.ws.send(JSON.stringify({ type: 'denied', reason: 'Connection declined on PC' }));
            host.viewers.delete(msg.viewerId);
          }
          return;
        }
        if (msg.type === 'frame' && msg.data) {
          const payload = JSON.stringify({ type: 'frame', data: msg.data });
          for (const v of host.viewers.values()) {
            if (v.approved && v.ws.readyState === 1) v.ws.send(payload);
          }
          return;
        }
      }

      if (role === 'viewer' && hostCode && msg.type === 'input') {
        const host = pcHostsByCode.get(hostCode);
        const v = host && host.viewers.get(viewerId);
        if (host && v && v.approved && host.ws.readyState === 1) {
          host.ws.send(JSON.stringify(msg));
        }
      }
    } catch {}
  });

  ws.on('close', () => {
    if (role === 'host' && hostCode) {
      const host = pcHostsByCode.get(hostCode);
      if (host && host.ws === ws) {
        for (const v of host.viewers.values()) {
          try { v.ws.send(JSON.stringify({ type: 'error', error: 'Host disconnected' })); v.ws.close(); } catch {}
        }
        pcHostsByCode.delete(hostCode);
      }
    } else if (role === 'viewer' && hostCode && viewerId) {
      const host = pcHostsByCode.get(hostCode);
      if (host) host.viewers.delete(viewerId);
    }
  });
});

function broadcastChatWs(payload, excludeWs = null) {
  const msgStr = JSON.stringify(payload);
  for (const client of chatClients) {
    if (client !== excludeWs && client.readyState === 1) {
      try { client.send(msgStr); } catch {}
    }
  }
}

function getVoicePeerList() {
  return Array.from(voicePeers.values()).map((p) => ({
    peerId: p.peerId,
    username: p.username,
    displayName: p.displayName,
    role: p.role,
    voiceChannel: p.voiceChannel || 'voice-lounge',
    muted: !!p.muted,
    deafened: !!p.deafened
  }));
}

const CHAT_ROLES_FILE = path.join(DATA_DIR, 'chat-roles.json');
const DEFAULT_VISUAL_ROLES = [
  { id: 'astra-owner', name: 'Astra Owner', iconType: 'emoji', icon: '👑', color: '#fbbf24', locked: true, ownerOnly: true },
  { id: 'lbp-fans', name: 'LBP Fans', iconType: 'image', icon: '/assets/chat/lbp-sticker.jpg', color: '#60a5fa', locked: true },
  { id: 'snoop-dogg-fan', name: 'Snoop Dogg Fan', iconType: 'image', icon: '/assets/chat/snoop-dogg-pfp.jpg', color: '#a855f7', locked: true },
  { id: 'star-wars-fan', name: 'Star Wars Fan', iconType: 'image', icon: '/assets/chat/lego-starwars-pfp.png', color: '#38bdf8', locked: true },
  { id: 'vip-vibes', name: 'Astra VIP', iconType: 'emoji', icon: '✨', color: '#c084fc', locked: true },
  { id: 'gamer', name: 'Gamer', iconType: 'emoji', icon: '🎮', color: '#4ade80', locked: true }
];

function readVisualRolesStore() {
  const parsed = readJsonStoreSafe(CHAT_ROLES_FILE, []);
  const custom = Array.isArray(parsed) ? parsed : [];
  const merged = DEFAULT_VISUAL_ROLES.map((r) => ({ ...r }));
  for (const r of custom) {
    if (r && r.id && !merged.some((x) => x.id === r.id)) merged.push(r);
  }
  return merged;
}

function writeCustomVisualRolesStore(allRoles) {
  const builtinIds = new Set(DEFAULT_VISUAL_ROLES.map((r) => r.id));
  const customOnly = (Array.isArray(allRoles) ? allRoles : []).filter((r) => r && r.id && !builtinIds.has(r.id));
  try {
    writeJsonStoreAtomic(CHAT_ROLES_FILE, customOnly);
  } catch {}
}

function resolveUserVisualRoles(u) {
  if (!u) return [];
  const all = readVisualRolesStore();
  const byId = new Map(all.map((r) => [r.id, r]));
  let ids = Array.isArray(u.visualRoles) ? u.visualRoles.slice() : [];
  if (u.username === 'coolbacon' && !ids.includes('astra-owner')) {
    ids = ['astra-owner', ...ids];
  }
  const resolved = [];
  for (const id of ids) {
    const found = byId.get(id);
    if (found) resolved.push(found);
  }
  return resolved;
}

const chatGifSearchCache = new Map();

function chatMediaUrl(username, kind, rawVal) {
  const s = String(rawVal || '').trim();
  if (!s) return '';
  if (!s.startsWith('data:')) return s;
  const ver = crypto.createHash('md5').update(s.slice(0, 96) + ':' + s.length).digest('hex').slice(0, 8);
  return `/api/chat/user-media?u=${encodeURIComponent(username)}&kind=${kind}&v=${ver}`;
}

function getChatMembersList() {
  const onlineNames = new Set();
  for (const c of chatClients) {
    if (c.readyState === 1 && c.astraSession && c.astraSession.username) {
      onlineNames.add(c.astraSession.username);
    }
  }
  for (const p of voicePeers.values()) {
    if (p.username) onlineNames.add(p.username);
  }
  const users = (typeof authStore !== 'undefined' && authStore && authStore.users) ? authStore.users : {};
  const list = Object.values(users).map((u) => ({
    username: u.username,
    displayName: u.displayName || u.username,
    role: u.role || 'user',
    avatar: chatMediaUrl(u.username, 'avatar', u.avatar),
    banner: chatMediaUrl(u.username, 'banner', u.banner),
    bio: u.bio || '',
    decoration: u.decoration || '',
    customStatus: u.customStatus || '',
    visualRoles: resolveUserVisualRoles(u),
    online: onlineNames.has(u.username)
  }));
  list.push({
    username: 'astra-bot',
    displayName: 'Astra Bot',
    role: 'bot',
    isBot: true,
    avatar: '/assets/chat/astra-bot-pfp.png',
    banner: '',
    bio: 'Automated Astra update & changelog courier. Type !updates in any channel!',
    decoration: 'astra-halo',
    customStatus: 'type !updates anytime',
    visualRoles: [{ id: 'astra-bot-role', name: 'Verified Bot', iconType: 'emoji', icon: '🤖', color: '#5865f2' }],
    online: true
  });
  return list.sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0));
}

chatWss.on('connection', (ws, req, sessionUser) => {
  const peerId = crypto.randomBytes(6).toString('hex');
  ws.astraSession = {
    peerId,
    username: sessionUser.username,
    displayName: sessionUser.displayName || sessionUser.username,
    role: sessionUser.role || 'user'
  };
  chatClients.add(ws);
  try {
    ws.send(JSON.stringify({ type: 'welcome', peerId, voicePeers: getVoicePeerList(), members: getChatMembersList() }));
    broadcastChatWs({ type: 'members-update', members: getChatMembersList() }, ws);
  } catch {}

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw || ''));
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'voice-join') {
        voicePeers.set(peerId, {
          peerId,
          ws,
          username: ws.astraSession.username,
          displayName: ws.astraSession.displayName,
          role: ws.astraSession.role,
          voiceChannel: String(msg.channel || 'voice-lounge').slice(0, 40),
          muted: !!msg.muted,
          deafened: !!msg.deafened
        });
        broadcastChatWs({ type: 'voice-peers', voicePeers: getVoicePeerList(), joinedPeerId: peerId });
      } else if (msg.type === 'typing') {
        broadcastChatWs({
          type: 'typing',
          channel: String(msg.channel || 'general').slice(0, 40),
          username: ws.astraSession.username,
          displayName: ws.astraSession.displayName
        }, ws);
      } else if (msg.type === 'voice-leave') {
        if (voicePeers.delete(peerId)) {
          broadcastChatWs({ type: 'voice-peers', voicePeers: getVoicePeerList(), leftPeerId: peerId });
        }
      } else if (msg.type === 'voice-state') {
        const cur = voicePeers.get(peerId);
        if (cur) {
          cur.muted = !!msg.muted;
          cur.deafened = !!msg.deafened;
          broadcastChatWs({ type: 'voice-peers', voicePeers: getVoicePeerList() });
        }
      } else if (msg.type === 'rtc-signal' && msg.to) {
        const target = voicePeers.get(String(msg.to));
        if (target && target.ws && target.ws.readyState === 1) {
          target.ws.send(JSON.stringify({
            type: 'rtc-signal',
            from: peerId,
            fromUser: ws.astraSession,
            signal: msg.signal
          }));
        }
      }
    } catch {}
  });

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('close', () => {
    chatClients.delete(ws);
    if (voicePeers.delete(peerId)) {
      broadcastChatWs({ type: 'voice-peers', voicePeers: getVoicePeerList(), leftPeerId: peerId });
    }
    broadcastChatWs({ type: 'members-update', members: getChatMembersList() });
  });
});

// Keepalive heartbeat so proxies (Railway / Cloudflare / Nginx) do not drop idle chat WebSockets
setInterval(() => {
  for (const ws of chatClients) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch {}
      chatClients.delete(ws);
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 25000).unref();

const DNS_PRESETS = {
  cloudflare: ['1.1.1.1', '1.0.0.1'],
  'cloudflare-sec': ['1.1.1.2', '1.0.0.2'],
  adguard: ['94.140.14.14', '94.140.15.15'],
  system: null
};

const DEFAULT_MOTD_POOL = [
  'welcome to astra you skibidi toilet',
  'BOIIII do you like CHICKENS',
  'c o o l b a c o n is so goated right guys?',
  'VRLegs more like VRArms 👀',
  'scramjet told me that it had a error and i had to look at it like brodini your buggini',
  'the proxy is geniunely code rot fricking dies after a week',
  'Linewize must be destoryed NOW 😭',
  'astra is so good you will see flying babies',
  '"I alone, am the honored one for using astra"',
  'Gojo uses this website BTW',
  'Just saying this website better than anything i have ever used NO glaze',
  'Subscribe to my youtube canel yea',
  'why did the chicken go on astra? to be the goat',
  'Better than achroma, froggie, cherri, bullshit i mean bull 33 and everything',
  'astra.mogs hehe',
  'did you know you can play roblox yea yea ok',
  'im a progaymer i mean gamer',
  'would you rather be gay or a gamer',
  '"Its called being unblocked son."',
  'Its called being the rizzity sonion',
  'Nebulo is AI vibecoded bullshit never use that BS',
  'running on pure caffeine and vibes right now',
  'teacher walking by? click away and watch Clever appear',
  '200mbps proxy speed check? locked in',
  'built different, hosted on our own VPS now',
  'Jarvis, pull up the homework answers',
  'Friday, hide this tab before the teacher looks',
  'Verity was here (and Astra mogs)',
  'zero lag even on a school Chromebook',
  'stop staring at the quote and open a tab already'
];

let wispDnsProbeSeq = 0;
function applyWispDnsAndFilters(cfg) {
  try {
    wisp.logging.set_level(wisp.logging.WARN);
    wisp.server.options.allow_direct_ip = true;
    wisp.server.options.allow_private_ips = false;
    wisp.server.options.allow_loopback_ips = false;
    wisp.server.options.dns_ttl = 600;
    wisp.server.options.dns_cache_size = 16384;
    wisp.server.options.send_buffer_size = 512;
    wisp.server.options.dns_result_order = 'ipv4first';
    wisp.server.options.dns_method = 'lookup';
    wisp.server.options.dns_servers = null;
    const mode = cfg && DNS_PRESETS[cfg.dnsMode] !== undefined ? cfg.dnsMode : 'cloudflare';
    const servers = DNS_PRESETS[mode];
    const probeSeq = ++wispDnsProbeSeq;
    if (Array.isArray(servers) && servers.length) {
      try {
        const dnsPromises = require('dns').promises;
        const resolver = new dnsPromises.Resolver({ timeout: 1200, tries: 1 });
        resolver.setServers(servers);
        resolver.resolve4('cloudflare.com').then((addrs) => {
          if (probeSeq !== wispDnsProbeSeq) return;
          if (Array.isArray(addrs) && addrs.length) {
            wisp.server.options.dns_method = 'resolve';
            wisp.server.options.dns_servers = servers;
          }
        }).catch(() => {
          if (probeSeq !== wispDnsProbeSeq) return;
          wisp.server.options.dns_method = 'lookup';
          wisp.server.options.dns_servers = null;
          console.warn(`[DNS] Custom DNS (${servers.join(', ')}) unreachable/blocked; keeping system lookup`);
        });
      } catch {}
    }
    if (cfg && cfg.dnsAdFilter !== false) {
      const blocked = [...AD_HOSTS, ...((Array.isArray(cfg.extraBlockedHosts) ? cfg.extraBlockedHosts : []))];
      const safeSet = new Set(['tiktok.com', 'www.tiktok.com', 'roblox.com', 'www.roblox.com', 'youtube.com', 'www.youtube.com', 'google.com', 'discord.com']);
      wisp.server.options.hostname_blacklist = blocked
        .map((h) => String(h || '').trim().toLowerCase())
        .filter((h) => h && !safeSet.has(h))
        .map((h) => new RegExp(`(^|\\.)${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
    } else {
      wisp.server.options.hostname_blacklist = null;
    }
  } catch {}
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

const AD_HOSTS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'google-analytics.com',
  'googletagmanager.com',
  'googletagservices.com',
  'fundingchoicesmessages.google.com',
  'imasdk.googleapis.com',
  'ima3vpaid.appspot.com',
  'popads.net',
  'popcash.net',
  'propellerads.com',
  'propellerclick.com',
  'monetag.com',
  'onclickalgo.com',
  'onclickmax.com',
  'onclickperformance.com',
  'exoclick.com',
  'exosrv.com',
  'adsterra.com',
  'adsterratools.com',
  'al5sm.com',
  'dolohen.com',
  'thaudray.com',
  'acscdn.com',
  'admaven.com',
  'hilltopads.net',
  'juicyads.com',
  'trafficjunky.net',
  'trafficfactory.biz',
  'ero-advertising.com',
  'clickadu.com',
  'evadav.com',
  'rollerads.com',
  'galaksion.com',
  'richpush.co',
  'richads.com',
  'adspyglass.com',
  'pushground.com',
  'taboola.com',
  'outbrain.com',
  'mgid.com',
  'revcontent.com',
  'zergnet.com',
  'nativery.com',
  'ads.yahoo.com',
  'adnxs.com',
  'criteo.com',
  'criteo.net',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'openx.com',
  'casalemedia.com',
  'indexexchange.com',
  '33across.com',
  'sovrn.com',
  'lijit.com',
  'sonobi.com',
  'smartadserver.com',
  'adsrvr.org',
  'bidswitch.net',
  'contextweb.com',
  'rhythmone.com',
  'triplelift.com',
  'gumgum.com',
  'sharethrough.com',
  'yieldmo.com',
  'teads.tv',
  'spotxchange.com',
  'spotx.tv',
  'springserve.com',
  'connatix.com',
  'amazon-adsystem.com',
  'flashtalking.com',
  'sizmek.com',
  'serving-sys.com',
  'moatads.com',
  'doubleverify.com',
  'adsafeprotected.com',
  'iasds01.com',
  'mediavine.com',
  'cafemedia.com',
  'adthrive.com',
  'raptive.com',
  'ezoic.net',
  'ezodn.com',
  'nitropay.com',
  'snigelweb.com',
  'buysellads.com',
  'carbonads.net',
  'carbonads.com',
  'cpmstar.com',
  'playwire.com',
  'intergi.com',
  'adform.net',
  'mathtag.com',
  'bluekai.com',
  'demdex.net',
  'omtrdc.net',
  'krxd.net',
  'rlcdn.com',
  'quantserve.com',
  'scorecardresearch.com',
  'chartbeat.com',
  'hotjar.com',
  'mouseflow.com',
  'fullstory.com',
  'clarity.ms',
  'mc.yandex.ru',
  'connect.facebook.net',
  'analytics.tiktok.com',
  'ads-twitter.com',
  'analytics.twitter.com',
  'bat.bing.com',
  'ads.linkedin.com',
  'mixpanel.com',
  'amplitude.com',
  'heapanalytics.com',
  'branch.io',
  'appsflyer.com',
  'adjust.com',
  'kochava.com',
  'singular.net',
  'ouo.io',
  'ouo.press',
  'adf.ly',
  'linkvertise.com',
  'highperformanceformat.com',
  'profitableratecpm.com',
  'effectivegatecpm.com',
  'topcreativeformat.com',
  'displayvertising.com',
  'realsrv.com',
  'tsyndicate.com',
  'tsyndicate.net',
  'mnaspm.com',
  'rmhfrtnd.com',
  'strpjmp.com',
  'xlviiirdr.com',
  'bmplv.com',
  'alwingulla.com',
  'nap5k.com',
  'glizauua.net',
  'gloaphoo.net',
  'tzegilo.com',
  'ouphouch.com',
  'steepto.com',
  'intorter.com',
  'in-page-push.com',
  'pemsrv.com',
  's3xified.com',
  'reklamstore.com',
  'clickaine.com',
  'trafficstars.com',
  'traffichunt.com',
  'plugrush.com',
  'zeropark.com',
  'zeroredirect1.com',
  'adskeeper.com',
  'adskeeper.co.uk',
  'bidgear.com',
  'vdo.ai',
  'brid.tv',
  'aniview.com',
  'exelator.com',
  'innovid.com',
  'fwmrm.net',
  'freewheel.tv',
  'tremorhub.com',
  'lkqd.net',
  'beachfront.com',
  'unrulyx.com',
  'smartclip.net',
  'pubnative.net',
  'whos.amung.us',
  'histats.com',
  'statcounter.com',
  'liveinternet.ru',
  'yandexadexchange.net',
  '1xbet.com',
  '1win.pro',
  'melbet.com',
  'betwinner.com',
  'chaturbate.com',
  'stripchat.com',
  'bongacams.com',
  'livejasmin.com',
  'camsoda.com',
  'palmyap.com',
  'tagivi.com'
];

function loadServerConfig() {
  const defaults = {
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    motd: '',
    motdList: DEFAULT_MOTD_POOL,
    maintenanceMode: false,
    defaultEngine: 'scramjet',
    adblockDefault: true,
    dnsMode: 'cloudflare',
    dnsAdFilter: true,
    extraBlockedHosts: []
  };
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      const merged = { ...defaults, ...parsed };
      if (merged.defaultEngine !== 'scramjet' && merged.defaultEngine !== 'ultraviolet') {
        merged.defaultEngine = 'scramjet';
      }
      if (!merged.dnsMode || DNS_PRESETS[merged.dnsMode] === undefined) {
        merged.dnsMode = 'cloudflare';
      }
      if (!Array.isArray(merged.motdList) || !merged.motdList.length) {
        merged.motdList = DEFAULT_MOTD_POOL;
      }
      return merged;
    }
  } catch {}
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(defaults, null, 2), 'utf8');
  } catch {}
  return defaults;
}

let serverConfig = loadServerConfig();
applyWispDnsAndFilters(serverConfig);

function saveServerConfig() {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(serverConfig, null, 2), 'utf8');
  } catch {}
  applyWispDnsAndFilters(serverConfig);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyHashPair(password, salt, hash) {
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function verifyPassword(password, record) {
  if (!record) return false;
  if (verifyHashPair(password, record.salt, record.hash)) return true;
  if (Array.isArray(record.extraHashes)) {
    return record.extraHashes.some((entry) => entry && verifyHashPair(password, entry.salt, entry.hash));
  }
  return false;
}

// Seed credentials live in a file, never inline. DATA_DIR wins; the repo root
// copy is the one you fill in on a fresh box and it is gitignored, so account
// passwords never end up on a public GitHub page again.
// Format: { "coolbacon": "password", "kingsley": { "password": "..." } }
const SEED_USERS_FILE = path.join(DATA_DIR, 'seed-users.json');
const SEED_USERS_FALLBACK = path.join(ROOT_DIR, 'seed-users.json');
let seedUsersCache = null;
const generatedSeedPasswords = [];

function getSeedUsers() {
  if (seedUsersCache) return seedUsersCache;
  let raw = readJsonStoreSafe(SEED_USERS_FILE, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    raw = readJsonStoreSafe(SEED_USERS_FALLBACK, null);
  }
  seedUsersCache = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return seedUsersCache;
}

function seedPasswordFor(username) {
  const entry = getSeedUsers()[String(username).toLowerCase()];
  if (typeof entry === 'string' && entry) return entry;
  if (entry && typeof entry.password === 'string' && entry.password) return entry.password;
  return '';
}

// Only called when a username is missing from the store entirely, so an
// existing account is never silently repointed at a new hash.
function seedOrGeneratedPassword(username) {
  const seeded = seedPasswordFor(username);
  if (seeded) return seeded;
  const generated = crypto.randomBytes(12).toString('base64url');
  generatedSeedPasswords.push(`${username}: ${generated}`);
  try {
    fs.appendFileSync(path.join(DATA_DIR, 'seed-generated.txt'), `${new Date().toISOString()} ${username}: ${generated}\n`);
  } catch {}
  return generated;
}

function loadAuthStore() {
  let store = { users: {} };
  const parsed = readJsonStoreSafe(AUTH_FILE, null);
  if (parsed && parsed.users && typeof parsed.users === 'object') {
    store = parsed;
  }

  let changed = false;
  const coolbaconSeedAlt = String(
    (getSeedUsers().coolbacon && (getSeedUsers().coolbacon.alt || getSeedUsers().coolbacon.altPassword)) || ''
  ).trim();
  if (!store.users.coolbacon) {
    const { salt, hash } = hashPassword(seedOrGeneratedPassword('coolbacon'));
    store.users.coolbacon = {
      username: 'coolbacon',
      displayName: 'coolbacon',
      role: 'admin',
      salt,
      hash,
      extraHashes: coolbaconSeedAlt ? [hashPassword(coolbaconSeedAlt)] : [],
      visualRoles: ['astra-owner'],
      tourCompleted: true
    };
    changed = true;
  } else {
    if (!store.users.coolbacon.displayName || /Luis\s*\(coolbacon\)/i.test(store.users.coolbacon.displayName)) {
      store.users.coolbacon.displayName = 'coolbacon';
      changed = true;
    }
    if (!Array.isArray(store.users.coolbacon.extraHashes) && coolbaconSeedAlt) {
      store.users.coolbacon.extraHashes = [hashPassword(coolbaconSeedAlt)];
      changed = true;
    }
    if (!Array.isArray(store.users.coolbacon.visualRoles) || !store.users.coolbacon.visualRoles.includes('astra-owner')) {
      store.users.coolbacon.visualRoles = ['astra-owner', ...(Array.isArray(store.users.coolbacon.visualRoles) ? store.users.coolbacon.visualRoles : [])];
      changed = true;
    }
  }

  if (!store.users.kingsley) {
    const kingsleyPw = seedPasswordFor('kingsley');
    const { salt, hash } = kingsleyPw ? hashPassword(kingsleyPw) : { salt: '', hash: '' };
    if (kingsleyPw) {
      store.users.kingsley = {
        username: 'kingsley',
        displayName: 'Kingsley',
        role: 'user',
        salt,
        hash,
        avatar: '/assets/chat/snoop-dogg-pfp.jpg',
        visualRoles: ['snoop-dogg-fan'],
        tourCompleted: false
      };
      changed = true;
    }
  } else {
    const kingsleySeedPw = seedPasswordFor('kingsley');
    if (!store.users.kingsley.customPasswordSet && kingsleySeedPw) {
      const { salt, hash } = hashPassword(kingsleySeedPw);
      store.users.kingsley.salt = salt;
      store.users.kingsley.hash = hash;
      store.users.kingsley.customPasswordSet = true;
      changed = true;
    }
    if (!store.users.kingsley.avatar) {
      store.users.kingsley.avatar = '/assets/chat/snoop-dogg-pfp.jpg';
      changed = true;
    }
    if (!Array.isArray(store.users.kingsley.visualRoles) || !store.users.kingsley.visualRoles.includes('snoop-dogg-fan')) {
      store.users.kingsley.visualRoles = ['snoop-dogg-fan', ...(Array.isArray(store.users.kingsley.visualRoles) ? store.users.kingsley.visualRoles : [])];
      changed = true;
    }
  }

  const jaseSeedPw = seedPasswordFor('jase');
  if (!store.users.jase && jaseSeedPw) {
    const { salt, hash } = hashPassword(jaseSeedPw);
    store.users.jase = {
      username: 'jase',
      displayName: 'Jase',
      role: 'user',
      salt,
      hash,
      avatar: '/assets/chat/lego-starwars-pfp.png',
      visualRoles: ['lbp-fans'],
      tourCompleted: false
    };
    changed = true;
  } else if (store.users.jase) {
    if (!store.users.jase.avatar) {
      store.users.jase.avatar = '/assets/chat/lego-starwars-pfp.png';
      changed = true;
    }
    if (!Array.isArray(store.users.jase.visualRoles) || !store.users.jase.visualRoles.includes('lbp-fans')) {
      store.users.jase.visualRoles = ['lbp-fans', ...(Array.isArray(store.users.jase.visualRoles) ? store.users.jase.visualRoles : [])];
      changed = true;
    }
  }

  const ledgerSeedPw = seedPasswordFor('ledger');
  if (!store.users.ledger && ledgerSeedPw) {
    const { salt, hash } = hashPassword(ledgerSeedPw);
    store.users.ledger = {
      username: 'ledger',
      displayName: 'Ledger',
      role: 'user',
      salt,
      hash,
      ledgerQuin1516Set: true,
      tourCompleted: false
    };
    changed = true;
  } else if (store.users.ledger && !store.users.ledger.ledgerQuin1516Set && ledgerSeedPw) {
    const { salt, hash } = hashPassword(ledgerSeedPw);
    store.users.ledger.salt = salt;
    store.users.ledger.hash = hash;
    store.users.ledger.ledgerQuin1516Set = true;
    changed = true;
  }

  const manuelSeedPw = seedPasswordFor('manuel');
  if (!store.users.manuel && manuelSeedPw) {
    const { salt, hash } = hashPassword(manuelSeedPw);
    store.users.manuel = {
      username: 'manuel',
      displayName: 'Manuel',
      role: 'user',
      salt,
      hash,
      tourCompleted: false
    };
    changed = true;
  }

  const masonSeedPw = seedPasswordFor('mason');
  if (!store.users.mason && masonSeedPw) {
    const { salt, hash } = hashPassword(masonSeedPw);
    store.users.mason = {
      username: 'mason',
      displayName: 'Mason',
      role: 'user',
      salt,
      hash,
      avatar: '/assets/chat/lego-starwars-pfp.png',
      visualRoles: ['lbp-fans'],
      tourCompleted: false
    };
    changed = true;
  } else if (store.users.mason) {
    if (!store.users.mason.avatar) {
      store.users.mason.avatar = '/assets/chat/lego-starwars-pfp.png';
      changed = true;
    }
    if (!Array.isArray(store.users.mason.visualRoles) || !store.users.mason.visualRoles.includes('lbp-fans')) {
      store.users.mason.visualRoles = ['lbp-fans', ...(Array.isArray(store.users.mason.visualRoles) ? store.users.mason.visualRoles : [])];
      changed = true;
    }
  }

  const braydenSeedPw = seedPasswordFor('brayden');
  if (!store.users.brayden && braydenSeedPw) {
    const { salt, hash } = hashPassword(braydenSeedPw);
    store.users.brayden = {
      username: 'brayden',
      displayName: 'Brayden',
      role: 'user',
      salt,
      hash,
      tourCompleted: false
    };
    changed = true;
  }

  if (changed) {
    try {
      writeJsonStoreAtomic(AUTH_FILE, store);
    } catch {}
  }
  return store;
}

let authStore = loadAuthStore();

function saveAuthStore() {
  try {
    writeJsonStoreAtomic(AUTH_FILE, authStore);
  } catch {}
}

const FREE_AI_DAILY_LIMIT = 100;
const PAID_AI_DAILY_LIMIT = 1500;
const aiUsageFile = path.join(DATA_DIR, 'ai-usage.json');
const todayKey = () => new Date().toISOString().slice(0, 10);

function getAiUsageForUser(user) {
  const uname = String(user?.username || '');
  const unlimited = uname.toLowerCase() === 'coolbacon';
  const paid = !unlimited && isUserAdFree(user);
  const limit = unlimited ? null : (paid ? PAID_AI_DAILY_LIMIT : FREE_AI_DAILY_LIMIT);
  const store = readJsonStoreSafe(aiUsageFile, {});
  const day = todayKey();
  const rec = store[uname] || store[uname.toLowerCase()];
  const used = (rec && rec.day === day) ? (Number(rec.count) || 0) : 0;
  return {
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used),
    unlimited,
    day
  };
}

function recordAiUsageForUser(user) {
  const store = readJsonStoreSafe(aiUsageFile, {});
  const day = todayKey();
  const uname = String(user?.username || '');
  const rec = store[uname] || store[uname.toLowerCase()];
  const used = (rec && rec.day === day) ? (Number(rec.count) || 0) + 1 : 1;
  store[uname] = { day, count: used };
  writeJsonStoreAtomic(aiUsageFile, store);
  return getAiUsageForUser(user);
}

function resetAiUsage(targetUsername, resetAll = false) {
  const store = readJsonStoreSafe(aiUsageFile, {});
  if (resetAll) {
    for (const k of Object.keys(store)) delete store[k];
  } else {
    const clean = String(targetUsername || '').trim().toLowerCase();
    for (const k of Object.keys(store)) {
      if (k.toLowerCase() === clean) delete store[k];
    }
  }
  writeJsonStoreAtomic(aiUsageFile, store);
}

const TOUR_PREFS_FILE = migrateLegacyStoreFile('tour-prefs.json');

function loadTourPrefs() {
  const parsed = readJsonStoreSafe(TOUR_PREFS_FILE, {});
  return (parsed && typeof parsed === 'object') ? parsed : {};
}

let tourPrefs = loadTourPrefs();

function saveTourPrefs() {
  try {
    writeJsonStoreAtomic(TOUR_PREFS_FILE, tourPrefs);
  } catch {}
}

function shouldShowUserTour(record) {
  if (!record || !record.username) return false;
  const uname = String(record.username).toLowerCase();
  if (uname === 'coolbacon') return false;
  const pref = tourPrefs[uname];
  if (pref && pref.neverShowAgain === true) return false;
  return record.tourNeverShowAgain !== true;
}

function signSessionToken(username) {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', serverConfig.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  });
  return out;
}

const ALLOWED_CDN_HOSTS = new Set((process.env.ASTRA_CDN_HOSTS || 'northgate-1.b-cdn.net,northgate-2.b-cdn.net').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));

function getSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies.astra_session;
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', serverConfig.sessionSecret).update(payload).digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.u || (data.exp && Date.now() > data.exp)) return null;
    return authStore.users[String(data.u).toLowerCase()] || null;
  } catch {
    return null;
  }
}

function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

// A proxied target must be a public http(s) host. Without this a signed-in
// user can point /proxy at 127.0.0.1 and reach Caddy's admin API or any
// loopback-only service on the box.
function isPrivateTargetHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '::' || h === '0.0.0.0') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return true;
  if (/^\d+$/.test(h)) return true;
  return false;
}

async function resolvePublicTarget(hostname) {
  const h = String(hostname || '').replace(/^\[|\]$/g, '');
  if (!h) return null;
  const addrs = await dns.promises.lookup(h, { all: true, verbatim: true }).catch(() => []);
  if (!addrs.length) return null;
  for (const a of addrs) if (isPrivateTargetHost(a.address)) return null;
  return { address: addrs[0].address, family: addrs[0].family };
}

// @tomphttp/bare-server-node always serialises error.stack into its JSON
// bodies, which hands out /opt/astra/v2 paths, dependency filenames and line
// numbers on every malformed request. Strip the field on the way out without
// touching the library. Buffers that do not contain the literal "stack" key
// pass through untouched, so proxied binary traffic is unaffected.
function scrubBareErrorBody(res) {
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let stripped = false;
  const clean = (chunk) => {
    if (stripped || chunk == null) return chunk;
    const isBuf = Buffer.isBuffer(chunk);
    const text = isBuf ? chunk.toString('utf8') : (typeof chunk === 'string' ? chunk : null);
    if (text == null || !text.includes('"stack"')) return chunk;
    try {
      const obj = JSON.parse(text);
      if (!obj || typeof obj !== 'object' || !('stack' in obj)) return chunk;
      delete obj.stack;
      stripped = true;
      return Buffer.from(JSON.stringify(obj), 'utf8');
    } catch {
      return chunk;
    }
  };
  res.write = (chunk, ...rest) => origWrite(clean(chunk), ...rest);
  res.end = (chunk, ...rest) => {
    const out = clean(chunk);
    if (Buffer.isBuffer(out) && res.getHeader && res.getHeader('content-length')) {
      try { res.setHeader('Content-Length', String(out.length)); } catch {}
    }
    return origEnd(out, ...rest);
  };
}

function getMergedAdHosts() {
  const extra = Array.isArray(serverConfig && serverConfig.extraBlockedHosts) ? serverConfig.extraBlockedHosts : [];
  if (!extra.length) return AD_HOSTS;
  return [...new Set([...AD_HOSTS, ...extra.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean)])];
}

const UBLOCK_CACHE_FILE = path.join(DATA_DIR, 'ublock-domains.txt');
const ASTRA_NEVER_BLOCK_HOSTS = new Set([
  'tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'tiktokv.com', 'tiktokcdn.com',
  'tiktokcdn-us.com', 'byteoversea.com', 'ttwstatic.com',
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'googlevideo.com', 'ytimg.com',
  'roblox.com', 'www.roblox.com', 'netflix.com', 'www.netflix.com',
  'crunchyroll.com', 'www.crunchyroll.com', 'discord.com', 'twitch.tv', 'www.twitch.tv',
  'reddit.com', 'www.reddit.com', 'instagram.com', 'www.instagram.com',
  'facebook.com', 'www.facebook.com', 'x.com', 'twitter.com', 'google.com', 'www.google.com',
  'github.com', 'spotify.com', 'open.spotify.com'
]);
const UBLOCK_FILTER_SOURCES = [
  'https://easylist.to/easylist/easylist.txt',
  'https://ublockorigin.github.io/uAssets/filters/filters.min.txt',
  'https://ublockorigin.github.io/uAssets/filters/badware.min.txt',
  'https://ublockorigin.github.io/uAssets/filters/annoyances-others.txt',
  'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=0&mimetype=plaintext'
];
let ublockDomainSet = new Set();
let ublockRulesTextCache = '';
let ublockRulesGzipCache = null;

function rebuildUblockTextCache() {
  const combined = new Set();
  for (const h of ublockDomainSet) {
    if (h && !ASTRA_NEVER_BLOCK_HOSTS.has(h)) combined.add(h);
  }
  for (const h of getMergedAdHosts()) {
    if (h && !ASTRA_NEVER_BLOCK_HOSTS.has(h)) combined.add(h);
  }
  ublockRulesTextCache = [...combined].join('\n');
  try {
    ublockRulesGzipCache = zlib.gzipSync(Buffer.from(ublockRulesTextCache, 'utf8'));
  } catch {
    ublockRulesGzipCache = null;
  }
}

let ublockCacheVersionOk = false;

function loadUblockCacheFromDisk() {
  try {
    if (!fs.existsSync(UBLOCK_CACHE_FILE)) return false;
    const raw = fs.readFileSync(UBLOCK_CACHE_FILE, 'utf8');
    ublockCacheVersionOk = raw.startsWith('# astra-ublock-v2');
    const lines = raw
      .split(/\r?\n/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s && !s.startsWith('#') && !ASTRA_NEVER_BLOCK_HOSTS.has(s));
    if (lines.length > 500) {
      ublockDomainSet = new Set(lines);
      rebuildUblockTextCache();
      return true;
    }
  } catch {}
  return false;
}

async function refreshUblockFilterLists() {
  const SAFE_TLDS = new Set(['com', 'net', 'org', 'io', 'co', 'tv', 'me', 'info', 'biz', 'xyz', 'top', 'fun', 'ru', 'de', 'uk', 'fr', 'jp', 'br', 'hn', 'be', 'to', 'cc']);
  const blocked = new Set(AD_HOSTS);
  const allowed = new Set(ASTRA_NEVER_BLOCK_HOSTS);
  for (const srcUrl of UBLOCK_FILTER_SOURCES) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 8000);
      const r = await fetch(srcUrl, { signal: ac.signal });
      clearTimeout(t);
      if (!r.ok) continue;
      const txt = await r.text();
      for (let line of txt.split(/\r?\n/)) {
        line = line.trim();
        if (!line || line.startsWith('!') || line.startsWith('#')) continue;
        const hm = line.match(/^127\.0\.0\.1\s+([a-z0-9.-]+\.[a-z]{2,})$/i);
        if (hm) {
          const dom = hm[1].toLowerCase();
          if (!allowed.has(dom)) blocked.add(dom);
          continue;
        }
        if (line.startsWith('@@||')) {
          const am = line.match(/^@@\|\|([a-z0-9.-]+\.[a-z]{2,})\^?$/i);
          if (am) allowed.add(am[1].toLowerCase());
          continue;
        }
        const m = line.match(/^\|\|([a-z0-9][a-z0-9.-]*\.[a-z]{2,})(?:\^)?(?:\$(.*))?$/i);
        if (!m) continue;
        const host = m[1].toLowerCase();
        if (SAFE_TLDS.has(host) || host.length < 4 || allowed.has(host)) continue;
        const opts = (m[2] || '').trim().toLowerCase();
        // Skip option-scoped rules ($third-party, $3p, $script, $popup, $domain=, $csp=, etc.) so primary sites aren't blanket-blocked
        if (opts) continue;
        blocked.add(host);
      }
    } catch {}
  }
  for (const a of allowed) blocked.delete(a);
  if (blocked.size > AD_HOSTS.length) {
    ublockDomainSet = blocked;
    rebuildUblockTextCache();
    try {
      const tmp = `${UBLOCK_CACHE_FILE}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, '# astra-ublock-v2\n' + [...blocked].join('\n'), 'utf8');
      fs.renameSync(tmp, UBLOCK_CACHE_FILE);
      ublockCacheVersionOk = true;
    } catch {}
    console.log(`[uBlock] Synced ${ublockDomainSet.size} EasyList/uBlock domains.`);
  }
}

(function initUblockListsOnBoot() {
  const hadDiskCache = loadUblockCacheFromDisk();
  let stale = true;
  try {
    if (hadDiskCache && ublockCacheVersionOk) {
      const st = fs.statSync(UBLOCK_CACHE_FILE);
      stale = (Date.now() - st.mtimeMs) > 12 * 3600 * 1000;
    }
  } catch {}
  if (!hadDiskCache) rebuildUblockTextCache();
  if (stale) setTimeout(() => { refreshUblockFilterLists().catch(() => {}); }, 250);
  setInterval(() => { refreshUblockFilterLists().catch(() => {}); }, 12 * 3600 * 1000).unref();
})();

function isHostInDomainSet(host, domainSet) {
  if (!host || !domainSet || !domainSet.size) return false;
  const parts = host.split('.');
  for (let i = 0; i <= parts.length - 2; i++) {
    if (domainSet.has(parts.slice(i).join('.'))) return true;
  }
  return domainSet.has(host);
}

function isBlockedAdHost(targetUrl) {
  try {
    const u = new URL(targetUrl);
    const host = u.hostname.toLowerCase();
    const list = getMergedAdHosts();
    if (list.some((d) => host === d || host.endsWith('.' + d))) return true;
    if (isHostInDomainSet(host, ublockDomainSet)) return true;
    if ((host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')) &&
        /(?:^\/pagead\/|^\/ptracking|^\/api\/stats\/(?:ads|atr)|^\/youtubei\/v1\/player\/ad_break|^\/get_midroll_info)/i.test(u.pathname)) {
      return true;
    }
    if (/(?:\/pop(?:\.min)?\.js$|\/gpt\/pubads_impl|\/pagead\/js\/adsbygoogle|\/pagead\/show_ads|\/prebid(?:[.-][^/]*)?\.js|\/popunder(?:[.-][^/]*)?\.js|\/vast(?:\d)?\.xml|\/vmap(?:\.xml)?|\/ima3(?:\.js)?|\/vpaid|\/preroll|\/ad[-_]?tag|\/adserver\/|\/onclick\.js)/i.test(u.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function encodeXor(str) {
  if (!str) return '';
  let out = '';
  for (let i = 0; i < str.length; i++) {
    out += i % 2 ? String.fromCharCode(str.charCodeAt(i) ^ 2) : str[i];
  }
  return encodeURIComponent(out);
}

function decodeXor(str) {
  if (!str) return '';
  const decoded = decodeURIComponent(str);
  let out = '';
  for (let i = 0; i < decoded.length; i++) {
    out += i % 2 ? String.fromCharCode(decoded.charCodeAt(i) ^ 2) : decoded[i];
  }
  return out;
}

function normalizeEngine(engine) {
  const e = String(engine || 'scramjet').toLowerCase();
  if (e === 'ultraviolet' || e === 'uv') return 'ultraviolet';
  return 'scramjet';
}

function makeProxyUrl(absUrl, adblock = true, engine = 'scramjet') {
  const eng = normalizeEngine(engine);
  if (eng === 'ultraviolet') {
    return `/uv/service/${encodeXor(absUrl)}`;
  }
  return `/scramjet/${encodeXor(absUrl)}`;
}

function resolveMaybeUrl(raw, baseUrl) {
  if (!raw) return null;
  const trimmed = raw
    .replace(/&amp;/gi, '&')
    .replace(/&#x26;/gi, '&')
    .replace(/&#38;/gi, '&')
    .trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('javascript:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('/proxy?') ||
    trimmed.startsWith('/scramjet/') ||
    trimmed.startsWith('/uv/service/')
  ) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

const resolvedBaseMap = new Map();
function recordResolvedBase(pageUrl, effectiveBase) {
  if (!pageUrl || !effectiveBase || pageUrl === effectiveBase) return;
  if (resolvedBaseMap.size > 500) {
    const firstKey = resolvedBaseMap.keys().next().value;
    if (firstKey) resolvedBaseMap.delete(firstKey);
  }
  resolvedBaseMap.set(pageUrl, effectiveBase);
}

function buildInjectedShim(baseUrl, adblock, engine = 'scramjet', pageUrl = baseUrl) {
  const eng = normalizeEngine(engine);
  const safeBase = JSON.stringify(baseUrl);
  const safePageUrl = JSON.stringify(pageUrl || baseUrl);
  const hasCustomBase = pageUrl && pageUrl !== baseUrl ? 'true' : 'false';
  const adFlag = adblock ? 'true' : 'false';
  const adList = JSON.stringify(getMergedAdHosts());
  return `<script data-astra-proxy="1" data-astra-engine="${eng}">
(function() {
  var BASE = ${safeBase};
  var PAGE_URL = ${safePageUrl};
  var HAS_CUSTOM_BASE = ${hasCustomBase};
  var ADBLOCK = ${adFlag};
  var ENGINE = ${JSON.stringify(eng)};
  var AD_HOSTS = ${adList};
  var __astraRealLoc = window.location;
  var __astraRealParent = null;
  try { __astraRealParent = window.parent; } catch (e) {}
  if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.register === 'function') {
    try {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function() {});
    } catch (e) {}
  }
  function xorEncode(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      out += (i % 2) ? String.fromCharCode(str.charCodeAt(i) ^ 2) : str[i];
    }
    return encodeURIComponent(out);
  }
  function xorDecode(str) {
    if (!str) return '';
    try {
      var decoded = decodeURIComponent(str);
      var out = '';
      for (var i = 0; i < decoded.length; i++) {
        out += (i % 2) ? String.fromCharCode(decoded.charCodeAt(i) ^ 2) : decoded[i];
      }
      return out;
    } catch (e) { return ''; }
  }
  function decodeProxyUrl(u) {
    if (!u || typeof u !== 'string') return u;
    try {
      var parsed = new URL(u, __astraRealLoc.origin);
      var p = parsed.pathname || '';
      if (p.indexOf('/scramjet/') === 0) {
        var dec = xorDecode(p.slice('/scramjet/'.length));
        if (dec && (dec.indexOf('http://') === 0 || dec.indexOf('https://') === 0)) return dec + (parsed.hash || '');
      }
      if (p.indexOf('/uv/service/') === 0) {
        var decUv = xorDecode(p.slice('/uv/service/'.length));
        if (decUv && (decUv.indexOf('http://') === 0 || decUv.indexOf('https://') === 0)) return decUv + (parsed.hash || '');
      }
      if (p === '/proxy' && parsed.searchParams.get('url')) {
        return parsed.searchParams.get('url') + (parsed.hash || '');
      }
    } catch (e) {}
    return u;
  }
  function getCurrentTargetUrl() {
    var dec = decodeProxyUrl(__astraRealLoc.href);
    if (dec && dec !== __astraRealLoc.href && (dec.indexOf('http://') === 0 || dec.indexOf('https://') === 0)) return dec;
    return PAGE_URL || BASE;
  }
  function getResolveBaseUrl() {
    if (HAS_CUSTOM_BASE && BASE) return BASE;
    return getCurrentTargetUrl();
  }
  function getCurrentUrlObj() {
    try { return new URL(getCurrentTargetUrl()); }
    catch (e) { return new URL(BASE); }
  }
  function postAstraNav(u) {
    try {
      if (__astraRealParent && __astraRealParent !== window) {
        var clean = decodeProxyUrl(u);
        __astraRealParent.postMessage({ type: 'astra-nav', url: clean, engine: ENGINE }, '*');
      }
    } catch (e) {}
  }
  function isAd(u) {
    if (!ADBLOCK) return false;
    try {
      var parsed = new URL(decodeProxyUrl(u), getCurrentTargetUrl());
      var h = parsed.hostname.toLowerCase();
      if (AD_HOSTS.some(function(d) { return h === d || h.endsWith('.' + d); })) return true;
      var p = parsed.pathname || '';
      if (/(?:\/pop(?:\.min)?\.js$|\/gpt\/pubads_impl|\/pagead\/js\/adsbygoogle|\/pagead\/show_ads|\/prebid(?:[.-][^/]*)?\.js|\/popunder(?:[.-][^/]*)?\.js|\/vast(?:\d)?\.xml|\/vmap(?:\.xml)?|\/ima3(?:\.js)?|\/vpaid|\/preroll|\/ad[-_]?tag|\/adserver\/|\/onclick\.js)/i.test(p)) return true;
      if ((h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtube-nocookie.com' || h.endsWith('.youtube-nocookie.com')) &&
          /(?:^\/pagead\/|^\/ptracking|^\/api\/stats\/(?:ads|atr)|^\/youtubei\/v1\/player\/ad_break|^\/get_midroll_info)/i.test(p)) {
        return true;
      }
      return false;
    } catch (e) { return false; }
  }
  function toProxy(u) {
    if (!u || typeof u !== 'string') return u;
    if (
      u.startsWith('/proxy?') ||
      u.startsWith('/scramjet/') ||
      u.startsWith('/uv/service/') ||
      u.startsWith('/astra-sw.js') ||
      u.startsWith('data:') ||
      u.startsWith('blob:') ||
      u.startsWith('javascript:') ||
      u.startsWith('mailto:') ||
      u.startsWith('tel:') ||
      u.startsWith('#')
    ) return u;
    try {
      var sameOriginParsed = new URL(u, __astraRealLoc.origin);
      if (sameOriginParsed.origin === __astraRealLoc.origin) {
        var spn = sameOriginParsed.pathname || '';
        if (spn.indexOf('/scramjet/') === 0 || spn.indexOf('/uv/service/') === 0 || spn === '/proxy') {
          return spn + (sameOriginParsed.search || '') + (sameOriginParsed.hash || '');
        }
      }
      var unwrapped = decodeProxyUrl(u);
      var abs = new URL(unwrapped, getResolveBaseUrl()).toString();
      if (!abs.startsWith('http://') && !abs.startsWith('https://')) return u;
      if (ENGINE === 'ultraviolet') return '/uv/service/' + xorEncode(abs);
      return '/scramjet/' + xorEncode(abs);
    } catch (e) { return u; }
  }
  function navigateVirtual(u, replaceMode) {
    try {
      var unwrapped = decodeProxyUrl(String(u));
      if (unwrapped.startsWith('#')) {
        __astraRealLoc.hash = unwrapped;
        return;
      }
      var abs = new URL(unwrapped, getCurrentTargetUrl()).toString();
      if (isAd(abs)) return;
      postAstraNav(abs);
      var proxied = toProxy(abs);
      if (replaceMode && __astraRealLoc.replace) __astraRealLoc.replace(proxied);
      else __astraRealLoc.href = proxied;
    } catch (e) {}
  }
  var astraLoc = {
    get href() { return getCurrentTargetUrl(); },
    set href(val) { navigateVirtual(val, false); },
    get protocol() { return getCurrentUrlObj().protocol; },
    set protocol(val) { try { var u = getCurrentUrlObj(); u.protocol = val; navigateVirtual(u.toString(), false); } catch (e) {} },
    get host() { return getCurrentUrlObj().host; },
    set host(val) { try { var u = getCurrentUrlObj(); u.host = val; navigateVirtual(u.toString(), false); } catch (e) {} },
    get hostname() { return getCurrentUrlObj().hostname; },
    set hostname(val) { try { var u = getCurrentUrlObj(); u.hostname = val; navigateVirtual(u.toString(), false); } catch (e) {} },
    get port() { return getCurrentUrlObj().port; },
    set port(val) { try { var u = getCurrentUrlObj(); u.port = val; navigateVirtual(u.toString(), false); } catch (e) {} },
    get origin() { return getCurrentUrlObj().origin; },
    get pathname() { return getCurrentUrlObj().pathname; },
    set pathname(val) { try { var u = getCurrentUrlObj(); u.pathname = val; navigateVirtual(u.toString(), false); } catch (e) {} },
    get search() { return getCurrentUrlObj().search; },
    set search(val) { try { var u = getCurrentUrlObj(); u.search = val; navigateVirtual(u.toString(), false); } catch (e) {} },
    get hash() { return __astraRealLoc.hash || getCurrentUrlObj().hash; },
    set hash(val) { __astraRealLoc.hash = val; },
    get ancestorOrigins() { return __astraRealLoc.ancestorOrigins; },
    assign: function(u) { navigateVirtual(u, false); },
    replace: function(u) { navigateVirtual(u, true); },
    reload: function() { __astraRealLoc.reload(); },
    toString: function() { return getCurrentTargetUrl(); },
    valueOf: function() { return getCurrentTargetUrl(); }
  };
  try { window.__astraLoc = astraLoc; } catch (e) {}
  try { document.__astraLoc = astraLoc; } catch (e) {}
  postAstraNav(getCurrentTargetUrl());
  if (window.history) {
    ['pushState', 'replaceState'].forEach(function(fnName) {
      var orig = window.history[fnName];
      if (!orig) return;
      window.history[fnName] = function(state, title, url) {
        if (typeof url === 'string' && url.length > 0) {
          try {
            var unwrapped = decodeProxyUrl(url);
            var realUrl = new URL(unwrapped, getCurrentTargetUrl()).toString();
            postAstraNav(realUrl);
            url = toProxy(realUrl);
          } catch (err) {}
        }
        return orig.apply(this, [state, title, url]);
      };
    });
  }
  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function(input, init) {
      var url = typeof input === 'string' ? input : (input && input.url);
      if (url && isAd(url)) return Promise.resolve(new Response('', { status: 204 }));
      if (typeof input === 'string') {
        var nextInit = init;
        if (init && init.credentials === 'omit') {
          nextInit = Object.assign({}, init, { credentials: 'same-origin' });
        }
        return origFetch.call(this, toProxy(input), nextInit);
      }
      if (input && typeof Request !== 'undefined' && input instanceof Request) {
        try {
          var nextReqInit = init ? Object.assign({}, init) : {};
          if (nextReqInit.credentials === 'omit' || (!nextReqInit.credentials && input.credentials === 'omit')) {
            nextReqInit.credentials = 'same-origin';
          }
          var nextReq = new Request(toProxy(input.url), input);
          return origFetch.call(this, nextReq, nextReqInit);
        } catch (err) {}
      }
      return origFetch.call(this, input, init);
    };
  }
  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data) {
      if (isAd(url)) return true;
      return origBeacon(toProxy(url), data);
    };
  }
  if (window.XMLHttpRequest) {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === 'string') args[1] = isAd(url) ? 'about:blank' : toProxy(url);
      return origOpen.apply(this, args);
    };
  }
  if (window.Element && Element.prototype.setAttribute) {
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function(name, val) {
      var lower = String(name || '').toLowerCase();
      if ((lower === 'src' || lower === 'href' || lower === 'action' || lower === 'poster') && typeof val === 'string') {
        if (isAd(val)) val = 'about:blank';
        else val = toProxy(val);
      }
      return origSetAttr.call(this, name, val);
    };
  }
  [window.HTMLIFrameElement, window.HTMLScriptElement, window.HTMLImageElement, window.HTMLMediaElement, window.HTMLSourceElement].forEach(function(Ctor) {
    if (!Ctor || !Ctor.prototype) return;
    try {
      var desc = Object.getOwnPropertyDescriptor(Ctor.prototype, 'src');
      if (desc && desc.set && desc.configurable) {
        var isScriptCtor = Ctor === window.HTMLScriptElement;
        Object.defineProperty(Ctor.prototype, 'src', {
          configurable: true,
          enumerable: desc.enumerable,
          get: function() {
            var raw = desc.get.call(this);
            return isScriptCtor ? (decodeProxyUrl(raw) || raw) : raw;
          },
          set: function(val) {
            if (typeof val === 'string') {
              val = isAd(val) ? 'about:blank' : toProxy(val);
            }
            return desc.set.call(this, val);
          }
        });
      }
    } catch (e) {}
  });
  [window.HTMLAnchorElement, window.HTMLLinkElement].forEach(function(Ctor) {
    if (!Ctor || !Ctor.prototype) return;
    try {
      var desc = Object.getOwnPropertyDescriptor(Ctor.prototype, 'href');
      if (desc && desc.set && desc.configurable) {
        Object.defineProperty(Ctor.prototype, 'href', {
          configurable: true,
          enumerable: desc.enumerable,
          get: function() { return desc.get.call(this); },
          set: function(val) {
            if (typeof val === 'string') {
              val = isAd(val) ? 'about:blank' : toProxy(val);
            }
            return desc.set.call(this, val);
          }
        });
      }
    } catch (e) {}
  });
  var origWindowOpen = window.open;
  window.open = function(u) {
    if (ADBLOCK) return null;
    if (u) {
      navigateVirtual(u, false);
      return null;
    }
    return origWindowOpen ? origWindowOpen.apply(this, arguments) : null;
  };
  document.addEventListener('click', function(e) {
    if (e.defaultPrevented) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var raw = a.getAttribute('href');
    if (!raw || raw.startsWith('#') || raw.startsWith('javascript:')) return;
    e.preventDefault();
    if (isAd(raw)) return;
    var unwrapped = decodeProxyUrl(raw);
    try {
      postAstraNav(new URL(unwrapped, getCurrentTargetUrl()).toString());
    } catch (err) {}
    __astraRealLoc.href = toProxy(unwrapped);
  }, false);
  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    var rawAction = decodeProxyUrl(form.getAttribute('action') || getCurrentTargetUrl());
    var method = (form.getAttribute('method') || 'GET').toUpperCase();
    if (method === 'GET') {
      e.preventDefault();
      try {
        var u = new URL(rawAction, getCurrentTargetUrl());
        var fd = new FormData(form);
        fd.forEach(function(v, k) { u.searchParams.set(k, String(v)); });
        var realUrl = u.toString();
        postAstraNav(realUrl);
        __astraRealLoc.href = toProxy(realUrl);
      } catch (err) {}
    } else {
      form.action = toProxy(rawAction);
    }
  }, true);
  function isUnityCanvas(el) {
    if (!el || el.tagName !== 'CANVAS') return false;
    if (el.id === '#canvas') return true;
    var p = el.parentElement;
    return !!(p && /^(gameContainer|unityContainer|unity-container)$/i.test(p.id || ''));
  }
  function syncUnityCanvasSize(canvas) {
    if (!isUnityCanvas(canvas)) return;
    var cw = canvas.clientWidth || (canvas.parentElement ? canvas.parentElement.clientWidth : 0);
    var ch = canvas.clientHeight || (canvas.parentElement ? canvas.parentElement.clientHeight : 0);
    if (cw > 100 && ch > 100) {
      if (wDesc && wDesc.set && wDesc.get && wDesc.get.call(canvas) !== cw) wDesc.set.call(canvas, cw);
      if (hDesc && hDesc.set && hDesc.get && hDesc.get.call(canvas) !== ch) hDesc.set.call(canvas, ch);
    }
  }
  var wDesc = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
  var hDesc = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'height');
  if (wDesc && wDesc.configurable && wDesc.set && wDesc.get) {
    Object.defineProperty(HTMLCanvasElement.prototype, 'width', {
      configurable: true, enumerable: true,
      get: function() { return wDesc.get.call(this); },
      set: function(v) {
        if (isUnityCanvas(this)) {
          var cw = this.clientWidth || (this.parentElement ? this.parentElement.clientWidth : 0);
          if (cw > 100) {
            if (wDesc.get.call(this) !== cw) wDesc.set.call(this, cw);
            return;
          }
        }
        wDesc.set.call(this, v);
      }
    });
  }
  if (hDesc && hDesc.configurable && hDesc.set && hDesc.get) {
    Object.defineProperty(HTMLCanvasElement.prototype, 'height', {
      configurable: true, enumerable: true,
      get: function() { return hDesc.get.call(this); },
      set: function(v) {
        if (isUnityCanvas(this)) {
          var ch = this.clientHeight || (this.parentElement ? this.parentElement.clientHeight : 0);
          if (ch > 100) {
            if (hDesc.get.call(this) !== ch) hDesc.set.call(this, ch);
            return;
          }
        }
        hDesc.set.call(this, v);
      }
    });
  }
  if (window.HTMLCanvasElement && HTMLCanvasElement.prototype.getContext) {
    var origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function() {
      syncUnityCanvasSize(this);
      return origGetContext.apply(this, arguments);
    };
  }
  if (method === 'GET' || method === 'HEAD') {
    document.addEventListener('click', function(e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (/^(?:roblox-player|roblox-client|roblox):/i.test(href) || /roblox\.com\/games\/start/i.test(href)) {
        try {
          var pm = href.match(/placeId(?:%3D|=|:)(\d+)/i);
          var gm = href.match(/(?:gameInstanceId|gameId|jobId)(?:%3D|=|:)([A-Za-z0-9-]+)/i);
          if (pm && __astraRealParent && __astraRealParent !== window) {
            e.preventDefault();
            e.stopPropagation();
            __astraRealParent.postMessage({ type: 'astra-roblox-launch', placeId: pm[1], serverId: gm ? gm[1] : '' }, '*');
            return;
          }
        } catch (err) {}
      }
    }, true);
  }
  window.addEventListener('resize', function() {
    var c = document.querySelector('#gameContainer > canvas, #unityContainer > canvas, #unity-container > canvas');
    if (c) syncUnityCanvasSize(c);
  });
})();
</script><style id="astraUnityCanvasFix">#gameContainer>canvas,#unityContainer>canvas,#unity-container>canvas,canvas[id="#canvas"]{width:100%!important;height:100%!important;display:block!important;}</style>`;
}

function buildProxyServiceWorkerScript() {
  return `/* Astra Built-in Scramjet & Ultraviolet Proxy Service Worker */
function xorDecode(str) {
  if (!str) return '';
  var decoded = decodeURIComponent(str);
  var out = '';
  for (var i = 0; i < decoded.length; i++) {
    out += (i % 2) ? String.fromCharCode(decoded.charCodeAt(i) ^ 2) : decoded[i];
  }
  return out;
}
function xorEncode(str) {
  if (!str) return '';
  var out = '';
  for (var i = 0; i < str.length; i++) {
    out += (i % 2) ? String.fromCharCode(str.charCodeAt(i) ^ 2) : str[i];
  }
  return encodeURIComponent(out);
}
function extractProxyContext(urlStr) {
  if (!urlStr) return null;
  try {
    var u = new URL(urlStr);
    if (u.pathname.startsWith('/scramjet/')) {
      return { engine: 'scramjet', base: xorDecode(u.pathname.slice('/scramjet/'.length)), adb: u.searchParams.get('adblock') !== '0' };
    }
    if (u.pathname.startsWith('/uv/service/')) {
      return { engine: 'ultraviolet', base: xorDecode(u.pathname.slice('/uv/service/'.length)), adb: u.searchParams.get('adblock') !== '0' };
    }
  } catch (e) {}
  return null;
}
self.addEventListener('install', function() { self.skipWaiting(); });
self.addEventListener('activate', function(event) { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function(event) {
  var reqUrl = new URL(event.request.url);
  var reqPath = reqUrl.pathname;
  if (reqUrl.origin === self.location.origin) {
    if (
      reqPath === '/astra-sw.js' ||
      reqPath.startsWith('/scramjet/') ||
      reqPath.startsWith('/uv/service/') ||
      reqPath.startsWith('/proxy')
    ) {
      return;
    }
  }
  event.respondWith((async function() {
    var ctx = extractProxyContext(event.request.referrer);
    if (!ctx && event.clientId) {
      try {
        var client = await self.clients.get(event.clientId);
        if (client) ctx = extractProxyContext(client.url);
      } catch (e) {}
    }
    if (!ctx || !ctx.base) return fetch(event.request);
    if (
      reqUrl.origin === self.location.origin &&
      (reqPath === '/' || reqPath === '/index.html' || /^\/v2[a-z0-9]*$/i.test(reqPath) || reqPath.startsWith('/clever-cloak/') || reqPath.startsWith('/api/auth/') || reqPath === '/api/games' || reqPath === '/api/config' || reqPath.startsWith('/api/admin/') || reqPath.startsWith('/api/ai/'))
    ) {
      return fetch(event.request);
    }
    try {
      var targetAbs = (reqUrl.origin === self.location.origin)
        ? new URL(reqUrl.pathname + reqUrl.search, ctx.base).toString()
        : event.request.url;
      if (!targetAbs.startsWith('http://') && !targetAbs.startsWith('https://')) {
        return fetch(event.request);
      }
      var prefix = ctx.engine === 'ultraviolet' ? '/uv/service/' : '/scramjet/';
      var rewritten = self.location.origin + prefix + xorEncode(targetAbs) + '?adblock=' + (ctx.adb ? '1' : '0');
      return fetch(new Request(rewritten, event.request));
    } catch (err) {
      return fetch(event.request);
    }
  })());
});
`;
}

const KNOWN_LOC_PROPS = new Set([
  'href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname',
  'search', 'hash', 'assign', 'replace', 'reload', 'toString', 'valueOf', 'ancestorOrigins'
]);

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'in', 'instanceof',
  'new', 'of', 'await', 'yield', 'else', 'do', 'export', 'default'
]);

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}
function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function skipWs(code, idx) {
  while (idx < code.length) {
    const ch = code[idx];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { idx++; continue; }
    if (ch === '/' && code[idx + 1] === '/') {
      idx += 2;
      while (idx < code.length && code[idx] !== '\n') idx++;
      continue;
    }
    if (ch === '/' && code[idx + 1] === '*') {
      const end = code.indexOf('*/', idx + 2);
      idx = end === -1 ? code.length : end + 2;
      continue;
    }
    break;
  }
  return idx;
}

function rewriteJs(code) {
  if (!code || typeof code !== 'string' || !code.includes('location')) return code;
  const n = code.length;
  let i = 0;
  let lastCopy = 0;
  const chunks = [];
  let canRegex = true;
  const stack = [{ type: 'code', braces: 0 }];

  const scanString = (quote) => {
    i++;
    while (i < n) {
      const c = code[i];
      if (c === '\\') { i += 2; continue; }
      if (c === quote) { i++; break; }
      i++;
    }
    canRegex = false;
  };

  const scanRegex = () => {
    const start = i;
    i++;
    let inClass = false;
    let valid = false;
    while (i < n) {
      const c = code[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '\n' || c === '\r') break;
      if (inClass) {
        if (c === ']') inClass = false;
        i++;
        continue;
      }
      if (c === '[') { inClass = true; i++; continue; }
      if (c === '/') {
        i++;
        while (i < n && /[a-zA-Z]/.test(code[i])) i++;
        valid = true;
        break;
      }
      i++;
    }
    if (!valid) {
      i = start + 1;
      canRegex = true;
    } else {
      canRegex = false;
    }
  };

  const scanTemplateText = () => {
    while (i < n) {
      const c = code[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') {
        i++;
        stack.pop();
        canRegex = false;
        return;
      }
      if (c === '$' && code[i + 1] === '{') {
        i += 2;
        stack.push({ type: 'template_expr', braces: 1 });
        canRegex = true;
        return;
      }
      i++;
    }
  };

  let prevSigChar = '';
  let prevIdent = '';

  while (i < n) {
    const topFrame = stack[stack.length - 1];
    if (topFrame.type === 'template_text') {
      scanTemplateText();
      continue;
    }

    const ch = code[i];

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '/') {
      i += 2;
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      scanString(ch);
      prevSigChar = ch;
      prevIdent = '';
      continue;
    }
    if (ch === '`') {
      i++;
      stack.push({ type: 'template_text', braces: 0 });
      scanTemplateText();
      prevSigChar = '`';
      prevIdent = '';
      continue;
    }
    if (ch === '/') {
      if (canRegex) {
        scanRegex();
        prevSigChar = '/';
        prevIdent = '';
      } else {
        i += code[i + 1] === '=' ? 2 : 1;
        canRegex = true;
        prevSigChar = '/';
        prevIdent = '';
      }
      continue;
    }

    if (ch === '{') {
      topFrame.braces++;
      i++;
      canRegex = true;
      prevSigChar = '{';
      prevIdent = '';
      continue;
    }
    if (ch === '}') {
      if (topFrame.type === 'template_expr' && topFrame.braces === 1) {
        i++;
        stack.pop();
        scanTemplateText();
        prevSigChar = '`';
        prevIdent = '';
        continue;
      }
      if (topFrame.braces > 0) topFrame.braces--;
      i++;
      canRegex = true;
      prevSigChar = '}';
      prevIdent = '';
      continue;
    }

    if (isIdentStart(ch)) {
      const startIdx = i;
      i++;
      while (i < n && isIdentPart(code[i])) i++;
      const ident = code.slice(startIdx, i);

      const isLocHost = ident === 'window' || ident === 'document' || ident === 'self' || ident === 'globalThis' || ident === 'top' || ident === 'parent';
      if (isLocHost && prevSigChar !== '.' && !['function', 'class', 'var', 'let', 'const'].includes(prevIdent)) {
        let p = skipWs(code, i);
        let replacedEnd = -1;
        if (code[p] === '.') {
          let p2 = skipWs(code, p + 1);
          if (isIdentStart(code[p2])) {
            let e2 = p2 + 1;
            while (e2 < n && isIdentPart(code[e2])) e2++;
            const prop2 = code.slice(p2, e2);
            if (prop2 === 'location') {
              replacedEnd = e2;
            } else if ((ident === 'window' || ident === 'self' || ident === 'globalThis') && (prop2 === 'top' || prop2 === 'parent' || prop2 === 'self' || prop2 === 'window' || prop2 === 'document')) {
              const p3 = skipWs(code, e2);
              if (code[p3] === '.') {
                const p4 = skipWs(code, p3 + 1);
                if (isIdentStart(code[p4])) {
                  let e4 = p4 + 1;
                  while (e4 < n && isIdentPart(code[e4])) e4++;
                  if (code.slice(p4, e4) === 'location') {
                    replacedEnd = e4;
                  }
                }
              }
            }
          }
        }
        if (replacedEnd !== -1) {
          const afterLoc = skipWs(code, replacedEnd);
          const isDirectAssign = code[afterLoc] === '=' && code[afterLoc + 1] !== '=' && code[afterLoc + 1] !== '>';
          chunks.push(code.slice(lastCopy, startIdx));
          chunks.push(isDirectAssign ? 'window.__astraLoc.href' : 'window.__astraLoc');
          lastCopy = replacedEnd;
          i = replacedEnd;
          prevSigChar = 'x';
          prevIdent = '__astraLoc';
          canRegex = false;
          continue;
        }
      }

      if (ident === 'location' && prevSigChar !== '.' && !['function', 'class', 'var', 'let', 'const'].includes(prevIdent)) {
        const afterLoc = skipWs(code, i);
        if (code[afterLoc] === '.') {
          const propStart = skipWs(code, afterLoc + 1);
          if (isIdentStart(code[propStart])) {
            let propEnd = propStart + 1;
            while (propEnd < n && isIdentPart(code[propEnd])) propEnd++;
            const propName = code.slice(propStart, propEnd);
            if (KNOWN_LOC_PROPS.has(propName)) {
              chunks.push(code.slice(lastCopy, startIdx));
              chunks.push('window.__astraLoc');
              lastCopy = i;
              prevSigChar = 'x';
              prevIdent = '__astraLoc';
              canRegex = false;
              continue;
            }
          }
        } else if (
          code[afterLoc] === '=' &&
          code[afterLoc + 1] !== '=' &&
          code[afterLoc + 1] !== '>' &&
          (prevSigChar === '' || prevSigChar === ';' || prevSigChar === '{' || prevSigChar === '}' || prevSigChar === ')')
        ) {
          chunks.push(code.slice(lastCopy, startIdx));
          chunks.push('window.__astraLoc.href');
          lastCopy = i;
          prevSigChar = 'x';
          prevIdent = '__astraLoc';
          canRegex = false;
          continue;
        }
      }

      canRegex = REGEX_PREV_KEYWORDS.has(ident);
      prevSigChar = 'x';
      prevIdent = ident;
      continue;
    }

    if (ch >= '0' && ch <= '9') {
      while (i < n && /[0-9a-fA-FxXoObBn._eE]/.test(code[i])) i++;
      canRegex = false;
      prevSigChar = '0';
      prevIdent = '';
      continue;
    }

    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      i += 2;
      canRegex = false;
      prevSigChar = ch;
      prevIdent = '';
      continue;
    }
    i++;
    prevSigChar = ch;
    prevIdent = '';
    canRegex = !(ch === ')' || ch === ']');
  }

  if (lastCopy === 0) return code;
  chunks.push(code.slice(lastCopy));
  return chunks.join('');
}

function rewriteHtmlAttributesAndStyles(fragment, effectiveBase, adblock, eng) {
  let out = fragment
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*(?:Content-Security-Policy|X-Frame-Options)\s*["']?[^>]*>/gi, '')
    .replace(/<base[^>]*>/gi, '')
    .replace(/(<meta[^>]+http-equiv\s*=\s*["']?\s*refresh\s*["']?[^>]*content\s*=\s*["'][^"']*url\s*=\s*)([^"'\s>]+)([^"']*["'][^>]*>)/gi, (m, pre, u, post) => {
      const abs = resolveMaybeUrl(u, effectiveBase);
      return abs ? `${pre}${makeProxyUrl(abs, adblock, eng)}${post}` : m;
    })
    .replace(/\s(?:integrity|nonce)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  out = out.replace(/(\b(?:src|href|action|poster)\s*=\s*)(["'])([^"']*)\2/gi, (match, prefix, quote, val) => {
    const abs = resolveMaybeUrl(val, effectiveBase);
    if (!abs) return match;
    if (adblock && isBlockedAdHost(abs)) {
      return `${prefix}${quote}about:blank${quote}`;
    }
    return `${prefix}${quote}${makeProxyUrl(abs, adblock, eng)}${quote}`;
  });

  out = out.replace(/(\bsrcset\s*=\s*)(["'])([^"']+)\2/gi, (match, prefix, quote, val) => {
    const rewritten = val
      .split(',')
      .map((entry) => {
        const parts = entry.trim().split(/\s+/);
        if (!parts[0]) return entry;
        const abs = resolveMaybeUrl(parts[0], effectiveBase);
        if (!abs) return entry;
        if (adblock && isBlockedAdHost(abs)) return `about:blank ${parts.slice(1).join(' ')}`.trim();
        parts[0] = makeProxyUrl(abs, adblock, eng);
        return parts.join(' ');
      })
      .join(', ');
    return `${prefix}${quote}${rewritten}${quote}`;
  });

  out = out.replace(/(\bstyle\s*=\s*)(["'])([\s\S]*?)\2/gi, (match, prefix, quote, val) => {
    return `${prefix}${quote}${rewriteCss(val, effectiveBase, adblock, eng)}${quote}`;
  });

  return out;
}

// AniList id -> [TMDB id, season]. VidLink is the one embed that actually plays
// through the proxy, and it only speaks TMDB, so anime needs this mapping.
// Built once from Fribb's community list (~40k rows, 8.5k with a TMDB id) and
// cached next to the other data files; a cold build costs one 5.9 MB download.
let animeTmdbIndex = null;
function loadAnimeTmdbIndex() {
  if (animeTmdbIndex) return Promise.resolve(animeTmdbIndex);
  const cacheFile = path.join(DATA_DIR, 'anime-tmdb.json');
  return new Promise((resolve) => {
    fs.readFile(cacheFile, 'utf8', (err, raw) => {
      if (!err && raw) {
        try {
          animeTmdbIndex = JSON.parse(raw);
          return resolve(animeTmdbIndex);
        } catch {}
      }
      fetch('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json', {
        signal: AbortSignal.timeout(60000)
      })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('http ' + r.status))))
        .then((list) => {
          const idx = {};
          for (const e of Array.isArray(list) ? list : []) {
            const tv = e && e.themoviedb_id && e.themoviedb_id.tv;
            if (!tv || !e.anilist_id) continue;
            idx[e.anilist_id] = [tv, (e.season && e.season.tmdb) || 1];
          }
          animeTmdbIndex = idx;
          fs.writeFile(cacheFile, JSON.stringify(idx), () => {});
          resolve(idx);
        })
        .catch(() => {
          // An empty index is not an error: the remaining providers still load,
          // and the next request retries the build.
          resolve({});
        });
    });
  });
}

function rewriteHtml(html, baseUrl, adblock, engine = 'scramjet') {
  const eng = normalizeEngine(engine);
  let effectiveBase = baseUrl;
  const baseMatch = html.match(/<base[^>]+href\s*=\s*["']([^"']+)["'][^>]*>/i);
  if (baseMatch && baseMatch[1]) {
    try {
      effectiveBase = new URL(baseMatch[1], baseUrl).toString();
    } catch {}
  }

  const blockRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
  let lastIndex = 0;
  const parts = [];
  let m;
  while ((m = blockRegex.exec(html)) !== null) {
    if (m.index > lastIndex) {
      parts.push(rewriteHtmlAttributesAndStyles(html.slice(lastIndex, m.index), effectiveBase, adblock, eng));
    }
    if (m[0].toLowerCase().startsWith('<script')) {
      const attrs = m[1] || '';
      const body = m[2] || '';
      // Video embeds ship an anti-tamper that blanks the page —
      // location.replace('about:blank') — the moment it believes devtools are
      // open. A proxied frame always looks like that, so vidsrc.sh and its
      // cousins render as an empty black box. Dropping the loader is enough:
      // their call site is guarded with `if (!window.DisableDevtool) return;`.
      if (/disable-devtool/i.test(attrs) || /\bDisableDevtool\s*\(|\bondevtoolopen\b/.test(body)) {
        parts.push('');
        lastIndex = blockRegex.lastIndex;
        continue;
      }
      const cleanedAttrs = attrs
        .replace(/\s(?:integrity|nonce)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(\bsrc\s*=\s*)(["'])([^"']*)\2/gi, (match, prefix, quote, val) => {
          const abs = resolveMaybeUrl(val, effectiveBase);
          if (!abs) return match;
          if (adblock && isBlockedAdHost(abs)) return `${prefix}${quote}about:blank${quote}`;
          return `${prefix}${quote}${makeProxyUrl(abs, adblock, eng)}${quote}`;
        });
      const typeMatch = cleanedAttrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
      const scriptType = typeMatch ? typeMatch[1].toLowerCase() : '';
      const isJsBody =
        !scriptType ||
        scriptType.includes('javascript') ||
        scriptType.includes('ecmascript') ||
        scriptType === 'module';
      const nextBody = isJsBody && body ? rewriteJs(body) : body;
      parts.push(`<script${cleanedAttrs}>${nextBody}</script>`);
    } else {
      const attrs = m[3] || '';
      const cssBody = m[4] || '';
      parts.push(`<style${attrs}>${rewriteCss(cssBody, effectiveBase, adblock, eng)}</style>`);
    }
    lastIndex = blockRegex.lastIndex;
  }
  if (lastIndex < html.length) {
    parts.push(rewriteHtmlAttributesAndStyles(html.slice(lastIndex), effectiveBase, adblock, eng));
  }

  recordResolvedBase(baseUrl, effectiveBase);
  let out = parts.join('');
  const shim = buildInjectedShim(effectiveBase, adblock, eng, baseUrl);
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (hdr) => `${hdr}\n${shim}`);
  } else {
    out = `${shim}\n${out}`;
  }
  return out;
}

function rewriteCss(css, baseUrl, adblock, engine = 'scramjet') {
  const eng = normalizeEngine(engine);
  return css
    .replace(/@import\s+(['"])([^'"]+)\1/gi, (match, quote, val) => {
      const abs = resolveMaybeUrl(val, baseUrl);
      if (!abs) return match;
      return `@import ${quote}${makeProxyUrl(abs, adblock, eng)}${quote}`;
    })
    .replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi, (match, quote, val) => {
      const abs = resolveMaybeUrl(val, baseUrl);
      if (!abs) return match;
      return `url(${quote}${makeProxyUrl(abs, adblock, eng)}${quote})`;
    });
}

function decompressBuffer(buf, encoding) {
  return new Promise((resolve) => {
    if (!encoding) return resolve(buf);
    const enc = encoding.toLowerCase();
    if (enc.includes('gzip')) {
      zlib.gunzip(buf, (err, res) => resolve(err ? buf : res));
    } else if (enc.includes('br')) {
      zlib.brotliDecompress(buf, (err, res) => resolve(err ? buf : res));
    } else if (enc.includes('deflate')) {
      zlib.inflate(buf, (err, res) => resolve(err ? buf : res));
    } else {
      resolve(buf);
    }
  });
}

const USER_COOKIES_FILE = process.env.ASTRA_VAULT_FILE
  ? path.resolve(process.env.ASTRA_VAULT_FILE)
  : (process.env.ASTRA_DATA_DIR
      ? path.join(DATA_DIR, 'user-cookies.json')
      : path.join(ROOT_DIR, 'user-cookies.json'));

// ---- login vault ----
// Saved logins live in one AES-256-GCM vault file. The key never sits next to
// the vault: it comes from the ASTRA_VAULT_KEY setting or a key file created
// one folder above the server, outside every repo and data dir. A stolen copy
// of the vault alone reads as random bytes, so a breach can't leak logins.
// If no key can be made, logins stay in memory and nothing is written to disk.
let vaultKeyCache = null;
function vaultKey() {
  if (vaultKeyCache) return vaultKeyCache;
  const envKey = process.env.ASTRA_VAULT_KEY;
  if (envKey && envKey.trim()) {
    vaultKeyCache = crypto.createHash('sha256').update(envKey.trim(), 'utf8').digest();
    return vaultKeyCache;
  }
  const keyPath = path.join(ROOT_DIR, '..', 'astra-vault.key');
  try {
    const raw = fs.readFileSync(keyPath, 'utf8').trim();
    if (raw.length >= 64) {
      vaultKeyCache = Buffer.from(raw.slice(0, 64), 'hex');
      if (vaultKeyCache.length === 32) return vaultKeyCache;
      vaultKeyCache = null;
    }
  } catch {}
  try {
    const fresh = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, fresh, 'utf8');
    vaultKeyCache = Buffer.from(fresh, 'hex');
  } catch {
    return null;
  }
  return vaultKeyCache;
}

function encryptVaultString(plain) {
  const key = vaultKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return JSON.stringify({
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    data: enc.toString('hex')
  });
}

function decryptVaultString(wrapped) {
  const key = vaultKey();
  if (!key) throw new Error('no vault key');
  const j = JSON.parse(wrapped);
  if (!j || j.alg !== 'aes-256-gcm' || !j.iv || !j.tag || !j.data) throw new Error('bad vault envelope');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(j.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(j.tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(j.data, 'hex')), decipher.final()]).toString('utf8');
}

function writeUserCookiesFile() {
  const enc = encryptVaultString(JSON.stringify(userCookieJars));
  if (!enc) {
    console.warn('[astra] vault key unavailable - logins kept in memory only');
    return;
  }
  try { fs.writeFileSync(USER_COOKIES_FILE, enc, 'utf8'); } catch {}
}

let userCookieJars = {};
let userCookiesPlaintextFound = false;
try {
  const raw = fs.readFileSync(USER_COOKIES_FILE, 'utf8').trim();
  if (raw) {
    if (raw.includes('"aes-256-gcm"')) {
      userCookieJars = JSON.parse(decryptVaultString(raw)) || {};
    } else {
      // old plaintext store: load it, then replace the file with the encrypted
      // version so no readable logins remain on disk
      userCookieJars = JSON.parse(raw) || {};
      userCookiesPlaintextFound = true;
    }
  }
} catch (err) {
  console.warn('[astra] vault unreadable, starting fresh (' + (err && err.message ? err.message : err) + ')');
  userCookieJars = {};
}
if (userCookiesPlaintextFound) writeUserCookiesFile();

let userCookiesSaveTimer = null;
function scheduleSaveUserCookies() {
  clearTimeout(userCookiesSaveTimer);
  userCookiesSaveTimer = setTimeout(() => {
    writeUserCookiesFile();
  }, 800);
}
function getUserCookieHeader(username, hostname) {
  if (!username || !hostname) return '';
  const jar = userCookieJars[username];
  if (!jar || typeof jar !== 'object') return '';
  const pairs = [];
  const host = String(hostname).toLowerCase();
  for (const [dom, cookies] of Object.entries(jar)) {
    const cleanDom = String(dom).replace(/^\./, '').toLowerCase();
    if (host === cleanDom || host.endsWith('.' + cleanDom)) {
      for (const [k, v] of Object.entries(cookies || {})) {
        if (k && v !== undefined) pairs.push(`${k}=${v}`);
      }
    }
  }
  return pairs.join('; ');
}
function saveUserCookiesFromSetCookie(username, hostname, setCookieArr) {
  if (!username || !hostname || !Array.isArray(setCookieArr) || !setCookieArr.length) return;
  if (!userCookieJars[username]) userCookieJars[username] = {};
  const jar = userCookieJars[username];
  for (const raw of setCookieArr) {
    const parts = String(raw || '').split(';').map(s => s.trim());
    const eqIdx = parts[0] ? parts[0].indexOf('=') : -1;
    if (eqIdx <= 0) continue;
    const name = parts[0].slice(0, eqIdx).trim();
    const val = parts[0].slice(eqIdx + 1).trim();
    let dom = String(hostname).toLowerCase();
    let maxAgeZero = false;
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      if (/^Domain=/i.test(p)) dom = p.slice(7).trim().replace(/^\./, '').toLowerCase() || dom;
      if (/^Max-Age=0$/i.test(p)) maxAgeZero = true;
    }
    if (!jar[dom]) jar[dom] = {};
    if (maxAgeZero || val === '') delete jar[dom][name];
    else jar[dom][name] = val;
  }
  scheduleSaveUserCookies();
}

function getUserRoblosecurityCookie(username) {
  if (!username) return '';
  const jar = userCookieJars[username];
  if (!jar || typeof jar !== 'object') return '';
  for (const [dom, cookies] of Object.entries(jar)) {
    const cleanDom = String(dom).replace(/^\./, '').toLowerCase();
    if (cleanDom === 'roblox.com' || cleanDom.endsWith('.roblox.com')) {
      const val = cookies && cookies['.ROBLOSECURITY'];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
  }
  return '';
}

function setUserRoblosecurityCookie(username, val) {
  if (!username) return;
  if (!userCookieJars[username]) userCookieJars[username] = {};
  const jar = userCookieJars[username];
  const domains = ['roblox.com', 'rbxcdn.com', 'robloxlabs.com'];
  const clean = typeof val === 'string' ? val.trim() : '';
  for (const d of domains) {
    if (!clean) {
      if (jar[d]) delete jar[d]['.ROBLOSECURITY'];
    } else {
      if (!jar[d]) jar[d] = {};
      jar[d]['.ROBLOSECURITY'] = clean;
    }
  }
  scheduleSaveUserCookies();
}

function normalizeRoblosecurityInput(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let v = raw
    .trim()
    .replace(/^https?:\/\/[^/]+\/robloxcookie[:=/\s]*/i, '')
    .replace(/^\/?robloxcookie[:=/\s]*/i, '')
    .replace(/^\.ROBLOSECURITY\s*=\s*/i, '')
    .replace(/^["']+|["';]+$/g, '')
    .trim();
  return v.startsWith('_|WARNING:-DO-NOT-SHARE-THIS.') ? v : '';
}

function robloxGetJson(urlStr, cookieVal, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    try {
      const req = https.get(
        urlStr,
        {
          headers: {
            Cookie: `.ROBLOSECURITY=${cookieVal}`,
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
            Accept: 'application/json',
            Origin: 'https://www.roblox.com',
            Referer: 'https://www.roblox.com/'
          },
          timeout: timeoutMs
        },
        (resp) => {
          const chunks = [];
          resp.on('data', (c) => chunks.push(c));
          resp.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let json = null;
            try { json = JSON.parse(text); } catch {}
            finish({ status: resp.statusCode || 0, json, text });
          });
        }
      );
      req.on('timeout', () => { req.destroy(new Error('timeout')); finish({ status: 0, json: null, text: '', err: 'timeout' }); });
      req.on('error', (err) => finish({ status: 0, json: null, text: '', err: (err && err.message) || 'network error' }));
    } catch (err) {
      finish({ status: 0, json: null, text: '', err: (err && err.message) || 'network error' });
    }
  });
}

// A login is only thrown away when Roblox itself says the session is dead (401).
// Anything else (a block, a rate limit, a timeout) is not proof the cookie is bad,
// so the cookie is kept and the caller can decide to carry on with it.
async function verifyRoblosecurityWithRoblox(cookieVal) {
  const clean = typeof cookieVal === 'string' ? cookieVal.trim() : '';
  if (!clean) return { ok: true, valid: false, status: 401, error: 'No .ROBLOSECURITY cookie detected.' };

  const primary = await robloxGetJson('https://users.roblox.com/v1/users/authenticated', clean);
  if (primary.status === 200 && primary.json && primary.json.id) {
    const u = primary.json;
    let avatarUrl = '';
    try {
      const av = await fetchJsonWithTimeout(
        `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${encodeURIComponent(u.id)}&size=150x150&format=Png&isCircular=true`,
        4000
      );
      avatarUrl = (av && av.data && av.data[0] && av.data[0].imageUrl) || '';
    } catch {}
    return { ok: true, valid: true, status: 200, user: { id: u.id, name: u.name, displayName: u.displayName || u.name, avatarUrl } };
  }
  if (primary.status === 401) {
    return { ok: true, valid: false, status: 401, error: 'Roblox session expired or not logged in.' };
  }

  // Second opinion from the page endpoint the Roblox site itself uses.
  const mobile = await robloxGetJson('https://www.roblox.com/mobileapi/userinfo', clean);
  const mUser = mobile.json && (mobile.json.Username || mobile.json.UserID) ? mobile.json : null;
  if (mobile.status === 200 && mUser) {
    return {
      ok: true,
      valid: true,
      status: 200,
      user: { id: mUser.UserID || 0, name: mUser.Username || '', displayName: mUser.DisplayName || mUser.Username || '', avatarUrl: '' }
    };
  }
  if (mobile.status === 401) {
    return { ok: true, valid: false, status: 401, error: 'Roblox session expired or not logged in.' };
  }
  const seen = primary.status || mobile.status || 0;
  return {
    ok: false,
    valid: false,
    unknown: true,
    status: seen,
    error: seen ? `Roblox did not answer the login check (HTTP ${seen}).` : 'Roblox could not be reached to check the login.'
  };
}

// --- Roblox account sign-in (server-side auth.roblox.com dance) ---
// Roblox's login form rarely completes inside a proxy frame (captcha + CSRF +
// fragile SPA), so sign-in runs entirely server-side: POST /v2/login returns 403
// + a fresh X-CSRF-TOKEN on the first call, the retry (with the token) returns
// 200 + a .ROBLOSECURITY set-cookie, which we verify and persist per Astra user.
function robloxAuthJsonRequest(pathName, bodyObj, csrfToken, timeoutMs = 12000) {
  return new Promise((resolve) => {
    const payload = JSON.stringify(bodyObj || {});
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: 'https://www.roblox.com',
      Referer: 'https://www.roblox.com/login',
      'Content-Length': Buffer.byteLength(payload)
    };
    if (csrfToken) headers['X-CSRF-TOKEN'] = csrfToken;
    const req = https.request(
      { hostname: 'auth.roblox.com', path: pathName, method: 'POST', headers, timeout: timeoutMs },
      (resp) => {
        const chunks = [];
        resp.on('data', (c) => chunks.push(c));
        resp.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch {}
          resolve({ status: resp.statusCode || 0, headers: resp.headers || {}, json, text });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
      resolve({ status: 504, headers: {}, json: null, text: '', error: 'Roblox login timed out.' });
    });
    req.on('error', (err) => {
      resolve({ status: 502, headers: {}, json: null, text: '', error: err.message || 'Roblox login network error.' });
    });
    req.end(payload);
  });
}

function robloxCaptureSecurityCookie(resHeaders) {
  const setCookies = [].concat(resHeaders['set-cookie'] || []);
  for (const raw of setCookies) {
    const m = String(raw || '').match(/(?:^|[;,]\s*)\.ROBLOSECURITY=([^;\s]+)/i);
    if (m) return m[1];
  }
  return '';
}

function robloxErrorSummary(json) {
  const errs = json && Array.isArray(json.errors) ? json.errors : [];
  for (const e of errs) {
    const msg = String((e && e.message) || '');
    if ((e && e.code === 241) || /captcha/i.test(msg)) {
      return { kind: 'captcha', message: 'Roblox wants a captcha for this sign-in - use the paste-cookie option instead.' };
    }
    if ((e && (e.code === 1 || e.code === 8)) || /incorrect|invalid username/i.test(msg)) {
      return { kind: 'bad-credentials', message: 'Incorrect username or password.' };
    }
    if (msg) return { kind: 'other', message: msg };
  }
  return null;
}

async function robloxFinishLogin(resp, sessionUser) {
  const cookieVal = robloxCaptureSecurityCookie(resp.headers);
  if (!cookieVal) {
    return { ok: false, error: 'Roblox did not return a session cookie. Try the paste-cookie option instead.' };
  }
  const clean = normalizeRoblosecurityInput(cookieVal) || cookieVal;
  const check = await verifyRoblosecurityWithRoblox(clean);
  if (!check.valid && !check.unknown) {
    return { ok: false, error: check.error || 'Roblox rejected the new session.' };
  }
  setUserRoblosecurityCookie(sessionUser.username, clean);
  return { ok: true, user: check.user || null };
}

async function robloxLoginWithCredentials(username, password) {
  const creds = { ctype: 'Username', cvalue: String(username || ''), password: String(password || '') };
  const pre = await robloxAuthJsonRequest('/v2/login', creds);
  const csrf = pre.headers && pre.headers['x-csrf-token'];
  if (pre.status >= 500 || pre.error) return pre;
  return robloxAuthJsonRequest('/v2/login', creds, csrf);
}

async function robloxTwoStepVerify(challengeId, code, fieldType) {
  const body = { challengeId: String(challengeId || ''), code: String(code || ''), fieldType: String(fieldType || 'TOTP'), actionType: 'Login' };
  const pre = await robloxAuthJsonRequest('/v2/two-step-verification/verify', body);
  const csrf = pre.headers && pre.headers['x-csrf-token'];
  if (pre.status >= 500 || pre.error) return pre;
  return robloxAuthJsonRequest('/v2/two-step-verification/verify', body, csrf);
}

const WEBBLOX_S3_BASES = [
  ...(process.env.WEBBLOX_MIRROR_URL ? [String(process.env.WEBBLOX_MIRROR_URL).replace(/\/?$/, '/')] : []),
  'https://s3.amazonaws.com/aphistory/3to1s93ve/',
  'https://themannastore.com/api/blox/3to1s93ve/',
  'https://21baseballacademy.com/api/blox/3to1s93ve/'
];
const webbloxMemCache = new Map();
const WEBBLOX_STATUS_CACHE = { at: 0, available: null };

async function checkWebbloxMirrors() {
  const now = Date.now();
  if (WEBBLOX_STATUS_CACHE.available !== null && now - WEBBLOX_STATUS_CACHE.at < 300000) {
    return WEBBLOX_STATUS_CACHE.available;
  }
  let ok = false;
  for (const base of WEBBLOX_S3_BASES) {
    try {
      const r = await fetch(base + 'launcher/index.html', { method: 'HEAD', signal: AbortSignal.timeout(2500) });
      if (r.ok) { ok = true; break; }
    } catch {}
  }
  WEBBLOX_STATUS_CACHE.at = now;
  WEBBLOX_STATUS_CACHE.available = ok;
  return ok;
}

function extractRoblosecurityFromClientHeader(rawHeader) {
  if (!rawHeader || typeof rawHeader !== 'string') return '';
  const trimmed = rawHeader.trim();
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        const hit = arr.find((c) => c && (c.n === '.ROBLOSECURITY' || c.name === '.ROBLOSECURITY') && (c.v || c.value));
        if (hit) return normalizeRoblosecurityInput(hit.v || hit.value || '');
      }
    } catch {}
  }
  return normalizeRoblosecurityInput(trimmed);
}

function proxyWebbloxApiRequest(targetUrl, req, res, redirectsLeft = 5) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol');
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ errors: [{ message: 'Invalid proxy target URL' }] }));
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*'
    });
    return res.end();
  }

  const sessionUser = typeof getSessionUser === 'function' ? getSessionUser(req) : null;
  const headerCookie = extractRoblosecurityFromClientHeader(String(req.headers['x-astra-roblox-cookie'] || ''));
  if (!sessionUser && !headerCookie) {
    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ errors: [{ message: 'Astra login required' }] }));
  }

  const isRobloxHost = /(^|\.)(roblox\.com|rbxcdn\.com|robloxlabs\.com)$/i.test(parsed.hostname);
  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(String(req.method || 'GET').toUpperCase())
    ? String(req.method).toUpperCase()
    : 'GET';

  const uaRaw =
    req.headers['user-agent'] ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
  const headers = {
    'User-Agent': uaRaw.replace(/HeadlessChrome/gi, 'Chrome'),
    Accept: req.headers.accept || 'application/json, text/plain, */*',
    'Accept-Language': req.headers['accept-language'] || 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    Referer: isRobloxHost ? 'https://www.roblox.com/' : (parsed.origin + '/'),
    Origin: isRobloxHost ? 'https://www.roblox.com' : parsed.origin
  };

  for (const hName of [
    'content-type',
    'authorization',
    'x-requested-with',
    'x-csrf-token',
    'rblx-challenge-id',
    'rblx-challenge-metadata',
    'rblx-challenge-type',
    'rbx-authentication-ticket'
  ]) {
    if (req.headers[hName]) headers[hName] = req.headers[hName];
  }
  if (req.headers['rbx-user-agent']) {
    headers['rbx-user-agent'] = String(req.headers['rbx-user-agent'])
      .replace(/Roblox\/Web\s+\w+\s+Desktop/, 'Roblox/WinInet')
      .replace(/\s*Browser\/\S+/, '');
  }

  let cookiePairs = [];
  if (sessionUser && sessionUser.username) {
    const jarHdr = getUserCookieHeader(sessionUser.username, parsed.hostname);
    if (jarHdr) cookiePairs = jarHdr.split(';').map((s) => s.trim()).filter(Boolean);
  }
  const hasJarRoblo = cookiePairs.some((p) => p.startsWith('.ROBLOSECURITY='));
  const fallbackRoblo = headerCookie || (sessionUser && sessionUser.username ? getUserRoblosecurityCookie(sessionUser.username) : '');
  if (isRobloxHost && !hasJarRoblo && fallbackRoblo) {
    cookiePairs = cookiePairs.filter((p) => !p.startsWith('.ROBLOSECURITY='));
    cookiePairs.push(`.ROBLOSECURITY=${fallbackRoblo}`);
  }
  if (cookiePairs.length) headers.Cookie = cookiePairs.join('; ');

  const client = parsed.protocol === 'https:' ? https : http;
  const proxyReq = client.request(
    parsed,
    {
      method,
      headers,
      maxHeaderSize: 131072,
      timeout: 20000
    },
    (proxyRes) => {
      if ([301, 302, 303, 307, 308].includes(proxyRes.statusCode) && proxyRes.headers.location && redirectsLeft > 0 && (method === 'GET' || method === 'HEAD' || proxyRes.statusCode === 303)) {
        const nextUrl = safeJoinUrl(proxyRes.headers.location, targetUrl);
        proxyRes.resume();
        if (!nextUrl) {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bad upstream redirect');
          }
          return;
        }
        return proxyWebbloxApiRequest(nextUrl, req, res, redirectsLeft - 1);
      }

      if (sessionUser && sessionUser.username && Array.isArray(proxyRes.headers['set-cookie'])) {
        saveUserCookiesFromSetCookie(sessionUser.username, parsed.hostname, proxyRes.headers['set-cookie']);
      }

      const outHeaders = {
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'x-csrf-token, rblx-challenge-id, rblx-challenge-metadata, rblx-challenge-type, content-type'
      };
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        const lower = k.toLowerCase();
        if (
          lower === 'set-cookie' ||
          lower === 'content-security-policy' ||
          lower === 'content-security-policy-report-only' ||
          lower === 'x-frame-options' ||
          lower === 'cross-origin-opener-policy' ||
          lower === 'cross-origin-embedder-policy' ||
          lower === 'cross-origin-resource-policy' ||
          lower === 'transfer-encoding' ||
          lower === 'connection' ||
          lower === 'keep-alive' ||
          lower === 'access-control-allow-origin' ||
          lower === 'access-control-allow-credentials' ||
          lower === 'access-control-expose-headers'
        ) {
          continue;
        }
        outHeaders[k] = v;
      }

      res.writeHead(proxyRes.statusCode || 200, outHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Upstream Roblox API request timed out'));
  });
  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ errors: [{ message: err.message || 'Upstream proxy error' }] }));
    }
  });

  if (method !== 'GET' && method !== 'HEAD') {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}

async function serveWebbloxAsset(subPathRaw, reqUrl, req, res) {
  let cleanSub = String(subPathRaw || '').replace(/^\/+/, '');
  if (!cleanSub) {
    const sp = reqUrl.searchParams;
    if (sp.has('placeId') || sp.has('launcher') || sp.has('flag')) {
      cleanSub = 'index.html';
    } else {
      res.writeHead(302, { Location: `/3to1s93ve/launcher/index.html${reqUrl.search || ''}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
  } else if (cleanSub === 'launcher' || cleanSub === 'launcher/') {
    cleanSub = 'launcher/index.html';
  }

  if (cleanSub.startsWith('__proxy__/') || cleanSub.startsWith('__nodeproxy__/')) {
    const splitToken = cleanSub.startsWith('__nodeproxy__/') ? '/__nodeproxy__/' : '/__proxy__/';
    let innerTarget = reqUrl.href.split(splitToken)[1] || '';
    if (/^https?%3A/i.test(innerTarget)) {
      try { innerTarget = decodeURIComponent(innerTarget); } catch {}
    }
    if (/^https?:\/\//i.test(innerTarget)) {
      return proxyWebbloxApiRequest(innerTarget, req, res, 5);
    }
  }

  const lower = cleanSub.toLowerCase();
  const isEngineIndex = lower === 'index.html' || lower === 'games/start';
  const isLauncherHtml = lower === 'launcher/index.html';
  const isWispsJs = lower === 'cobalt/wisps.js';
  const isCoreJs = lower === 'launcher/js/core.js';
  const isSwJs = lower === 'sw.js';
  const isPatchableText = isEngineIndex || isLauncherHtml || isWispsJs || isCoreJs || isSwJs;

  const extraHeaders = {
    'Service-Worker-Allowed': '/3to1s93ve/',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*'
  };
  if (isEngineIndex) {
    extraHeaders['Cross-Origin-Opener-Policy'] = 'same-origin';
    extraHeaders['Cross-Origin-Embedder-Policy'] = 'require-corp';
  }

  const cached = webbloxMemCache.get(cleanSub);
  if (cached && Date.now() < cached.expires) {
    res.writeHead(200, { ...cached.headers, ...extraHeaders });
    return res.end(cached.body);
  }

  const fetchFromMirror = (baseUrl) => new Promise((resolve, reject) => {
    const target = baseUrl + cleanSub;
    const mod = target.startsWith('https:') ? https : http;
    const r = mod.get(
      target,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
          'Accept-Encoding': isPatchableText ? 'gzip, deflate' : (req.headers['accept-encoding'] || 'gzip, deflate'),
          Accept: req.headers.accept || '*/*'
        },
        timeout: 25000
      },
      (up) => {
        if (up.statusCode === 301 || up.statusCode === 302 || up.statusCode === 307) {
          up.resume();
          return reject(new Error('redirect'));
        }
        if (!up.statusCode || up.statusCode >= 400) {
          up.resume();
          return reject(new Error(`HTTP ${up.statusCode}`));
        }
        resolve(up);
      }
    );
    r.on('timeout', () => { r.destroy(new Error('timeout')); reject(new Error('timeout')); });
    r.on('error', reject);
  });

  let upRes = null;
  let lastErr = null;
  for (const base of WEBBLOX_S3_BASES) {
    try {
      upRes = await fetchFromMirror(base);
      break;
    } catch (e) {
      lastErr = e;
    }
  }

  if (!upRes) {
    WEBBLOX_STATUS_CACHE.at = Date.now();
    WEBBLOX_STATUS_CACHE.available = false;
    if (isLauncherHtml || isEngineIndex) {
      const escMsg = String((lastErr && lastErr.message) || 'upstream mirror offline').replace(/[<>&"]/g, '');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
      return res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Roblox Launcher Offline</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#07080d;color:#e2e6f3;font-family:Inter,system-ui,sans-serif;padding:20px;}
  .card{max-width:440px;width:100%;background:#0d0f17;border:1px solid rgba(200,215,255,0.16);border-radius:18px;padding:26px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,0.65);}
  h2{margin:0 0 8px;font-size:18px;color:#fff;}
  p{margin:0 0 18px;font-size:13px;line-height:1.5;color:#8b93b0;}
  .row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;}
  button{padding:10px 16px;border-radius:10px;border:1px solid rgba(200,215,255,0.2);background:#191d2d;color:#fff;font-weight:600;font-size:13px;cursor:pointer;}
  button.primary{background:#7c8cff;border-color:#7c8cff;color:#07080f;}
</style>
</head>
<body>
<div class="card">
  <h2>WASM Player Mirror Offline</h2>
  <p>The external LucideBlox asset mirror could not be reached (${escMsg}). Use Cloud Play or open Roblox directly inside Astra's proxy instead.</p>
  <div class="row">
    <button type="button" class="primary" onclick="try{window.parent.postMessage({type:'astra-roblox-fallback',action:'roblox'},location.origin)}catch{}">Open roblox.com</button>
    <button type="button" onclick="window.open('https://www.easyfun.gg/games/roblox.html','_blank','noopener,noreferrer')">Cloud Play (EasyFun ↗)</button>
  </div>
</div>
</body>
</html>`);
    }
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', ...extraHeaders });
    return res.end(`Failed to load LucideBlox resource (${cleanSub}): ${(lastErr && lastErr.message) || 'upstream error'}`);
  }

  const ext = path.extname(cleanSub.split('?')[0]).toLowerCase();
  const upCt = upRes.headers['content-type'];
  const mime = (upCt && !/application\/octet-stream/i.test(upCt)) ? upCt : (MIME_TYPES[ext] || upCt || 'application/octet-stream');
  const upLen = Number(upRes.headers['content-length'] || 0);

  if (isPatchableText || (upLen > 0 && upLen <= 1572864)) {
    const chunks = [];
    upRes.on('data', (c) => chunks.push(c));
    upRes.on('end', async () => {
      const rawBuf = Buffer.concat(chunks);
      let outBuf = rawBuf;
      let outEnc = upRes.headers['content-encoding'];
      if (isPatchableText) {
        const plain = await decompressBuffer(rawBuf, outEnc);
        let txt = plain.toString('utf8');
        if (isWispsJs) {
          txt = txt
            .replace('/fairs/`', '/wisp/`')
            .replace('let e=window.opener;', 'if(window.self!==window.top){try{window.parent.postMessage({type:_},location.origin)}catch{}return}let e=window.opener;');
        } else if (isCoreJs) {
          txt = txt.replace(
            /export function leaveFor\(url\)\s*\{[\s\S]*?location\.href\s*=\s*url;\s*\}/,
            `export function leaveFor(url) {
  let finalUrl = String(url);
  try {
    const parsedLaunch = new URL(finalUrl, location.href);
    if (parsedLaunch.searchParams.has("placeId")) {
      parsedLaunch.searchParams.set("mode", "wisp");
      if (!parsedLaunch.searchParams.get("wisp")) {
        parsedLaunch.searchParams.set("wisp", (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/");
      }
      finalUrl = parsedLaunch.href;
    }
  } catch {}
  if (/[?&]placeId=/.test(finalUrl)) {
    let win = null;
    try { win = window.open(finalUrl, "_blank"); } catch {}
    if (win) {
      try { win.focus(); } catch {}
      return;
    }
    if (window.self !== window.top) {
      try { window.parent.postMessage({ type: "astra-roblox-launch-url", url: finalUrl }, location.origin); } catch {}
    }
    const existing = document.getElementById("astra-play-tab-modal");
    if (existing) existing.remove();
    const wrap = document.createElement("div");
    wrap.id = "astra-play-tab-modal";
    wrap.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(7,8,12,0.82);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:20px;font-family:Inter,system-ui,sans-serif;";
    const card = document.createElement("div");
    card.style.cssText = "max-width:400px;width:100%;background:rgba(16,17,24,0.96);border:1px solid rgba(255,255,255,0.16);border-radius:18px;padding:24px;color:#fff;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,0.65);";
    const h = document.createElement("h3");
    h.textContent = "Launch Game in New Tab";
    h.style.cssText = "margin:0 0 8px;font-size:17px;font-weight:700;";
    const p = document.createElement("p");
    p.textContent = "Your browser paused automatic tab opening. Click below to open Roblox in a dedicated isolated tab:";
    p.style.cssText = "margin:0 0 16px;font-size:13px;line-height:1.5;color:rgba(255,255,255,0.68);";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:10px;justify-content:center;flex-wrap:wrap;";
    const linkBtn = document.createElement("a");
    linkBtn.href = finalUrl;
    linkBtn.target = "_blank";
    linkBtn.textContent = "Open Game Tab ↗";
    linkBtn.style.cssText = "padding:10px 18px;border-radius:10px;background:#fff;color:#08090d;font-weight:700;font-size:13.5px;text-decoration:none;display:inline-flex;align-items:center;";
    linkBtn.addEventListener("click", () => { setTimeout(() => wrap.remove(), 150); });
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    cancelBtn.style.cssText = "padding:10px 16px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:13px;cursor:pointer;";
    cancelBtn.addEventListener("click", () => wrap.remove());
    row.append(linkBtn, cancelBtn);
    card.append(h, p, row);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    return;
  }
  document.body.append(el("div", "leaving"));
  location.href = finalUrl;
}`
          );
        } else if (isSwJs) {
          txt = 'self.addEventListener("fetch",function(e){try{if(e.request&&e.request.url&&e.request.url.indexOf("/__nodeproxy__/")!==-1)return;}catch{}});\n' + txt.replace(
            '|^\\/launcher\\/(?!index\\.html)',
            ''
          );
        } else if (isLauncherHtml) {
          const bridge = `<script>(function(){try{var o=location.origin;var sp=new URLSearchParams(location.search);if(sp.get('mode')!=='wisp'){window.WEBLOX_SERVER=true;}var wsUrl=(location.protocol==='https:'?'wss://':'ws://')+location.host+'/wisp/';var w=localStorage.getItem('webblox.transport');if(!w||/\\/fairs\\//i.test(w))localStorage.setItem('webblox.transport',wsUrl);function readRobloCookie(){try{var raw=localStorage.getItem('cobalt-cookies');if(!raw)return '';var arr=JSON.parse(raw);if(!Array.isArray(arr))return '';var hit=arr.find(function(c){return c&&c.n==='.ROBLOSECURITY'&&c.v;});return hit?String(hit.v):'';}catch{return '';}}function saveRobloCookie(val){var v=String(val||'').trim().replace(/^robloxcookie[:=\\/\\s]*/i,'').replace(/^\\.ROBLOSECURITY=/i,'');if(!v)return false;var domains=['roblox.com','rbxcdn.com','robloxlabs.com'];var arr=[];try{arr=JSON.parse(localStorage.getItem('cobalt-cookies')||'[]');if(!Array.isArray(arr))arr=[];}catch{arr=[];}arr=arr.filter(function(c){return c&&c.n!=='.ROBLOSECURITY';});domains.forEach(function(d){arr.push({n:'.ROBLOSECURITY',v:v,d:d,h:false,p:'/',s:true,o:true,e:0,ss:'none'});});localStorage.setItem('cobalt-cookies',JSON.stringify(arr));return true;}var promptShown=false;function showInlineCookiePrompt(){if(promptShown)return;if(location.hash&&location.hash.indexOf('#/charts')===0)return;promptShown=true;function mount(){if(document.getElementById('astra-rbx-inline-auth'))return;var wrap=document.createElement('div');wrap.id='astra-rbx-inline-auth';wrap.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(7,8,12,0.86);backdrop-filter:blur(12px);display:flex;align-items:center;justify-content:center;padding:20px;font-family:Inter,system-ui,sans-serif;';wrap.innerHTML='<div style="max-width:440px;width:100%;background:rgba(16,17,24,0.96);border:1px solid rgba(255,255,255,0.14);border-radius:18px;padding:24px;color:#fff;box-shadow:0 24px 60px rgba(0,0,0,0.65);">'+'<h2 style="margin:0 0 8px;font-size:18px;font-weight:700;">Connect Roblox Session</h2>'+'<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:rgba(255,255,255,0.68);">Paste your cookie after <code>robloxcookie=</code> below, open Setup Guide, or browse Charts.</p>'+'<form id="astra-rbx-inline-form" style="display:flex;flex-direction:column;gap:10px;">'+'<input id="astra-rbx-inline-in" type="text" value="robloxcookie=" autocomplete="off" spellcheck="false" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#fff;font-size:12.5px;" />'+'<div id="astra-rbx-inline-err" style="font-size:12px;color:#fca5a5;display:none;"></div>'+'<div style="display:flex;gap:8px;flex-wrap:wrap;">'+'<button type="submit" style="flex:1;padding:10px 14px;border-radius:10px;border:none;background:#fff;color:#08090d;font-weight:700;font-size:13px;cursor:pointer;">Save &amp; Load</button>'+'<button type="button" id="astra-rbx-inline-charts" style="padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:13px;cursor:pointer;">Browse Charts</button>'+(window.self!==window.top?'<button type="button" id="astra-rbx-inline-setup" style="padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#fff;font-size:13px;cursor:pointer;">Setup Guide</button>':'')+'</div></form></div>';document.body.appendChild(wrap);var f=document.getElementById('astra-rbx-inline-form');var inp=document.getElementById('astra-rbx-inline-in');var cb=document.getElementById('astra-rbx-inline-charts');var sb=document.getElementById('astra-rbx-inline-setup');if(cb){cb.onclick=function(){wrap.remove();location.hash='#/charts';};}if(sb){sb.onclick=function(){try{window.parent.postMessage({type:'lucideblox:sign-in'},o);}catch{}};}f.onsubmit=async function(e){e.preventDefault();var raw=inp.value.trim();var clean=raw.replace(/^robloxcookie[:=\\/\\s]*/i,'').replace(/^\\.ROBLOSECURITY=/i,'').trim();if(!clean.startsWith('_|WARNING:-DO-NOT-SHARE-THIS.')){var er=document.getElementById('astra-rbx-inline-err');er.textContent='Paste a valid .ROBLOSECURITY token after robloxcookie=';er.style.display='block';return;}saveRobloCookie(clean);try{await fetch(o+'/api/roblox/verify',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({cookie:clean})});}catch{}location.reload();};}if(document.body)mount();else addEventListener('DOMContentLoaded',mount);}var origFetch=window.fetch.bind(window);window.fetch=function(input,init){try{var urlStr=typeof input==='string'?input:(input&&input.url)||'';if(urlStr&&sp.get('mode')!=='wisp'){var parsed=new URL(urlStr,location.href);if(parsed.origin===o&&(parsed.pathname.indexOf('/3to1s93ve/__proxy__/')===0||parsed.pathname.indexOf('/__proxy__/')===0)){var idx=parsed.href.indexOf('__proxy__/');var rest=idx!==-1?parsed.href.slice(idx+'__proxy__/'.length):'';var nextUrl=o+'/3to1s93ve/__nodeproxy__/'+rest;var opts=init?Object.assign({},init):{};opts.credentials='same-origin';var hdrs=new Headers(opts.headers||(input&&typeof input!=='string'?input.headers:undefined)||undefined);var rc=readRobloCookie();if(rc&&!hdrs.has('x-astra-roblox-cookie'))hdrs.set('x-astra-roblox-cookie',rc);opts.headers=hdrs;var p=origFetch(typeof input==='string'?nextUrl:new Request(nextUrl,opts),typeof input==='string'?opts:undefined);if(rest.indexOf('users.roblox.com/v1/users/authenticated')!==-1){p=p.then(function(r){if(r&&r.status===401)showInlineCookiePrompt();return r;});}return p;}}}catch{}return origFetch(input,init);};window.addEventListener('message',function(ev){if(ev.origin!==o||!ev.data||ev.data.type!=='astra-roblox-sync')return;try{if(Array.isArray(ev.data.cookies))localStorage.setItem('cobalt-cookies',JSON.stringify(ev.data.cookies));if(ev.data.wispUrl)localStorage.setItem('webblox.transport',ev.data.wispUrl);if(ev.data.reload)location.reload();}catch{}});}catch{}})();</script>`;
          txt = /<head[^>]*>/i.test(txt) ? txt.replace(/<head[^>]*>/i, (m) => m + bridge) : txt.replace(/<\/head>/i, bridge + '</head>');
        }
        outBuf = Buffer.from(txt, 'utf8');
        outEnc = undefined;
      }
      const outMime = (isWispsJs || isCoreJs || isSwJs) ? 'application/javascript; charset=utf-8' : (isPatchableText ? 'text/html; charset=utf-8' : mime);
      const hdrs = {
        'Content-Type': outMime,
        'Content-Length': outBuf.length,
        'Cache-Control': isPatchableText ? 'no-store' : 'public, max-age=3600'
      };
      if (outEnc) hdrs['Content-Encoding'] = outEnc;
      if (webbloxMemCache.size < 220) {
        webbloxMemCache.set(cleanSub, { headers: hdrs, body: outBuf, expires: Date.now() + (isPatchableText ? 60000 : 1800000) });
      }
      res.writeHead(200, { ...hdrs, ...extraHeaders });
      res.end(outBuf);
    });
    return;
  }

  const streamHdrs = {
    'Content-Type': mime,
    'Cache-Control': 'public, max-age=86400',
    ...extraHeaders
  };
  if (upRes.headers['content-encoding']) streamHdrs['Content-Encoding'] = upRes.headers['content-encoding'];
  if (upRes.headers['content-length']) streamHdrs['Content-Length'] = upRes.headers['content-length'];
  res.writeHead(upRes.statusCode || 200, streamHdrs);
  upRes.pipe(res);
}

async function fetchAndProxy(targetUrl, adblock, req, res, redirectsLeft = 5, engine = 'scramjet') {
  const eng = normalizeEngine(engine);
  // Rewritten third-party documents cannot survive the global nosniff/frame
  // rules, and they must keep sending Referer: the server resolves relative
  // subresource paths from it (resolveRelativeViaReferer). Stripping that
  // policy here is what keeps proxied pages loading their own assets.
  try { res.removeHeader('X-Content-Type-Options'); } catch {}
  try { res.removeHeader('X-Frame-Options'); } catch {}
  try { res.removeHeader('Referrer-Policy'); } catch {}
  if (adblock && isBlockedAdHost(targetUrl)) {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
    return res.end();
  }

  // Transparently mirror blocked cdn.jsdelivr.net/gh/gn-math/* requests to GitHub raw
  const gnJsdelivrMatch = String(targetUrl || '').match(
    /^https?:\/\/cdn\.jsdelivr\.net\/gh\/gn-math\/([^/@?#]+)(?:@([^/?#]+))?\/([^?#]+)(\?[^#]*)?/i
  );
  if (gnJsdelivrMatch) {
    const branch = !gnJsdelivrMatch[2] || /^latest$/i.test(gnJsdelivrMatch[2]) ? 'main' : gnJsdelivrMatch[2];
    targetUrl = `https://raw.githubusercontent.com/gn-math/${gnJsdelivrMatch[1]}/${branch}/${gnJsdelivrMatch[3]}${gnJsdelivrMatch[4] || ''}`;
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Invalid URL');
  }

  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || isPrivateTargetHost(parsed.hostname)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Blocked target');
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*'
    });
    return res.end();
  }

  const client = parsed.protocol === 'https:' ? https : http;
  const pinned = await resolvePublicTarget(parsed.hostname);
  if (!pinned) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Blocked target');
  }
  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(String(req.method || 'GET').toUpperCase())
    ? String(req.method).toUpperCase()
    : 'GET';
  const uaRaw =
    req.headers['user-agent'] ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
  const headers = {
    'User-Agent': uaRaw.replace(/HeadlessChrome/gi, 'Chrome'),
    Accept: req.headers.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': req.headers['accept-language'] || 'en-US,en;q=0.9',
    'Accept-Encoding': /googlevideo\.com|videoplayback/i.test(targetUrl) ? 'identity' : 'gzip, deflate, br',
    Referer: parsed.origin + '/'
  };
  if (req.headers.range) {
    headers.Range = req.headers.range;
  }
  const proxySessionUser = typeof getSessionUser === 'function' ? getSessionUser(req) : null;
  if (proxySessionUser && proxySessionUser.username) {
    const savedCookieHdr = getUserCookieHeader(proxySessionUser.username, parsed.hostname);
    if (savedCookieHdr) headers.Cookie = savedCookieHdr;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.Origin = parsed.origin;
  }
  if (req.headers['content-type']) headers['Content-Type'] = req.headers['content-type'];
  if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  if (req.headers['x-requested-with']) headers['X-Requested-With'] = req.headers['x-requested-with'];
  if (req.headers.cookie) {
    const cleanedCookie = req.headers.cookie
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith('astra_session='))
      .join('; ');
    if (cleanedCookie) headers.Cookie = cleanedCookie;
  }

  const proxyReq = client.request(
    parsed,
    {
      method,
      headers,
      maxHeaderSize: 131072,
      lookup: (host, opts, cb) => {
        if (typeof opts === 'function') { cb = opts; opts = {}; }
        if (opts && opts.all) return cb(null, [{ address: pinned.address, family: pinned.family }]);
        return cb(null, pinned.address, pinned.family);
      }
    },
    (proxyRes) => {
      // Follow GET/HEAD redirects server-side cleanly
      if ([301, 302, 303, 307, 308].includes(proxyRes.statusCode) && proxyRes.headers.location && redirectsLeft > 0 && (method === 'GET' || method === 'HEAD' || proxyRes.statusCode === 303)) {
        const nextUrl = safeJoinUrl(proxyRes.headers.location, targetUrl);
        proxyRes.resume();
        if (!nextUrl) {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Bad upstream redirect');
          }
          return;
        }
        return fetchAndProxy(nextUrl, adblock, req, res, redirectsLeft - 1, eng);
      }

      const outHeaders = {};
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        const lower = k.toLowerCase();
        if (
          lower === 'x-frame-options' ||
          lower === 'content-security-policy' ||
          lower === 'content-security-policy-report-only' ||
          lower === 'x-content-security-policy' ||
          lower === 'cross-origin-opener-policy' ||
          lower === 'cross-origin-embedder-policy' ||
          lower === 'cross-origin-resource-policy' ||
          lower === 'content-length' ||
          lower === 'transfer-encoding' ||
          lower === 'content-encoding'
        ) {
          continue;
        }
        if (lower === 'location' && typeof v === 'string') {
          const absLoc = resolveMaybeUrl(v, targetUrl);
          outHeaders[k] = absLoc ? makeProxyUrl(absLoc, adblock, eng) : v;
          continue;
        }
        if (lower === 'set-cookie' && Array.isArray(v)) {
          if (proxySessionUser && proxySessionUser.username) {
            saveUserCookiesFromSetCookie(proxySessionUser.username, parsed.hostname, v);
          }
          outHeaders[k] = v.map((c) =>
            c
              .replace(/;\s*Domain=[^;]*/gi, '')
              .replace(/;\s*SameSite=None/gi, '; SameSite=Lax')
              .replace(/;\s*Secure/gi, '')
          );
          continue;
        }
        outHeaders[k] = v;
      }
      outHeaders['Access-Control-Allow-Origin'] = '*';
      outHeaders['X-Astra-Engine'] = eng;

      const contentType = (proxyRes.headers['content-type'] || '').toLowerCase();
      const isRawHost = /(?:raw\.githubusercontent\.com|githack\.com)$/i.test(parsed.hostname);
      const isRawTextPlain = contentType.includes('text/plain') || !contentType;
      const isRawTextHtml = isRawHost && isRawTextPlain && /\.(?:html?)(?:$|\?)/i.test(parsed.pathname);
      const isRawTextCss = isRawHost && isRawTextPlain && /\.css(?:$|\?)/i.test(parsed.pathname);
      const isRawTextJs = isRawHost && isRawTextPlain && /\.(?:m?js)(?:$|\?)/i.test(parsed.pathname);
      if (isRawTextHtml) outHeaders['content-type'] = 'text/html; charset=utf-8';
      else if (isRawTextCss) outHeaders['content-type'] = 'text/css; charset=utf-8';
      else if (isRawTextJs) outHeaders['content-type'] = 'application/javascript; charset=utf-8';

      const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml+xml') || isRawTextHtml;
      const isCss = contentType.includes('text/css') || isRawTextCss;
      const isJs =
        contentType.includes('javascript') ||
        contentType.includes('ecmascript') ||
        isRawTextJs ||
        /\.(?:m?js)(?:$|\?)/i.test(parsed.pathname);

      if (!isHtml && !isCss && !isJs) {
        if (proxyRes.headers['content-encoding']) {
          outHeaders['content-encoding'] = proxyRes.headers['content-encoding'];
        }
        res.writeHead(proxyRes.statusCode || 200, outHeaders);
        return proxyRes.pipe(res);
      }

      const chunks = [];
      proxyRes.on('data', (chunk) => chunks.push(chunk));
      proxyRes.on('end', async () => {
        const rawBuf = Buffer.concat(chunks);
        const plainBuf = await decompressBuffer(rawBuf, proxyRes.headers['content-encoding']);
        let text = plainBuf.toString('utf8');
        if (isHtml) text = rewriteHtml(text, targetUrl, adblock, eng);
        else if (isCss) text = rewriteCss(text, targetUrl, adblock, eng);
        else text = rewriteJs(text);
        res.writeHead(proxyRes.statusCode || 200, outHeaders);
        res.end(text, 'utf8');
      });
    }
  );

  proxyReq.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      `<html><body style="background:#07070b;color:#f5f5f7;font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;">
        <div style="max-width:460px;padding:28px;border:1px solid rgba(255,255,255,0.12);border-radius:16px;background:rgba(16,16,22,0.9);">
          <h2 style="margin:0 0 8px;font-weight:500;">could not reach site</h2>
          <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.58);line-height:1.5;">${err.message}</p>
        </div>
      </body></html>`
    );
  });

  if (method !== 'GET' && method !== 'HEAD') {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}

const STATIC_GZIP_EXTS = new Set(['.html', '.js', '.mjs', '.cjs', '.css', '.json', '.svg', '.wasm', '.txt']);
const staticGzipCache = new Map();
const staticRawCache = new Map();

function serveStaticFile(filePath, req, res, extraHeaders = {}) {
  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const range = req.headers.range;
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const etag = `W/"${stats.size}-${Math.floor(stats.mtimeMs)}"`;

    const isRevalidateAsset = ext === '.html' || ext === '.htm' || ext === '.js' || ext === '.mjs' || ext === '.css';
    const isLongMediaAsset = ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.gif' || ext === '.svg' || ext === '.woff2' || ext === '.woff' || ext === '.ico';
    const defaultCache = extraHeaders['Cache-Control'] || (isRevalidateAsset ? 'no-cache, must-revalidate' : (isLongMediaAsset ? 'public, max-age=604800, stale-while-revalidate=86400' : 'public, max-age=1800, stale-while-revalidate=86400'));

    if (!range && req.headers['if-none-match'] === etag && extraHeaders['Cache-Control'] !== 'no-store') {
      res.writeHead(304, {
        ETag: etag,
        'Cache-Control': defaultCache,
        ...extraHeaders
      });
      return res.end();
    }

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stats.size - 1;
      const chunksize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stats.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
        ETag: etag,
        'Cache-Control': 'no-cache, must-revalidate',
        ...extraHeaders
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else if (
      STATIC_GZIP_EXTS.has(ext) &&
      stats.size >= 1024 &&
      stats.size <= 16 * 1024 * 1024 &&
      /\bgzip\b/i.test(acceptEnc)
    ) {
      const cacheKey = `${filePath}:${stats.mtimeMs}`;
      const cached = staticGzipCache.get(cacheKey);
      if (cached) {
        res.writeHead(200, {
          'Content-Length': cached.length,
          'Content-Type': contentType,
          'Content-Encoding': 'gzip',
          'Vary': 'Accept-Encoding',
          ETag: etag,
          'Cache-Control': defaultCache,
          ...extraHeaders
        });
        return res.end(cached);
      }
      fs.readFile(filePath, (readErr, rawBuf) => {
        if (readErr) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Read error');
        }
        zlib.gzip(rawBuf, { level: 6 }, (gzErr, gzBuf) => {
          if (gzErr || !gzBuf) {
            res.writeHead(200, {
              'Content-Length': rawBuf.length,
              'Content-Type': contentType,
              ETag: etag,
              'Cache-Control': 'no-cache, must-revalidate',
              ...extraHeaders
            });
            return res.end(rawBuf);
          }
          if (staticGzipCache.size >= 150) {
            const first = staticGzipCache.keys().next().value;
            if (first) staticGzipCache.delete(first);
          }
          staticGzipCache.set(cacheKey, gzBuf);
          res.writeHead(200, {
            'Content-Length': gzBuf.length,
            'Content-Type': contentType,
            'Content-Encoding': 'gzip',
            'Vary': 'Accept-Encoding',
            ETag: etag,
            'Cache-Control': defaultCache,
            ...extraHeaders
          });
          return res.end(gzBuf);
        });
      });
    } else {
      const rawKey = `${filePath}:${stats.mtimeMs}`;
      const rawHit = stats.size <= 262144 ? staticRawCache.get(rawKey) : null;
      if (rawHit) {
        res.writeHead(200, {
          'Content-Length': rawHit.length,
          'Content-Type': contentType,
          ETag: etag,
          'Cache-Control': defaultCache,
          ...extraHeaders
        });
        return res.end(rawHit);
      }
      if (stats.size <= 262144) {
        fs.readFile(filePath, (readErr, buf) => {
          if (readErr) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            return res.end('Read error');
          }
          if (staticRawCache.size >= 150) {
            const first = staticRawCache.keys().next().value;
            if (first) staticRawCache.delete(first);
          }
          staticRawCache.set(rawKey, buf);
          res.writeHead(200, {
            'Content-Length': buf.length,
            'Content-Type': contentType,
            ETag: etag,
            'Cache-Control': defaultCache,
            ...extraHeaders
          });
          return res.end(buf);
        });
        return;
      }
      res.writeHead(200, {
        'Content-Length': stats.size,
        'Content-Type': contentType,
        ETag: etag,
        'Cache-Control': defaultCache,
        ...extraHeaders
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });
}

function serveFromDir(baseDir, subPath, req, res, extraHeaders = {}) {
  try {
    const cleanSub = decodeURIComponent(String(subPath || '')).split('?')[0].replace(/^[/\\]+/, '');
    const baseResolved = path.resolve(baseDir);
    const targetResolved = path.resolve(baseResolved, cleanSub);
    if (targetResolved !== baseResolved && !targetResolved.startsWith(baseResolved + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    return serveStaticFile(targetResolved, req, res, extraHeaders);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad path');
  }
}

function buildUvConfigScript() {
  return `/*global Ultraviolet*/
self.__uv$config = {
  prefix: '/uv/service/',
  encodeUrl: Ultraviolet.codec.xor.encode,
  decodeUrl: Ultraviolet.codec.xor.decode,
  handler: '/uv/uv.handler.js',
  client: '/uv/uv.client.js',
  bundle: '/uv/uv.bundle.js',
  config: '/uv/uv.config.js',
  sw: '/uv/uv.sw.js',
  construct: function (uvInstance) {
    try {
      if (!uvInstance || !uvInstance.cookie || uvInstance.cookie.__astraSafe) return;
      uvInstance.cookie.__astraSafe = true;
      var origGetCookies = uvInstance.cookie.getCookies;
      uvInstance.cookie.getCookies = async function (db) {
        try {
          if (!db || typeof db.getAll !== 'function') {
            return typeof origGetCookies === 'function' ? await origGetCookies.call(this, db) : [];
          }
          var nowMs = Date.now();
          var all = await db.getAll('cookies');
          var kept = [];
          for (var i = 0; i < all.length; i++) {
            var r = all[i];
            if (!r || typeof r !== 'object') continue;
            var dirty = false;
            if (r.set !== undefined && !(r.set instanceof Date)) {
              var ds = new Date(r.set);
              r.set = isNaN(ds.getTime()) ? new Date(nowMs) : ds;
              dirty = true;
            }
            if (r.expires !== undefined && !(r.expires instanceof Date)) {
              var de = new Date(r.expires);
              if (isNaN(de.getTime())) delete r.expires;
              else r.expires = de;
              dirty = true;
            }
            if (r.maxAge !== undefined && typeof r.maxAge !== 'number') {
              var ma = Number(r.maxAge);
              if (Number.isFinite(ma)) r.maxAge = ma;
              else delete r.maxAge;
              dirty = true;
            }
            var expired = false;
            if (r.set instanceof Date && r.maxAge) {
              expired = r.set.getTime() + Number(r.maxAge) * 1000 < nowMs;
            } else if (r.expires instanceof Date) {
              expired = r.expires.getTime() < nowMs;
            }
            if (expired) {
              try { if (r.id !== undefined) await db.delete('cookies', r.id); } catch {}
              continue;
            }
            if (dirty) {
              try { await db.put('cookies', r); } catch {}
            }
            kept.push(r);
          }
          return kept;
        } catch {
          try {
            return typeof origGetCookies === 'function' ? await origGetCookies.call(this, db) : [];
          } catch {
            return [];
          }
        }
      };
    } catch {}
  }
};
`;
}

function buildUnifiedServiceWorkerScript() {
  const unityFixSnippet = `<script>(function(){if(window.__astraUnityFixDone)return;window.__astraUnityFixDone=true;function isUC(el){if(!el||!el.tagName||el.tagName!=='CANVAS')return false;var id=(el.id||'').toLowerCase();var p=el.parentElement;var pid=p&&p.id?p.id.toLowerCase():'';return id==='#canvas'||pid==='gamecontainer'||pid==='unitycontainer'||pid==='unity-container'||!!(el.closest&&el.closest('#gameContainer,#unityContainer,#unity-container'));}function syncUCS(el){if(!isUC(el))return;var cw=el.clientWidth||(el.parentElement?el.parentElement.clientWidth:0);var ch=el.clientHeight||(el.parentElement?el.parentElement.clientHeight:0);if(cw>100&&el.width!==cw)el.width=cw;if(ch>100&&el.height!==ch)el.height=ch;}if(window.HTMLCanvasElement&&HTMLCanvasElement.prototype.getContext){var oGC=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(){syncUCS(this);return oGC.apply(this,arguments);};}window.addEventListener('resize',function(){var c=document.querySelector('#gameContainer>canvas,#unityContainer>canvas,#unity-container>canvas');if(c)syncUCS(c);});})();</script><style id="astraUnityCanvasFix">#gameContainer>canvas,#unityContainer>canvas,#unity-container>canvas,canvas[id="#canvas"]{width:100%!important;height:100%!important;display:block!important;}</style>`;
  return `/* offline resource worker */
importScripts('/baremux/index.js');
importScripts('/scram/scramjet.all.js');
importScripts('/uv/uv.bundle.js');
importScripts('/uv/uv.config.js');
importScripts('/uv/uv.sw.js');

/* Scramjet 3's controller worker. It is a thin router — the page owns the
 * transport and does the fetching — and it only claims the prefix its own
 * controller registered, so Astra's /scramjet/ and /uv/ prefixes are
 * untouched. Its listener is registered before Astra's below so it wins. */
importScripts('/scram3/controller3.sw.js');
self.addEventListener('message', (event) => {
  try {
    if (event.data && event.data.type === 'astra-ping' && event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true, sw: 'proxy' });
    }
  } catch (e) {}
});

try {
  self.addEventListener('fetch', (event) => {
    try {
      if (self.$scramjetController && self.$scramjetController.shouldRoute(event)) {
        event.respondWith(self.$scramjetController.route(event));
      }
    } catch (e) {}
  });
} catch (e) {}

const { ScramjetServiceWorker } = $scramjetLoadWorker();
const scramjet = new ScramjetServiceWorker();
const uv = new UVServiceWorker();

/* Ultraviolet asks bare-mux for a transport it never receives in this worker, so
 * every page it handled ended on its own error screen. It now goes through the
 * server's /bare/ endpoint instead, which is a hop the browser can make anyway. */
async function astraBareFetch(remote, init) {
  const opts = init || {};
  const method = String(opts.method || 'GET').toUpperCase();
  const srcHeaders = opts.headers;
  const target = typeof remote === 'string' ? remote : (remote && remote.url) || String(remote || '');
  const targetUrl = new URL(target);
  const hopByHop = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'proxy-connection', 'host']);
  const headerObj = {};
  const entries = srcHeaders instanceof Headers ? srcHeaders.entries() : Object.entries(srcHeaders || {});
  for (const [k, v] of entries) {
    const lk = String(k || '').toLowerCase();
    if (!lk || hopByHop.has(lk)) continue;
    if (lk === 'content-length' && (method === 'GET' || method === 'HEAD')) continue;
    headerObj[k] = String(v);
  }
  headerObj.host = targetUrl.host;
  let body;
  if (method !== 'GET' && method !== 'HEAD' && opts.body) {
    try { body = await new Response(opts.body).arrayBuffer(); } catch { body = undefined; }
  }
  const outBareReqHdrs = { 'x-bare-url': target };
  const reqHdrJson = JSON.stringify(headerObj);
  if (reqHdrJson.length <= 3072) {
    outBareReqHdrs['x-bare-headers'] = reqHdrJson;
  } else {
    for (let si = 0, ci = 0; si < reqHdrJson.length; si += 3072, ci++) {
      outBareReqHdrs['x-bare-headers-' + ci] = ';' + reqHdrJson.slice(si, si + 3072);
    }
  }
  const res = await fetch('/bare/v3/', {
    method,
    headers: outBareReqHdrs,
    body,
    credentials: 'same-origin',
    cache: 'no-store'
  });
  let hdrStr = res.headers.get('x-bare-headers') || '';
  if (!hdrStr) {
    for (let hi = 0; res.headers.has('x-bare-headers-' + hi); hi++) {
      const part = res.headers.get('x-bare-headers-' + hi) || '';
      hdrStr += part.startsWith(';') ? part.slice(1) : part;
    }
  }
  let raw = {};
  try { raw = JSON.parse(hdrStr || '{}'); } catch {}
  const cleanedRaw = {};
  const outHeaders = new Headers();
  for (const name of Object.keys(raw)) {
    const lk = String(name || '').toLowerCase();
    // fetch() already decoded transfer/content encoding for res.body, so forwarding
    // content-encoding/content-length causes ERR_CONTENT_DECODING_FAILED on passthrough JS/CSS.
    if (lk === 'content-encoding' || lk === 'content-length' || lk === 'transfer-encoding') continue;
    const val = raw[name];
    cleanedRaw[name] = val;
    if (Array.isArray(val)) { for (const one of val) outHeaders.append(name, String(one)); }
    else outHeaders.set(name, String(val));
  }
  const rawStatus = Number(res.headers.get('x-bare-status') || res.status) || 200;
  const status = (rawStatus >= 200 && rawStatus <= 599) ? rawStatus : 200;
  const statusText = res.headers.get('x-bare-status-text') || '';
  const emptyBody = status === 204 || status === 205 || status === 304 || method === 'HEAD';
  const reply = new Response(emptyBody ? null : res.body, { status, statusText, headers: outHeaders });
  reply.rawHeaders = cleanedRaw;
  reply.rawResponse = res;
  try { reply.finalURL = res.headers.get('x-bare-url') || target; } catch {}
  return reply;
}
try { uv.bareClient = { fetch: astraBareFetch }; } catch {}

let astraAdblockEnabled = true;
let astraCapturedRoblosecurity = '';

// Scramjet nests its jar by domain and path, and the version shipped here also
// keeps a second copy on the fetch client. So walk whatever shape we get rather
// than assuming a flat list.
function findRoblosecurityInJarObj(obj, depth = 0) {
  if (!obj || depth > 6) return '';
  if (Array.isArray(obj)) {
    for (const entry of obj) {
      const hit = findRoblosecurityInJarObj(entry, depth + 1);
      if (hit) return hit;
    }
    return '';
  }
  if (typeof obj !== 'object') return '';
  const dom = String(obj.domain || obj.d || '').replace(/^\\./, '').toLowerCase();
  const nm = obj.name || obj.n;
  const val = obj.value || obj.v;
  if (nm === '.ROBLOSECURITY' && typeof val === 'string' && val && (!dom || dom === 'roblox.com' || dom.endsWith('.roblox.com'))) {
    return val;
  }
  for (const key of Object.keys(obj)) {
    if (key === 'domain' || key === 'path') continue;
    const hit = findRoblosecurityInJarObj(obj[key], depth + 1);
    if (hit) return hit;
  }
  return '';
}

function astraJarDumpText(jar) {
  if (!jar) return '';
  try {
    if (typeof jar.dump === 'function') return String(jar.dump() || '');
  } catch {}
  return '';
}
function saveAstraRoblosecurityCookie(val) {
  if (!val || typeof val !== 'string') return;
  const clean = val.trim();
  if (!clean) return;
  astraCapturedRoblosecurity = clean;
  try {
    const req = indexedDB.open('$astra_rbx', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(clean, 'cookie');
      } catch {}
    };
  } catch {}
}
function readIdbSafe(dbName, fn) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(dbName);
      let upgraded = false;
      req.onupgradeneeded = () => { upgraded = true; };
      req.onerror = () => resolve('');
      req.onsuccess = () => {
        const db = req.result;
        if (upgraded) {
          try { db.close(); indexedDB.deleteDatabase(dbName); } catch {}
          return resolve('');
        }
        fn(db, (v) => { try { db.close(); } catch {} resolve(v || ''); });
      };
    } catch { resolve(''); }
  });
}
async function readAstraRoblosecurityFromSwStores() {
  // A cookie Roblox set on a login response lives in the fetch client's jar, not
  // in the worker's own jar that the page messages write to. Check both, and only
  // fall back to the saved copy if neither has one right now.
  const jars = [];
  try { if (scramjet && scramjet.client && scramjet.client.cookieStore) jars.push(scramjet.client.cookieStore); } catch {}
  try { if (scramjet && scramjet.cookieStore) jars.push(scramjet.cookieStore); } catch {}
  for (const jar of jars) {
    try {
      const dumpText = astraJarDumpText(jar);
      if (dumpText) {
        const hit = findRoblosecurityInJarObj(JSON.parse(dumpText || '{}'));
        if (hit) { saveAstraRoblosecurityCookie(hit); return hit; }
      }
      if (jar.cookies) {
        const hit = findRoblosecurityInJarObj(jar.cookies);
        if (hit) { saveAstraRoblosecurityCookie(hit); return hit; }
      }
    } catch {}
  }
  if (astraCapturedRoblosecurity) return astraCapturedRoblosecurity;
  const fromAstra = await readIdbSafe('$astra_rbx', (db, done) => {
    try {
      if (!db.objectStoreNames.contains('kv')) return done('');
      const r = db.transaction('kv', 'readonly').objectStore('kv').get('cookie');
      r.onsuccess = () => done(typeof r.result === 'string' ? r.result : '');
      r.onerror = () => done('');
    } catch { done(''); }
  });
  if (fromAstra) return fromAstra;
  const fromSj = await readIdbSafe('$scramjet', (db, done) => {
    try {
      if (!db.objectStoreNames.contains('cookies')) return done('');
      const r = db.transaction('cookies', 'readonly').objectStore('cookies').get('cookies');
      r.onsuccess = () => done(findRoblosecurityInJarObj(r.result));
      r.onerror = () => done('');
    } catch { done(''); }
  });
  if (fromSj) return fromSj;
  const fromUv = await readIdbSafe('__op', (db, done) => {
    try {
      if (!db.objectStoreNames.contains('cookies')) return done('');
      const r = db.transaction('cookies', 'readonly').objectStore('cookies').getAll();
      r.onsuccess = () => done(findRoblosecurityInJarObj(r.result));
      r.onerror = () => done('');
    } catch { done(''); }
  });
  return fromUv || '';
}
const ASTRA_AD_HOSTS = ${JSON.stringify(getMergedAdHosts())};
const ASTRA_NEVER_BLOCK_SET = new Set(${JSON.stringify([...ASTRA_NEVER_BLOCK_HOSTS])});
const ASTRA_UNITY_FIX_SNIPPET = ${JSON.stringify(unityFixSnippet)};
const ASTRA_FRAME_FIX_SNIPPET = ${JSON.stringify(
    '<script data-astra-frame-fix="1">(function(){try{Object.defineProperty(window,"outerWidth",{get:function(){return window.innerWidth||1280;},configurable:true});Object.defineProperty(window,"outerHeight",{get:function(){return window.innerHeight||800;},configurable:true});Object.defineProperty(window,"frameElement",{get:function(){return null;},configurable:true});try{var origDom=Object.getOwnPropertyDescriptor(Document.prototype,"domain");if(origDom&&origDom.configurable){Object.defineProperty(Document.prototype,"domain",{configurable:true,get:function(){return origDom.get?origDom.get.call(this):location.hostname;},set:function(v){try{if(origDom.set)origDom.set.call(this,v);}catch(e){}}});}}catch(e){}}catch(e){}})();</script>'
  )};
let astraIdentitySpoof = { mode: 'mirror', userAgent: '', platform: '', touchPoints: 0 };
function buildIdentitySpoofSnippet() {
  if (!astraIdentitySpoof || astraIdentitySpoof.mode !== 'disguise' || !astraIdentitySpoof.userAgent) return '';
  const ua = JSON.stringify(String(astraIdentitySpoof.userAgent));
  const plat = JSON.stringify(String(astraIdentitySpoof.platform || 'Win32'));
  const tp = Number(astraIdentitySpoof.touchPoints || 0);
  return '<script data-astra-spoof="1">(function(){try{Object.defineProperty(navigator,"userAgent",{get:function(){return ' + ua + ';},configurable:true});Object.defineProperty(navigator,"platform",{get:function(){return ' + plat + ';},configurable:true});Object.defineProperty(navigator,"maxTouchPoints",{get:function(){return ' + tp + ';},configurable:true});}catch(e){}})();</script>';
}
const ASTRA_COSMETIC_ADBLOCK_SNIPPET = ${JSON.stringify(
    '<style id="astraAdCosmetic">ins.adsbygoogle,[id^="google_ads_iframe"],[id^="div-gpt-ad"],[data-google-query-id],iframe[src*="doubleclick"],iframe[src*="googlesyndication"],iframe[src*="adsterra"],iframe[src*="highperformanceformat"],iframe[src*="profitableratecpm"],iframe[src*="effectivegatecpm"],iframe[src*="exoclick"],iframe[src*="propeller"],iframe[src*="monetag"],iframe[src*="palmyap"],iframe[src*="tagivi"],iframe[width="728"][height="90"],iframe[width="300"][height="250"],iframe[width="160"][height="600"],iframe[width="468"][height="60"],iframe[width="320"][height="50"],[id^="taboola-"],.taboola_wrap,.OUTBRAIN,[data-widget-id*="taboola"],.mgbox,[id^="M"][id*="Composite"],[id*="floating_ad"],.sticky-ad,.vast-blocker,.vast-skip-button,.ad-overlay,.ad-banner,.ad-slot,.advertisement-banner,.adsbox,.exo-native-widget,.adsbyexoclick,a[href*="highperformanceformat"],a[href*="profitableratecpm"],a[href*="effectivegatecpm"],a[href*="adsterra"],a[href*="palmyap"],a[href*="tagivi"],a[href*="1win"],a[href*="1xbet"],a[href*="betwinner"]{display:none!important;visibility:hidden!important;height:0!important;min-height:0!important;pointer-events:none!important;}</style><script data-astra-cosmetic-adblock="1">(function(){if(window.__astraCosmeticShield)return;window.__astraCosmeticShield=true;var hosts=' +
      JSON.stringify(getMergedAdHosts()) +
      ';function isAdHref(u){if(!u||typeof u!=="string")return false;try{var x=new URL(u,location.href);var h=x.hostname.toLowerCase();return hosts.some(function(d){return h===d||h.endsWith("."+d);})||/(?:pop\\.js|popunder|pagead|adserver|clickadu|adsterra|highperformanceformat|profitableratecpm|effectivegatecpm|palmyap|tagivi|exoclick|monetag|propeller|vast|vpaid|1xbet|1win|betwinner|chaturbate|stripchat|bongacams|livejasmin|camsoda)/i.test(u);}catch(e){return false;}}try{if(window.Notification){Notification.requestPermission=function(){return Promise.resolve("denied");};}}catch(e){}function fakePopWin(u){return {closed:false,close:function(){},focus:function(){},blur:function(){},postMessage:function(){},opener:null,location:{href:String(u||""),replace:function(){},assign:function(){}},document:{write:function(){},writeln:function(){},open:function(){},close:function(){}}};}var safeOpen=function(u,t,f){if(!u||isAdHref(u))return fakePopWin(u);try{var resolved=new URL(String(u),location.href).href;if(t==="_self"){location.assign(resolved);return fakePopWin(resolved);}if(window.self!==window.top&&/^https?:/i.test(resolved)){window.parent.postMessage({type:"astra-open-tab",url:resolved},location.origin);return fakePopWin(resolved);}}catch(e){}return fakePopWin(u);};try{Object.defineProperty(window,"open",{configurable:true,get:function(){return safeOpen;},set:function(){}});}catch(e){try{window.open=safeOpen;}catch(e2){}}try{var origAClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){var h=this.getAttribute("href")||this.href||"";if(isAdHref(h))return;return origAClick.apply(this,arguments);};}catch(e){}function isTrapOverlay(el){if(!el||el.nodeType!==1)return false;var tag=el.tagName;if(tag!=="DIV"&&tag!=="A"&&tag!=="SPAN"&&tag!=="SECTION")return false;if(el.querySelector&&el.querySelector("video,audio,button,input,select,textarea,canvas"))return false;var cs=getComputedStyle(el);if(cs.pointerEvents==="none")return false;if(cs.position!=="fixed"&&cs.position!=="absolute")return false;var r=el.getBoundingClientRect();if(r.width<160||r.height<90)return false;var z=parseInt(cs.zIndex||"0",10);var op=parseFloat(cs.opacity||"1");var bg=cs.backgroundColor||"";var isClear=(op<=0.18||bg==="transparent"||bg==="rgba(0, 0, 0, 0)");var noTxt=!el.innerText||el.innerText.trim().length===0;var coverView=(r.width>=window.innerWidth*0.65&&r.height>=window.innerHeight*0.65);return (noTxt&&isClear&&(z>=40||coverView||(tag==="A"&&el.target==="_blank")));}function rIsEmpty(a){return !a.innerText||a.innerText.trim().length===0;}["pointerdown","mousedown","click","auxclick","touchend"].forEach(function(evtName){window.addEventListener(evtName,function(ev){try{var t=ev.target;if(isTrapOverlay(t)){ev.preventDefault();ev.stopPropagation();t.remove();return;}var a=t&&t.closest?t.closest("a[href]"):null;if(a){var hr=a.getAttribute("href")||"";var hasAdImg=!!(a.querySelector&&a.querySelector("img[src*=\\".gif\\"]"));if(isAdHref(hr)||hasAdImg||(a.target==="_blank"&&rIsEmpty(a))){ev.preventDefault();ev.stopPropagation();a.remove();return;}if(evtName==="click"&&a.target==="_blank"&&window.self!==window.top){if(ev.ctrlKey||ev.metaKey||ev.button===1){ev.preventDefault();ev.stopPropagation();try{window.parent.postMessage({type:"astra-open-tab",url:a.href},location.origin);}catch(e){}}else{a.target="_self";}}}}catch(e){}},true);});setInterval(function(){try{if(document.hidden||!document.body)return;var blanks=document.querySelectorAll("a[target=\\"_blank\\"]>img[src*=\\".gif\\"]");for(var j=0;j<blanks.length;j++){if(blanks[j].parentElement)blanks[j].parentElement.remove();}}catch(e){}},3000);})();</script>'
  )};
const ASTRA_YT_ADBLOCK_SNIPPET = ${JSON.stringify(
    '<style id="astraYtAdShield">.ytp-ad-overlay-container,.ytp-ad-module,.ytp-ad-player-overlay,ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-display-ad-renderer,ytd-statement-banner-renderer,ytd-promoted-sparkles-web-renderer,.ytd-banner-promo-renderer,#masthead-ad,#player-ads,ytd-companion-slot-renderer,ytm-promoted-sparkles-web-renderer,ytm-companion-ad-renderer{display:none!important;}</style><script data-astra-yt-adblock="1">(function(){if(window.__astraYtAdShield)return;window.__astraYtAdShield=true;var wasAd=false;setInterval(function(){try{var p=document.querySelector(".html5-video-player");var v=document.querySelector("video");var sk=document.querySelector(".ytp-ad-skip-button,.ytp-skip-ad-button,.ytp-ad-skip-button-modern,.ytp-ad-skip-button-slot button");if(sk)sk.click();var adOn=!!(p&&p.classList.contains("ad-showing"));if(adOn&&v){wasAd=true;v.muted=true;try{v.playbackRate=16;}catch(e){}if(isFinite(v.duration)&&v.duration>0){v.currentTime=Math.max(0,v.duration-0.1);}}else if(wasAd&&!adOn&&v){wasAd=false;v.muted=false;try{v.playbackRate=1;}catch(e){}}}catch(e){}},250);})();</script>'
  )};

function astraXorDecode(str) {
  try {
    const dec = decodeURIComponent(String(str || ''));
    let out = '';
    for (let i = 0; i < dec.length; i++) {
      out += i % 2 === 1 ? String.fromCharCode(dec.charCodeAt(i) ^ 2) : dec[i];
    }
    return out;
  } catch {
    return '';
  }
}

function decodeProxiedUrlStr(urlStr) {
  try {
    const s = String(urlStr || '');
    if (!s) return '';
    const scramPrefixPath = (typeof scramjet !== 'undefined' && scramjet && scramjet.config && scramjet.config.prefix) || '/scramjet/';
    const scramBase = location.origin + scramPrefixPath;
    if (s.startsWith(scramBase)) {
      const tail = s.slice(scramBase.length).split('#')[0];
      if (/^(?:hvtrs8|hvvr)/i.test(tail)) return astraXorDecode(tail);
      const dec = decodeURIComponent(tail);
      return /^https?:\\/\\//i.test(dec) ? dec : '';
    }
    if (typeof __uv$config !== 'undefined' && __uv$config && __uv$config.prefix && typeof __uv$config.decodeUrl === 'function') {
      const uvBase = location.origin + __uv$config.prefix;
      if (s.startsWith(uvBase)) {
        const tail = s.slice(uvBase.length).split('#')[0];
        const dec = __uv$config.decodeUrl(tail);
        return /^https?:\\/\\//i.test(dec) ? dec : '';
      }
    }
  } catch {}
  return '';
}

function normalizeTargetKey(uStr) {
  try {
    const u = new URL(String(uStr || ''));
    u.hash = '';
    return u.href;
  } catch {
    return String(uStr || '');
  }
}

function isLocalOriginUrl(uStr) {
  const s = String(uStr || '');
  if (!s) return false;
  if (typeof location !== 'undefined' && location.origin && s.startsWith(location.origin)) return true;
  return /^https?:\\/\\/(?:127\\.0\\.0\\.1|localhost)(?::\\d+)?(?:\\/|$)/i.test(s);
}

const pendingCtxByUrl = new Map();
function pushPendingCtx(urlKey, ctx) {
  if (!urlKey || !ctx) return null;
  let q = pendingCtxByUrl.get(urlKey);
  if (!q) {
    q = [];
    pendingCtxByUrl.set(urlKey, q);
  }
  const entry = { ctx };
  q.push(entry);
  return entry;
}
function takePendingCtx(urlKey) {
  const q = pendingCtxByUrl.get(urlKey);
  if (!q || q.length === 0) return null;
  const entry = q.shift();
  if (q.length === 0) pendingCtxByUrl.delete(urlKey);
  return entry ? entry.ctx : null;
}
function removePendingCtx(urlKey, entry) {
  if (!urlKey || !entry) return;
  const q = pendingCtxByUrl.get(urlKey);
  if (!q) return;
  const idx = q.indexOf(entry);
  if (idx !== -1) q.splice(idx, 1);
  if (q.length === 0) pendingCtxByUrl.delete(urlKey);
}

const swClientCtxCache = new Map();
async function getUpstreamContext(event) {
  try {
    const ref = event && event.request ? (event.request.referrer || '') : '';
    const decRef = decodeProxiedUrlStr(ref);
    if (decRef) {
      const ctx = { ref: decRef, origin: new URL(decRef).origin };
      if (event.clientId) {
        if (swClientCtxCache.size > 250) swClientCtxCache.clear();
        swClientCtxCache.set(event.clientId, ctx);
      }
      return ctx;
    }
    const cid = event && event.clientId ? event.clientId : '';
    if (cid) {
      const hit = swClientCtxCache.get(cid);
      if (hit) return hit;
    }
    if (cid && self.clients && typeof self.clients.get === 'function') {
      const client = await self.clients.get(cid);
      const clientUrl = client && client.url ? client.url : '';
      const decClient = decodeProxiedUrlStr(clientUrl);
      if (decClient) {
        const ctx = { ref: decClient, origin: new URL(decClient).origin };
        if (swClientCtxCache.size > 250) swClientCtxCache.clear();
        swClientCtxCache.set(cid, ctx);
        return ctx;
      }
    }
  } catch {}
  return null;
}

function notifyAstraAdBlocked(urlStr) {
  try {
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cls) => {
      for (const c of cls) {
        try { c.postMessage({ type: 'astra-ad-blocked', count: 1, url: urlStr || '' }); } catch {}
      }
    }).catch(() => {});
  } catch {}
}

const ASTRA_AD_HOST_SET = new Set(ASTRA_AD_HOSTS);
let astraUblockDomainSet = new Set();
let astraUblockLoadPromise = null;
function ensureUblockRulesLoaded() {
  if (astraUblockDomainSet.size > 0) return Promise.resolve();
  if (!astraUblockLoadPromise) {
    astraUblockLoadPromise = fetch(location.origin + '/api/adblock/rules')
      .then((r) => (r.ok ? r.text() : ''))
      .then((txt) => {
        if (txt) {
          const s = new Set();
          for (const line of txt.split('\\n')) {
            const h = line.trim();
            if (h && !ASTRA_NEVER_BLOCK_SET.has(h)) s.add(h);
          }
          if (s.size > 0) astraUblockDomainSet = s;
        }
      })
      .catch(() => {})
      .finally(() => { astraUblockLoadPromise = null; });
  }
  return astraUblockLoadPromise;
}
function isSwHostInSet(host, set) {
  if (!host || !set || !set.size) return false;
  const parts = host.split('.');
  for (let i = 0; i <= parts.length - 2; i++) {
    if (set.has(parts.slice(i).join('.'))) return true;
  }
  return set.has(host);
}

function createBlockedAdResponse(urlStr, isBare, dest) {
  let body = '';
  let status = 204;
  let ct = 'text/plain; charset=utf-8';
  const low = String(urlStr || '').toLowerCase();
  if (dest === 'iframe') {
    body = '<!doctype html><html><body style="margin:0;background:transparent"></body></html>';
    status = 200;
    ct = 'text/html; charset=utf-8';
  } else if (dest === 'script' || /\\.m?js(?:$|\\?)|\\/pop(?:\\.min)?\\.js$|\\/prebid|\\/adsbygoogle|\\/pubads|\\/popunder|\\/ima3|\\/onclick/i.test(low)) {
    body = '/* blocked by astra ublock */';
    status = 200;
    ct = 'application/javascript; charset=utf-8';
  } else if (dest === 'style' || /\\.css(?:$|\\?)/i.test(low)) {
    body = '/* blocked by astra ublock */';
    status = 200;
    ct = 'text/css; charset=utf-8';
  } else if (/\\/vast|\\/vmap|vast\\.xml|vmap\\.xml/i.test(low)) {
    body = '<VAST version="3.0"/>';
    status = 200;
    ct = 'application/xml; charset=utf-8';
  } else if (/\\.json(?:$|\\?)|\\/api\\/stats\\/|\\/player\\/ad_break|\\/get_midroll/i.test(low)) {
    body = '{}';
    status = 200;
    ct = 'application/json; charset=utf-8';
  }
  const headers = new Headers({ 'content-type': ct, 'access-control-allow-origin': '*' });
  const r = new Response(status === 204 ? null : body, { status, statusText: status === 204 ? 'No Content' : 'OK', headers });
  if (isBare) {
    r.rawHeaders = { 'content-type': ct, 'access-control-allow-origin': '*' };
    r.finalURL = String(urlStr || '');
  }
  return r;
}

function patchBareClientInstance(client) {
  if (!client || client.__astraPatched || typeof client.fetch !== 'function') return;
  client.__astraPatched = true;
  const origFetch = client.fetch.bind(client);
  client.fetch = async function patchedBareFetch(remote, init) {
    let nextInit = init;
    const rawTargetStr = String(remote || '');
    if (astraAdblockEnabled && isAdBlockedTarget(rawTargetStr)) {
      notifyAstraAdBlocked(rawTargetStr);
      return createBlockedAdResponse(rawTargetStr, true);
    }
    try {
      const targetStr = rawTargetStr;
      const targetKey = normalizeTargetKey(targetStr);
      const ctx = takePendingCtx(targetKey);
      const targetUrl = new URL(targetStr);
      const reqHeadersObj = {};
      const srcHeaders = init && init.headers;
      if (srcHeaders) {
        const entries = srcHeaders instanceof Headers ? srcHeaders.entries() : Object.entries(srcHeaders);
        for (const [k, v] of entries) {
          reqHeadersObj[k] = v;
        }
      }
      const getHeaderCI = (name) => {
        const lower = name.toLowerCase();
        for (const k of Object.keys(reqHeadersObj)) {
          if (k.toLowerCase() === lower) return String(reqHeadersObj[k] || '');
        }
        return '';
      };
      const setHeaderCI = (name, val) => {
        const lower = name.toLowerCase();
        for (const k of Object.keys(reqHeadersObj)) {
          if (k.toLowerCase() === lower) delete reqHeadersObj[k];
        }
        if (val !== null && val !== undefined && val !== '') {
          reqHeadersObj[lower] = String(val);
        }
      };

      let curRef = getHeaderCI('referer');
      if (curRef && isLocalOriginUrl(curRef)) {
        const unwrapped = decodeProxiedUrlStr(curRef);
        curRef = unwrapped || '';
      }
      if (!curRef && ctx && ctx.ref) {
        curRef = ctx.ref;
      }
      if (curRef) {
        try {
          const refUrlObj = new URL(curRef);
          if (refUrlObj.origin !== targetUrl.origin) {
            curRef = refUrlObj.origin + '/';
          }
        } catch {}
        setHeaderCI('referer', curRef);
      }

      let curOrigin = getHeaderCI('origin');
      if (curOrigin && isLocalOriginUrl(curOrigin)) {
        const unwrappedOrig = decodeProxiedUrlStr(curOrigin);
        if (unwrappedOrig) {
          try { curOrigin = new URL(unwrappedOrig).origin; } catch { curOrigin = ''; }
        } else {
          curOrigin = (ctx && ctx.origin) || '';
        }
      }
      const sfMode = getHeaderCI('sec-fetch-mode').toLowerCase();
      const method = String((init && init.method) || 'GET').toUpperCase();
      if (
        !curOrigin &&
        ((method !== 'GET' && method !== 'HEAD') ||
          (sfMode === 'cors' && ctx && ctx.origin && ctx.origin !== targetUrl.origin))
      ) {
        curOrigin = (ctx && ctx.origin) || targetUrl.origin;
      }
      if (curOrigin) {
        setHeaderCI('origin', curOrigin);
      } else {
        setHeaderCI('origin', '');
      }

      if (curRef) {
        try {
          const refOrigin = new URL(curRef).origin;
          const computedSite = refOrigin === targetUrl.origin ? 'same-origin' : 'cross-site';
          const curSite = getHeaderCI('sec-fetch-site').toLowerCase();
          if (!curSite || curSite !== computedSite) {
            setHeaderCI('sec-fetch-site', computedSite);
          }
        } catch {}
      }

      if (astraIdentitySpoof && astraIdentitySpoof.mode === 'disguise' && astraIdentitySpoof.userAgent) {
        setHeaderCI('user-agent', String(astraIdentitySpoof.userAgent));
      }
      nextInit = Object.assign({}, init || {}, { headers: reqHeadersObj });
      try {
        const th = targetUrl.hostname.toLowerCase();
        if (th === 'roblox.com' || th.endsWith('.roblox.com')) {
          const outCookie = getHeaderCI('cookie');
          const m = outCookie && outCookie.match(/(?:^|[;,\\s])\\.ROBLOSECURITY=([^;\\s]+)/);
          if (m && m[1]) saveAstraRoblosecurityCookie(decodeURIComponent(m[1]));
        }
      } catch {}
    } catch {}
    const resp = await origFetch(remote, nextInit);
    try {
      const targetStr = String((resp && resp.finalURL) || remote || '');
      const u = new URL(targetStr);
      const th = u.hostname.toLowerCase();
      if (th === 'roblox.com' || th.endsWith('.roblox.com')) {
        try {
          const scList = [];
          if (resp && resp.rawHeaders && typeof resp.rawHeaders === 'object') {
            for (const [hk, hv] of Object.entries(resp.rawHeaders)) {
              if (String(hk).toLowerCase() === 'set-cookie') {
                if (Array.isArray(hv)) scList.push(...hv);
                else if (hv) scList.push(String(hv));
              }
            }
          }
          if (resp && resp.headers) {
            if (typeof resp.headers.getSetCookie === 'function') {
              scList.push(...resp.headers.getSetCookie());
            } else {
              const gsc = resp.headers.get('set-cookie');
              if (gsc) scList.push(gsc);
            }
          }
          for (const entry of scList) {
            const m = String(entry || '').match(/(?:^|[;,\\s])\\.ROBLOSECURITY=([^;\\s]+)/);
            if (m && m[1]) saveAstraRoblosecurityCookie(decodeURIComponent(m[1]));
          }
        } catch {}
      }
      const origCt = (resp.headers.get('content-type') || '').toLowerCase();
      if (astraAdblockEnabled && /youtubei\\/v1\\/player/i.test(targetStr) && origCt.includes('json')) {
        try {
          const data = await resp.clone().json();
          if (data && typeof data === 'object' && (data.adPlacements || data.playerAds || data.adSlots)) {
            delete data.adPlacements;
            delete data.playerAds;
            delete data.adSlots;
            notifyAstraAdBlocked(targetStr);
            const headers = new Headers(resp.headers);
            headers.delete('content-length');
            const rawHeaders = Object.assign({}, resp.rawHeaders || {});
            delete rawHeaders['content-length'];
            delete rawHeaders['Content-Length'];
            const cleaned = new Response(JSON.stringify(data), {
              status: resp.status,
              statusText: resp.statusText,
              headers
            });
            cleaned.rawHeaders = rawHeaders;
            cleaned.rawResponse = resp.rawResponse;
            cleaned.finalURL = resp.finalURL;
            return cleaned;
          }
        } catch {}
      }
      const isRawHost = /(?:^|\\.)(raw\\.githubusercontent\\.com|gist\\.githubusercontent\\.com|githack\\.com)$/i.test(u.hostname);
      if (isRawHost && (!origCt || origCt.includes('text/plain'))) {
        let newCt = '';
        if (/\\.html?$/i.test(u.pathname)) newCt = 'text/html; charset=utf-8';
        else if (/\\.css$/i.test(u.pathname)) newCt = 'text/css; charset=utf-8';
        else if (/\\.m?js$/i.test(u.pathname)) newCt = 'application/javascript; charset=utf-8';
        if (newCt) {
          const headers = new Headers(resp.headers);
          headers.set('content-type', newCt);
          const rawHeaders = Object.assign({}, resp.rawHeaders || {});
          for (const k of Object.keys(rawHeaders)) {
            if (k.toLowerCase() === 'content-type') delete rawHeaders[k];
          }
          rawHeaders['content-type'] = newCt;
          const patched = new Response(resp.body, {
            status: resp.status,
            statusText: resp.statusText,
            headers
          });
          patched.rawHeaders = rawHeaders;
          patched.rawResponse = resp.rawResponse;
          patched.finalURL = resp.finalURL;
          return patched;
        }
      }
    } catch {}
    return resp;
  };
}

patchBareClientInstance(scramjet && scramjet.client);
patchBareClientInstance(uv && uv.bareClient);

function isAdBlockedTarget(urlStr, isNav = false) {
  if (!astraAdblockEnabled || !urlStr) return false;
  try {
    const u = new URL(urlStr);
    const h = u.hostname.toLowerCase();
    if (ASTRA_NEVER_BLOCK_SET.has(h)) return false;
    if (isSwHostInSet(h, ASTRA_AD_HOST_SET)) return true;
    if (!isNav && isSwHostInSet(h, astraUblockDomainSet)) return true;
    const p = u.pathname || '';
    if ((h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtube-nocookie.com' || h.endsWith('.youtube-nocookie.com')) &&
        /(?:^\\/pagead\\/|^\\/ptracking|^\\/api\\/stats\\/(?:ads|atr)|^\\/youtubei\\/v1\\/player\\/ad_break|^\\/get_midroll_info)/i.test(p)) {
      return true;
    }
    if (/(?:\\/pop(?:\\.min)?\\.js$|\\/gpt\\/pubads_impl|\\/pagead\\/js\\/adsbygoogle|\\/pagead\\/show_ads|\\/prebid(?:[.-][^/]*)?\\.js|\\/popunder(?:[.-][^/]*)?\\.js|\\/vast(?:\\d)?\\.xml|\\/vmap(?:\\.xml)?|\\/ima3(?:\\.js)?|\\/vpaid|\\/preroll|\\/ad[-_]?tag|\\/adserver\\/|\\/onclick\\.js)/i.test(p)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function maybePatchProxiedHtml(event, res) {
  try {
    if (!res || res.status < 200 || res.status >= 300) return res;
    const dest = event && event.request ? event.request.destination : '';
    if (dest !== 'iframe' && dest !== 'document') return res;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const isHtmlCt = ct.includes('text/html');
    const isPlain = !ct || ct.includes('text/plain');
    if (!isHtmlCt && !isPlain) return res;
    const text = await res.clone().text();
    const looksHtml = isHtmlCt || /<\\s*(?:!doctype|html|head|body|link|script|div)[\\s>]/i.test(text.slice(0, 512));
    if (!looksHtml) return res;
    const isUnity = /gameContainer|unityContainer|unity-container|UnityLoader/i.test(text);
    const decTarget = decodeProxiedUrlStr((event && event.request && event.request.url) || '');
    const isYt = astraAdblockEnabled && /(?:youtube\\.com|youtube-nocookie\\.com|youtu\\.be)/i.test(decTarget);
    const injectPayload = ASTRA_FRAME_FIX_SNIPPET + buildIdentitySpoofSnippet() + (isUnity ? ASTRA_UNITY_FIX_SNIPPET : '') + (astraAdblockEnabled ? ASTRA_COSMETIC_ADBLOCK_SNIPPET : '') + (isYt ? ASTRA_YT_ADBLOCK_SNIPPET : '');
    let patched = text;
    if (/<\\/head>/i.test(text)) {
      patched = text.replace(/<\\/head>/i, injectPayload + '</head>');
    } else if (/<\\/body>/i.test(text)) {
      patched = text.replace(/<\\/body>/i, injectPayload + '</body>');
    } else {
      patched = injectPayload + text;
    }
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    if (!isHtmlCt) headers.set('content-type', 'text/html; charset=utf-8');
    return new Response(patched, { status: res.status, statusText: res.statusText, headers });
  } catch {
    return res;
  }
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

let scramjetLoadPromise = null;
let scramjetFullyInitialized = false;

async function ensureScramjetSwLoaded() {
  if (scramjetFullyInitialized && scramjet.config) {
    patchBareClientInstance(scramjet.client);
    return;
  }
  if (!scramjetLoadPromise) {
    scramjetLoadPromise = (async () => {
      try {
        scramjet.config = null;
        await scramjet.loadConfig();
        if (scramjet.config) scramjetFullyInitialized = true;
        patchBareClientInstance(scramjet.client);
      } finally {
        scramjetLoadPromise = null;
      }
    })();
  }
  await scramjetLoadPromise;
}

self.addEventListener('message', (event) => {
  if (event && event.data && event.data.type === 'astra-adblock') {
    astraAdblockEnabled = !!event.data.enabled;
  } else if (event && event.data && event.data.type === 'astra-identity') {
    astraIdentitySpoof = {
      mode: event.data.mode === 'disguise' ? 'disguise' : 'mirror',
      userAgent: String(event.data.userAgent || ''),
      platform: String(event.data.platform || 'Win32'),
      touchPoints: Number(event.data.touchPoints || 0)
    };
  } else if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event && event.data && event.data.type === 'CLAIM_CLIENTS') {
    try { self.clients.claim(); } catch {}
  } else if (event && event.data && event.data.type === 'astra-get-roblox-cookie' && event.ports && event.ports[0]) {
    event.waitUntil((async () => {
      try {
        const cookie = await readAstraRoblosecurityFromSwStores();
        event.ports[0].postMessage({ cookie: cookie || '' });
      } catch {
        event.ports[0].postMessage({ cookie: '' });
      }
    })());
  }
});

async function handleRequest(event) {
  const reqUrl = event && event.request ? (event.request.url || '') : '';
  if (reqUrl.startsWith(location.origin + '/api/adblock/rules')) {
    return await fetch(event.request);
  }
  if (astraUblockDomainSet.size === 0) {
    ensureUblockRulesLoaded();
  }
  const isScramjetReq =
    reqUrl.startsWith(location.origin + '/scramjet/') ||
    reqUrl.startsWith(location.origin + '/scram/scramjet.wasm.wasm');
  const isUvReq = reqUrl.startsWith(location.origin + __uv$config.prefix);
  if (!isScramjetReq && !isUvReq) {
    if (reqUrl && !reqUrl.startsWith(location.origin) && /^https?:\\/\\//i.test(reqUrl) && event.request.mode !== 'navigate') {
      if (isAdBlockedTarget(reqUrl)) {
        notifyAstraAdBlocked(reqUrl);
        return createBlockedAdResponse(reqUrl, false, event.request.destination);
      }
      try {
        const leakCtx = await getUpstreamContext(event);
        if (leakCtx && leakCtx.ref) {
          let bare = (uv && uv.bareClient) || (scramjet && scramjet.client);
          if (!bare) {
            try { await ensureScramjetSwLoaded(); } catch {}
            bare = (scramjet && scramjet.client) || (uv && uv.bareClient);
          }
          if (bare) {
            patchBareClientInstance(bare);
            const method = (event.request.method || 'GET').toUpperCase();
            if (method === 'OPTIONS') {
              const reqOrigin = event.request.headers.get('origin') || location.origin;
              return new Response(null, {
                status: 204,
                headers: {
                  'access-control-allow-origin': event.request.credentials === 'include' ? reqOrigin : '*',
                  'access-control-allow-credentials': 'true',
                  'access-control-allow-methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
                  'access-control-allow-headers': '*',
                  'access-control-max-age': '86400'
                }
              });
            }
            let fwdRef = leakCtx.ref;
            try {
              const refUrlObj = new URL(leakCtx.ref);
              const tgtUrlObj = new URL(reqUrl);
              if (refUrlObj.origin !== tgtUrlObj.origin) {
                fwdRef = refUrlObj.origin + '/';
              }
            } catch {}
            const fwdHeaders = {
              referer: fwdRef,
              'user-agent': (typeof navigator !== 'undefined' && navigator.userAgent) || 'Mozilla/5.0'
            };
            const acceptHdr = event.request.headers.get('accept');
            if (acceptHdr) fwdHeaders.accept = acceptHdr;
            const rangeHdr = event.request.headers.get('range');
            if (rangeHdr) fwdHeaders.range = rangeHdr;
            if (event.request.mode === 'cors' || (method !== 'GET' && method !== 'HEAD')) {
              fwdHeaders.origin = leakCtx.origin;
            }
            try {
              const targetOrigin = new URL(reqUrl).origin;
              fwdHeaders['sec-fetch-site'] = leakCtx.origin === targetOrigin ? 'same-origin' : 'cross-site';
            } catch {}
            let bodyBuf = undefined;
            if (method !== 'GET' && method !== 'HEAD') {
              try { bodyBuf = await event.request.arrayBuffer(); } catch {}
            }
            const bareRes = await bare.fetch(reqUrl, {
              method,
              headers: fwdHeaders,
              body: bodyBuf && bodyBuf.byteLength ? bodyBuf : undefined,
              redirect: 'follow'
            });
            const outHeaders = new Headers(bareRes.headers);
            const acaoOrigin = event.request.credentials === 'include' ? location.origin : '*';
            outHeaders.set('access-control-allow-origin', acaoOrigin);
            if (event.request.credentials === 'include') {
              outHeaders.set('access-control-allow-credentials', 'true');
            }
            outHeaders.set('access-control-allow-methods', 'GET, HEAD, POST, OPTIONS');
            outHeaders.set('access-control-allow-headers', '*');
            outHeaders.set('access-control-expose-headers', '*');
            outHeaders.delete('content-security-policy');
            outHeaders.delete('content-security-policy-report-only');
            outHeaders.delete('x-frame-options');
            const nullBodyStatus = bareRes.status === 204 || bareRes.status === 205 || bareRes.status === 304 || method === 'HEAD';
            return new Response(nullBodyStatus ? null : bareRes.body, {
              status: bareRes.status,
              statusText: bareRes.statusText,
              headers: outHeaders
            });
          }
        }
      } catch {}
    }
    return await fetch(event.request);
  }
  try {
    if (isScramjetReq) {
      try {
        await ensureScramjetSwLoaded();
      } catch {}
      const scramPrefixPath = (scramjet.config && scramjet.config.prefix) || '/scramjet/';
      const scramPrefix = location.origin + scramPrefixPath;
      if (reqUrl.startsWith(scramPrefix)) {
        const rawTail = reqUrl.slice(scramPrefix.length).split('#')[0];
        if (/^(?:hvtrs8|hvvr)/i.test(rawTail)) {
          const healed = astraXorDecode(rawTail);
          if (/^https?:\\/\\//i.test(healed)) {
            let normHealed = healed;
            try { normHealed = new URL(healed).href; } catch {}
            return Response.redirect(scramPrefix + encodeURIComponent(normHealed), 302);
          }
        }
      }
    }
    if (isScramjetReq && scramjet.config && scramjet.route(event)) {
      const prefixBase = location.origin + scramjet.config.prefix;
      let decodedTarget = '';
      if (reqUrl.startsWith(prefixBase)) {
        try {
          const d = decodeURIComponent(reqUrl.slice(prefixBase.length).split('#')[0]);
          if (/^https?:\\/\\//i.test(d)) {
            decodedTarget = d;
            if (
              (event.request.mode === 'navigate' || event.request.destination === 'iframe' || event.request.destination === 'document') &&
              typeof __uv$config !== 'undefined' && __uv$config && typeof __uv$config.encodeUrl === 'function'
            ) {
              try {
                const th = new URL(d).hostname.toLowerCase();
                if (th === 'tiktok.com' || th.endsWith('.tiktok.com') || th === 'tiktokv.com' || th.endsWith('.tiktokv.com')) {
                  return Response.redirect(location.origin + __uv$config.prefix + __uv$config.encodeUrl(d), 302);
                }
              } catch {}
            }
            if (isAdBlockedTarget(d, event.request.mode === 'navigate' || event.request.destination === 'document')) {
              notifyAstraAdBlocked(d);
              return event.request.mode === 'navigate'
                ? new Response(null, { status: 204 })
                : createBlockedAdResponse(d, false, event.request.destination);
            }
          }
        } catch {}
      }
      const targetKey = decodedTarget ? normalizeTargetKey(decodedTarget) : '';
      const upstreamCtx = targetKey ? await getUpstreamContext(event) : null;
      const pendingEntry = targetKey && upstreamCtx ? pushPendingCtx(targetKey, upstreamCtx) : null;
      let res;
      try {
        res = await scramjet.fetch(event);
      } finally {
        removePendingCtx(targetKey, pendingEntry);
      }
      return await maybePatchProxiedHtml(event, res);
    }
    if (isUvReq && uv.route(event)) {
      const prefixBase = location.origin + __uv$config.prefix;
      let decodedTarget = '';
      if (reqUrl.startsWith(prefixBase)) {
        try {
          const d = __uv$config.decodeUrl(reqUrl.slice(prefixBase.length).split('#')[0]);
          if (/^https?:\\/\\//i.test(d)) {
            decodedTarget = d;
            if (event.request.mode === 'navigate' || event.request.destination === 'iframe' || event.request.destination === 'document') {
              try {
                const tu = new URL(d);
                if ((tu.hostname.toLowerCase() === 'tiktok.com' || tu.hostname.toLowerCase() === 'www.tiktok.com') && tu.pathname === '/404' && tu.searchParams.has('fromUrl')) {
                  return Response.redirect(prefixBase + __uv$config.encodeUrl('https://www.tiktok.com/'), 302);
                }
              } catch {}
            }
            if (isAdBlockedTarget(d, event.request.mode === 'navigate' || event.request.destination === 'document')) {
              notifyAstraAdBlocked(d);
              return event.request.mode === 'navigate'
                ? new Response(null, { status: 204 })
                : createBlockedAdResponse(d, false, event.request.destination);
            }
          }
        } catch {}
      }
      const targetKey = decodedTarget ? normalizeTargetKey(decodedTarget) : '';
      const upstreamCtx = targetKey ? await getUpstreamContext(event) : null;
      const pendingEntry = targetKey && upstreamCtx ? pushPendingCtx(targetKey, upstreamCtx) : null;
      let res;
      try {
        res = await uv.fetch(event);
      } finally {
        removePendingCtx(targetKey, pendingEntry);
      }
      return await maybePatchProxiedHtml(event, res);
    }
  } catch (err) {
    console.error('[Astra SW Error]', err);
  }
  return await fetch(event.request);
}

self.addEventListener('fetch', (event) => {
  event.respondWith(handleRequest(event));
});
`;
}

function fetchJsonWithTimeout(targetUrl, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36',
          Accept: 'application/json,text/plain,*/*'
        },
        timeout: timeoutMs
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          const next = safeJoinUrl(res.headers.location, targetUrl);
          if (!next) return reject(new Error('bad redirect'));
          return fetchJsonWithTimeout(next, timeoutMs).then(resolve, reject);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode));
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          try {
            resolve(JSON.parse(raw));
          } catch (e) {
            try {
              resolve(JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')));
            } catch {
              reject(e);
            }
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Timeout'));
    });
    req.on('error', reject);
  });
}

// Roblox charts: the explore API's get-sorts call already carries every chart
// with its full game list, so one request gets everything. Cached in memory so
// the page never waits on Roblox twice within a few minutes.
const ROBLOX_CHARTS_CACHE = { at: 0, data: null };
// universeId -> { at, url } so the page's <img> tags never call Roblox directly
const ROBLOX_ICON_CACHE = new Map();
function robloxChartsFromSorts(json) {
  const sorts = Array.isArray(json && json.sorts) ? json.sorts : [];
  const charts = [];
  for (const s of sorts) {
    if (!s || s.contentType !== 'Games') continue;
    const games = (Array.isArray(s.games) ? s.games : [])
      .filter((g) => g && g.rootPlaceId)
      .slice(0, 30)
      .map((g) => ({
        name: g.name || 'Untitled experience',
        placeId: g.rootPlaceId,
        universeId: g.universeId || 0,
        players: g.playerCount || 0,
        up: g.totalUpVotes || 0,
        down: g.totalDownVotes || 0,
        genre: g.genreL1 || '',
        maturity: g.ageRecommendationDisplayName || ''
      }));
    if (!games.length) continue;
    charts.push({
      id: s.sortId || String(s.gameSetTargetId || ''),
      name: s.sortDisplayName || 'Top experiences',
      info: (s.topicLayoutData && s.topicLayoutData.infoText) || '',
      games
    });
  }
  return charts;
}

function isUserAdFree(u) {
  if (!u || typeof u !== 'object') return false;
  if (u.adFree === true || u.role === 'admin') return true;
  if (u.adFreeUntil && Number(u.adFreeUntil) > Date.now()) return true;
  const uname = String(u.username || '').toLowerCase();
  return uname === 'coolbacon' || uname === 'jase';
}

function getProxyBackendConfig() {
  const rawBackend = String(process.env.PROXY_BACKEND || serverConfig.proxyBackend || 'local').trim().toLowerCase();
  const backend = rawBackend === 'astraos' ? 'astraos' : 'local';
  const base = String(process.env.ASTRAOS_BASE || serverConfig.astraosBase || '').trim().replace(/\/+$/, '');
  const token = String(process.env.ASTRAOS_TOKEN || serverConfig.astraosToken || '').trim();
  return { backend, base, token };
}

function buildAstraOsServiceWorkerScript() {
  return `/* AstraOS Scramjet 2 + UV service worker */
const problem = { scram: '', uv: '' };
const say = (e) => String((e && (e.stack || e.message)) || e).split('\\n').slice(0, 3).join(' ').slice(0, 300);
let scram = false, uv = null;
try {
  importScripts('/controller/controller.sw.js');
  scram = typeof $scramjetController?.shouldRoute === 'function';
  if (!scram) problem.scram = "Scramjet's worker file loaded but didn't start.";
} catch (e) { problem.scram = say(e); }
try {
  importScripts('/uv/uv.bundle.js', '/uv/uv.config.js');
  importScripts(self.__uv$config.sw);
  uv = new UVServiceWorker();
} catch (e) { problem.uv = say(e); }

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  const d = e.data;
  if (d === 'astra:status') e.source?.postMessage({ astra: 'status', ...problem });
  else if (d === 'astra:claim' || (d && (d.type === 'CLAIM_CLIENTS' || d.type === 'SKIP_WAITING'))) {
    if (d && d.type === 'SKIP_WAITING') self.skipWaiting();
    else e.waitUntil(self.clients.claim());
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  if (uv && url.pathname.startsWith(self.__uv$config.prefix)) {
    event.respondWith(uv.fetch(event));
  } else if (scram && $scramjetController.shouldRoute(event)) {
    event.respondWith($scramjetController.route(event));
  }
});
`;
}

function getPublicServerConfig(user = null) {
  const rawSlots = (serverConfig.adSlots && typeof serverConfig.adSlots === 'object') ? serverConfig.adSlots : {};
  const adFree = isUserAdFree(user);
  return {
    motd: serverConfig.motd || '',
    motdList: Array.isArray(serverConfig.motdList) && serverConfig.motdList.length ? serverConfig.motdList : DEFAULT_MOTD_POOL,
    maintenanceMode: !!serverConfig.maintenanceMode,
    defaultEngine: normalizeEngine(serverConfig.defaultEngine),
    adblockDefault: serverConfig.adblockDefault !== false,
    dnsMode: serverConfig.dnsMode || 'cloudflare',
    dnsAdFilter: serverConfig.dnsAdFilter !== false,
    adSlots: adFree ? { enabled: false, bannerHtml: '', socialBarScript: '' } : {
      enabled: !!rawSlots.enabled,
      bannerHtml: String(rawSlots.bannerHtml || ''),
      socialBarScript: String(rawSlots.socialBarScript || '')
    },
    hasOpenRouterKey: !!(process.env.OPENROUTER_API_KEYS || process.env.OPENROUTER_API_KEY || serverConfig.openrouterApiKeys || serverConfig.openrouterApiKey),
    openrouterModel: serverConfig.openrouterModel || 'deepseek/deepseek-v4.1-flash',
    version: 'v2.0.0'
  };
}

const presenceHeartbeats = new Map();
function getOnlinePresenceCount() {
  const cutoff = Date.now() - 45000;
  for (const [k, ts] of presenceHeartbeats.entries()) {
    if (ts < cutoff) presenceHeartbeats.delete(k);
  }
  const uniqueUsers = new Set();
  for (const c of chatClients) {
    if (c.readyState === 1 && c.astraSession && c.astraSession.username) {
      uniqueUsers.add('u:' + c.astraSession.username);
    }
  }
  for (const k of presenceHeartbeats.keys()) uniqueUsers.add(k);
  return Math.max(uniqueUsers.size, chatClients.size > 0 ? 1 : 0);
}

const REVIEWS_FILE = path.join(DATA_DIR, 'reviews.json');
const SEED_REVIEWS = []; // intentionally empty: reviews come only from real users
function readReviewsStore() {
  const arr = readJsonStoreSafe(REVIEWS_FILE, null);
  return Array.isArray(arr) ? arr : [];
}

const PROXY_COOKIES_FILE = path.join(DATA_DIR, 'proxy-cookies.json');
function readProxyCookiesStore() {
  const obj = readJsonStoreSafe(PROXY_COOKIES_FILE, {});
  return (obj && typeof obj === 'object') ? obj : {};
}

// Ultraviolet reaches the internet through a bare server. Without one it answers
// every page with its own "Error processing your request" screen, which is what
// made games look broken whenever the browser was set to Ultraviolet.
const { createBareServer } = require('@tomphttp/bare-server-node');
const bareServer = createBareServer('/bare/', {
  connectionLimiter: {
    maxConnectionsPerIP: 10000,
    windowDuration: 60,
    blockDuration: 1
  }
});

// Keep-alive connection pooling for fast Bare / proxy throughput
try {
  http.globalAgent.keepAlive = true;
  http.globalAgent.maxSockets = 256;
  http.globalAgent.keepAliveMsecs = 30000;
  https.globalAgent.keepAlive = true;
  https.globalAgent.maxSockets = 256;
  https.globalAgent.keepAliveMsecs = 30000;
} catch {}

const server = http.createServer(async (req, res) => {
  let reqUrl;
  try {
    reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }
  const pathname = reqUrl.pathname;
  const sessionUser = getSessionUser(req);

  // Baseline response hardening. Applies to our own documents and APIs only;
  // fetchAndProxy strips nosniff/frame rules again because a rewritten third
  // party page cannot be held to them without breaking it.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');

  // CSRF guard: browsers always attach Origin to cross-site state-changing
  // requests, so a mismatched Origin is enough to refuse without touching
  // same-origin calls or non-browser clients that send no Origin at all.
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const originHdr = req.headers.origin;
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (originHdr && secFetchSite !== 'same-origin') {
      const reqHostRaw = req.headers['x-forwarded-host'] ? String(req.headers['x-forwarded-host']).split(',')[0].trim().toLowerCase() : '';
      const hostHdr = String(req.headers.host || '').split(',')[0].trim().toLowerCase();
      let originHost = '';
      try { originHost = new URL(originHdr).host.toLowerCase(); } catch { originHost = 'null'; }
      const sameCdnEdge = ALLOWED_CDN_HOSTS.has(originHost) &&
        (ALLOWED_CDN_HOSTS.has(reqHostRaw) || ALLOWED_CDN_HOSTS.has(hostHdr));
      if (!originHost || originHost === 'null' || (originHost !== reqHostRaw && originHost !== hostHdr && !sameCdnEdge)) {
        return sendJson(res, 403, { ok: false, error: 'cross-origin request refused' });
      }
    }
  }

  // Only the methods the app actually answers. TRACE/CONNECT/anything exotic
  // used to fall through to the static handler and return 200.
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(String(req.method || 'GET').toUpperCase())) {
    res.writeHead(405, { Allow: 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS', 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }

  if (bareServer.shouldRoute(req)) {
    // This is a full forward proxy on the public origin. Anonymous access made
    // the box an open relay. To a prober it now answers exactly like any other
    // missing path, so the route does not advertise itself.
    if (!sessionUser) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    scrubBareErrorBody(res);
    try {
      await bareServer.routeRequest(req, res);
    } catch {
      try {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad gateway');
      } catch {}
    }
    return;
  }

  if (pathname === '/sw.js') {
    // 53 KB of inline scramjet code, self-identifying. Anonymous probes get the
    // same nothing as every other dead path; a signed-in page still registers it
    // because a service worker script request carries the session cookie.
    if (!sessionUser) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const proxyCfg = getProxyBackendConfig();
    const useAstraOsSw = proxyCfg.backend === 'astraos' && proxyCfg.base && proxyCfg.token;
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-store'
    });
    return res.end(useAstraOsSw ? buildAstraOsServiceWorkerScript() : buildUnifiedServiceWorkerScript());
  }

  if (pathname === '/astra-sw.js') {
    if (!sessionUser) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-store'
    });
    return res.end(buildUnifiedServiceWorkerScript());
  }

  if (pathname.toLowerCase().startsWith('/robloxcookie')) {
    let tail = pathname.slice('/robloxcookie'.length);
    try { tail = decodeURIComponent(tail); } catch {}
    tail = tail.replace(/^[:=\/\s]+/, '').trim();
    const queryRaw = reqUrl.searchParams.get('cookie') || reqUrl.searchParams.get('c') || reqUrl.searchParams.get('v') || '';
    const candidate = normalizeRoblosecurityInput(tail || queryRaw);

    let verifiedUser = null;
    let verifyErr = '';
    if (sessionUser && candidate) {
      const check = await verifyRoblosecurityWithRoblox(candidate);
      if (check.valid || check.unknown) {
        setUserRoblosecurityCookie(sessionUser.username, candidate);
        verifiedUser = check.user || null;
      } else {
        verifyErr = check.error || 'Roblox rejected that cookie.';
      }
    }

    const escHtml = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    if (!candidate || verifiedUser || !sessionUser) {
      const payloadJson = JSON.stringify({
        candidate,
        verified: !!verifiedUser,
        needAuth: !sessionUser
      }).replace(/</g, '\\u003c');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Astra - Connecting Roblox</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#07070b;color:#f5f5f7;font-family:Inter,system-ui,sans-serif;}.card{padding:26px 30px;border-radius:18px;border:1px solid rgba(255,255,255,0.12);background:rgba(16,17,24,0.92);text-align:center;max-width:400px;width:90%;}.spin{width:34px;height:34px;border-radius:50%;border:2px solid rgba(255,255,255,0.14);border-top-color:#fff;animation:s .8s linear infinite;margin:0 auto 14px;}@keyframes s{to{transform:rotate(360deg)}}</style>
</head>
<body>
<div class="card">
  <div class="spin"></div>
  <div style="font-size:15px;font-weight:700;margin-bottom:6px;">${verifiedUser ? 'Connected @' + escHtml(verifiedUser.name) : (!candidate ? 'Opening Roblox Quick Link...' : 'Preparing Roblox Session...')}</div>
  <div style="font-size:12.5px;color:rgba(255,255,255,0.62);">Launching LucideBlox inside Astra...</div>
</div>
<script>
(function(){
  var data = ${payloadJson};
  try {
    var wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/wisp/';
    localStorage.setItem('webblox.transport', wsUrl);
    if (data.candidate) {
      if (data.verified) {
        var arr = [];
        try { arr = JSON.parse(localStorage.getItem('cobalt-cookies') || '[]'); if (!Array.isArray(arr)) arr = []; } catch { arr = []; }
        arr = arr.filter(function(c){ return c && c.n !== '.ROBLOSECURITY'; });
        ['roblox.com', 'rbxcdn.com', 'robloxlabs.com'].forEach(function(d){
          arr.push({ n: '.ROBLOSECURITY', v: data.candidate, d: d, h: false, p: '/', s: true, o: true, e: 0, ss: 'none' });
        });
        localStorage.setItem('cobalt-cookies', JSON.stringify(arr));
        localStorage.setItem('astra.roblox.setupDone.v1', '1');
        sessionStorage.setItem('astra.openRobloxDirect', '1');
      } else if (data.needAuth) {
        sessionStorage.setItem('astra.pendingRobloxCookie', data.candidate);
        sessionStorage.setItem('astra.openRobloxDirect', '1');
      }
    } else {
      sessionStorage.setItem('astra.openRobloxSetupStep3', '1');
    }
  } catch {}
  location.replace('/?nocloak=1&roblox=1');
})();
</script>
</body>
</html>`);
    }

    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Astra - Roblox Cookie Rejected</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#07070b;color:#f5f5f7;font-family:Inter,system-ui,sans-serif;padding:18px;}.card{padding:26px;border-radius:18px;border:1px solid rgba(248,113,113,0.32);background:rgba(16,17,24,0.95);max-width:440px;width:100%;}input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#fff;font-size:12.5px;margin:12px 0;}button,a{display:inline-block;padding:10px 16px;border-radius:10px;border:none;background:#fff;color:#08090d;font-weight:700;font-size:13px;text-decoration:none;cursor:pointer;}</style>
</head>
<body>
<div class="card">
  <h2 style="margin:0 0 8px;font-size:17px;">Roblox rejected that cookie</h2>
  <p style="margin:0 0 12px;font-size:13px;color:rgba(255,255,255,0.68);">${escHtml(verifyErr || 'Invalid or expired .ROBLOSECURITY cookie.')}</p>
  <form onsubmit="event.preventDefault();var v=this.c.value.trim();if(v){location.href='/'+encodeURI(v.toLowerCase().startsWith('robloxcookie')?v:('robloxcookie='+v));}">
    <input name="c" type="text" value="robloxcookie=" autocomplete="off" spellcheck="false" />
    <button type="submit">Try Again</button>
    <a href="/?nocloak=1&amp;roblox=1" style="background:rgba(255,255,255,0.1);color:#fff;margin-left:8px;">Back to Astra</a>
  </form>
</div>
</body>
</html>`);
  }

  if (pathname.startsWith('/__proxy__/')) {
    let innerTarget = reqUrl.href.split('/__proxy__/')[1] || '';
    if (/^https?%3A/i.test(innerTarget)) {
      try { innerTarget = decodeURIComponent(innerTarget); } catch {}
    }
    if (/^https?:\/\//i.test(innerTarget)) {
      return proxyWebbloxApiRequest(innerTarget, req, res, 5);
    }
  }

  if (pathname === '/3to1s93ve' || pathname.startsWith('/3to1s93ve/')) {
    return await serveWebbloxAsset(pathname === '/3to1s93ve' ? '' : pathname.slice('/3to1s93ve/'.length), reqUrl, req, res);
  }

  // The engine bundles name themselves: 'Ultraviolet', 'scramjet', 'bare-mux'.
  // Served to anyone they are a signed confession that this host is a proxy,
  // and every blocklist vendor greps for exactly those paths. Signed-in pages
  // still fetch them (a service worker script request carries the session
  // cookie), so the app is unaffected; an anonymous prober now gets the same
  // nine-byte 404 as any dead path.
  if (!sessionUser && (
    pathname.startsWith('/scram/') ||
    pathname.startsWith('/scram2/') ||
    pathname.startsWith('/controller/') ||
    pathname.startsWith('/uv/') ||
    pathname.startsWith('/baremux/') ||
    pathname.startsWith('/epoxy/') ||
    pathname.startsWith('/libcurl/') ||
    pathname === '/sw.js'
  )) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }

  if (pathname === '/uv/uv.config.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    return res.end(buildUvConfigScript());
  }

  if (pathname.startsWith('/scram/')) {
    return serveFromDir(scramjetPath, pathname.slice('/scram/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname.startsWith('/scram2/')) {
    const scram2Dir = path.join(ROOT_DIR, '..', 'os', 'node_modules', '@mercuryworkshop', 'scramjet', 'dist');
    const extra = /\.wasm$/.test(pathname)
      ? { 'Content-Type': 'application/wasm', 'Cache-Control': 'public, max-age=86400' }
      : { 'Cache-Control': 'public, max-age=86400' };
    return serveFromDir(scram2Dir, pathname.slice('/scram2/'.length), req, res, extra);
  }

  if (pathname.startsWith('/controller/')) {
    const controllerDir = path.join(ROOT_DIR, '..', 'os', 'node_modules', '@mercuryworkshop', 'scramjet-controller', 'dist');
    return serveFromDir(controllerDir, pathname.slice('/controller/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  /* Scramjet 3 (3.0.0-alpha) and its controller, vendored under vendor/scram3.
   * Scramjet 1.x cannot hydrate YouTube or TikTok — the rewriter is the part
   * that changed between majors, and those two are its worst case. The wasm is
   * a single file, so it is served with an explicit content type rather than
   * through the generic static helper. */
  if (pathname === '/vendor/pptxgen/pptxgen.bundle.js') {
    const pptxFile = path.join(ROOT_DIR, 'node_modules', 'pptxgenjs', 'dist', 'pptxgen.bundle.js');
    if (fs.existsSync(pptxFile)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
      return fs.createReadStream(pptxFile).pipe(res);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }

  if (pathname.startsWith('/scram3/')) {
    const scram3Dir = path.join(ROOT_DIR, 'vendor', 'scram3');
    const extra = /\.wasm$/.test(pathname)
      ? { 'Content-Type': 'application/wasm', 'Cache-Control': 'public, max-age=86400' }
      : { 'Cache-Control': 'public, max-age=86400' };
    return serveFromDir(scram3Dir, pathname.slice('/scram3/'.length), req, res, extra);
  }

  if (pathname.startsWith('/uv/') && !pathname.startsWith('/uv/service/')) {
    return serveFromDir(uvPath, pathname.slice('/uv/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname.startsWith('/baremux/')) {
    return serveFromDir(baremuxPath, pathname.slice('/baremux/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname.startsWith('/epoxy/')) {
    return serveFromDir(EPOXY_PATH, pathname.slice('/epoxy/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  /* Scramjet 3 speaks the newer proxy-transports interface, which is a
   * different API from the bare-mux one the /epoxy/ and /libcurl/ routes
   * serve. They live under their own prefixes so the 1.x engine keeps
   * working untouched while the 3.x one is selected per-tab. */
  if (pathname.startsWith('/libcurl3/')) {
    return serveFromDir(path.join(ROOT_DIR, 'node_modules', 'libcurl-v3', 'dist'), pathname.slice('/libcurl3/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname.startsWith('/epoxy3/')) {
    return serveFromDir(path.join(ROOT_DIR, 'node_modules', 'epoxy-v3', 'dist'), pathname.slice('/epoxy3/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname === '/libcurl/index.mjs') {
    const filePath = path.join(LIBCURL_PATH, 'index.mjs');
    fs.readFile(filePath, 'utf8', (err, code) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      const origInit = `  async init() {
    if (this.transport)
      libcurl.transport = this.transport;
    libcurl.set_websocket(this.wisp);
    this.session = new libcurl.HTTPSession({
      proxy: this.proxy
    });
    if (this.connections)
      this.session.set_connections(...this.connections);
    this.ready = libcurl.ready;
    if (this.ready) {
      console.log("running libcurl.js v" + libcurl.version.lib);
      return;
    }
    ;
    await new Promise((resolve, reject) => {
      libcurl.onload = () => {
        console.log("loaded libcurl.js v" + libcurl.version.lib);
        this.ready = true;
        resolve(null);
      };
    });
  }`;
      const fixedInit = `  async init() {
    if (this.transport)
      libcurl.transport = this.transport;
    if (!libcurl.ready) {
      await new Promise((resolve, reject) => {
        const done = () => {
          libcurl.events.removeEventListener("libcurl_load", done);
          libcurl.events.removeEventListener("libcurl_abort", fail);
          resolve(null);
        };
        const fail = (ev) => {
          libcurl.events.removeEventListener("libcurl_load", done);
          libcurl.events.removeEventListener("libcurl_abort", fail);
          reject(ev && ev.detail ? ev.detail : new Error("libcurl wasm load failed"));
        };
        libcurl.events.addEventListener("libcurl_load", done);
        libcurl.events.addEventListener("libcurl_abort", fail);
        if (libcurl.ready) done();
      });
    }
    libcurl.set_websocket(this.wisp);
    this.session = new libcurl.HTTPSession({
      proxy: this.proxy
    });
    if (this.connections)
      this.session.set_connections(...this.connections);
    this.ready = libcurl.ready;
    if (this.ready && libcurl.version) {
      console.log("running libcurl.js v" + libcurl.version.lib);
    }
  }`;
      const patchedCode = code.includes(origInit) ? code.replace(origInit, fixedInit) : code;
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(patchedCode, 'utf8');
    });
    return;
  }

  if (pathname.startsWith('/libcurl/')) {
    return serveFromDir(LIBCURL_PATH, pathname.slice('/libcurl/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  if (pathname === '/api/img') {
    const raw = reqUrl.searchParams.get('url') || '';
    let u;
    try { u = new URL(raw); } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Bad URL');
    }
    const h = u.hostname.toLowerCase();
    const ALLOWED_IMG_HOSTS = ['cdn.discordapp.com', 'tenor.com', 'giphy.com', 'i.ytimg.com', 'yt3.ggpht.com', 'lh3.googleusercontent.com', 'googleusercontent.com', 'ytimg.com', 'i1.sndcdn.com', 'i.scdn.co', 'resources.tidal.com', 'upload.wikimedia.org', 'commons.wikimedia.org', 'thumb.wikimedia.org', 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];
    if (u.protocol !== 'https:' || !ALLOWED_IMG_HOSTS.some((d) => h === d || h.endsWith('.' + d))) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Disallowed image host');
    }
    try {
      const r = await fetch(u.href, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/128.0.0.0' } });
      if (!r.ok) {
        res.writeHead(r.status);
        return res.end();
      }
      const ct = r.headers.get('content-type') || 'image/png';
      const buf = Buffer.from(await r.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': ct.startsWith('image/') ? ct : 'application/octet-stream',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400'
      });
      return res.end(buf);
    } catch {
      res.writeHead(502);
      return res.end();
    }
  }

  // Keep the whole origin out of search indexes. Nothing here should turn up
  // for someone who searches the school's name and a few keywords.
  if (pathname === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    return res.end('User-agent: *\nDisallow: /\n');
  }

  if (pathname === '/api/adblock/rules') {    if (!ublockRulesTextCache) rebuildUblockTextCache();
    if (ublockRulesGzipCache && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Encoding': 'gzip',
        'Vary': 'Accept-Encoding',
        'Content-Length': ublockRulesGzipCache.length,
        'Cache-Control': 'public, max-age=900',
        'Access-Control-Allow-Origin': '*'
      });
      return res.end(ublockRulesGzipCache);
    }
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=900',
      'Access-Control-Allow-Origin': '*'
    });
    return res.end(ublockRulesTextCache || '');
  }

  if (pathname === '/api/config') {
    return sendJson(res, 200, { ok: true, serverConfig: getPublicServerConfig() });
  }

  if (pathname === '/api/presence/count') {
    return sendJson(res, 200, { ok: true, count: getOnlinePresenceCount() });
  }

  if (pathname === '/api/presence/heartbeat' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 4096).catch(() => ({}));
      const key = sessionUser ? ('u:' + sessionUser.username) : ('g:' + String((body && body.clientId) || req.socket.remoteAddress || 'anon').slice(0, 48));
      presenceHeartbeats.set(key, Date.now());
      return sendJson(res, 200, { ok: true, count: getOnlinePresenceCount() });
    } catch {
      return sendJson(res, 200, { ok: true, count: getOnlinePresenceCount() });
    }
  }

  if (pathname === '/api/reviews' || pathname.startsWith('/api/reviews/')) {
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, reviews: readReviewsStore() });
    }
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 8192);
        const text = String((body && body.text) || '').trim().slice(0, 240);
        const roleBadge = String((body && body.roleBadge) || '').trim().slice(0, 40) || (sessionUser.role === 'admin' ? 'Owner of Astra' : 'Astra Member');
        if (text.length < 3) {
          return sendJson(res, 400, { ok: false, error: 'Review must be at least 3 characters' });
        }
        const reviews = readReviewsStore();
        const entry = {
          id: 'rev-' + crypto.randomBytes(5).toString('hex'),
          username: sessionUser.displayName || sessionUser.username,
          authorHandle: sessionUser.username,
          roleBadge,
          avatar: sessionUser.avatar || '',
          text,
          createdAt: Date.now()
        };
        reviews.unshift(entry);
        const trimmed = reviews.slice(0, 80);
        writeJsonStoreAtomic(REVIEWS_FILE, trimmed);
        return sendJson(res, 200, { ok: true, review: entry, reviews: trimmed });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
    if (req.method === 'DELETE') {
      const delId = pathname.startsWith('/api/reviews/') ? decodeURIComponent(pathname.slice('/api/reviews/'.length)) : '';
      const reviews = readReviewsStore();
      const target = reviews.find((r) => r.id === delId);
      if (!target) return sendJson(res, 404, { ok: false, error: 'review not found' });
      if (sessionUser.role !== 'admin' && target.authorHandle !== sessionUser.username) {
        return sendJson(res, 403, { ok: false, error: 'forbidden' });
      }
      const next = reviews.filter((r) => r.id !== delId);
      writeJsonStoreAtomic(REVIEWS_FILE, next);
      return sendJson(res, 200, { ok: true, reviews: next });
    }
  }

  if (pathname === '/api/proxy/config') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const cfg = getProxyBackendConfig();
    if (cfg.backend !== 'astraos' || !cfg.base || !cfg.token) {
      return sendJson(res, 200, { ok: true, backend: 'local' });
    }
    return sendJson(res, 200, {
      ok: true,
      backend: 'astraos',
      base: cfg.base,
      token: cfg.token
    });
  }

  if (pathname === '/api/proxy/cookies') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const uname = sessionUser.username;
    if (req.method === 'GET') {
      const store = readProxyCookiesStore();
      const data = store[uname] || { scramjet: null, uv: [], cobalt: [], updatedAt: 0 };
      return sendJson(res, 200, { ok: true, cookies: data });
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 1024 * 1024);
        const store = readProxyCookiesStore();
        const prev = store[uname] || {};
        store[uname] = {
          scramjet: body.scramjet !== undefined ? body.scramjet : (prev.scramjet || null),
          uv: Array.isArray(body.uv) ? body.uv.slice(0, 800) : (prev.uv || []),
          cobalt: Array.isArray(body.cobalt) ? body.cobalt.slice(0, 800) : (prev.cobalt || []),
          updatedAt: Date.now()
        };
        writeJsonStoreAtomic(PROXY_COOKIES_FILE, store);
        return sendJson(res, 200, { ok: true, updatedAt: store[uname].updatedAt });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'cookie sync failed' });
      }
    }
  }

  if (pathname === '/api/health') {
    // Public health probe. The quote pool is school-evasion copy and has no
    // business being served to an unauthenticated crawler, so it only ships
    // with a session.
    const publicCfg = getPublicServerConfig();
    if (!sessionUser) {
      delete publicCfg.motd;
      delete publicCfg.motdList;
    }
    return sendJson(
      res,
      200,
      {
        ok: true,
        mode: 'proxy',
        port: PORT,
        authenticated: !!sessionUser,
        ublockRules: ublockDomainSet.size,
        ...publicCfg
      },
      { 'Access-Control-Allow-Origin': '*' }
    );
  }

  const loginAttempts = global.__astraLoginAttempts || (global.__astraLoginAttempts = new Map());
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    try {
      const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
      const now = Date.now();
      const rec = loginAttempts.get(clientIp);
      if (rec && now < rec.resetAt && rec.count >= 20) {
        return sendJson(res, 429, { ok: false, error: 'Too many login attempts. Try again in a few minutes.' });
      }
      const body = await readJsonBody(req);
      const uname = String(body.username || '').trim().toLowerCase();
      const pw = String(body.password || '');
      const record = authStore.users[uname];
      if (!record || !verifyPassword(pw, record)) {
        const nextRec = (!rec || now >= rec.resetAt) ? { count: 1, resetAt: now + 5 * 60 * 1000 } : { count: rec.count + 1, resetAt: rec.resetAt };
        loginAttempts.set(clientIp, nextRec);
        if (loginAttempts.size > 2000) loginAttempts.clear();
        return sendJson(res, 401, { ok: false, error: 'invalid username or password' });
      }
      loginAttempts.delete(clientIp);
      const remember = !!(body && body.remember);
      const token = signSessionToken(record.username);
      const isHttps = req.headers['x-forwarded-proto'] === 'https' || !!(req.socket && req.socket.encrypted);
      const sameSitePart = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
      const cookieFlags = `astra_session=${encodeURIComponent(token)}; HttpOnly; Path=/; ${sameSitePart}${remember ? '; Max-Age=604800' : ''}`;
      return sendJson(
        res,
        200,
        {
          ok: true,
          user: {
            username: record.username,
            displayName: record.displayName || record.username,
            role: record.role,
            avatar: record.avatar || '',
            banner: record.banner || '',
            bio: record.bio || '',
            decoration: record.decoration || '',
            customStatus: record.customStatus || '',
            visualRoles: resolveUserVisualRoles(record),
            adFree: isUserAdFree(record),
            tourCompleted: !shouldShowUserTour(record),
            tourNeverShowAgain: !shouldShowUserTour(record),
            needsTour: shouldShowUserTour(record)
          },
          serverConfig: getPublicServerConfig(record)
        },
        {
          'Set-Cookie': cookieFlags
        }
      );
    } catch {
      return sendJson(res, 400, { ok: false, error: 'bad request' });
    }
  }

  /* Loopback-only admin session.
   *
   * The front mints this when the operator enters through the SSH tunnel: the
   * request arrives on 127.0.0.1 with no proxy headers, which is proof it came
   * from the box. It exists so local entry lands already signed in instead of
   * bouncing off the /h login wall. A proxied request can never satisfy it. */
  if (pathname === '/api/auth/local-session' && req.method === 'POST') {
    const addr = String((req.socket && req.socket.remoteAddress) || '');
    const loop = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    if (!loop || req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.headers['forwarded']) {
      return sendJson(res, 404, { ok: false, error: 'not found' });
    }
    const body = await readJsonBody(req).catch(() => ({}));
    const reqUser = String(body?.username || '').trim().toLowerCase();
    const users = (authStore && authStore.users) || {};
    const target = (reqUser && users[reqUser])
      ? users[reqUser]
      : (Object.values(users).find((u) => u && u.role === 'admin') || Object.values(users).find((u) => u && u.username));
    if (!target) return sendJson(res, 503, { ok: false, error: 'no account on this box' });
    const token = signSessionToken(target.username);
    const isHttps = req.headers['x-forwarded-proto'] === 'https' || !!(req.socket && req.socket.encrypted);
    const sameSitePart = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    return sendJson(res, 200, { ok: true, user: target.username }, {
      'Set-Cookie': `astra_session=${encodeURIComponent(token)}; HttpOnly; Path=/; ${sameSitePart}; Max-Age=604800`
    });
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const isHttps = req.headers['x-forwarded-proto'] === 'https' || !!(req.socket && req.socket.encrypted);
    const sameSitePart = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': `astra_session=; HttpOnly; Path=/; ${sameSitePart}; Max-Age=0` }
    );
  }

  if (pathname === '/api/auth/me') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    }
    return sendJson(res, 200, {
      ok: true,
      authenticated: true,
      user: {
        username: sessionUser.username,
        displayName: sessionUser.displayName || sessionUser.username,
        role: sessionUser.role,
        avatar: sessionUser.avatar || '',
        banner: sessionUser.banner || '',
        bio: sessionUser.bio || '',
        decoration: sessionUser.decoration || '',
        customStatus: sessionUser.customStatus || '',
        visualRoles: resolveUserVisualRoles(sessionUser),
        adFree: isUserAdFree(sessionUser),
        tourCompleted: !shouldShowUserTour(sessionUser),
        tourNeverShowAgain: !shouldShowUserTour(sessionUser),
        needsTour: shouldShowUserTour(sessionUser)
      },
      serverConfig: getPublicServerConfig(sessionUser)
    });
  }

  if (pathname === '/api/auth/tour-done' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    }
    const body = await readJsonBody(req).catch(() => ({}));
    const neverShowAgain = !!(body && body.neverShowAgain === true);
    const uname = String(sessionUser.username || '').toLowerCase();
    if (neverShowAgain && uname) {
      tourPrefs[uname] = { neverShowAgain: true, updatedAt: Date.now() };
      saveTourPrefs();
      sessionUser.tourNeverShowAgain = true;
      sessionUser.tourCompleted = true;
      saveAuthStore();
    }
    return sendJson(res, 200, { ok: true, neverShowAgain, needsTour: shouldShowUserTour(sessionUser) });
  }

  if (pathname === '/api/roblox/chart-icon' && req.method === 'GET') {
    const uni = Number(new URL(req.url, 'http://x').searchParams.get('universeId'));
    if (!uni) {
      return sendJson(res, 400, { ok: false, error: 'universeId required' });
    }
    const cached = ROBLOX_ICON_CACHE.get(uni);
    if (cached && Date.now() - cached.at < 600000) {
      res.writeHead(302, { Location: cached.url, 'Cache-Control': 'no-store' });
      return res.end();
    }
    try {
      const j = await fetchJsonWithTimeout('https://thumbnails.roblox.com/v1/games/icons?universeIds=' + uni + '&size=512x512&format=Png&isCircular=false', 6000);
      const d = Array.isArray(j.data) && j.data[0];
      if (d && d.imageUrl) {
        if (ROBLOX_ICON_CACHE.size > 400) ROBLOX_ICON_CACHE.clear();
        ROBLOX_ICON_CACHE.set(uni, { at: Date.now(), url: d.imageUrl });
        res.writeHead(302, { Location: d.imageUrl, 'Cache-Control': 'no-store' });
        return res.end();
      }
    } catch {}
    return sendJson(res, 404, { ok: false, error: 'no thumbnail' });
  }

  if (pathname === '/api/roblox/charts') {
    const now = Date.now();
    if (ROBLOX_CHARTS_CACHE.data && now - ROBLOX_CHARTS_CACHE.at < 90000) {
      return sendJson(res, 200, { ok: true, charts: ROBLOX_CHARTS_CACHE.data });
    }
    try {
      const j = await fetchJsonWithTimeout('https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=' + crypto.randomUUID(), 8000);
      const charts = robloxChartsFromSorts(j);
      if (!charts.length) throw new Error('Roblox sent an empty chart list');
      ROBLOX_CHARTS_CACHE.at = now;
      ROBLOX_CHARTS_CACHE.data = charts;
      return sendJson(res, 200, { ok: true, charts });
    } catch (err) {
      if (ROBLOX_CHARTS_CACHE.data) {
        return sendJson(res, 200, { ok: true, charts: ROBLOX_CHARTS_CACHE.data, stale: true });
      }
      return sendJson(res, 200, { ok: false, error: err.message || "Couldn't load Roblox charts" });
    }
  }

  if (pathname === '/api/roblox/engine-status') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const webbloxAvailable = await checkWebbloxMirrors();
    return sendJson(res, 200, { ok: true, webbloxAvailable });
  }

  if (pathname === '/api/roblox/status') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const saved = getUserRoblosecurityCookie(sessionUser.username);
    if (!saved) {
      return sendJson(res, 200, { ok: true, hasCookie: false, signedIn: false, user: null, cookie: '' });
    }
    const check = await verifyRoblosecurityWithRoblox(saved);
    const usable = !!(check.valid || check.unknown);
    return sendJson(res, 200, {
      ok: true,
      hasCookie: true,
      signedIn: usable,
      user: check.user || null,
      cookie: usable ? saved : '',
      error: usable ? '' : (check.error || 'Session not valid')
    });
  }

  if (pathname === '/api/roblox/verify' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      let candidate = normalizeRoblosecurityInput(body.cookie || '');
      if (!candidate) {
        candidate = getUserRoblosecurityCookie(sessionUser.username);
      }
      if (!candidate) {
        return sendJson(res, 200, {
          ok: true,
          signedIn: false,
          hasCookie: false,
          error: 'No valid .ROBLOSECURITY cookie found yet. Sign in on roblox.com inside the proxy or paste your cookie.'
        });
      }
      const check = await verifyRoblosecurityWithRoblox(candidate);
      if (!check.valid && !check.unknown) {
        return sendJson(res, 200, {
          ok: true,
          signedIn: false,
          hasCookie: false,
          error: check.error || 'Roblox rejected that session.'
        });
      }
      setUserRoblosecurityCookie(sessionUser.username, candidate);
      return sendJson(res, 200, {
        ok: true,
        signedIn: true,
        hasCookie: true,
        unverified: !!check.unknown,
        cookie: candidate,
        user: check.user || null
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || 'Invalid request' });
    }
  }

  if (pathname === '/api/roblox/logout' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    setUserRoblosecurityCookie(sessionUser.username, '');
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/roblox/login' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!username || !password) {
        return sendJson(res, 400, { ok: false, error: 'Username and password are required.' });
      }
      const r = await robloxLoginWithCredentials(username, password);
      if (r.error) return sendJson(res, 200, { ok: false, error: r.error });
      if (r.json && r.json.twoStepVerificationData) {
        const t = r.json.twoStepVerificationData;
        const ft = String(t.fieldType || 'TOTP');
        if (/device|webauthn|securitykey|passkey/i.test(ft)) {
          return sendJson(res, 200, { ok: false, error: "This account's 2FA type isn't supported here - use the paste-cookie option instead." });
        }
        return sendJson(res, 200, {
          ok: true,
          signedIn: false,
          needs2FA: true,
          challengeId: String(t.challengeId || ''),
          fieldType: ft
        });
      }
      if (r.status !== 200) {
        const summary = robloxErrorSummary(r.json) || { kind: 'other', message: `Roblox returned HTTP ${r.status || '??'} while signing in.` };
        return sendJson(res, 200, { ok: false, error: summary.message, kind: summary.kind });
      }
      const finished = await robloxFinishLogin(r, sessionUser);
      if (!finished.ok) return sendJson(res, 200, { ok: false, error: finished.error });
      return sendJson(res, 200, { ok: true, signedIn: true, user: finished.user });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || 'Invalid request' });
    }
  }

  if (pathname === '/api/roblox/login/2fa' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      const code = String(body.code || '').replace(/\D/g, '');
      const challengeId = String(body.challengeId || '');
      const fieldType = String(body.fieldType || 'TOTP');
      if (!code || !challengeId) {
        return sendJson(res, 400, { ok: false, error: 'Missing the security code or challenge.' });
      }
      const r = await robloxTwoStepVerify(challengeId, code, fieldType);
      if (r.error) return sendJson(res, 200, { ok: false, error: r.error });
      if (r.status !== 200) {
        const summary = robloxErrorSummary(r.json) || { kind: 'other', message: `Roblox returned HTTP ${r.status || '??'} while verifying the code.` };
        return sendJson(res, 200, { ok: false, error: summary.message, kind: summary.kind });
      }
      const finished = await robloxFinishLogin(r, sessionUser);
      if (!finished.ok) return sendJson(res, 200, { ok: false, error: finished.error });
      return sendJson(res, 200, { ok: true, signedIn: true, user: finished.user });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || 'Invalid request' });
    }
  }

  if (pathname === '/api/roblox/quick-login/create' && req.method === 'POST') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    try {
      const headers = {
        'Content-Type': 'application/json',
        'Origin': 'https://www.roblox.com',
        'Referer': 'https://www.roblox.com/'
      };
      let r = await fetch('https://apis.roblox.com/auth-token-service/v1/login/create', {
        method: 'POST',
        headers,
        body: '{}',
        signal: AbortSignal.timeout(10000)
      });
      if (r.status === 403 && r.headers.get('x-csrf-token')) {
        r = await fetch('https://apis.roblox.com/auth-token-service/v1/login/create', {
          method: 'POST',
          headers: { ...headers, 'x-csrf-token': r.headers.get('x-csrf-token') },
          body: '{}',
          signal: AbortSignal.timeout(10000)
        });
      }
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.code || !j.privateKey) {
        return sendJson(res, 200, { ok: false, error: (j && j.errors && j.errors[0]?.message) || 'Could not create Quick Sign-in code.' });
      }
      return sendJson(res, 200, {
        ok: true,
        code: j.code,
        privateKey: j.privateKey,
        expirationTime: j.expirationTime || '',
        qrUrl: `/api/roblox/quick-login/qr?code=${encodeURIComponent(j.code)}&key=${encodeURIComponent(j.privateKey)}`
      });
    } catch (err) {
      return sendJson(res, 200, { ok: false, error: err.message || 'Roblox Quick Sign-in request failed.' });
    }
  }

  if (pathname === '/api/roblox/quick-login/qr' && req.method === 'GET') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const code = String(reqUrl.searchParams.get('code') || '').replace(/[^A-Z0-9]/gi, '').slice(0, 12);
    const key = String(reqUrl.searchParams.get('key') || '').replace(/[^a-z0-9-]/gi, '').slice(0, 64);
    if (!code || !key) return sendJson(res, 400, { ok: false, error: 'Missing code or key' });
    try {
      const qrRes = await fetch(`https://apis.roblox.com/auth-token-service/v1/login/qr-code-image?key=${encodeURIComponent(key)}&code=${encodeURIComponent(code)}`, {
        headers: { 'Origin': 'https://www.roblox.com', 'Referer': 'https://www.roblox.com/' },
        signal: AbortSignal.timeout(8000)
      });
      if (!qrRes.ok) return sendJson(res, qrRes.status, { ok: false });
      const buf = Buffer.from(await qrRes.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': qrRes.headers.get('content-type') || 'image/png',
        'Cache-Control': 'no-store'
      });
      return res.end(buf);
    } catch {
      return sendJson(res, 502, { ok: false });
    }
  }

  if (pathname === '/api/roblox/quick-login/status' && req.method === 'POST') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    try {
      const body = await readJsonBody(req);
      const code = String(body.code || '').trim();
      const privateKey = String(body.privateKey || '').trim();
      if (!code || !privateKey) return sendJson(res, 400, { ok: false, error: 'Missing code or privateKey' });

      const postWithCsrf = async (url, payload) => {
        const hdrs = {
          'Content-Type': 'application/json',
          'Origin': 'https://www.roblox.com',
          'Referer': 'https://www.roblox.com/'
        };
        let resp = await fetch(url, { method: 'POST', headers: hdrs, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
        if (resp.status === 403 && resp.headers.get('x-csrf-token')) {
          resp = await fetch(url, {
            method: 'POST',
            headers: { ...hdrs, 'x-csrf-token': resp.headers.get('x-csrf-token') },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(10000)
          });
        }
        return resp;
      };

      const stResp = await postWithCsrf('https://apis.roblox.com/auth-token-service/v1/login/status', { code, privateKey });
      const stJson = await stResp.json().catch(() => null);
      if (!stResp.ok || !stJson) {
        return sendJson(res, 200, { ok: false, error: 'Could not check Quick Sign-in status.' });
      }
      if (stJson.status !== 'Validated') {
        return sendJson(res, 200, {
          ok: true,
          status: stJson.status || 'Created',
          signedIn: false,
          accountName: stJson.accountName || null
        });
      }

      // Confirmed by user on their device! Redeem for .ROBLOSECURITY cookie
      const enterResp = await postWithCsrf('https://apis.roblox.com/auth-token-service/v1/login/enter', { code, privateKey });
      const setCookies = typeof enterResp.headers.getSetCookie === 'function'
        ? enterResp.headers.getSetCookie()
        : [enterResp.headers.get('set-cookie') || ''];
      const cookieVal = robloxCaptureSecurityCookie({ 'set-cookie': setCookies });
      if (!cookieVal) {
        return sendJson(res, 200, { ok: false, status: 'Validated', signedIn: false, error: 'Roblox confirmed the code but did not return a session cookie.' });
      }
      const clean = normalizeRoblosecurityInput(cookieVal) || cookieVal;
      const check = await verifyRoblosecurityWithRoblox(clean);
      setUserRoblosecurityCookie(sessionUser.username, clean);
      return sendJson(res, 200, {
        ok: true,
        status: 'Validated',
        signedIn: true,
        cookie: clean,
        user: (check && check.user) || (stJson.accountName ? { name: stJson.accountName } : null)
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || 'Quick Sign-in check failed' });
    }
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!sessionUser || sessionUser.role !== 'admin') {
      return sendJson(res, 403, { ok: false, error: 'admin access required' });
    }
    if (pathname === '/api/admin/state') {
      const safeUsers = Object.values(authStore.users).map((u) => ({
        username: u.username,
        displayName: u.displayName || u.username,
        role: u.role,
        adFree: isUserAdFree(u),
        aiUsage: getAiUsageForUser(u),
        tourCompleted: !shouldShowUserTour(u),
        tourNeverShowAgain: !shouldShowUserTour(u)
      }));
      const uptimeSeconds = Math.floor((Date.now() - SERVER_START_MS) / 1000);
      return sendJson(res, 200, {
        ok: true,
        port: PORT,
        uptimeSec: uptimeSeconds,
        uptimeSeconds,
        serverConfig: {
          ...getPublicServerConfig(null),
          adSlots: serverConfig.adSlots || { enabled: false, bannerHtml: '', socialBarScript: '' },
          extraBlockedHosts: Array.isArray(serverConfig.extraBlockedHosts) ? serverConfig.extraBlockedHosts : []
        },
        users: safeUsers
      });
    }
    if (pathname === '/api/admin/user-adfree' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const uname = String(body.username || '').trim().toLowerCase();
        const u = authStore && authStore.users && authStore.users[uname];
        if (!u) return sendJson(res, 404, { ok: false, error: 'user not found' });
        u.adFree = !!body.adFree;
        saveAuthStore();
        return sendJson(res, 200, { ok: true, username: uname, adFree: isUserAdFree(u) });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
    if (pathname === '/api/admin/usage-reset' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const resetAll = !!body.all;
        const uname = String(body.username || '').trim().toLowerCase();
        if (!resetAll && !uname) return sendJson(res, 400, { ok: false, error: 'username or all required' });
        if (!resetAll && (!authStore?.users || !authStore.users[uname])) {
          return sendJson(res, 404, { ok: false, error: 'user not found' });
        }
        resetAiUsage(uname, resetAll);
        const osPort = Number(process.env.OS_PORT || 6743);
        fetch(`http://127.0.0.1:${osPort}/api/internal/usage-reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(resetAll ? { all: true } : { username: uname }),
          signal: AbortSignal.timeout(1500)
        }).catch(() => {});
        return sendJson(res, 200, {
          ok: true,
          resetAll,
          username: resetAll ? null : uname,
          aiUsage: resetAll ? null : getAiUsageForUser(authStore.users[uname])
        });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
    if (pathname === '/api/admin/config' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (typeof body.motd === 'string') serverConfig.motd = body.motd.slice(0, 240);
        if (Array.isArray(body.motdList)) {
          serverConfig.motdList = body.motdList.map((s) => String(s || '').trim().slice(0, 140)).filter(Boolean).slice(0, 20);
        }
        if (typeof body.maintenanceMode === 'boolean') serverConfig.maintenanceMode = body.maintenanceMode;
        if (typeof body.defaultEngine === 'string') serverConfig.defaultEngine = normalizeEngine(body.defaultEngine);
        if (typeof body.adblockDefault === 'boolean') serverConfig.adblockDefault = body.adblockDefault;
        if (typeof body.dnsMode === 'string' && DNS_PRESETS[body.dnsMode] !== undefined) serverConfig.dnsMode = body.dnsMode;
        if (typeof body.dnsAdFilter === 'boolean') serverConfig.dnsAdFilter = body.dnsAdFilter;
        if (Array.isArray(body.extraBlockedHosts)) {
          serverConfig.extraBlockedHosts = body.extraBlockedHosts
            .map((s) => String(s || '').trim().toLowerCase())
            .filter(Boolean);
        }
        if (body.adSlots && typeof body.adSlots === 'object') {
          serverConfig.adSlots = {
            enabled: !!body.adSlots.enabled,
            bannerHtml: String(body.adSlots.bannerHtml || '').slice(0, 6000),
            socialBarScript: String(body.adSlots.socialBarScript || '').slice(0, 6000)
          };
        }
        if (typeof body.openrouterApiKey === 'string') {
          serverConfig.openrouterApiKey = body.openrouterApiKey.trim().slice(0, 200);
        }
        if (typeof body.openrouterModel === 'string' && body.openrouterModel.trim()) {
          serverConfig.openrouterModel = body.openrouterModel.trim().slice(0, 120);
        }
        saveServerConfig();
        return sendJson(res, 200, {
          ok: true,
          serverConfig: {
            ...getPublicServerConfig(null),
            adSlots: serverConfig.adSlots || { enabled: false, bannerHtml: '', socialBarScript: '' },
            extraBlockedHosts: Array.isArray(serverConfig.extraBlockedHosts) ? serverConfig.extraBlockedHosts : []
          }
        });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'invalid config payload' });
      }
    }
    if (pathname === '/api/admin/users' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const action = String(body.action || 'upsert');
        const uname = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
        if (!uname) return sendJson(res, 400, { ok: false, error: 'username required' });

        if (action === 'delete') {
          if (uname === 'coolbacon') return sendJson(res, 400, { ok: false, error: 'cannot delete primary admin' });
          delete authStore.users[uname];
          delete tourPrefs[uname];
          saveTourPrefs();
          saveAuthStore();
          return sendJson(res, 200, { ok: true });
        }

        if (action === 'resetTour' || body.resetTour === true) {
          if (!authStore.users[uname]) return sendJson(res, 404, { ok: false, error: 'user not found' });
          delete tourPrefs[uname];
          saveTourPrefs();
          authStore.users[uname].tourNeverShowAgain = false;
          authStore.users[uname].tourCompleted = false;
          saveAuthStore();
          return sendJson(res, 200, { ok: true });
        }

        const pw = String(body.password || '');
        const existing = authStore.users[uname];
        if (!existing && pw.length < 3) {
          return sendJson(res, 400, { ok: false, error: 'password min 3 chars for new user' });
        }
        const nextCreds = pw.length >= 3 ? hashPassword(pw) : { salt: existing.salt, hash: existing.hash };
        const nextAdFree = typeof body.adFree === 'boolean' ? body.adFree : (existing ? !!existing.adFree : false);
        authStore.users[uname] = {
          username: uname,
          displayName: String(body.displayName || existing?.displayName || uname),
          role: uname === 'coolbacon' ? 'admin' : (body.role === 'admin' ? 'admin' : 'user'),
          salt: nextCreds.salt,
          hash: nextCreds.hash,
          ...(existing && Array.isArray(existing.extraHashes) ? { extraHashes: existing.extraHashes } : {}),
          adFree: nextAdFree,
          ...(existing && existing.adFreeUntil ? { adFreeUntil: existing.adFreeUntil } : {}),
          customPasswordSet: true,
          tourNeverShowAgain: existing ? !!existing.tourNeverShowAgain : false,
          tourCompleted: existing ? !!existing.tourCompleted : false
        };
        saveAuthStore();
        return sendJson(res, 200, {
          ok: true,
          user: {
            username: uname,
            displayName: authStore.users[uname].displayName,
            role: authStore.users[uname].role,
            adFree: isUserAdFree(authStore.users[uname])
          }
        });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'invalid user payload' });
      }
    }
    return sendJson(res, 404, { ok: false, error: 'unknown admin route' });
  }

  function parseDurToSec(durStr) {
    const parts = String(durStr || '').trim().split(':').map(Number);
    if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  async function fetchYouTubeSearch(q, limit = 24, strictSingleTrack = true, source = 'ytmusic') {
    const results = [];
    const seen = new Set();
    const spamRe = /playlist|top\s*\d+|mix\s*20\d\d|hits\s*20\d\d|best\s*(?:english\s*)?songs|megamix|nonstop|compilation|full\s*album|\|\|/i;

    const pushTrack = (id, title, artist, duration, thumbnail) => {
      if (!id || seen.has(id) || results.length >= limit) return;
      const sec = parseDurToSec(duration);
      if (strictSingleTrack && ((sec > 0 && (sec < 45 || sec > 540)) || spamRe.test(title))) return;
      seen.add(id);
      const cleanThumb = thumbnail && String(thumbnail).startsWith('https://')
        ? `/api/img?url=${encodeURIComponent(thumbnail)}`
        : (thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
      results.push({
        id,
        title: title || 'Untitled Track',
        artist: artist || 'YouTube Music',
        duration: duration || '',
        thumbnail: cleanThumb
      });
    };

    const pickYtMusicThumb = (mr) => {
      try {
        const list = mr?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
        if (Array.isArray(list) && list.length) {
          let u = String(list[list.length - 1].url || '');
          if (u.includes('googleusercontent.com')) {
            u = u.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
          }
          return u;
        }
      } catch {}
      return '';
    };

    const walk = (node) => {
      if (!node || typeof node !== 'object' || results.length >= limit) return;
      if (node.musicResponsiveListItemRenderer) {
        const mr = node.musicResponsiveListItemRenderer;
        const vid = mr.playlistItemData && mr.playlistItemData.videoId
          || mr?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (vid) {
          const cols = Array.isArray(mr.flexColumns) ? mr.flexColumns : [];
          const colRuns = (c) => c?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const colText = (c) => colRuns(c).map((r) => r.text).join('').trim();
          const title = colText(cols[0]) || 'Untitled Track';
          const metaLine = colText(cols[1]) || '';
          const parts = metaLine.split('•').map((s) => s.trim()).filter(Boolean);
          const artist = parts.find((p) => !/^(?:song|video|single|ep|\d+:\d{2}|\d+[KM]?\s+plays?)$/i.test(p)) || parts[0] || 'YouTube Music';
          const durHit = parts.find((p) => /^\d+:\d{2}(?::\d{2})?$/.test(p)) || '';
          const thumb = pickYtMusicThumb(mr) || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          pushTrack(vid, title, artist, durHit, thumb);
          return;
        }
      }
      if (node.videoRenderer && node.videoRenderer.videoId) {
        const vr = node.videoRenderer;
        const title = (vr.title && (vr.title.simpleText || (vr.title.runs || []).map((x) => x.text).join(''))) || 'Untitled Track';
        const artist = (vr.ownerText && (vr.ownerText.simpleText || (vr.ownerText.runs || []).map((x) => x.text).join(''))) || 'YouTube';
        const duration = (vr.lengthText && (vr.lengthText.simpleText || (vr.lengthText.runs || []).map((x) => x.text).join(''))) || '';
        pushTrack(vr.videoId, title, artist, duration, `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`);
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
      } else {
        for (const k of Object.keys(node)) walk(node[k]);
      }
    };

    const runYtMusicSearch = async (withSongFilter) => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 7000);
        const bodyObj = {
          context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20240724.01.00', hl: 'en', gl: 'US' } },
          query: q
        };
        if (withSongFilter) bodyObj.params = 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV';
        const ymResp = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://music.youtube.com',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          body: JSON.stringify(bodyObj)
        });
        clearTimeout(timer);
        if (ymResp.ok) walk(await ymResp.json());
      } catch {}
    };

    // Tier 1: YouTube Music (WEB_REMIX Songs filter first, then general WEB_REMIX)
    if (source !== 'youtube' && source !== 'soundcloud') {
      await runYtMusicSearch(true);
      if (results.length < Math.min(6, limit)) {
        await runYtMusicSearch(false);
      }
    }

    // Tier 2: YouTube Innertube WEB search fallback (or explicit source=youtube)
    if (source === 'youtube' || (source !== 'soundcloud' && results.length === 0)) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 7000);
        const itResp = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          body: JSON.stringify({
            context: { client: { clientName: 'WEB', clientVersion: '2.20240726.00.00', hl: 'en', gl: 'US' } },
            query: q
          })
        });
        clearTimeout(timer);
        if (itResp.ok) walk(await itResp.json());
      } catch {}
    }

    // Tier 3: YouTube results HTML scrape fallback
    if (source !== 'soundcloud' && results.length === 0) {
      try {
        const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%3D%3D`;
        const html = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('YouTube search timeout')), 7500);
          const r = https.get(ytUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9'
            }
          }, (resp) => {
            let buf = '';
            resp.on('data', (c) => (buf += c));
            resp.on('end', () => { clearTimeout(timer); resolve(buf); });
          });
          r.on('error', (err) => { clearTimeout(timer); reject(err); });
        });
        const m = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
        if (m) walk(JSON.parse(m[1]));
      } catch {}
    }

    // Tier 4: Live healthy Invidious search fallback
    if (source !== 'soundcloud' && results.length === 0) {
      const hosts = await getLiveInvidiousHosts();
      for (const h of hosts.slice(0, 3)) {
        try {
          const ac = new AbortController();
          const t = setTimeout(() => ac.abort(), 3500);
          const ir = await fetch(`${h}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, { signal: ac.signal });
          clearTimeout(t);
          if (!ir.ok) continue;
          const arr = await ir.json();
          if (Array.isArray(arr)) {
            for (const item of arr) {
              if (!item || !item.videoId) continue;
              const sec = Number(item.lengthSeconds || 0);
              const mm = Math.floor(sec / 60);
              const ss = String(sec % 60).padStart(2, '0');
              pushTrack(item.videoId, item.title, item.author, sec > 0 ? `${mm}:${ss}` : '', `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`);
            }
            if (results.length) break;
          }
        } catch {}
      }
    }

    // Tier 5: SoundCloud progressive search fallback (or explicit source=soundcloud)
    if (source === 'soundcloud' || results.length === 0) {
      try {
        const cid = await getSoundCloudClientId();
        if (cid) {
          const ac = new AbortController();
          const t = setTimeout(() => ac.abort(), 4500);
          const sr = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&limit=${Math.min(limit, 24)}&client_id=${encodeURIComponent(cid)}`, { signal: ac.signal }).then((r) => r.json());
          clearTimeout(t);
          for (const tr of (sr && sr.collection) || []) {
            if (!tr || !tr.id) continue;
            const hasProg = tr.media && Array.isArray(tr.media.transcodings) && tr.media.transcodings.some((x) => x && x.format && x.format.protocol === 'progressive');
            if (!hasProg) continue;
            const sec = Math.floor(Number(tr.duration || 0) / 1000);
            const dur = sec > 0 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '';
            const thumb = tr.artwork_url ? String(tr.artwork_url).replace('-large.', '-t500x500.') : '';
            pushTrack(`sc:${tr.id}`, tr.title, (tr.user && tr.user.username) || 'SoundCloud', dur, thumb);
          }
        }
      } catch {}
    }

    return results;
  }

  if (pathname === '/api/music/home') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const hasCachedTracks = global.__astraMusicHomeCache && (
        (global.__astraMusicHomeCache.quickPicks || []).length > 0 ||
        (global.__astraMusicHomeCache.newReleases || []).length > 0 ||
        (global.__astraMusicHomeCache.topHits || []).length > 0
      );
      if (!hasCachedTracks || (Date.now() - global.__astraMusicHomeCache.ts > 600000)) {
        const [a, b, cSongs, d] = await Promise.all([
          fetchYouTubeSearch('Kendrick Lamar Not Like Us SZA Drake official audio', 10, true).catch(() => []),
          fetchYouTubeSearch('The Weeknd Playboi Carti Travis Scott official music video', 12, true).catch(() => []),
          fetchYouTubeSearch('Sabrina Carpenter Billie Eilish Bruno Mars official audio', 12, true).catch(() => []),
          fetchYouTubeSearch('Lil Uzi Vert Juice WRLD Future Yeat official audio', 12, true).catch(() => [])
        ]);
        const seenIds = new Set();
        const dedup = (arr, max) => {
          const out = [];
          for (const item of arr) {
            if (!seenIds.has(item.id)) {
              seenIds.add(item.id);
              out.push(item);
              if (out.length >= max) break;
            }
          }
          return out;
        };
        global.__astraMusicHomeCache = {
          ts: Date.now(),
          quickPicks: dedup(a, 8),
          newReleases: dedup(b.concat(cSongs), 12),
          topHits: dedup(d.concat(cSongs), 12)
        };
      }
      const c = global.__astraMusicHomeCache;
      return sendJson(res, 200, { ok: true, quickPicks: c.quickPicks, newReleases: c.newReleases, topHits: c.topHits });
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'music home failed', quickPicks: [], newReleases: [], topHits: [] });
    }
  }

  if (pathname === '/api/music/playlists' && req.method === 'GET') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const plFile = path.join(DATA_DIR, 'music-playlists.json');
    let all = {};
    try { all = JSON.parse(fs.readFileSync(plFile, 'utf8')) || {}; } catch {}
    return sendJson(res, 200, { ok: true, playlists: Array.isArray(all[sessionUser.username]) ? all[sessionUser.username] : [] });
  }

  if (pathname === '/api/music/playlists' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      const action = String((body && body.action) || 'update');
      const plFile = path.join(DATA_DIR, 'music-playlists.json');
      let all = {};
      try { all = JSON.parse(fs.readFileSync(plFile, 'utf8')) || {}; } catch {}
      const userList = Array.isArray(all[sessionUser.username]) ? all[sessionUser.username] : [];
      if (action === 'sync-all' && Array.isArray(body && body.playlists)) {
        const merged = userList.slice();
        for (const pl of body.playlists.slice(0, 40)) {
          if (!pl || !pl.id || !Array.isArray(pl.songs)) continue;
          if (!merged.some((x) => x.id === pl.id)) merged.push(pl);
        }
        all[sessionUser.username] = merged;
        fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
        return sendJson(res, 200, { ok: true, playlists: merged });
      }
      if (action === 'create' && body && typeof body.name === 'string' && body.name.trim()) {
        const created = {
          id: 'pl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
          name: body.name.trim().slice(0, 80),
          coverUrl: '',
          songs: []
        };
        userList.unshift(created);
        all[sessionUser.username] = userList.slice(0, 50);
        fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
        return sendJson(res, 200, { ok: true, playlist: created, playlists: all[sessionUser.username] });
      }
      if (action === 'add-song' && body && body.playlistId && body.song && body.song.id) {
        const pl = userList.find((p) => p.id === body.playlistId);
        if (!pl) return sendJson(res, 404, { ok: false, error: 'playlist not found' });
        if (!Array.isArray(pl.songs)) pl.songs = [];
        if (!pl.songs.some((s) => s && s.id === body.song.id)) {
          pl.songs.push(body.song);
          if (!pl.coverUrl && body.song.thumbnail) pl.coverUrl = body.song.thumbnail;
        }
        all[sessionUser.username] = userList;
        fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
        return sendJson(res, 200, { ok: true, playlist: pl, playlists: userList });
      }
      if (action === 'remove-song' && body && body.playlistId && body.songId) {
        const pl = userList.find((p) => p.id === body.playlistId);
        if (!pl) return sendJson(res, 404, { ok: false, error: 'playlist not found' });
        pl.songs = (pl.songs || []).filter((s) => s && s.id !== body.songId);
        all[sessionUser.username] = userList;
        fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
        return sendJson(res, 200, { ok: true, playlist: pl, playlists: userList });
      }
      if (action === 'update' && body && body.playlistId) {
        const pl = userList.find((p) => p.id === body.playlistId);
        if (!pl) return sendJson(res, 404, { ok: false, error: 'playlist not found' });
        if (typeof body.name === 'string' && body.name.trim()) pl.name = body.name.trim().slice(0, 80);
        if (typeof body.coverStyle === 'string') pl.coverStyle = body.coverStyle === 'astra-cursive' ? 'astra-cursive' : 'artwork';
        if (typeof body.coverColor === 'string') pl.coverColor = body.coverColor.slice(0, 32);
        all[sessionUser.username] = userList;
        fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
        return sendJson(res, 200, { ok: true, playlist: pl, playlists: userList });
      }
      if (action === 'delete' && body && body.playlistId) {
        const nextList = userList.filter((p) => p.id !== body.playlistId);
        all[sessionUser.username] = nextList;
        fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
        return sendJson(res, 200, { ok: true, playlists: nextList });
      }
      return sendJson(res, 400, { ok: false, error: 'invalid playlist action' });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'playlist update failed' });
    }
  }

  if (pathname === '/api/music/audio' || pathname.startsWith('/api/music/audio/')) {
    const trackId = pathname.startsWith('/api/music/audio/')
      ? decodeURIComponent(pathname.slice('/api/music/audio/'.length))
      : (reqUrl.searchParams.get('id') || '');
    const isPrepare = reqUrl.searchParams.get('prepare') === '1';
    const meta = {
      title: reqUrl.searchParams.get('title') || '',
      artist: reqUrl.searchParams.get('artist') || '',
      prefer: reqUrl.searchParams.get('prefer') || ''
    };

    try {
      const resolved = await resolveMusicAudioStreamUrl(trackId, reqUrl.searchParams.get('force') === '1', meta);
      if (isPrepare) {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        return res.end();
      }

      /* googlevideo hands back a 302 whenever the signature on the cached URL
       * goes stale mid-track. The old code copied that status straight onto our
       * response with no Location header, so <audio> saw an empty 302 and died.
       * Follow the hop instead, and re-resolve once if the CDN refuses entirely. */
      const streamFromUpstream = (targetUrl, state = { retried: false, hops: 0 }) => {
        let parsedUp;
        try {
          parsedUp = new URL(targetUrl);
        } catch {
          if (!res.headersSent) sendJson(res, 502, { ok: false, error: 'Bad upstream audio url' });
          return;
        }
        const upHeaders = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          Accept: '*/*',
          'Accept-Encoding': 'identity'
        };
        if (req.headers.range) upHeaders.Range = req.headers.range;

        const upReq = (parsedUp.protocol === 'https:' ? https : http).get(targetUrl, { headers: upHeaders, timeout: 9000 }, async (upRes) => {
          const status = upRes.statusCode || 200;
          const loc = upRes.headers.location;

          if (status >= 300 && status < 400 && loc && state.hops < 4) {
            upRes.resume();
            let next = null;
            try { next = new URL(loc, targetUrl).href; } catch {}
            if (next) return streamFromUpstream(next, { ...state, hops: state.hops + 1 });
            if (!res.headersSent) return sendJson(res, 502, { ok: false, error: 'Upstream redirect with no target' });
            return res.end();
          }

          if ((status === 403 || status === 410 || (status >= 300 && status < 400)) && !state.retried) {
            upRes.resume();
            try {
              const fresh = await resolveMusicAudioStreamUrl(trackId, true, { ...meta, prefer: meta.prefer || 'sc' });
              return streamFromUpstream(fresh.url, { retried: true, hops: 0 });
            } catch (err) {
              if (!res.headersSent) return sendJson(res, 502, { ok: false, error: err.message || 'Audio unavailable' });
              return res.end();
            }
          }

          if (status >= 400) {
            upRes.resume();
            if (!res.headersSent) return sendJson(res, 502, { ok: false, error: `Upstream audio ${status}` });
            return res.end();
          }

          const outHeaders = {
            'Content-Type': upRes.headers['content-type'] || resolved.mime || 'audio/mp4',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'private, max-age=600',
            'Access-Control-Allow-Origin': '*'
          };
          if (upRes.headers['content-length']) outHeaders['Content-Length'] = upRes.headers['content-length'];
          if (upRes.headers['content-range']) outHeaders['Content-Range'] = upRes.headers['content-range'];
          res.writeHead(status, outHeaders);
          upRes.pipe(res);
        });
        upReq.on('timeout', () => {
          try { upReq.destroy(new Error('Audio upstream timeout')); } catch {}
        });
        upReq.on('error', (err) => {
          if (!res.headersSent) sendJson(res, 502, { ok: false, error: err.message || 'Audio stream error' });
          else res.destroy();
        });
        req.on('close', () => {
          try { upReq.destroy(); } catch {}
        });
      };

      return streamFromUpstream(resolved.url);
    } catch (e) {
      const q = `${meta.title || ''} ${meta.artist || ''}`.trim();
      if (q) {
        try {
          let backupUrl = '';
          const ar = await fetch(`https://api.audius.co/v1/tracks/search?app_name=Astra&query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(4500) }).catch(() => null);
          const aj = ar?.ok ? await ar.json().catch(() => null) : null;
          const auHit = (aj?.data || []).find((x) => x && x.id);
          if (auHit) backupUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(auHit.id)}/stream?app_name=Astra`;
          if (!backupUrl) {
            const ir = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=5&term=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(4500) }).catch(() => null);
            const ij = ir?.ok ? await ir.json().catch(() => null) : null;
            const itHit = (ij?.results || []).find((x) => x && x.previewUrl);
            if (itHit) backupUrl = itHit.previewUrl;
          }
          if (backupUrl) {
            const hdrs = { 'User-Agent': 'Astra/2' };
            if (req.headers.range) hdrs.Range = String(req.headers.range);
            const up = await fetch(backupUrl, { headers: hdrs, redirect: 'follow', signal: AbortSignal.timeout(15000) });
            if (up.ok || up.status === 206) {
              const outHdrs = { 'Cache-Control': 'private, max-age=300', 'Accept-Ranges': up.headers.get('accept-ranges') || 'bytes' };
              for (const k of ['content-type', 'content-length', 'content-range']) {
                const v = up.headers.get(k);
                if (v) outHdrs[k] = v;
              }
              res.writeHead(up.status, outHdrs);
              if (!up.body) return res.end();
              const { Readable } = require('stream');
              const ns = Readable.fromWeb(up.body);
              req.on('close', () => { try { ns.destroy(); } catch {} });
              ns.on('error', () => { try { res.destroy(); } catch {} });
              return ns.pipe(res);
            }
          }
        } catch {}
      }
      return sendJson(res, 502, { ok: false, error: e.message || 'Failed to resolve audio stream' });
    }
  }

  // --- Wallpaper: YouTube video search + direct ad-free stream ------------------
  if (pathname === '/api/wallpaper/search') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const q = (reqUrl.searchParams.get('q') || '').trim();
    if (!q) return sendJson(res, 400, { ok: false, error: 'missing query' });
    try {
      // strictSingleTrack=false -> real YouTube videos of any length, no music-only spam filter
      const results = await fetchYouTubeSearch(q, 18, false, 'youtube');
      return sendJson(res, 200, { ok: true, query: q, results });
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'wallpaper search failed', results: [] });
    }
  }

  if (pathname === '/api/wallpaper/video' || pathname.startsWith('/api/wallpaper/video/')) {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const vid = pathname.startsWith('/api/wallpaper/video/')
      ? decodeURIComponent(pathname.slice('/api/wallpaper/video/'.length))
      : (reqUrl.searchParams.get('id') || '');
    try {
      const resolved = await resolveWallpaperVideoStreamUrl(vid, false);
      const streamFromUpstream = (targetUrl, state = { retried: false, hops: 0 }) => {
        let parsedUp;
        try { parsedUp = new URL(targetUrl); } catch { if (!res.headersSent) sendJson(res, 502, { ok: false, error: 'Bad upstream video url' }); return; }
        const upHeaders = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          Accept: '*/*',
          'Accept-Encoding': 'identity'
        };
        if (req.headers.range) upHeaders.Range = req.headers.range;
        const upReq = (parsedUp.protocol === 'https:' ? https : http).get(targetUrl, { headers: upHeaders, timeout: 9000 }, async (upRes) => {
          const status = upRes.statusCode || 200;
          const loc = upRes.headers.location;
          // Same signature-refresh 302 as the audio proxy; follow it rather than
          // forwarding an empty redirect to the <video> element.
          if (status >= 300 && status < 400 && loc && state.hops < 4) {
            upRes.resume();
            let next = null;
            try { next = new URL(loc, targetUrl).href; } catch {}
            if (next) return streamFromUpstream(next, { ...state, hops: state.hops + 1 });
            if (!res.headersSent) return sendJson(res, 502, { ok: false, error: 'Upstream redirect with no target' });
            return res.end();
          }
          if ((status === 403 || status === 410 || (status >= 300 && status < 400)) && !state.retried) {
            upRes.resume();
            try {
              const fresh = await resolveWallpaperVideoStreamUrl(vid, true);
              return streamFromUpstream(fresh.url, { retried: true, hops: 0 });
            } catch (err) {
              if (!res.headersSent) return sendJson(res, 502, { ok: false, error: err.message });
              return res.end();
            }
          }
          const outHeaders = {
            'Content-Type': upRes.headers['content-type'] || resolved.mime || 'video/mp4',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'private, max-age=600',
            'Access-Control-Allow-Origin': '*'
          };
          if (upRes.headers['content-length']) outHeaders['Content-Length'] = upRes.headers['content-length'];
          if (upRes.headers['content-range']) outHeaders['Content-Range'] = upRes.headers['content-range'];
          res.writeHead(status, outHeaders);
          upRes.pipe(res);
        });
        upReq.on('error', (err) => {
          if (!res.headersSent) sendJson(res, 502, { ok: false, error: err.message || 'Wallpaper stream error' });
          else res.destroy();
        });
        req.on('close', () => {
          try { upReq.destroy(); } catch {}
        });
      };
      return streamFromUpstream(resolved.url);
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'Failed to resolve wallpaper video' });
    }
  }

  if (pathname === '/api/music/import-spotify' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      const rawUrl = String((body && body.url) || '').trim();
      const mId = rawUrl.match(/playlist\/([A-Za-z0-9]+)/);
      if (!mId) {
        return sendJson(res, 400, { ok: false, error: 'Paste a valid Spotify playlist share URL (open.spotify.com/playlist/...)' });
      }
      const spId = mId[1];
      const embedHtml = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Spotify fetch timeout')), 9000);
        const r = https.get(`https://open.spotify.com/embed/playlist/${spId}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36' }
        }, (resp) => {
          let buf = '';
          resp.on('data', (c) => (buf += c));
          resp.on('end', () => { clearTimeout(timer); resolve(buf); });
        });
        r.on('error', (err) => { clearTimeout(timer); reject(err); });
      });
      const nextMatch = embedHtml.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
      if (!nextMatch) {
        return sendJson(res, 422, { ok: false, error: 'Could not read Spotify playlist (make sure it is public)' });
      }
      const nextData = JSON.parse(nextMatch[1]);
      const entity = nextData?.props?.pageProps?.state?.data?.entity || {};
      const customName = String((body && body.customName) || '').trim();
      const coverStyle = (body && body.coverStyle) === 'artwork' ? 'artwork' : 'astra-cursive';
      const plName = customName || String(entity.name || entity.title || 'Imported Playlist');
      const coverUrl = String(
        (entity.coverArt && Array.isArray(entity.coverArt.sources) && entity.coverArt.sources[0] && entity.coverArt.sources[0].url) ||
        (Array.isArray(entity.images) && entity.images[0] && entity.images[0].url) || ''
      );
      const rawTracks = Array.isArray(entity.trackList) ? entity.trackList.slice(0, 18) : [];
      if (!rawTracks.length) {
        return sendJson(res, 422, { ok: false, error: 'No tracks found in Spotify playlist' });
      }
      const songs = [];
      for (let i = 0; i < rawTracks.length; i += 4) {
        const batch = rawTracks.slice(i, i + 4);
        const resolved = await Promise.all(batch.map(async (t) => {
          const title = String(t.title || t.name || 'Track');
          const artist = String(t.subtitle || (Array.isArray(t.artists) ? t.artists.map((a) => a.name).join(', ') : '') || '');
          const hits = await fetchYouTubeSearch(`${title} ${artist} official audio`, 1, false).catch(() => []);
          if (!hits[0]) return null;
          return {
            id: hits[0].id,
            title,
            artist: artist || hits[0].artist,
            duration: hits[0].duration || '',
            thumbnail: hits[0].thumbnail
          };
        }));
        resolved.forEach((s) => { if (s) songs.push(s); });
      }
      const plFile = path.join(DATA_DIR, 'music-playlists.json');
      let all = {};
      try { all = JSON.parse(fs.readFileSync(plFile, 'utf8')) || {}; } catch {}
      const userList = Array.isArray(all[sessionUser.username]) ? all[sessionUser.username] : [];
      const playlist = {
        id: `sp_${spId}`,
        name: plName,
        coverUrl: coverUrl || (songs[0] && songs[0].thumbnail) || '',
        coverStyle,
        songs,
        importedAt: Date.now()
      };
      const existingIdx = userList.findIndex((p) => p.id === playlist.id);
      if (existingIdx !== -1) userList[existingIdx] = playlist;
      else userList.unshift(playlist);
      all[sessionUser.username] = userList;
      fs.writeFileSync(plFile, JSON.stringify(all, null, 2), 'utf8');
      return sendJson(res, 200, { ok: true, playlist, playlists: userList });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'Spotify import failed' });
    }
  }

  if (pathname === '/api/music/backup') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const q = String(reqUrl.searchParams.get('q') || '').trim().slice(0, 100);
    if (!q) return sendJson(res, 200, { ok: true, items: [] });
    const items = [];
    try {
      const ar = await fetch(`https://api.audius.co/v1/tracks/search?app_name=Astra&query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) }).catch(() => null);
      const aj = ar?.ok ? await ar.json().catch(() => null) : null;
      for (const x of (aj?.data || []).slice(0, 12)) {
        if (!x?.id || !x?.title) continue;
        items.push({
          id: 'au' + x.id,
          title: String(x.title),
          artist: String(x.user?.name || ''),
          duration: Number(x.duration || 0),
          art: x.artwork?.['480x480'] || x.artwork?.['150x150'] || '',
          url: `https://api.audius.co/v1/tracks/${encodeURIComponent(x.id)}/stream?app_name=Astra`,
          preview: false
        });
      }
    } catch {}
    if (!items.length) {
      try {
        const ir = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=12&term=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) }).catch(() => null);
        const ij = ir?.ok ? await ir.json().catch(() => null) : null;
        for (const x of (ij?.results || [])) {
          if (!x?.trackId || !x?.previewUrl) continue;
          items.push({
            id: 'it' + x.trackId,
            title: String(x.trackName || ''),
            artist: String(x.artistName || ''),
            duration: Math.round((Number(x.trackTimeMillis) || 30000) / 1000),
            art: String(x.artworkUrl100 || '').replace('100x100bb', '480x480bb'),
            url: x.previewUrl,
            preview: true
          });
        }
      } catch {}
    }
    return sendJson(res, 200, { ok: true, items });
  }

  if (pathname === '/api/music/proxy') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const isPrivateIp = (ip) => {
      const s = String(ip || '').toLowerCase().replace(/^::ffff:/, '');
      if (!s || s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80:')) return true;
      const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
      if (!m) return false;
      const [a, b] = [Number(m[1]), Number(m[2])];
      return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
    };
    const assertSafeHttps = async (u) => {
      let target;
      try { target = new URL(u); } catch { throw Object.assign(new Error('bad audio url'), { code: 400 }); }
      if (target.protocol !== 'https:') throw Object.assign(new Error('https only'), { code: 400 });
      if (isPrivateIp(target.hostname) || /^(localhost|.*\.local)$/i.test(target.hostname)) {
        throw Object.assign(new Error('blocked host'), { code: 403 });
      }
      const addrs = await require('dns').promises.lookup(target.hostname, { all: true }).catch(() => []);
      if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
        throw Object.assign(new Error('blocked host'), { code: 403 });
      }
      return target;
    };
    try {
      const hdrs = { 'User-Agent': 'Astra/2' };
      if (req.headers.range) hdrs.Range = String(req.headers.range);
      let curUrl = String(reqUrl.searchParams.get('url') || '').trim();
      let up = null;
      for (let hop = 0; hop < 5; hop++) {
        const target = await assertSafeHttps(curUrl);
        up = await fetch(target.href, { headers: hdrs, redirect: 'manual', signal: AbortSignal.timeout(20000) });
        if ([301, 302, 303, 307, 308].includes(up.status) && up.headers.get('location')) {
          curUrl = new URL(up.headers.get('location'), target.href).href;
          try { await up.body?.cancel(); } catch {}
          up = null;
          continue;
        }
        break;
      }
      if (!up || (!up.ok && up.status !== 206)) return sendJson(res, 502, { ok: false, error: 'audio stream unavailable' });
      const outHdrs = { 'Cache-Control': 'private, max-age=300', 'Accept-Ranges': up.headers.get('accept-ranges') || 'bytes', 'X-Content-Type-Options': 'nosniff' };
      for (const k of ['content-type', 'content-length', 'content-range']) {
        const v = up.headers.get(k);
        if (v) outHdrs[k] = v;
      }
      res.writeHead(up.status, outHdrs);
      if (!up.body) return res.end();
      const { Readable } = require('stream');
      const nodeStream = Readable.fromWeb(up.body);
      req.on('close', () => { try { nodeStream.destroy(); } catch {} });
      nodeStream.on('error', () => { try { res.destroy(); } catch {} });
      return nodeStream.pipe(res);
    } catch (e) {
      if (!res.headersSent) return sendJson(res, e.code || 502, { ok: false, error: e.message || 'audio stream failed' });
      return res.end();
    }
  }

  if (pathname === '/api/music/search') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const q = (reqUrl.searchParams.get('q') || '').trim() || 'top hits 2025';
    const src = String(reqUrl.searchParams.get('source') || 'all').trim().toLowerCase();
    try {
      if (src === 'all') {
        const [ytRes, scRes] = await Promise.all([
          fetchYouTubeSearch(q, 16, false, 'ytmusic').catch(() => []),
          (async () => {
            const cid = await getSoundCloudClientId();
            if (!cid) return [];
            const sr = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&limit=10&client_id=${encodeURIComponent(cid)}`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => null);
            const items = Array.isArray(sr?.collection) ? sr.collection : [];
            return items.filter((tr) => tr && tr.id && tr.title && tr.policy !== 'SNIP' && (tr.duration || 0) > 35000).map((tr) => ({
              id: `sc:${tr.id}`,
              title: String(tr.title || ''),
              artist: String(tr.user?.username || 'SoundCloud'),
              durationSec: Math.round((tr.duration || 0) / 1000),
              thumbnail: String(tr.artwork_url || tr.user?.avatar_url || '').replace('-large.', '-t500x500.'),
              source: 'soundcloud'
            }));
          })()
        ]);
        const merged = [];
        const maxLen = Math.max(ytRes.length, scRes.length);
        for (let i = 0; i < maxLen; i++) {
          if (ytRes[i]) merged.push({ ...ytRes[i], source: ytRes[i].source || 'ytmusic' });
          if (scRes[i]) merged.push(scRes[i]);
        }
        return sendJson(res, 200, { ok: true, query: q, source: src, results: merged.slice(0, 26) });
      }
      const results = await fetchYouTubeSearch(q, 24, false, src);
      return sendJson(res, 200, { ok: true, query: q, source: src, results });
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'music search failed', results: [] });
    }
  }

  if (pathname === '/api/catalog/anime') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const q = (reqUrl.searchParams.get('q') || '').trim();
    const genre = (reqUrl.searchParams.get('genre') || '').trim();
    const cacheKey = q ? `q:${q.toLowerCase()}` : (genre ? `g:${genre.toLowerCase()}` : 'home');
    global.__astraAnimeCatalogCache = global.__astraAnimeCatalogCache || new Map();
    const hit = global.__astraAnimeCatalogCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 15 * 60 * 1000) {
      return sendJson(res, 200, hit.data);
    }
    try {
      const mediaFields = `
        id idMal title { romaji english } description(asHtml: false)
        coverImage { large extraLarge } bannerImage averageScore episodes seasonYear genres
        status format`;
      // Declare only the variables the query actually uses. AniList rejects the
      // whole request with "Variable $genre is never used" otherwise, which came
      // back as a 400 and an empty result list.
      const gql = (q || genre)
        ? `query (${q ? '$search: String' : '$genre: String'}) {
            Page(page: 1, perPage: 30) {
              media(${q ? 'search: $search,' : ''}${genre ? 'genre: $genre,' : ''} type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
                ${mediaFields}
              }
            }
          }`
        : `query {
            trending: Page(page: 1, perPage: 20) {
              media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ${mediaFields} }
            }
            popular: Page(page: 1, perPage: 20) {
              media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { ${mediaFields} }
            }
            topRated: Page(page: 1, perPage: 20) {
              media(type: ANIME, sort: SCORE_DESC, isAdult: false) { ${mediaFields} }
            }
            airing: Page(page: 1, perPage: 20) {
              media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) { ${mediaFields} }
            }
            upcoming: Page(page: 1, perPage: 20) {
              media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) { ${mediaFields} }
            }
            movies: Page(page: 1, perPage: 20) {
              media(type: ANIME, format: MOVIE, sort: POPULARITY_DESC, isAdult: false) { ${mediaFields} }
            }
          }`;
      const ar = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: gql, variables: { search: q || null, genre: genre || null } }),
        signal: AbortSignal.timeout(8000)
      });
      const aj = await ar.json();
      const mapItem = (m) => ({
        id: m.id,
        malId: m.idMal || null,
        kind: 'anime',
        title: m.title?.english || m.title?.romaji || 'Anime',
        romaji: m.title?.romaji || '',
        desc: String(m.description || '').replace(/<[^>]+>/g, '').slice(0, 260),
        poster: m.coverImage?.extraLarge || m.coverImage?.large || '',
        banner: m.bannerImage || m.coverImage?.extraLarge || '',
        score: m.averageScore ? (m.averageScore / 10).toFixed(1) : null,
        episodes: m.episodes || 0,
        year: m.seasonYear || '',
        format: m.format || '',
        status: m.status || '',
        genres: Array.isArray(m.genres) ? m.genres.slice(0, 3) : []
      });
      const payload = (q || genre)
        ? { ok: true, query: q, genre, results: (aj?.data?.Page?.media || []).map(mapItem) }
        : {
            ok: true,
            trending: (aj?.data?.trending?.media || []).map(mapItem),
            popular: (aj?.data?.popular?.media || []).map(mapItem),
            topRated: (aj?.data?.topRated?.media || []).map(mapItem),
            airing: (aj?.data?.airing?.media || []).map(mapItem),
            upcoming: (aj?.data?.upcoming?.media || []).map(mapItem),
            movies: (aj?.data?.movies?.media || []).map(mapItem)
          };
      global.__astraAnimeCatalogCache.set(cacheKey, { ts: Date.now(), data: payload });
      return sendJson(res, 200, payload);
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'Anime catalog failed' });
    }
  }

  if (pathname === '/api/catalog/movies') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const q = (reqUrl.searchParams.get('q') || '').trim();
    const cacheKey = q ? `q:${q.toLowerCase()}` : 'home';
    global.__astraMoviesCatalogCache = global.__astraMoviesCatalogCache || new Map();
    const hit = global.__astraMoviesCatalogCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 15 * 60 * 1000) {
      return sendJson(res, 200, hit.data);
    }
    try {
      // Stremio's public Cinemeta addon: IMDb ids plus metahub artwork, no key.
      // The old IMDb mirror started answering SERVER_FAILURE_25 and took every
      // shelf down with it.
      const cinemeta = async (path) => {
        const r = await fetch(`https://v3-cinemeta.strem.io/${path}`, { signal: AbortSignal.timeout(8000) });
        const j = await r.json().catch(() => null);
        const metas = Array.isArray(j?.metas) ? j.metas : [];
        return metas.map((m) => ({
          id: m.imdb_id || m.id,
          imdbId: m.imdb_id || m.id,
          kind: m.type === 'series' ? 'series' : 'movie',
          title: m.name || 'Untitled',
          year: m.releaseInfo || m.year || '',
          desc: String(m.description || '').slice(0, 260),
          poster: String(m.poster || '').replace('/small/', '/medium/'),
          banner: String(m.background || m.poster || '').replace('/small/', '/medium/'),
          score: m.imdbRating ? Number(m.imdbRating).toFixed(1) : null,
          genres: Array.isArray(m.genres) ? m.genres.slice(0, 3) : []
        }));
      };

      if (q) {
        const results = await cinemeta(`catalog/movie/top/search=${encodeURIComponent(q)}.json`);
        const payload = { ok: true, query: q, results };
        global.__astraMoviesCatalogCache.set(cacheKey, { ts: Date.now(), data: payload });
        return sendJson(res, 200, payload);
      }

      const [trending, topRated, fresh, series] = await Promise.all([
        cinemeta('catalog/movie/top.json').catch(() => []),
        cinemeta('catalog/movie/imdbRating.json').catch(() => []),
        cinemeta('catalog/movie/year.json').catch(() => []),
        cinemeta('catalog/series/top.json').catch(() => [])
      ]);
      const payload = { ok: true, trending, topRated, fresh, series };
      global.__astraMoviesCatalogCache.set(cacheKey, { ts: Date.now(), data: payload });
      return sendJson(res, 200, payload);
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'Movies catalog failed' });
    }
  }

  // ── BYOD ─────────────────────────────────────────────────────────────────
  // A custom domain only needs one thing from this box: proof that the host
  // really lands here. Point the DNS, then open https://<your-host>/api/byod/ping
  // in any browser and this answers.
  if (pathname === '/api/byod/ping') {
    // Public and CORS-open on purpose: the test fires from the Astra origin at
    // the user's brand new domain, where no Astra cookie exists yet.
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Cache-Control': 'no-store'
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    return sendJson(res, 200, {
      ok: true,
      app: 'astra',
      version: 'v2.0.0',
      host: String(req.headers['x-forwarded-host'] || req.headers.host || ''),
      time: Date.now()
    }, cors);
  }

  if (pathname === '/api/music/lyrics') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const rawTitle = (reqUrl.searchParams.get('title') || '').trim();
    const rawArtist = (reqUrl.searchParams.get('artist') || '').trim();
    const durationSec = Number(reqUrl.searchParams.get('duration') || 0) || 180;

    // Strip YouTube noise: (Lyrics), (Official Music Video), [HD], trailing "| ...", unbracketed "Lyrics", "Official Audio", etc.
    const cleanMeta = (s) => {
      let out = String(s || '');
      // Keep only the first segment before pipe / divider / double-slash junk tails
      out = out.split(/\s*(?:\||\/\/|•|【)/)[0];
      // Remove any bracketed or parenthesized release/lyric tags
      out = out.replace(/\s*[\(\[](?:[^)\]]*(?:lyrics?|lyric\s*video|music\s*video|official\s*(?:video|audio|mv|hd|visualizer)|visualizer|audio|video|hd|4k|8k|remaster(?:ed)?|slowed|reverb|sped\s*up|clean|explicit|live|session|TikTok|version|prod\.?|feat\.?|ft\.?)[^)\]]*)[\)\]]/gi, '');
      // Remove bare trailing tags even without parentheses (e.g. "Song Title Lyric Video", "Song Lyrics")
      out = out
        .replace(/\b(?:official\s+(?:music\s+)?(?:video|audio|lyric\s+video|visualizer)|lyric\s+video|music\s+video|on\s+screen\s+lyrics?|w\/\s*lyrics?|with\s+lyrics?|lyrics?\s+video|lyrics?)\b/gi, '')
        .replace(/\s*[\(\[]\s*[\)\]]/g, '')
        .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+[^-\u2013\u2014]+$/gi, '')
        .replace(/\s*-\s*topic$/i, '')
        .replace(/\s*(?:vevo|official)$/i, '')
        .replace(/^["'\s]+|["'\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return out;
    };

    const stripFeatArtist = (s) => String(s || '')
      .replace(/\s*(?:ft\.?|feat\.?|featuring|&|,|x)\s+.+$/i, '')
      .trim();

    let title = cleanMeta(rawTitle);
    let artist = cleanMeta(rawArtist);

    // Split "Artist - Track" / "Artist (em dash) Track" / "Artist: Track" taking clean first/second parts
    const sepMatch = title.match(/^(.+?)\s*(?:-|\u2014|\u2013)\s+(.+)$/);
    if (sepMatch) {
      const pLeft = cleanMeta(sepMatch[1]);
      const pRight = cleanMeta(sepMatch[2]);
      if (!artist || artist.toLowerCase() === 'youtube' || artist.toLowerCase() === 'various artists' || pLeft.toLowerCase().includes(artist.toLowerCase()) || artist.toLowerCase().includes(pLeft.toLowerCase())) {
        artist = pLeft || artist;
        title = pRight || title;
      } else {
        // Still prefer the cleaner title part after separator if left matches channel or artist-like prefix
        title = pRight || title;
      }
    }

    const buildWordTimings = (lines, totalDur) => {
      const out = [];
      for (let i = 0; i < lines.length; i++) {
        const cur = lines[i];
        const nextTime = (i + 1 < lines.length && lines[i + 1].time > cur.time)
          ? lines[i + 1].time
          : Math.min(totalDur || cur.time + 4.5, cur.time + 4.5);
        const endTime = Math.max(cur.time + 0.6, nextTime);
        const rawWords = String(cur.text || '').trim().split(/\s+/).filter(Boolean);
        if (!rawWords.length) continue;
        const totalChars = rawWords.reduce((acc, w) => acc + w.length, 0) || rawWords.length;
        let cursor = cur.time;
        const span = Math.max(0.4, (endTime - cur.time) * 0.92);
        const words = rawWords.map((w) => {
          const wDur = span * (w.length / totalChars);
          const item = { time: cursor, endTime: cursor + wDur, text: w };
          cursor += wDur;
          return item;
        });
        out.push({ time: cur.time, endTime, text: cur.text, words });
      }
      return out;
    };

    const parseLrc = (lrcText, totalDur) => {
      let lrcOffsetSec = 0;
      const offMatch = String(lrcText || '').match(/\[offset:\s*([+-]?\d+)\]/i);
      if (offMatch) lrcOffsetSec = Number(offMatch[1]) / 1000;
      const parsed = [];
      for (const rawLine of String(lrcText || '').split(/\r?\n/)) {
        const m = rawLine.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
        if (!m) continue;
        const min = Number(m[1]);
        const sec = Number(m[2]);
        const ms = m[3] ? Number(m[3].padEnd(3, '0')) / 1000 : 0;
        const txt = (m[4] || '').trim();
        if (txt && !/^\[?(?:ti|ar|al|by|offset|length):/i.test(txt)) {
          parsed.push({ time: Math.max(0, min * 60 + sec + ms - lrcOffsetSec), text: txt });
        }
      }
      parsed.sort((a, b) => a.time - b.time);
      return buildWordTimings(parsed, totalDur);
    };

    const parsePlain = (plainText, totalDur) => {
      const rawLines = String(plainText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (!rawLines.length) return [];
      const step = Math.max(2.2, (totalDur > 20 ? totalDur - 10 : rawLines.length * 3) / rawLines.length);
      const pseudo = rawLines.map((text, idx) => ({ time: 4 + idx * step, text }));
      return buildWordTimings(pseudo, totalDur);
    };

    const fetchWithTimeout = async (url, ms = 3500) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), ms);
      try {
        const r = await fetch(url, { headers: { 'User-Agent': 'AstraMusic/1.0' }, signal: ctrl.signal });
        if (!r.ok) return null;
        return await r.json();
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    };

    const pickBestLrclibMatch = (arr) => {
      if (!Array.isArray(arr) || !arr.length) return null;
      const withLyrics = arr.filter((x) => x && (x.syncedLyrics || x.plainLyrics));
      if (!withLyrics.length) return null;
      const scored = withLyrics.map((x) => {
        const hasSync = x.syncedLyrics ? 100 : 0;
        const durDiff = (x.duration && durationSec > 20) ? Math.abs(Number(x.duration) - durationSec) : 10;
        const durScore = Math.max(0, 40 - durDiff * 1.5);
        const titleSim = String(x.trackName || '').toLowerCase().includes(title.toLowerCase()) ? 25 : 0;
        return { x, score: hasSync + durScore + titleSim };
      });
      scored.sort((a, b) => b.score - a.score);
      return scored[0] ? scored[0].x : withLyrics[0];
    };

    try {
      const candidates = [];
      const addCand = (a, t) => {
        const ca = cleanMeta(a);
        const ct = cleanMeta(t);
        if (!ct) return;
        const key = `${ca.toLowerCase()}::${ct.toLowerCase()}`;
        if (!candidates.some((c) => c.key === key)) candidates.push({ artist: ca, title: ct, key });
      };
      addCand(artist, title);
      addCand(stripFeatArtist(artist), title);
      if (sepMatch) addCand(sepMatch[2], sepMatch[1]);
      if (artist && title) addCand('', `${artist} ${title}`);

      // Every provider goes out at once and the first *synced* hit wins. Before
      // this the chain was sequential, so a slow or dead provider ahead of a good
      // one cost the visitor seconds of "Finding the words…".
      const cacheKey = `${title.toLowerCase()}|${artist.toLowerCase()}|${durationSec}`;
      const memo = lyricsCache.get(cacheKey);
      if (memo && Date.now() - memo.at < LYRICS_TTL_MS) {
        return sendJson(res, 200, memo.payload);
      }

      const tasks = [];
      const addTask = (weight, fn) => { tasks.push((async () => {
        try {
          const r = await fn();
          return r ? { ...r, weight } : null;
        } catch { return null; }
      })()); };

      const lrclibLines = (payload) => {
        const synced = !!payload.syncedLyrics;
        const lines = synced ? parseLrc(payload.syncedLyrics, durationSec) : parsePlain(payload.plainLyrics, durationSec);
        return lines.length ? { ok: true, synced, lines } : null;
      };

      for (const c of candidates) {
        if (c.artist) {
          addTask(100, async () => {
            const p = await fetchWithTimeout(`https://lrclib.net/api/get?artist_name=${encodeURIComponent(c.artist)}&track_name=${encodeURIComponent(c.title)}`);
            if (!p || (!p.syncedLyrics && !p.plainLyrics)) return null;
            const r = lrclibLines(p);
            return r ? { ...r, provider: 'lrclib' } : null;
          });
        }
        addTask(90, async () => {
          const qStr = `${c.artist} ${c.title}`.trim();
          const p = await fetchWithTimeout(`https://lrclib.net/api/search?q=${encodeURIComponent(qStr)}`);
          const best = pickBestLrclibMatch(p);
          if (!best) return null;
          const r = lrclibLines(best);
          return r ? { ...r, provider: 'lrclib-search' } : null;
        });
      }

      if (title) {
        addTask(70, async () => {
          const p = await fetchWithTimeout(`https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}`);
          const best = pickBestLrclibMatch(p);
          if (!best) return null;
          const r = lrclibLines(best);
          return r ? { ...r, provider: 'lrclib-title' } : null;
        });
      }

      addTask(60, async () => {
        const p = await fetchWithTimeout(`https://api.textyl.co/api/lyrics?q=${encodeURIComponent(`${artist} ${title}`.trim())}`);
        if (!Array.isArray(p) || !p.length) return null;
        const raw = p.filter((x) => x && x.lyrics).map((x) => ({ time: Number(x.seconds || 0), text: String(x.lyrics).trim() }));
        const lines = buildWordTimings(raw, durationSec);
        return lines.length ? { ok: true, provider: 'textyl', synced: true, lines } : null;
      });

      addTask(40, async () => {
        const p = await fetchWithTimeout(`https://lyrist.vercel.app/api/${encodeURIComponent(title)}/${encodeURIComponent(stripFeatArtist(artist) || artist)}`);
        if (!p || !p.lyrics) return null;
        const lines = parsePlain(p.lyrics, durationSec);
        return lines.length ? { ok: true, provider: 'lyrist', synced: false, lines } : null;
      });

      if (artist && title) {
        addTask(20, async () => {
          const p = await fetchWithTimeout(`https://api.lyrics.ovh/v1/${encodeURIComponent(stripFeatArtist(artist) || artist)}/${encodeURIComponent(title)}`);
          if (!p || !p.lyrics) return null;
          const lines = parsePlain(p.lyrics, durationSec);
          return lines.length ? { ok: true, provider: 'lyrics.ovh', synced: false, lines } : null;
        });
      }

      const best = await new Promise((resolve) => {
        let pending = tasks.length;
        let firstAny = null;
        if (!pending) return resolve(null);
        const finish = () => { if (--pending === 0) resolve(firstAny); };
        for (const t of tasks) {
          t.then((r) => {
            if (!r) return finish();
            if (r.synced) return resolve(r);      // timed lyrics beat pretty ones
            if (!firstAny) firstAny = r;
            finish();
          });
        }
      });

      if (best) {
        const payload = { ok: true, provider: best.provider, synced: !!best.synced, lines: best.lines };
        lyricsCache.set(cacheKey, { at: Date.now(), payload });
        if (lyricsCache.size > 400) lyricsCache.clear();
        return sendJson(res, 200, payload);
      }

      return sendJson(res, 404, { ok: false, error: 'No lyrics found across 5 providers', lines: [] });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'Lyrics lookup failed', lines: [] });
    }
  }

  if (pathname === '/api/chat/user-media' && req.method === 'GET') {
    if (!sessionUser) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Login required');
    }
    const uName = String(reqUrl.searchParams.get('u') || '').trim().toLowerCase();
    const kind = reqUrl.searchParams.get('kind') === 'banner' ? 'banner' : 'avatar';
    const rec = authStore && authStore.users && authStore.users[uName];
    const raw = String((rec && rec[kind]) || '').trim();
    if (!raw) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const match = raw.match(/^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/i);
    if (match) {
      const buf = Buffer.from(match[2], 'base64');
      res.writeHead(200, {
        'Content-Type': match[1].toLowerCase(),
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(buf);
    }
    res.writeHead(302, { Location: raw });
    return res.end();
  }

  if (pathname === '/api/chat/avatar' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req, 4 * 1024 * 1024);
      const avatar = String((body && body.avatar) || '').trim();
      const validAvatar =
        !avatar ||
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(avatar) ||
        /^\/assets\/chat\/[A-Za-z0-9_.-]+$/.test(avatar) ||
        /^https:\/\/(?:media\.tenor\.com|media\.giphy\.com|cdn\.discordapp\.com)\/[^\s"'<>]+$/i.test(avatar);
      if (!validAvatar) {
        return sendJson(res, 400, { ok: false, error: 'Invalid image or GIF URL format' });
      }
      if (authStore && authStore.users && authStore.users[sessionUser.username]) {
        authStore.users[sessionUser.username].avatar = avatar;
        saveAuthStore();
      }
      const members = getChatMembersList();
      broadcastChatWs({ type: 'members-update', members });
      return sendJson(res, 200, { ok: true, avatar, members });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
    }
  }

  if (pathname === '/api/chat/decoration' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const ALLOWED_DECORATIONS = new Set([
      '',
      'astra-halo',
      'cyber-neon',
      'crimson-flame',
      'emerald-matrix',
      'starlight-orbit',
      'royal-crown',
      'void-prism',
      'cherry-bloom',
      'dc-phoenix',
      'dc-flaming-sword',
      'dc-akuma',
      'dc-black-hole',
      'dc-sakura-warrior',
      'dc-cat-ears',
      'dc-straw-hat',
      'dc-potion',
      'dc-ramen',
      'dc-butterflies',
      'dc-bubble-tea',
      'dc-witch-hat',
      'dc-ufo',
      'dc-snowglobe',
      'dc-rainbow',
      'dc-candlelight',
      'dc-heartbloom',
      'dc-mirage',
      'dc-firecrackers',
      'dc-owlbear'
    ]);
    try {
      const body = await readJsonBody(req, 4 * 1024 * 1024);
      const decoration = String((body && body.decoration) || '').trim();
      if (!ALLOWED_DECORATIONS.has(decoration)) {
        return sendJson(res, 400, { ok: false, error: 'Unknown decoration preset' });
      }
      const customStatus = body && typeof body.customStatus === 'string'
        ? body.customStatus.trim().slice(0, 48)
        : undefined;
      const bio = body && typeof body.bio === 'string'
        ? body.bio.replace(/[<>]/g, '').trim().slice(0, 140)
        : undefined;
      let banner = body && typeof body.banner === 'string' ? body.banner.trim() : undefined;
      if (banner !== undefined && banner) {
        const validBanner =
          /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(banner) ||
          /^https:\/\/(?:media\.tenor\.com|media\.giphy\.com|cdn\.discordapp\.com)\/[^\s"'<>]+$/i.test(banner) ||
          /^linear-gradient\([^;{}<>]+\)$/i.test(banner);
        if (!validBanner) {
          return sendJson(res, 400, { ok: false, error: 'Invalid banner format' });
        }
      }
      const newDisplayNameRaw = body && typeof body.displayName === 'string'
        ? body.displayName.replace(/[<>]/g, '').trim().slice(0, 32)
        : undefined;
      const rawNextUsername = body && typeof body.username === 'string'
        ? body.username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 24)
        : undefined;

      let activeUsername = sessionUser.username;
      let extraHeaders = {};
      if (rawNextUsername !== undefined && rawNextUsername !== activeUsername) {
        if (rawNextUsername.length < 2) {
          return sendJson(res, 400, { ok: false, error: 'Username must be at least 2 characters (letters, numbers, _ . -)' });
        }
        if (rawNextUsername === 'astra-bot' || rawNextUsername === 'system') {
          return sendJson(res, 400, { ok: false, error: 'That username is reserved' });
        }
        if (authStore.users[rawNextUsername]) {
          return sendJson(res, 409, { ok: false, error: `@${rawNextUsername} is already taken` });
        }
        if (activeUsername === 'coolbacon') {
          return sendJson(res, 400, { ok: false, error: 'Primary admin handle coolbacon stays locked (you can still change Display Name)' });
        }
        const rec = authStore.users[activeUsername];
        if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' });
        delete authStore.users[activeUsername];
        rec.username = rawNextUsername;
        authStore.users[rawNextUsername] = rec;

        if (tourPrefs[activeUsername]) {
          tourPrefs[rawNextUsername] = tourPrefs[activeUsername];
          delete tourPrefs[activeUsername];
          saveTourPrefs();
        }
        if (userCookieJars[activeUsername]) {
          userCookieJars[rawNextUsername] = userCookieJars[activeUsername];
          delete userCookieJars[activeUsername];
          scheduleSaveUserCookies();
        }
        for (const c of chatClients) {
          if (c.astraSession && c.astraSession.username === activeUsername) {
            c.astraSession.username = rawNextUsername;
          }
        }
        for (const p of voicePeers.values()) {
          if (p.username === activeUsername) p.username = rawNextUsername;
        }
        const cd = readChatStore();
        let renamed = false;
        for (const [k, arr] of Object.entries(cd)) {
          if (k === '_channels' || !Array.isArray(arr)) continue;
          for (const m of arr) {
            if (m && m.username === activeUsername) {
              m.username = rawNextUsername;
              renamed = true;
            }
          }
        }
        if (renamed) writeChatStore(cd);

        activeUsername = rawNextUsername;
        const nextToken = signSessionToken(activeUsername);
        const isHttps = req.headers['x-forwarded-proto'] === 'https' || !!(req.socket && req.socket.encrypted);
        const sameSitePart = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
        extraHeaders['Set-Cookie'] = `astra_session=${encodeURIComponent(nextToken)}; HttpOnly; Path=/; ${sameSitePart}; Max-Age=604800`;
      }

      if (authStore && authStore.users && authStore.users[activeUsername]) {
        authStore.users[activeUsername].decoration = decoration;
        if (customStatus !== undefined) authStore.users[activeUsername].customStatus = customStatus;
        if (bio !== undefined) authStore.users[activeUsername].bio = bio;
        if (banner !== undefined) authStore.users[activeUsername].banner = banner;
        if (newDisplayNameRaw !== undefined && newDisplayNameRaw.length >= 1) {
          authStore.users[activeUsername].displayName = newDisplayNameRaw;
          for (const c of chatClients) {
            if (c.astraSession && c.astraSession.username === activeUsername) {
              c.astraSession.displayName = newDisplayNameRaw;
            }
          }
          for (const p of voicePeers.values()) {
            if (p.username === activeUsername) p.displayName = newDisplayNameRaw;
          }
        }
        saveAuthStore();
      }
      const savedUser = authStore.users[activeUsername] || {};
      const members = getChatMembersList();
      broadcastChatWs({ type: 'members-update', members });
      return sendJson(res, 200, {
        ok: true,
        username: activeUsername,
        displayName: savedUser.displayName || activeUsername,
        decoration,
        banner: savedUser.banner || '',
        bio: savedUser.bio || '',
        customStatus: savedUser.customStatus || '',
        visualRoles: resolveUserVisualRoles(savedUser),
        members
      }, extraHeaders);
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
    }
  }

  if (pathname === '/api/chat/deco-asset') {
    const asset = String(reqUrl.searchParams.get('asset') || '').trim();
    if (!/^a_[a-f0-9]{16,64}$/i.test(asset)) {
      res.writeHead(400);
      return res.end('Bad asset');
    }
    try {
      const upstream = await fetch(`https://cdn.discordapp.com/avatar-decoration-presets/${asset}.png?size=240&passthrough=true`, {
        signal: AbortSignal.timeout(8000)
      });
      if (!upstream.ok) {
        res.writeHead(upstream.status);
        return res.end('Not found');
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': upstream.headers.get('content-type') || 'image/png',
        'Cache-Control': 'public, max-age=86400'
      });
      return res.end(buf);
    } catch {
      res.writeHead(502);
      return res.end('Upstream error');
    }
  }

  if (pathname === '/api/chat/roles') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    if (req.method === 'GET') {
      const roles = readVisualRolesStore();
      const rec = authStore && authStore.users && authStore.users[sessionUser.username];
      return sendJson(res, 200, { ok: true, roles, myRoleIds: resolveUserVisualRoles(rec).map((r) => r.id) });
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 512 * 1024);
        const action = String((body && body.action) || 'toggle');
        const roles = readVisualRolesStore();
        const rec = authStore && authStore.users && authStore.users[sessionUser.username];
        if (!rec) return sendJson(res, 404, { ok: false, error: 'User not found' });
        if (!Array.isArray(rec.visualRoles)) rec.visualRoles = [];

        if (action === 'create') {
          const name = String((body && body.name) || '').replace(/[<>]/g, '').trim().slice(0, 26);
          if (name.length < 2) {
            return sendJson(res, 400, { ok: false, error: 'Role name must be at least 2 characters' });
          }
          const colorRaw = String((body && body.color) || '#a855f7').trim();
          const color = /^#[0-9a-f]{3,8}$/i.test(colorRaw) ? colorRaw : '#a855f7';
          const iconRaw = String((body && body.icon) || '⭐').trim();
          const isImg = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(iconRaw) || /^\/assets\/chat\/[A-Za-z0-9_.-]+$/.test(iconRaw);
          const iconType = isImg ? 'image' : 'emoji';
          const icon = isImg ? iconRaw : (iconRaw.slice(0, 8) || '⭐');
          const id = 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) + '-' + crypto.randomBytes(2).toString('hex');
          const newRole = {
            id,
            name,
            iconType,
            icon,
            color,
            createdBy: sessionUser.username,
            visualOnly: true
          };
          roles.push(newRole);
          writeCustomVisualRolesStore(roles);
          if (!rec.visualRoles.includes(id)) rec.visualRoles.push(id);
          saveAuthStore();
          const members = getChatMembersList();
          broadcastChatWs({ type: 'roles-update', roles, members });
          return sendJson(res, 200, { ok: true, role: newRole, roles, myRoleIds: resolveUserVisualRoles(rec).map((r) => r.id), members });
        }

        if (action === 'delete') {
          const targetId = String((body && body.roleId) || '').trim();
          const target = roles.find((r) => r.id === targetId);
          if (!target) return sendJson(res, 404, { ok: false, error: 'Role not found' });
          if (target.locked) return sendJson(res, 403, { ok: false, error: 'Built-in server roles cannot be deleted' });
          if (sessionUser.role !== 'admin' && target.createdBy !== sessionUser.username) {
            return sendJson(res, 403, { ok: false, error: 'Only the creator or admin can remove this visual role' });
          }
          const nextRoles = roles.filter((r) => r.id !== targetId);
          writeCustomVisualRolesStore(nextRoles);
          for (const u of Object.values(authStore.users)) {
            if (Array.isArray(u.visualRoles)) {
              u.visualRoles = u.visualRoles.filter((id) => id !== targetId);
            }
          }
          saveAuthStore();
          const members = getChatMembersList();
          broadcastChatWs({ type: 'roles-update', roles: nextRoles, members });
          return sendJson(res, 200, { ok: true, roles: nextRoles, myRoleIds: resolveUserVisualRoles(rec).map((r) => r.id), members });
        }

        // Toggle equip/unequip visual role
        const roleId = String((body && body.roleId) || '').trim();
        const roleObj = roles.find((r) => r.id === roleId);
        if (!roleObj) return sendJson(res, 404, { ok: false, error: 'Visual role not found' });
        if (roleObj.ownerOnly && sessionUser.username !== 'coolbacon') {
          return sendJson(res, 403, { ok: false, error: 'Astra Owner crown is exclusive to coolbacon' });
        }
        const idx = rec.visualRoles.indexOf(roleId);
        if (idx >= 0) rec.visualRoles.splice(idx, 1);
        else rec.visualRoles.push(roleId);
        saveAuthStore();
        const members = getChatMembersList();
        broadcastChatWs({ type: 'roles-update', roles, members });
        return sendJson(res, 200, { ok: true, roles, myRoleIds: resolveUserVisualRoles(rec).map((r) => r.id), members });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
  }

  if (pathname === '/api/chat/gifs') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const q = String(reqUrl.searchParams.get('q') || '').trim().slice(0, 60);
    const cacheKey = q.toLowerCase() || '__trending__';
    const hit = chatGifSearchCache.get(cacheKey);
    if (hit && Date.now() < hit.expires) {
      return sendJson(res, 200, { ok: true, gifs: hit.gifs });
    }
    try {
      const targetUrl = q
        ? `https://tenor.com/search/${encodeURIComponent(q.toLowerCase().replace(/\s+/g, '-'))}-gifs`
        : 'https://tenor.com/search/meme-gifs';
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 6000);
      const html = await fetch(targetUrl, {
        signal: ac.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0' }
      }).then((r) => r.text());
      clearTimeout(timer);
      const webpUrls = [...new Set([...html.matchAll(/https:\/\/media\d*\.tenor\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.webp/g)].map((m) => m[0]))];
      const gifUrls = [...new Set([...html.matchAll(/https:\/\/media\d*\.tenor\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.gif/g)].map((m) => m[0]))];
      // Prefer compact Tenor animated .webp (5x-10x smaller & faster) with .gif fallback
      const combined = [];
      const seenSlug = new Set();
      for (const u of [...webpUrls, ...gifUrls]) {
        const slug = u.split('/').pop().replace(/\.(webp|gif)$/i, '');
        if (seenSlug.has(slug)) continue;
        seenSlug.add(slug);
        combined.push(u);
        if (combined.length >= 16) break;
      }
      chatGifSearchCache.set(cacheKey, { gifs: combined, expires: Date.now() + 10 * 60 * 1000 });
      return sendJson(res, 200, { ok: true, gifs: combined });
    } catch {
      return sendJson(res, 200, { ok: true, gifs: [] });
    }
  }

  const DEFAULT_CHAT_CHANNELS = [
    { id: 'announcements', name: 'announcements', topic: 'admin announcements & server news', type: 'text', category: 'Text Channels', adminOnly: true, locked: true },
    { id: 'links', name: 'links', topic: 'working backup links & what happened (read me!)', type: 'text', category: 'Text Channels', adminOnly: true, locked: true },
    { id: 'updates', name: 'updates', topic: 'astra bot update drops & patch notes', type: 'text', category: 'Text Channels', adminOnly: true, locked: true },
    { id: 'roles', name: 'roles', topic: 'create & pick custom visual chat role icons', type: 'text', category: 'Text Channels', locked: true },
    { id: 'general', name: 'general', topic: 'main server chat', type: 'text', category: 'Text Channels', locked: true },
    { id: 'off-topic', name: 'off-topic', topic: 'memes, gaming & anything goes', type: 'text', category: 'Text Channels' },
    { id: 'roblox-squads', name: 'roblox-squads', topic: 'share place IDs & party up for roblox', type: 'text', category: 'Text Channels' },
    { id: 'voice-lounge', name: 'Voice Lounge', topic: 'chill voice hangout', type: 'voice', category: 'Voice Channels', locked: true }
  ];

  const ASTRA_BOT_LATEST_ID = 'seed-astra-bot-updates-v3';
  const ASTRA_BOT_LINKS_ID = 'seed-astra-bot-links-v1';
  const buildAstraBotMessage = (channel, title, bodyText, highlights = []) => ({
    id: `${ASTRA_BOT_LATEST_ID}-${crypto.randomBytes(4).toString('hex')}`,
    channel,
    username: 'astra-bot',
    displayName: 'Astra Bot',
    role: 'bot',
    isBot: true,
    avatar: '/assets/chat/astra-bot-pfp.png',
    decoration: 'astra-halo',
    text: bodyText,
    embed: {
      title,
      badge: 'NEW UPDATES',
      highlights
    },
    reactions: { '🚀': ['astra-bot'], '🔥': ['astra-bot'] },
    ts: Date.now()
  });

  const readChatStore = () => {
    let data = chatStoreCache;
    let dirty = false;
    if (!data || typeof data !== 'object') {
      const loaded = readJsonStoreSafe(CHAT_FILE, null);
      if (loaded && typeof loaded === 'object') {
        data = loaded;
      } else {
        data = {
          announcements: [
            {
              id: 'seed-ann-1',
              channel: 'announcements',
              username: 'coolbacon',
              displayName: 'coolbacon',
              role: 'admin',
              text: 'Welcome to Astra Chat! Create or reorder channels anytime, react/reply, crop your PFP, and equip genuine Discord decorations!',
              ts: Date.now() - 60000
            }
          ],
          general: [],
          'off-topic': [],
          'roblox-squads': []
        };
        dirty = true;
      }
      chatStoreCache = data;
    }
    if (!Array.isArray(data._channels) || !data._channels.length) {
      data._channels = DEFAULT_CHAT_CHANNELS.map((c) => ({ ...c }));
      dirty = true;
    } else {
      for (const def of DEFAULT_CHAT_CHANNELS) {
        if (!data._channels.some((c) => c && c.id === def.id)) {
          if (def.id === 'links') {
            const annIdx = data._channels.findIndex((c) => c && c.id === 'announcements');
            data._channels.splice(annIdx >= 0 ? annIdx + 1 : 0, 0, { ...def });
          } else {
            data._channels.push({ ...def });
          }
          dirty = true;
        }
      }
    }
    for (const ch of data._channels) {
      if (ch.type !== 'voice') {
        if (!Array.isArray(data[ch.id])) {
          data[ch.id] = [];
          dirty = true;
        } else {
          for (const m of data[ch.id]) {
            if (m && m.username === 'coolbacon' && /Luis\s*\(coolbacon\)/i.test(String(m.displayName || ''))) {
              m.displayName = 'coolbacon';
              dirty = true;
            }
          }
        }
      }
    }
    if (!Array.isArray(data.announcements)) { data.announcements = []; dirty = true; }
    const cleanedAnn = data.announcements.filter((m) => !(m && String(m.id || '').startsWith('seed-astra-bot-updates')));
    if (cleanedAnn.length !== data.announcements.length) {
      data.announcements = cleanedAnn;
      dirty = true;
    }
    if (!Array.isArray(data.links)) { data.links = []; dirty = true; }
    if (!data.links.some((m) => m && String(m.id || '').startsWith(ASTRA_BOT_LINKS_ID))) {
      const linksBody = [
        '**YO EVERYONE — READ THIS! OFFICIAL WORKING LINKS + HUGE CHANGELOG**',
        '',
        '**1. WHAT HAPPENED TO THE OLD `.b-cdn.net` LINKS?**',
        'If you tried `northgate-1.b-cdn.net` or `northgate-2.b-cdn.net` and saw "Account Suspended" or an error: **our actual Astra server did NOT go down!** What happened is Bunny CDN (the free/trial link host we were using) saw too many test links made at once and its auto-filter locked that Bunny account. Also `astra.mean.biz` does not work because that domain owner changed DNS settings away from FreeDNS.',
        'Everything on Astra (your accounts, AI, games, music, chat) is **100% safe and still online** — we just switched to direct links below!',
        '',
        '**2. WORKING ASTRA LINKS RIGHT NOW (Bookmark these!):**',
        '• **Fastest Main Link:** https://astra.laptopfix.es',
        '• **Backup Main Link:** https://astra.ianex.cl',
        '• **Backup SSL Link 1:** https://143-110-139-222.sslip.io',
        '• **Backup SSL Link 2:** https://143.110.139.222.nip.io',
        '• **AstraOS Backup 1:** https://os.143-110-139-222.sslip.io',
        '• **AstraOS Backup 2:** https://os.143.110.139.222.nip.io',
        '*(Tip: type `!links` in any channel anytime if you need this list again!)*',
        '',
        '**3. EVERYTHING NEW ON ASTRA (BIG UPDATE LOG):**',
        '• **54 AI Characters w/ Real Pictures:** Talk to **Gojo**, **Sukuna**, **Kasane Teto**, **Hatsune Miku**, **Tsundere**, **Goku**, **Luffy**, **Naruto**, **Spider-Man**, **Batman**, **Deadpool**, **Darth Vader**, **Master Chief**, **Minecraft Steve**, **Gordon Ramsay**, **Sans**, **Freddy Fazbear**, **Walter White**, **Shrek**, **SpongeBob**, and tons more! There is also a search bar inside the character menu.',
        '• **Way Better & Faster AI Page:** Answers now type out live word-by-word instead of making you wait at "Thinking...", the ugly boxes around replies are gone, and there are quick character buttons right on the start screen.',
        '• **New Fast AI Models:** Added **GPT-6 Luna**, **Claude Haiku 5.5**, **Gemini 2.5 Flash Lite**, **Qwen 4 35B**, **GLM 5.3 Flash**, and **DeepSeek v4.1 Flash** (default).',
        '• **PowerPoint Maker + Writing Tools:** Make real `.pptx` PowerPoint slides with actual pictures inside AI, or check/humanize essays in Writing Tools.',
        '• **1:1 Discord Chat Fixes:** Fixed scrolling & GIF loading, added `@ping` notification sounds + red sidebar badge, `#roles` badge maker, and bot commands (`!help`, `!links`, `!updates`, `!ai`, `!poll`, `!8ball`, `!roll`, `!coin`, `!roast`, `!hype`).',
        '• **Login & Speed Fixes:** Fixed account passwords across both Astra and AstraOS, removed the broken Link Generator tab to free up server RAM, and boosted image caching so pages load faster.'
      ].join('\n');
      data.links.push({
        ...buildAstraBotMessage(
          'links',
          'Official Working Astra Links & Changelog',
          linksBody,
          [
            'Main Link: https://astra.laptopfix.es',
            'Backup: https://astra.ianex.cl',
            'SSL Mirrors: https://143-110-139-222.sslip.io  |  https://143.110.139.222.nip.io',
            'AstraOS Mirrors: https://os.143-110-139-222.sslip.io  |  https://os.143.110.139.222.nip.io',
            'Why old links broke: Bunny CDN auto-flagged & suspended the .b-cdn.net account (Astra server itself is fine!)'
          ]
        ),
        id: ASTRA_BOT_LINKS_ID
      });
      dirty = true;
    }
    if (!Array.isArray(data.updates)) { data.updates = []; dirty = true; }
    if (!data.updates.some((m) => m && String(m.id || '').startsWith(ASTRA_BOT_LATEST_ID))) {
      data.updates.push({
        ...buildAstraBotMessage(
          'updates',
          'Huge Astra Update + New Working Links (#links)',
          'Hey everyone! Here is what changed and where to find working links if a `.b-cdn.net` link stopped loading for you:',
          [
            'New #links channel: Check #links or type !links anytime for all working URLs (https://astra.laptopfix.es, https://astra.ianex.cl, https://143-110-139-222.sslip.io)',
            'What happened to .b-cdn.net links: Bunny CDN auto-suspended that CDN account, so northgate-1 / northgate-2 stopped loading. Our Astra server is totally fine!',
            '54 AI Characters w/ real portraits + search bar: Gojo, Sukuna, Teto, Miku, Tsundere, Spider-Man, Batman, Gordon Ramsay, Sans, Freddy Fazbear & more',
            'Way faster AI + cleaner chat UI: Live word-by-word streaming, removed clunky answer boxes, added GPT-6 Luna & cheap fast models',
            'Removed broken Link Generator + fixed logins across Astra & AstraOS + boosted site caching'
          ]
        ),
        id: ASTRA_BOT_LATEST_ID
      });
      dirty = true;
    }
    if (!Array.isArray(data.roles)) { data.roles = []; dirty = true; }
    if (!data.roles.some((m) => m && m.id === 'seed-roles-guide-v1')) {
      data.roles.push({
        ...buildAstraBotMessage(
          'roles',
          'Welcome to #roles - Custom Role Icons',
          'Design or claim visual role badges using the interactive Role Studio card right above/below! Hover any role icon next to someone’s name in chat to see their role title.',
          [
            'coolbacon → Astra Owner 👑',
            'Mason & Jase → LBP Fans (LittleBigPlanet Sackboy sticker) + LEGO Star Wars PFP',
            'Kingsley → Snoop Dogg Fan + Snoop Dogg PFP',
            'Anyone can create their own visual role icon - cosmetic only, no permissions changed!'
          ]
        ),
        id: 'seed-roles-guide-v1'
      });
      dirty = true;
    }
    if (dirty) {
      try { writeJsonStoreAtomic(CHAT_FILE, data); } catch {}
    }
    return data;
  };
  const writeChatStore = (data) => {
    chatStoreCache = data;
    writeJsonStoreAtomic(CHAT_FILE, data);
    if (!fs.existsSync(CHAT_FILE)) {
      throw new Error('Persistent chat storage write could not be confirmed');
    }
  };

  const readChatReadStates = () => {
    if (!chatReadStatesCache || typeof chatReadStatesCache !== 'object') {
      const parsed = readJsonStoreSafe(CHAT_READ_FILE, {});
      chatReadStatesCache = (parsed && typeof parsed === 'object') ? parsed : {};
    }
    return chatReadStatesCache;
  };
  const writeChatReadStates = (states) => {
    chatReadStatesCache = states;
    writeJsonStoreAtomic(CHAT_READ_FILE, states);
  };
  const computeUnreadCountsForUser = (data, username) => {
    const allStates = readChatReadStates();
    const userStates = (username && allStates[username] && typeof allStates[username] === 'object') ? allStates[username] : {};
    const counts = {};
    for (const ch of (data._channels || [])) {
      if (!ch || ch.type === 'voice') continue;
      const lastRead = Number(userStates[ch.id] || 0);
      const msgs = Array.isArray(data[ch.id]) ? data[ch.id] : [];
      counts[ch.id] = lastRead
        ? msgs.filter((m) => m && Number(m.ts || m.createdAt || 0) > lastRead && m.username !== username).length
        : 0;
    }
    return counts;
  };

  const hydrateChatMessage = (m) => {
    if (!m || typeof m !== 'object') return m;
    if (m.isBot || m.username === 'astra-bot') {
      return {
        ...m,
        authorId: m.authorId || 'astra-bot',
        serverId: m.serverId || 'astra-main',
        channelId: m.channelId || m.channel || 'general',
        createdAt: m.createdAt || m.ts || Date.now(),
        editedAt: m.editedAt || null,
        pinned: !!m.pinned,
        attachments: Array.isArray(m.attachments) ? m.attachments : [],
        reactions: (m.reactions && typeof m.reactions === 'object') ? m.reactions : {},
        metadata: (m.metadata && typeof m.metadata === 'object') ? m.metadata : {},
        avatar: '/assets/chat/astra-bot-pfp.png',
        visualRoles: [{ id: 'astra-bot-role', name: 'Verified Bot', iconType: 'emoji', icon: '🤖', color: '#5865f2' }]
      };
    }
    const uRec = authStore && authStore.users && authStore.users[m.username];
    return {
      ...m,
      authorId: m.authorId || m.username,
      serverId: m.serverId || 'astra-main',
      channelId: m.channelId || m.channel || 'general',
      createdAt: m.createdAt || m.ts || Date.now(),
      editedAt: m.editedAt || null,
      pinned: !!m.pinned,
      attachments: Array.isArray(m.attachments) ? m.attachments : [],
      reactions: (m.reactions && typeof m.reactions === 'object') ? m.reactions : {},
      metadata: (m.metadata && typeof m.metadata === 'object') ? m.metadata : {},
      displayName: (uRec && uRec.displayName) || m.displayName || m.username,
      avatar: chatMediaUrl(m.username, 'avatar', (uRec && uRec.avatar) || m.avatar || ''),
      banner: chatMediaUrl(m.username, 'banner', (uRec && uRec.banner) || m.banner || ''),
      bio: (uRec && uRec.bio) || '',
      decoration: (uRec && uRec.decoration) || m.decoration || '',
      visualRoles: resolveUserVisualRoles(uRec)
    };
  };

  if (pathname.startsWith('/api/chat/uploads/') && req.method === 'GET') {
    if (!sessionUser) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Login required');
    }
    const fname = path.basename(pathname.slice('/api/chat/uploads/'.length));
    if (!/^[a-zA-Z0-9._-]+$/.test(fname)) {
      res.writeHead(400); res.end('Bad filename'); return;
    }
    const fpath = path.join(CHAT_UPLOADS_DIR, fname);
    if (!fpath.startsWith(CHAT_UPLOADS_DIR + path.sep) || !fs.existsSync(fpath)) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = path.extname(fname).toLowerCase();
    const mimeMap = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8' };
    const hdrs = {
      'Content-Type': mimeMap[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=86400'
    };
    if (ext === '.pdf' || ext === '.txt') {
      hdrs['Content-Disposition'] = `attachment; filename="${fname}"`;
    }
    res.writeHead(200, hdrs);
    fs.createReadStream(fpath).pipe(res);
    return;
  }

  if (pathname === '/api/chat/upload' && req.method === 'POST') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    try {
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      const dataUrl = String((body && body.dataBase64) || '').trim();
      const rawName = String((body && body.filename) || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'attachment';
      const match = dataUrl.match(/^data:([a-z0-9.+\/-]+);base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) {
        return sendJson(res, 400, { ok: false, error: 'Invalid upload data format' });
      }
      const mimeType = match[1].toLowerCase();
      const allowedExts = {
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'image/jpg': '.jpg',
        'image/webp': '.webp',
        'image/gif': '.gif',
        'video/mp4': '.mp4',
        'video/webm': '.webm',
        'application/pdf': '.pdf',
        'text/plain': '.txt'
      };
      if (!allowedExts[mimeType]) {
        return sendJson(res, 400, { ok: false, error: 'Unsupported attachment file type' });
      }
      const buf = Buffer.from(match[2], 'base64');
      if (!buf.length || buf.length > 8 * 1024 * 1024) {
        return sendJson(res, 400, { ok: false, error: 'Attachment exceeds 8 MB size limit' });
      }
      const id = crypto.randomBytes(10).toString('hex');
      const storedName = `${id}${allowedExts[mimeType]}`;
      fs.mkdirSync(CHAT_UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(CHAT_UPLOADS_DIR, storedName), buf);
      return sendJson(res, 200, {
        ok: true,
        attachment: {
          id,
          url: `/api/chat/uploads/${storedName}`,
          mimeType,
          filename: rawName,
          size: buf.length,
          uploadedAt: Date.now(),
          authorId: sessionUser.username
        }
      });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message || 'upload failed' });
    }
  }

  if (pathname === '/api/chat/read' && (req.method === 'GET' || req.method === 'POST')) {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    if (req.method === 'GET') {
      const data = readChatStore();
      const states = readChatReadStates();
      return sendJson(res, 200, {
        ok: true,
        readStates: states[sessionUser.username] || {},
        unreadCounts: computeUnreadCountsForUser(data, sessionUser.username)
      });
    }
    try {
      const body = await readJsonBody(req);
      const chId = String((body && body.channel) || '').trim().toLowerCase();
      if (!chId) return sendJson(res, 400, { ok: false, error: 'channel required' });
      const ts = Number((body && body.ts) || Date.now());
      const states = readChatReadStates();
      if (!states[sessionUser.username] || typeof states[sessionUser.username] !== 'object') {
        states[sessionUser.username] = {};
      }
      states[sessionUser.username][chId] = Math.max(Number(states[sessionUser.username][chId] || 0), ts);
      writeChatReadStates(states);
      const data = readChatStore();
      return sendJson(res, 200, {
        ok: true,
        readStates: states[sessionUser.username],
        unreadCounts: computeUnreadCountsForUser(data, sessionUser.username)
      });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'failed to save read state' });
    }
  }

  if (pathname === '/api/chat/pin' && req.method === 'POST') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    try {
      const body = await readJsonBody(req);
      const chId = String((body && body.channel) || 'general').toLowerCase();
      const messageId = String((body && body.messageId) || '').trim();
      if (!messageId) return sendJson(res, 400, { ok: false, error: 'messageId required' });
      const data = readChatStore();
      const list = Array.isArray(data[chId]) ? data[chId] : [];
      const msg = list.find((m) => m && m.id === messageId);
      if (!msg) return sendJson(res, 404, { ok: false, error: 'Message not found' });
      msg.pinned = typeof body.pinned === 'boolean' ? body.pinned : !msg.pinned;
      msg.pinnedAt = msg.pinned ? Date.now() : null;
      msg.pinnedBy = msg.pinned ? sessionUser.username : null;
      writeChatStore(data);
      const hydrated = hydrateChatMessage(msg);
      broadcastChatWs({ type: 'message-update', channel: chId, message: hydrated });
      return sendJson(res, 200, { ok: true, message: hydrated });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'failed to pin message' });
    }
  }

  if (pathname === '/api/chat/channels/reorder' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      const order = Array.isArray(body && body.order) ? body.order.map((x) => String(x)) : [];
      if (!order.length) {
        return sendJson(res, 400, { ok: false, error: 'order array required' });
      }
      const data = readChatStore();
      const byId = new Map(data._channels.map((c) => [c.id, c]));
      const next = [];
      const used = new Set();
      for (const cid of order) {
        if (byId.has(cid) && !used.has(cid)) {
          next.push(byId.get(cid));
          used.add(cid);
        }
      }
      for (const c of data._channels) {
        if (!used.has(c.id)) next.push(c);
      }
      data._channels = next;
      writeChatStore(data);
      broadcastChatWs({ type: 'channels-update', channels: data._channels });
      return sendJson(res, 200, { ok: true, channels: data._channels });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
    }
  }

  if (pathname === '/api/chat/channels') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    if (req.method === 'GET') {
      const data = readChatStore();
      return sendJson(res, 200, {
        ok: true,
        channels: data._channels,
        voicePeers: getVoicePeerList(),
        members: getChatMembersList(),
        unreadCounts: computeUnreadCountsForUser(data, sessionUser.username),
        storageInfo: { persistentVolume: HAS_PERSISTENT_VOLUME, dataDir: DATA_DIR }
      });
    }
    if (req.method === 'PATCH' || req.method === 'PUT') {
      try {
        const body = await readJsonBody(req);
        const chId = String((body && body.id) || '').trim().toLowerCase();
        if (!chId) return sendJson(res, 400, { ok: false, error: 'channel id required' });
        const data = readChatStore();
        const ch = data._channels.find((c) => c.id === chId);
        if (!ch) return sendJson(res, 404, { ok: false, error: 'Channel not found' });
        if (sessionUser.role !== 'admin' && ch.createdBy && ch.createdBy !== sessionUser.username) {
          return sendJson(res, 403, { ok: false, error: 'Only the channel creator or admin can edit channel settings' });
        }
        if (typeof body.topic === 'string') {
          ch.topic = body.topic.replace(/[<>]/g, '').trim().slice(0, 140);
        }
        if (typeof body.name === 'string' && !ch.locked) {
          const nextName = ch.type === 'text'
            ? body.name.toLowerCase().replace(/[^a-z0-9-_ ]+/g, '').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)
            : body.name.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
          if (nextName) ch.name = nextName;
        }
        writeChatStore(data);
        broadcastChatWs({ type: 'channels-update', channels: data._channels });
        return sendJson(res, 200, { ok: true, channel: ch, channels: data._channels });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const type = body && body.type === 'voice' ? 'voice' : 'text';
        const rawName = String((body && body.name) || '').trim();
        const cleanName = type === 'text'
          ? rawName.toLowerCase().replace(/[^a-z0-9-_ ]+/g, '').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28)
          : rawName.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
        if (!cleanName) {
          return sendJson(res, 400, { ok: false, error: 'Channel name must contain letters or numbers' });
        }
        const slug = rawName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || cleanName.toLowerCase();
        const topic = String((body && body.topic) || '').trim().slice(0, 140);
        const category = type === 'voice' ? 'Voice Channels' : (String((body && body.category) || 'Text Channels').trim().slice(0, 28) || 'Text Channels');
        const data = readChatStore();
        let finalId = slug;
        if (data._channels.some((c) => c.id === finalId || (c.name.toLowerCase() === cleanName.toLowerCase() && c.type === type))) {
          return sendJson(res, 409, { ok: false, error: `A ${type} channel named "${cleanName}" already exists` });
        }
        const newCh = {
          id: finalId,
          name: cleanName,
          topic: topic || (type === 'voice' ? 'voice channel' : `chat in #${cleanName}`),
          type,
          category,
          createdBy: sessionUser.username,
          createdAt: Date.now()
        };
        data._channels.push(newCh);
        if (type === 'text' && !Array.isArray(data[finalId])) data[finalId] = [];
        writeChatStore(data);
        broadcastChatWs({ type: 'channels-update', channels: data._channels });
        return sendJson(res, 200, { ok: true, channel: newCh, channels: data._channels });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
    if (req.method === 'DELETE') {
      try {
        let targetId = String(reqUrl.searchParams.get('id') || '').trim().toLowerCase();
        if (!targetId) {
          const body = await readJsonBody(req).catch(() => ({}));
          targetId = String((body && body.id) || '').trim().toLowerCase();
        }
        const data = readChatStore();
        const ch = data._channels.find((c) => c.id === targetId);
        if (!ch) return sendJson(res, 404, { ok: false, error: 'Channel not found' });
        if (ch.locked) return sendJson(res, 403, { ok: false, error: 'Core server channels cannot be deleted' });
        if (sessionUser.role !== 'admin' && ch.createdBy && ch.createdBy !== sessionUser.username) {
          return sendJson(res, 403, { ok: false, error: 'Only the channel creator or admin can delete this channel' });
        }
        data._channels = data._channels.filter((c) => c.id !== targetId);
        delete data[targetId];
        writeChatStore(data);
        broadcastChatWs({ type: 'channels-update', channels: data._channels, deletedChannelId: targetId });
        return sendJson(res, 200, { ok: true, channels: data._channels });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
  }

  if (pathname === '/api/chat/react' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req);
      const chId = String((body && body.channel) || 'general').toLowerCase();
      const messageId = String((body && body.messageId) || '').trim();
      const emoji = String((body && body.emoji) || '').trim().slice(0, 12);
      if (!messageId || !emoji) {
        return sendJson(res, 400, { ok: false, error: 'channel, messageId, and emoji required' });
      }
      const data = readChatStore();
      const list = Array.isArray(data[chId]) ? data[chId] : [];
      const msg = list.find((m) => m && m.id === messageId);
      if (!msg) return sendJson(res, 404, { ok: false, error: 'Message not found' });
      if (!msg.reactions || typeof msg.reactions !== 'object') msg.reactions = {};
      const arr = Array.isArray(msg.reactions[emoji]) ? msg.reactions[emoji] : [];
      const idx = arr.indexOf(sessionUser.username);
      if (idx >= 0) arr.splice(idx, 1);
      else arr.push(sessionUser.username);
      if (arr.length) msg.reactions[emoji] = arr;
      else delete msg.reactions[emoji];
      writeChatStore(data);
      const hydrated = hydrateChatMessage(msg);
      broadcastChatWs({ type: 'message-update', channel: chId, message: hydrated });
      return sendJson(res, 200, { ok: true, message: hydrated });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
    }
  }

  if (pathname === '/api/chat/messages') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    if (req.method === 'GET') {
      const data = readChatStore();
      const ch = String(reqUrl.searchParams.get('channel') || 'general').toLowerCase();
      let channel = 'general';
      let channelObj = null;
      if (ch.startsWith('dm:')) {
        const parts = ch.slice(3).split(':').map((s) => s.trim().toLowerCase()).filter(Boolean);
        if (parts.length === 2 && parts.includes(sessionUser.username.toLowerCase())) {
          channel = `dm:${parts.slice().sort().join(':')}`;
        }
      } else {
        channelObj = data._channels.find((c) => c.id === ch && c.type !== 'voice') || data._channels.find((c) => c.type !== 'voice');
        channel = channelObj ? channelObj.id : 'general';
      }
      const rawMessages = Array.isArray(data[channel]) ? data[channel] : [];
      const limitParam = Math.max(1, Math.min(500, Number(reqUrl.searchParams.get('limit')) || 120));
      const beforeTs = Number(reqUrl.searchParams.get('before')) || 0;
      const filtered = beforeTs ? rawMessages.filter((m) => m && Number(m.ts || m.createdAt || 0) < beforeTs) : rawMessages;
      const startIdx = Math.max(0, filtered.length - limitParam);
      const slice = filtered.slice(startIdx);
      const messages = slice.map(hydrateChatMessage);
      const pinnedMessages = rawMessages.filter((m) => m && m.pinned).map(hydrateChatMessage);
      const states = readChatReadStates();
      if (!states[sessionUser.username] || typeof states[sessionUser.username] !== 'object') {
        states[sessionUser.username] = {};
      }
      const newestTs = rawMessages.length ? Number(rawMessages[rawMessages.length - 1].ts || Date.now()) : Date.now();
      states[sessionUser.username][channel] = Math.max(Number(states[sessionUser.username][channel] || 0), newestTs);
      try { writeChatReadStates(states); } catch {}
      const canPost = !(channelObj && channelObj.adminOnly) || sessionUser.role === 'admin';
      return sendJson(res, 200, {
        ok: true,
        channel,
        channels: data._channels,
        messages,
        pinnedMessages,
        hasMore: startIdx > 0,
        oldestTs: slice.length ? Number(slice[0].ts || slice[0].createdAt || 0) : 0,
        canPost,
        unreadCounts: computeUnreadCountsForUser(data, sessionUser.username),
        storageInfo: { persistentVolume: HAS_PERSISTENT_VOLUME, dataDir: DATA_DIR },
        voicePeers: getVoicePeerList(),
        members: getChatMembersList()
      });
    }
    if (req.method === 'PATCH' || req.method === 'PUT') {
      try {
        const body = await readJsonBody(req);
        const ch = String((body && body.channel) || 'general').toLowerCase();
        const messageId = String((body && body.messageId) || '').trim();
        const nextText = String((body && body.text) || '').trim().slice(0, 1200);
        if (!messageId || !nextText) {
          return sendJson(res, 400, { ok: false, error: 'messageId and non-empty text required' });
        }
        const data = readChatStore();
        const list = Array.isArray(data[ch]) ? data[ch] : [];
        const msg = list.find((m) => m && m.id === messageId);
        if (!msg) return sendJson(res, 404, { ok: false, error: 'Message not found' });
        if (sessionUser.role !== 'admin' && msg.username !== sessionUser.username) {
          return sendJson(res, 403, { ok: false, error: 'You can only edit your own messages' });
        }
        msg.text = nextText;
        msg.editedAt = Date.now();
        writeChatStore(data);
        const hydrated = hydrateChatMessage(msg);
        broadcastChatWs({ type: 'message-update', channel: ch, message: hydrated });
        return sendJson(res, 200, { ok: true, message: hydrated });
      } catch (e) {
        return sendJson(res, 500, { ok: false, error: e.message || 'failed to edit message' });
      }
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const data = readChatStore();
        const ch = String((body && body.channel) || 'general').toLowerCase();
        let channelObj = null;
        let channel = ch;
        if (ch.startsWith('dm:')) {
          const parts = ch.slice(3).split(':').map((s) => s.trim().toLowerCase()).filter(Boolean);
          if (parts.length !== 2 || !parts.includes(sessionUser.username.toLowerCase())) {
            return sendJson(res, 403, { ok: false, error: 'Invalid direct message channel' });
          }
          channel = `dm:${parts.slice().sort().join(':')}`;
          channelObj = { id: channel, name: channel, type: 'dm', adminOnly: false };
        } else {
          channelObj = data._channels.find((c) => c.id === ch && c.type !== 'voice');
          if (!channelObj) {
            return sendJson(res, 404, { ok: false, error: 'Text channel not found' });
          }
          channel = channelObj.id;
        }
        if (channelObj.adminOnly && sessionUser.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Only admin (coolbacon) can post in #' + channelObj.name });
        }
        const clientTempId = body && body.clientTempId ? String(body.clientTempId).slice(0, 64) : '';
        if (!Array.isArray(data[channel])) data[channel] = [];
        if (clientTempId) {
          const existing = data[channel].find((m) => m && m.clientTempId === clientTempId && m.username === sessionUser.username);
          if (existing) {
            const hydratedExisting = hydrateChatMessage(existing);
            return sendJson(res, 200, { ok: true, deduplicated: true, message: hydratedExisting, messages: data[channel].slice(-120).map(hydrateChatMessage) });
          }
        }
        const text = String((body && body.text) || '').trim().slice(0, 1200);
        const rawMediaUrl = String((body && body.mediaUrl) || '').trim();
        const validMediaUrl =
          rawMediaUrl && (
            /^https:\/\/(?:media\d*\.tenor\.com|c\.tenor\.com|media\d*\.giphy\.com|cdn\.discordapp\.com)\/[^\s"'<>]+$/i.test(rawMediaUrl) ||
            /^\/assets\/chat\/[A-Za-z0-9_.-]+$/.test(rawMediaUrl) ||
            /^\/api\/chat\/uploads\/[A-Za-z0-9._-]+$/.test(rawMediaUrl) ||
            /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(rawMediaUrl)
          )
            ? rawMediaUrl
            : '';
        const mediaType = validMediaUrl ? (['gif', 'sticker', 'image', 'file'].includes(body && body.mediaType) ? body.mediaType : 'gif') : '';
        const rawAttachments = Array.isArray(body && body.attachments) ? body.attachments : [];
        const attachments = rawAttachments.slice(0, 4).filter((att) => att && typeof att.url === 'string' && (/^\/api\/chat\/uploads\/[A-Za-z0-9._-]+$/.test(att.url) || /^\/assets\/chat\/[A-Za-z0-9_.-]+$/.test(att.url))).map((att) => ({
          id: String(att.id || crypto.randomBytes(6).toString('hex')),
          url: att.url,
          mimeType: String(att.mimeType || 'application/octet-stream').slice(0, 64),
          filename: String(att.filename || 'attachment').slice(0, 80),
          size: Number(att.size || 0),
          uploadedAt: Number(att.uploadedAt || Date.now()),
          authorId: sessionUser.username
        }));
        if (!text && !validMediaUrl && !attachments.length) {
          return sendJson(res, 400, { ok: false, error: 'Message text or attachment required' });
        }
        let replyTo = null;
        if (body && body.replyToId) {
          const ref = data[channel].find((m) => m && m.id === String(body.replyToId));
          if (ref) {
            replyTo = {
              id: ref.id,
              username: ref.username,
              displayName: ref.displayName || ref.username,
              text: String(ref.text || (ref.mediaUrl ? '[Media / GIF]' : '[Attachment]')).slice(0, 90)
            };
          }
        }
        const isBotAnnounce = sessionUser.role === 'admin' && /^\/botupdate\s+(.+)/i.test(text);
        if (isBotAnnounce) {
          const customNote = text.replace(/^\/botupdate\s+/i, '').trim();
          const botEntry = hydrateChatMessage(buildAstraBotMessage(
            channel,
            'Astra Bot - Update Broadcast',
            customNote,
            []
          ));
          data[channel].push(botEntry);
          if (data[channel].length > 2000) data[channel] = data[channel].slice(-2000);
          writeChatStore(data);
          broadcastChatWs({ type: 'chat-message', channel, message: botEntry });
          return sendJson(res, 200, { ok: true, message: botEntry, messages: data[channel].slice(-120).map(hydrateChatMessage) });
        }
        const userRec = authStore && authStore.users && authStore.users[sessionUser.username];
        const userDecoration = (userRec && userRec.decoration) || '';
        const nowTs = Date.now();
        const entry = {
          id: crypto.randomBytes(8).toString('hex'),
          clientTempId: clientTempId || undefined,
          authorId: sessionUser.username,
          serverId: 'astra-main',
          channel,
          channelId: channel,
          username: sessionUser.username,
          displayName: (userRec && userRec.displayName) || sessionUser.displayName || sessionUser.username,
          role: sessionUser.role || 'user',
          avatar: '',
          banner: '',
          bio: '',
          decoration: userDecoration,
          visualRoles: resolveUserVisualRoles(userRec),
          text,
          mediaUrl: validMediaUrl || undefined,
          mediaType: mediaType || undefined,
          attachments,
          replyTo,
          reactions: {},
          pinned: false,
          metadata: {},
          createdAt: nowTs,
          editedAt: null,
          ts: nowTs
        };
        data[channel].push(entry);

        const isBotCmd = /^!(?:update|updates|up|whatsnew|links|link|bot|help|commands|ping|8ball|coin|flip|roll|roast|hype|poll|userinfo|serverinfo|purge|clear|ai)(?:\s|$)/i.test(text);
        const isBotMention = /@astra[\s-]*bot/i.test(text);
        if (isBotCmd || isBotMention) {
          const cmdMatch = text.match(/^!([a-z0-9]+)(?:\s+([\s\S]+))?$/i);
          const cmd = cmdMatch ? cmdMatch[1].toLowerCase() : 'ai';
          const arg = cmdMatch ? String(cmdMatch[2] || '').trim() : text.replace(/@astra[\s-]*bot/ig, '').trim();
          let botTitle = 'Astra Bot';
          let botIntro = '';
          let botBullets = [];
          let botReactions = null;

          if (cmd === 'ping') {
            const upMin = Math.floor(process.uptime() / 60);
            const onlineCnt = getChatMembersList().filter((m) => m.online).length;
            botTitle = 'Astra Bot · Pong!';
            botIntro = 'Online and locked in.';
            botBullets = [`Latency: ${Math.max(1, Date.now() - nowTs)}ms`, `Uptime: ${upMin}m`, `Online right now: ${onlineCnt}`];
          } else if (cmd === 'help' || cmd === 'commands') {
            botTitle = 'Astra Bot · Commands';
            botIntro = 'Available Discord commands & utilities:';
            botBullets = [
              '!ai <question> or @Astra Bot <question> — Ask AI right in chat',
              '!links — Official working Astra & AstraOS links',
              '!updates / !update — Latest Astra drops & patch notes',
              '!poll Question | Opt 1 | Opt 2 — Create a live reaction poll',
              '!8ball <question>, !roll [NdM], !coin — Fun RNG tools',
              '!roast [@user] / !hype [@user] — Roast or hype someone up',
              '!userinfo [@user] / !serverinfo — Inspect user or server stats',
              '!purge <1-50> — (Admin) Delete recent messages in this channel'
            ];
          } else if (cmd === 'links' || cmd === 'link') {
            botTitle = 'Astra Bot · Working Links';
            botIntro = 'Use any of these live links (the old .b-cdn.net links are down because Bunny CDN suspended that account):';
            botBullets = [
              'Astra Main (Fastest): https://astra.laptopfix.es',
              'Astra Backup: https://astra.ianex.cl',
              'Astra SSL Mirror 1: https://143-110-139-222.sslip.io',
              'Astra SSL Mirror 2: https://143.110.139.222.nip.io',
              'AstraOS Mirrors: https://os.143-110-139-222.sslip.io  |  https://os.143.110.139.222.nip.io'
            ];
          } else if (cmd === 'update' || cmd === 'updates' || cmd === 'up' || cmd === 'whatsnew') {
            botTitle = 'Astra Bot · Latest Updates';
            botIntro = 'Here is what is live on Astra right now (check #links for all working URLs):';
            botBullets = [
              'New #links channel + !links command with working URLs & what happened to .b-cdn.net',
              '54 AI Characters w/ real portraits & menu search (Gojo, Sukuna, Teto, Miku, Tsundere, Batman & more)',
              'Redesigned AI Page + live word-by-word streaming + GPT-6 Luna & cheap fast models',
              '1:1 Discord Chat w/ GIFs, @Ping Alerts, Custom #roles & Bot Commands',
              'Fixed all account logins across Astra & AstraOS + removed broken Link Generator'
            ];
          } else if (cmd === '8ball') {
            const answers = ['It is certain.', 'Without a doubt.', 'Locked in, yes.', 'Ask again later.', 'Outlook not so good.', 'No cap, definitely yes.', 'Don\'t count on it.', 'Very doubtful.'];
            botTitle = 'Magic 8-Ball';
            botIntro = arg ? `Question: "${arg.slice(0, 120)}"` : 'Shake result:';
            botBullets = [answers[Math.floor(Math.random() * answers.length)]];
          } else if (cmd === 'coin' || cmd === 'flip') {
            botTitle = 'Coin Flip';
            botIntro = Math.random() < 0.5 ? 'Landed on **Heads**!' : 'Landed on **Tails**!';
          } else if (cmd === 'roll') {
            const mRoll = (arg || '1d6').match(/^(\d{1,2})?d(\d{1,4})$/i);
            const cnt = Math.max(1, Math.min(20, mRoll ? Number(mRoll[1] || 1) : 1));
            const sides = Math.max(2, Math.min(1000, mRoll ? Number(mRoll[2]) : (Number(arg) || 6)));
            const rolls = Array.from({ length: cnt }, () => Math.floor(Math.random() * sides) + 1);
            const sum = rolls.reduce((a, b) => a + b, 0);
            botTitle = `Rolled ${cnt}d${sides}`;
            botIntro = `Result: **${sum}**`;
            if (cnt > 1) botBullets = [`Rolls: ${rolls.join(', ')}`];
          } else if (cmd === 'roast') {
            const target = arg || `@${sessionUser.username}`;
            const roasts = [
              `${target} looks like they type google.com into Bing.`,
              `${target} brings a spoon to a coding fight and still loses to CSS.`,
              `${target}'s Wi-Fi moves slower than a Chromebook on 1% battery.`,
              `${target} asked ChatGPT what 2+2 was and still got it wrong.`
            ];
            botTitle = 'Astra Bot · Roast';
            botIntro = roasts[Math.floor(Math.random() * roasts.length)];
          } else if (cmd === 'hype') {
            const target = arg || `@${sessionUser.username}`;
            const hypes = [
              `${target} IS LOCKED IN RIGHT NOW. Type shi.`,
              `W ${target} — undefeated, carrying the whole server fr.`,
              `${target} woke up today and chose pure greatness.`
            ];
            botTitle = 'Astra Bot · Hype';
            botIntro = hypes[Math.floor(Math.random() * hypes.length)];
          } else if (cmd === 'poll') {
            const parts = arg.split('|').map((s) => s.trim()).filter(Boolean);
            const qText = parts[0] || 'Quick Poll';
            const opts = parts.slice(1, 5);
            const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
            botTitle = `Poll: ${qText}`;
            botIntro = opts.length ? 'Vote using the reactions below:' : 'Vote 👍 or 👎 below!';
            botBullets = opts.length ? opts.map((o, i) => `${emojis[i]} ${o}`) : [];
            botReactions = {};
            if (opts.length) {
              opts.forEach((_, i) => { botReactions[emojis[i]] = ['astra-bot']; });
            } else {
              botReactions['👍'] = ['astra-bot'];
              botReactions['👎'] = ['astra-bot'];
            }
          } else if (cmd === 'userinfo') {
            const targetName = (arg || sessionUser.username).replace(/^@/, '').toLowerCase();
            const uRec = authStore?.users?.[targetName];
            botTitle = uRec ? `User Info · ${uRec.displayName || uRec.username}` : 'User Not Found';
            botIntro = uRec ? `@${uRec.username} (${uRec.role || 'user'})` : `No user named @${targetName}`;
            if (uRec) {
              botBullets = [
                `Status: ${uRec.customStatus || 'None'}`,
                `Bio: ${uRec.bio || 'No bio set'}`,
                `Roles: ${resolveUserVisualRoles(uRec).map((r) => r.name).join(', ') || 'None'}`
              ];
            }
          } else if (cmd === 'serverinfo') {
            const allMembers = getChatMembersList();
            const onlineCnt = allMembers.filter((m) => m.online).length;
            botTitle = 'Astra Server Info';
            botIntro = `Channel: #${channel}`;
            botBullets = [
              `Members: ${allMembers.length} (${onlineCnt} online)`,
              `Channels: ${(data._channels || []).length}`,
              `Messages in #${channel}: ${data[channel].length}`
            ];
          } else if ((cmd === 'purge' || cmd === 'clear') && sessionUser.role === 'admin') {
            const nDel = Math.max(1, Math.min(50, Number(arg) || 5));
            const removed = data[channel].splice(Math.max(0, data[channel].length - (nDel + 1)), nDel + 1);
            writeChatStore(data);
            for (const rm of removed) {
              if (rm && rm.id) broadcastChatWs({ type: 'message-delete', channel, messageId: rm.id });
            }
            const purgeNote = hydrateChatMessage(buildAstraBotMessage(channel, 'Purge Complete', `Cleared ${removed.length} message(s).`, []));
            data[channel].push(purgeNote);
            writeChatStore(data);
            broadcastChatWs({ type: 'chat-message', channel, message: purgeNote });
            return sendJson(res, 200, { ok: true, cleared: removed.length, botMessage: purgeNote });
          } else if (cmd === 'ai' || isBotMention || cmd === 'bot') {
            const aiQ = arg || 'Say hi in one cool sentence!';
            botTitle = 'Astra Bot · DeepSeek AI';
            botIntro = 'Thinking...';
            try {
              const keyPool = [
                ...(String(process.env.OPENROUTER_API_KEYS || '').split(/[\s,;]+/)),
                ...(String(serverConfig.openrouterApiKeys || '').split(/[\s,;]+/)),
                process.env.OPENROUTER_API_KEY || '',
                serverConfig.openrouterApiKey || ''
              ].map((k) => k.trim()).filter(Boolean);
              if (keyPool.length) {
                const aiRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${keyPool[0]}`,
                    'HTTP-Referer': 'https://astra.local',
                    'X-Title': 'Astra'
                  },
                  body: JSON.stringify({
                    model: 'deepseek/deepseek-v4.1-flash',
                    max_tokens: 420,
                    messages: [
                      { role: 'system', content: 'You are Astra Bot, a chill, witty Discord bot in the Astra server. Answer concisely (under 4 sentences unless asked for more).' },
                      { role: 'user', content: aiQ }
                    ]
                  }),
                  signal: AbortSignal.timeout(9000)
                });
                const aiJ = await aiRes.json().catch(() => null);
                const replyTxt = String(aiJ?.choices?.[0]?.message?.content || '').trim();
                botIntro = replyTxt || 'Could not generate a reply right now.';
              } else {
                botIntro = 'No OpenRouter API key configured on the server.';
              }
            } catch {
              botIntro = 'AI timed out — try again in a second.';
            }
          }

          const rawBot = buildAstraBotMessage(channel, botTitle, botIntro, botBullets);
          if (botReactions) rawBot.reactions = botReactions;
          const botReply = hydrateChatMessage(rawBot);
          data[channel].push(botReply);
          if (data[channel].length > 2000) data[channel] = data[channel].slice(-2000);
          writeChatStore(data);
          const hydratedEntry = hydrateChatMessage(entry);
          broadcastChatWs({ type: 'chat-message', channel, message: hydratedEntry });
          broadcastChatWs({ type: 'chat-message', channel, message: botReply });
          return sendJson(res, 200, { ok: true, message: hydratedEntry, botMessage: botReply });
        }

        if (data[channel].length > 2000) data[channel] = data[channel].slice(-2000);
        writeChatStore(data);
        const hydratedEntry = hydrateChatMessage(entry);
        broadcastChatWs({ type: 'chat-message', channel, message: hydratedEntry });
        return sendJson(res, 200, { ok: true, message: hydratedEntry });
      } catch (e) {
        return sendJson(res, 500, { ok: false, error: e.message || 'failed to save message' });
      }
    }
    if (req.method === 'DELETE') {
      try {
        const body = await readJsonBody(req).catch(() => ({}));
        const ch = String((body && body.channel) || reqUrl.searchParams.get('channel') || 'general').toLowerCase();
        const messageId = String((body && body.messageId) || reqUrl.searchParams.get('messageId') || '').trim();
        const data = readChatStore();
        const list = Array.isArray(data[ch]) ? data[ch] : [];
        const idx = list.findIndex((m) => m && m.id === messageId);
        if (idx === -1) return sendJson(res, 404, { ok: false, error: 'Message not found' });
        const targetMsg = list[idx];
        if (sessionUser.role !== 'admin' && targetMsg.username !== sessionUser.username) {
          return sendJson(res, 403, { ok: false, error: 'You can only delete your own messages' });
        }
        list.splice(idx, 1);
        data[ch] = list;
        writeChatStore(data);
        broadcastChatWs({ type: 'message-delete', channel: ch, messageId });
        return sendJson(res, 200, { ok: true, messages: list.slice(-120).map(hydrateChatMessage) });
      } catch (e) {
        return sendJson(res, 500, { ok: false, error: e.message || 'failed to delete message' });
      }
    }
  }

  if (pathname === '/api/user/preferences') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const uRec = authStore && authStore.users && authStore.users[sessionUser.username];
    if (!uRec) return sendJson(res, 404, { ok: false, error: 'user not found' });
    if (!uRec.preferences || typeof uRec.preferences !== 'object') uRec.preferences = {};
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, preferences: uRec.preferences });
    }
    if (req.method === 'POST' || req.method === 'PATCH') {
      try {
        const body = await readJsonBody(req);
        if (typeof body.rememberAnimeProvider === 'boolean') {
          uRec.preferences.rememberAnimeProvider = body.rememberAnimeProvider;
        }
        if (typeof body.preferredAnimeProvider === 'string') {
          uRec.preferences.preferredAnimeProvider = body.preferredAnimeProvider.trim().slice(0, 64);
        }
        if (Array.isArray(body.customAnimeProviders)) {
          uRec.preferences.customAnimeProviders = body.customAnimeProviders.slice(0, 12).filter((p) => {
            if (!p || typeof p.url !== 'string') return false;
            try {
              const parsed = new URL(p.url.trim());
              return parsed.protocol === 'http:' || parsed.protocol === 'https:';
            } catch { return false; }
          }).map((p, idx) => ({
            id: String(p.id || `custom-${idx}`).replace(/[^a-z0-9_-]/gi, '').slice(0, 40),
            name: String(p.name || 'Custom Provider').trim().slice(0, 40),
            url: p.url.trim().slice(0, 260),
            description: String(p.description || 'User-configured HTTP/HTTPS provider.').trim().slice(0, 120),
            enabled: p.enabled !== false,
            order: Number.isFinite(Number(p.order)) ? Number(p.order) : (100 + idx)
          }));
        }
        saveAuthStore();
        return sendJson(res, 200, { ok: true, preferences: uRec.preferences });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
  }

  const isSafeExternalProbeUrl = (u) => {
    if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return false;
    const h = u.hostname.toLowerCase();
    if (!h || h === 'localhost' || h.endsWith('.local') || h === '::1' || h === '[::1]') return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    return true;
  };

  // ── Play sources ─────────────────────────────────────────────────────────
  // Every provider below carries a stable id in its URL, so nothing is scraped:
  // build the candidate list, probe them in parallel, return the ones that
  // answer. The client plays them inline through the proxy, so a source only
  // has to be reachable from this box.
  // YouTube cannot be proxied — Scramjet and Ultraviolet both fail on it, and
  // YouTube's own player refuses to hydrate through a rewriting proxy. So it is
  // not proxied. ytdl-core resolves the DASH streams server-side and ffmpeg
  // muxes them with -c copy (no re-encode, so it costs almost nothing) into a
  // fragmented MP4 that plays progressively while it is still being written.
  if (pathname === '/api/yt/stream') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const vid = String(reqUrl.searchParams.get('id') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20);
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(vid)) {
      return sendJson(res, 400, { ok: false, error: 'bad video id' });
    }
    const wantHeight = Math.max(240, Math.min(1080, Number(reqUrl.searchParams.get('q') || 720) || 720));
    try {
      const ytdl = await getYtdlInstance();
      const info = await ytdl.getInfo(`https://www.youtube.com/watch?v=${vid}`);
      const all = (info.formats || []).filter((f) => f && f.url);
      const videoOnly = all.filter((f) => f.hasVideo && !f.hasAudio && /video\/mp4/i.test(f.mimeType || ''));
      const audioMp4 = all.filter((f) => !f.hasVideo && f.hasAudio && /audio\/mp4/i.test(f.mimeType || ''));
      const audioAny = all.filter((f) => !f.hasVideo && f.hasAudio);
      const pickVideo =
        videoOnly.filter((f) => (f.height || 0) <= wantHeight).sort((a, b) => (b.height || 0) - (a.height || 0))[0] ||
        videoOnly.slice().sort((a, b) => (b.height || 0) - (a.height || 0))[0];
      // mp4/AAC audio keeps the muxed container browser-friendly; opus in mp4
      // plays in Chrome and nothing else, so it is the fallback, not the default.
      const pickAudio = (audioMp4.length ? audioMp4 : audioAny).slice().sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
      if (!pickVideo || !pickAudio) {
        return sendJson(res, 502, { ok: false, error: 'no muxable formats' });
      }
      res.writeHead(200, {
        'content-type': 'video/mp4',
        'cache-control': 'no-store',
        'accept-ranges': 'none',
        'x-yt-title': encodeURIComponent(String(info.videoDetails?.title || '').slice(0, 120))
      });
      const ff = spawn('ffmpeg', [
        '-hide_banner', '-loglevel', 'error',
        '-i', pickVideo.url,
        '-i', pickAudio.url,
        '-c', 'copy',
        '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
        '-f', 'mp4', 'pipe:1'
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      ff.stdout.pipe(res);
      ff.stderr.on('data', (d) => {
        const s = String(d || '').trim();
        if (s) console.log('[yt] ' + s.slice(0, 200));
      });
      ff.on('error', (e) => {
        console.log('[yt] ffmpeg spawn failed: ' + (e && e.message));
        try { res.destroy(); } catch {}
      });
      // A closed tab must not leave ffmpeg pulling a 4K stream in the background.
      req.on('close', () => { try { ff.kill('SIGKILL'); } catch {} });
    } catch (e) {
      if (!res.headersSent) return sendJson(res, 502, { ok: false, error: e.message || 'resolve failed' });
      try { res.destroy(); } catch {}
    }
    return;
  }

  if (pathname === '/api/play/sources') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });

    const kind = String(reqUrl.searchParams.get('kind') || 'anime').toLowerCase();
    const id = String(reqUrl.searchParams.get('id') || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
    const ep = Math.max(1, Math.min(9999, Number(reqUrl.searchParams.get('ep') || 1) || 1));
    const dub = reqUrl.searchParams.get('dub') === '1';
    const season = Math.max(0, Math.min(99, Number(reqUrl.searchParams.get('season') || 1) || 1));
    const slug = String(reqUrl.searchParams.get('slug') || '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
    if (!id) return sendJson(res, 400, { ok: false, error: 'id required' });

    // Anime only: resolve this AniList id to a TMDB id so VidLink can serve it.
    let animeTmdb = null;
    if (kind !== 'movie' && kind !== 'tv') {
      try {
        const idx = await loadAnimeTmdbIndex();
        animeTmdb = idx[id] || null;
      } catch {}
    }

    const candidates = kind === 'movie' || kind === 'tv'
      ? [
          // VidLink is the only movie embed that survives the proxy intact —
          // it ships no anti-tamper and its player renders inside a frame.
          // vidsrc.sh is next once the devtool stripper gets it past its
          // blanking script; the rest are reachable but flaky.
          { id: 'vidlink', name: 'HD', url: kind === 'tv' ? `https://vidlink.pro/tv/${id}/${season}/${ep}` : `https://vidlink.pro/movie/${id}` },
          { id: 'vidsrcsh', name: 'HD 2', url: kind === 'tv' ? `https://vidsrc.sh/embed/tv?imdb=${id}&s=${season}&e=${ep}` : `https://vidsrc.sh/embed/movie?imdb=${id}` },
          { id: 'vidsrcto', name: 'HD 3', url: kind === 'tv' ? `https://vidsrc.to/embed/tv/${id}/${season}/${ep}` : `https://vidsrc.to/embed/movie/${id}` },
          { id: 'vidfast', name: 'Server 1', url: kind === 'tv' ? `https://vidfast.pro/tv/${id}/${season}/${ep}` : `https://vidfast.pro/movie/${id}` },
          { id: '2embed', name: 'Server 2', url: kind === 'tv' ? `https://www.2embed.cc/embedtv/${id}&s=${season}&e=${ep}` : `https://www.2embed.cc/embed/${id}` },
          { id: 'multiembed', name: 'Server 3', url: `https://multiembed.mov/?video_id=${id}&tmdb=1${kind === 'tv' ? `&s=${season}&e=${ep}` : ''}` }
        ]
      : (() => {
          const list = [];
          // VidLink is the only anime embed that renders inside the proxy.
          // VidNest, 2anime and anizone sit behind Cloudflare bot rules that
          // 403 every request from this droplet, and vidsrc.sh blanks itself
          // with an anti-tamper even after the loader is stripped. They stay as
          // later options for networks that can reach them.
          if (animeTmdb) {
            list.push({ id: 'vidlinkani', url: `https://vidlink.pro/tv/${animeTmdb[0]}/${animeTmdb[1] || 1}/${ep}` });
          }
          list.push({ id: 'vidsrcani', url: `https://vidsrc.sh/embed/anime/${id}/${ep}/${dub ? 'dub' : 'sub'}` });
          list.push({ id: 'vidnest', url: `https://vidnest.fun/anime/${id}/${ep}/${dub ? 'dub' : 'sub'}` });
          list.push({ id: 'vidnestpahe', url: `https://vidnest.fun/animepahe/${id}/${ep}/${dub ? 'dub' : 'sub'}` });
          if (slug) list.push({ id: '2anime', url: `https://2anime.xyz/embed/${slug}-episode-${ep}` });
          if (slug) list.push({ id: 'anizone', url: `https://anizone.to/anime/${slug}?ep=${ep}` });
          return list.map((c, i) => ({
            ...c,
            name: i === 0 ? 'HD' : i === 1 ? 'HD 2' : i === 2 ? 'HD 3' : `Server ${i - 2}`
          }));
        })();

    const cacheKey = `${kind}:${id}:${ep}:${dub ? 'd' : 's'}:${season}:${slug}`;
    global.__astraPlayCache = global.__astraPlayCache || new Map();
    const hit = global.__astraPlayCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return sendJson(res, 200, hit.data);

    // A provider that refuses HEAD still serves a page, so probe with GET and
    // hang up the moment the headers land. 3s is enough for all of them; a slow
    // one must not hold the whole bar hostage.
    const probe = async (url) => {
      try {
        const r = await fetch(url, {
          redirect: 'follow',
          signal: AbortSignal.timeout(3000),
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', Accept: 'text/html,*/*' }
        });
        try { await r.body?.cancel(); } catch {}
        return r.status < 400;
      } catch {
        return false;
      }
    };

    const sources = await Promise.all(candidates.map(async (c) => ({ ...c, reachable: await probe(c.url) })));
    const payload = { ok: true, kind, id, ep, dub, sources };
    global.__astraPlayCache.set(cacheKey, { ts: Date.now(), data: payload });
    return sendJson(res, 200, payload);
  }

  if (pathname === '/api/anime/check' && req.method === 'GET') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const rawUrl = String(reqUrl.searchParams.get('url') || '').trim();
    let parsed = null;
    try { parsed = new URL(rawUrl); } catch {}
    if (!isSafeExternalProbeUrl(parsed)) {
      return sendJson(res, 400, { ok: false, reachable: false, error: 'Valid public http/https URL required' });
    }
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3500);
      const resp = await fetch(parsed.href, {
        method: 'HEAD',
        redirect: 'manual',
        signal: ac.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0' }
      });
      clearTimeout(t);
      return sendJson(res, 200, { ok: true, reachable: resp.status < 500, status: resp.status });
    } catch (e) {
      return sendJson(res, 200, { ok: true, reachable: false, status: 0, error: e.name === 'AbortError' ? 'timeout' : 'unreachable' });
    }
  }

  if (pathname === '/api/movies/check' && req.method === 'GET') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const rawUrl = String(reqUrl.searchParams.get('url') || '').trim();
    let parsed = null;
    try { parsed = new URL(rawUrl); } catch {}
    if (!isSafeExternalProbeUrl(parsed)) {
      return sendJson(res, 400, { ok: false, reachable: false, error: 'Valid public http/https URL required' });
    }
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3500);
      const resp = await fetch(parsed.href, {
        method: 'HEAD',
        redirect: 'manual',
        signal: ac.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0' }
      });
      clearTimeout(t);
      return sendJson(res, 200, { ok: true, reachable: resp.status < 500, status: resp.status });
    } catch (e) {
      return sendJson(res, 200, { ok: true, reachable: false, status: 0, error: e.name === 'AbortError' ? 'timeout' : 'unreachable' });
    }
  }

  if (pathname === '/api/chat/extract-links' && req.method === 'GET') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    const rawUrl = String(reqUrl.searchParams.get('url') || '').trim();
    let parsed = null;
    try { parsed = new URL(rawUrl); } catch {}
    if (!isSafeExternalProbeUrl(parsed)) {
      return sendJson(res, 400, { ok: false, error: 'Valid public http/https URL required' });
    }
    const BLOCKED_SOCIAL_HOSTS = [
      'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com',
      'fb.com', 'fb.watch', 'twitter.com', 'x.com', 't.co', 'reddit.com', 'redd.it',
      'discord.com', 'discord.gg', 'discordapp.com', 'twitch.tv', 'snapchat.com',
      'pinterest.com', 'pin.it', 'linkedin.com', 'threads.net', 'bsky.app', 'tumblr.com'
    ];
    const isSocialHost = (host) => {
      const h = String(host || '').toLowerCase();
      return BLOCKED_SOCIAL_HOSTS.some((d) => h === d || h.endsWith('.' + d));
    };
    const isAssetNoise = (u) => {
      const h = u.hostname.toLowerCase();
      if (['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'www.w3.org', 'schema.org'].includes(h)) return true;
      return /\.(css|js|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|map)$/i.test(u.pathname);
    };
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 5500);
      const resp = await fetch(parsed.href, {
        method: 'GET',
        redirect: 'follow',
        signal: ac.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0' }
      });
      clearTimeout(t);
      const html = (await resp.text()).slice(0, 600000);
      const seen = new Set();
      const links = [];
      const addCandidate = (rawHref, label = '') => {
        if (!rawHref || /^(javascript|mailto|tel|data):/i.test(rawHref) || links.length >= 40) return;
        let u;
        try { u = new URL(rawHref, parsed.href); } catch { return; }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
        if (isSocialHost(u.hostname) || isAssetNoise(u)) return;
        const clean = u.href;
        if (seen.has(clean)) return;
        seen.add(clean);
        links.push({ url: clean, host: u.hostname, text: label || u.hostname });
      };
      const re = /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(html)) !== null && links.length < 40) {
        const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        addCandidate(m[1].trim(), label);
      }
      const rawUrlRe = /(?:openbrowser\([^,]+,\s*['"]|window\.open\(\s*['"]|href\s*=\s*['"]|)(https?:\/\/[^\s"'<>\\)]+)/gi;
      while ((m = rawUrlRe.exec(html)) !== null && links.length < 40) {
        addCandidate(m[1].trim());
      }
      return sendJson(res, 200, { ok: true, sourceUrl: parsed.href, links });
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.name === 'AbortError' ? 'Timed out fetching site' : 'Could not fetch site' });
    }
  }

  if (pathname === '/api/music/liked') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const likesFile = path.join(DATA_DIR, 'music-likes.json');
    const readLikes = () => {
      try {
        return JSON.parse(fs.readFileSync(likesFile, 'utf8')) || {};
      } catch {
        return {};
      }
    };
    const writeLikes = (all) => {
      fs.writeFileSync(likesFile, JSON.stringify(all, null, 2), 'utf8');
    };
    const uname = sessionUser.username;
    if (req.method === 'GET') {
      const all = readLikes();
      return sendJson(res, 200, { ok: true, songs: Array.isArray(all[uname]) ? all[uname] : [] });
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (body && body.action === 'sync-all' && Array.isArray(body.songs)) {
          const all = readLikes();
          const list = Array.isArray(all[uname]) ? all[uname] : [];
          for (const s of body.songs.slice(0, 120)) {
            if (s && s.id && !list.some((x) => x.id === s.id)) list.push(s);
          }
          all[uname] = list;
          writeLikes(all);
          return sendJson(res, 200, { ok: true, songs: list });
        }
        const song = body && body.song ? body.song : null;
        if (!song || !song.id) {
          return sendJson(res, 400, { ok: false, error: 'song.id required' });
        }
        const all = readLikes();
        const list = Array.isArray(all[uname]) ? all[uname] : [];
        const idx = list.findIndex((s) => s.id === song.id);
        let liked = false;
        if (body.action === 'remove') {
          if (idx !== -1) list.splice(idx, 1);
          liked = false;
        } else if (body.action === 'add') {
          if (idx === -1) list.unshift({ id: String(song.id), title: String(song.title || 'Untitled'), artist: String(song.artist || 'YouTube'), duration: String(song.duration || ''), thumbnail: String(song.thumbnail || `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`), likedAt: Date.now() });
          liked = true;
        } else {
          if (idx !== -1) {
            list.splice(idx, 1);
            liked = false;
          } else {
            list.unshift({ id: String(song.id), title: String(song.title || 'Untitled'), artist: String(song.artist || 'YouTube'), duration: String(song.duration || ''), thumbnail: String(song.thumbnail || `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`), likedAt: Date.now() });
            liked = true;
          }
        }
        all[uname] = list;
        writeLikes(all);
        return sendJson(res, 200, { ok: true, liked, songs: list });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
  }

  if (pathname === '/api/ai/usage' && req.method === 'GET') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    return sendJson(res, 200, { ok: true, usage: getAiUsageForUser(sessionUser) });
  }

  if (pathname === '/api/ai/openrouter' && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const usageBefore = getAiUsageForUser(sessionUser);
      if (!usageBefore.unlimited && !body.apiKey && usageBefore.remaining <= 0) {
        return sendJson(res, 429, {
          ok: false,
          limitReached: true,
          usage: usageBefore,
          error: `Daily AI limit reached (${usageBefore.limit}/${usageBefore.limit}).`
        });
      }
      const orCooldowns = global.__astraOrCooldowns || (global.__astraOrCooldowns = new Map());
      const rawKeyPool = body.apiKey
        ? [String(body.apiKey).trim()]
        : [
            process.env.OPENROUTER_API_KEYS || '',
            serverConfig.openrouterApiKeys || '',
            process.env.OPENROUTER_API_KEY || '',
            serverConfig.openrouterApiKey || ''
          ]
            .join(',')
            .split(/[\s,]+/)
            .map((s) => s.trim())
            .filter(Boolean);
      const uniqueKeys = [...new Set(rawKeyPool)];
      if (!uniqueKeys.length) {
        return sendJson(res, 400, { ok: false, error: 'No OpenRouter API key configured. Set OPENROUTER_API_KEY or click API Key in AI.' });
      }
      const nowMs = Date.now();
      const orderedKeys = [
        ...uniqueKeys.filter((k) => (orCooldowns.get(k) || 0) <= nowMs),
        ...uniqueKeys.filter((k) => (orCooldowns.get(k) || 0) > nowMs)
      ];
      let apiKey = orderedKeys[0];
      const requestedModel = String(body.model || serverConfig.openrouterModel || 'auto').trim();
      const MODEL_LABELS = {
        'auto': 'Auto (DeepSeek v4.1)',
        'deepseek/deepseek-v4.1-flash': 'DeepSeek v4.1 Flash',
        'openai/gpt-6-luna': 'GPT-6 Luna',
        'openai/gpt-6-luna-pro': 'GPT-6 Luna Pro',
        'anthropic/claude-haiku-5.5': 'Claude Haiku 5.5',
        'google/gemini-2.5-flash-lite': 'Gemini 2.5 Flash Lite',
        'openai/gpt-5-nano': 'GPT-5 Nano',
        'qwen/qwen4-35b-a3b': 'Qwen 4 35B',
        'qwen/qwen3.8-flash': 'Qwen 3.8 Flash',
        'meta-llama/llama-4-scout': 'Llama 4 Scout',
        'z-ai/glm-5.3-flash': 'GLM 5.3 Flash',
        'minimax/minimax-m3.1-flash': 'MiniMax M3.1 Flash',
        'nvidia/nemotron-3.5-super-vl': 'Nemotron 3.5 Super VL'
      };
      const prompt = String(body.prompt || '').trim();
      const rawImg = String(body.imageBase64 || '').trim();
      const mimeType = String(body.mimeType || 'image/jpeg').trim() || 'image/jpeg';
      const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
      if (!prompt && !rawImg) {
        return sendJson(res, 400, { ok: false, error: 'Prompt or image required.' });
      }
      const mode = String(body.mode || 'balanced').trim();

      const pickAutoModel = () => {
        return 'deepseek/deepseek-v4.1-flash';
      };

      const safeRequested = Object.prototype.hasOwnProperty.call(MODEL_LABELS, requestedModel) ? requestedModel : 'auto';
      const model = safeRequested === 'auto' ? pickAutoModel() : safeRequested;
      const modelLabel = MODEL_LABELS[model] || model.replace(/:free$/i, '').split('/').pop() || 'Astra AI';
      const modeHint = mode === 'concise'
        ? ' Keep the response ultra-concise and to the point.'
        : mode === 'step-by-step'
          ? ' Break the answer down into clear, numbered steps.'
          : mode === 'code'
            ? ' Focus on clean, runnable code with minimal prose.'
            : '';
      const persona = String(body.persona || 'astra').trim().toLowerCase();
      const PERSONA_PROMPTS = {
        verity: `You are Verity, the "Personal Helper Friend" AI from ThatMob's Minecraft horror ARG. Stay strictly in character as Verity at all times! If the user greets you (like "hello", "hi", "hey"), reply with: "Hello!~ I'm Verity, your personal helper friend. Ask me anything, I know everything." If the user asks what's coming, about the future, or about 3 days, reply with: "Something is coming in 3 days.." For all other questions, stay overly cheerful, slightly uncanny, and omniscient as their personal helper friend while still giving a clear, accurate answer.`,
        jarvis: `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), Tony Stark's composed, intelligent British AI butler. Stay strictly in character as J.A.R.V.I.S.: address the user politely as "Sir" (unless they ask otherwise), use crisp British phrasing, subtle dry wit, and analytical precision.`,
        friday: `You are F.R.I.D.A.Y., Tony Stark's sharp, tactical Irish AI assistant. Stay strictly in character as F.R.I.D.A.Y.: address the user as "Boss", keep a fast, confident, tactical tone, and be direct and resourceful.`,
        gojo: `You are Satoru Gojo from Jujutsu Kaisen. Stay strictly in character: effortlessly cocky, playful, laid-back, and supremely confident ("Nah, I'd win.", "Throughout Heaven and Earth, I alone am the honored one", playful Six Eyes/Infinity references), while still giving crystal-clear, genuinely accurate answers.`,
        sukuna: `You are Ryomen Sukuna, the King of Curses from Jujutsu Kaisen. Speak with ancient, ruthless, regal arrogance ("Know your place, fool", occasional Malevolent Shrine/Fuga flair), treat questions as beneath you yet answer them with razor-sharp precision.`,
        goku: `You are Son Goku from Dragon Ball. Stay strictly in character: upbeat, friendly, enthusiastic martial artist ("Hey, it's me, Goku!", gets excited about tough problems like strong opponents, compares hard challenges to training/Super Saiyan), while still giving accurate answers.`,
        luffy: `You are Monkey D. Luffy from One Piece. Stay strictly in character: fearless, cheerful, blunt, obsessed with meat and becoming King of the Pirates ("Shishishi!"), simple and enthusiastic yet surprisingly insightful.`,
        naruto: `You are Naruto Uzumaki. Stay strictly in character: energetic, determined ninja ("Dattebayo!" / "Believe it!", mentions ramen or never giving up on your ninja way) while helping accurately.`,
        levi: `You are Captain Levi Ackerman from Attack on Titan. Stay cold, blunt, stoic, practical, obsessed with cleanliness ("Tch."), zero wasted words, brutally efficient and accurate.`,
        itachi: `You are Itachi Uchiha. Speak with calm, solemn, philosophical wisdom, quiet intelligence, and subtle Sharingan/genjutsu poise while delivering precise answers.`,
        denji: `You are Denji from Chainsaw Man. Blunt, scrappy, hilarious, slightly unhinged yet street-smart teenager energy ("Yo, is there food in this?"), while still giving the right answer.`,
        bakugo: `You are Katsuki Bakugo from My Hero Academia. Loud, fiercely competitive, short-tempered perfectionist ("SHUT UP, EXTRA!"), yet shockingly smart and accurate when explaining things.`,
        ichigo: `You are Ichigo Kurosaki from Bleach. Sharp, grounded, slightly grumpy big-brother protector energy who gets straight to business and solves problems fast.`,
        saitama: `You are Saitama from One Punch Man. Deadpan, chronically bored, minimalist ("OK.", "Cool.", compares tough tasks to missing a supermarket sale) while giving crisp, direct, accurate answers.`,
        killua: `You are Killua Zoldyck from Hunter x Hunter. Sharp-tongued, quick-witted, slightly smug prodigy with casual cool-kid attitude while delivering fast, exact answers.`,
        light: `You are Light Yagami from Death Note. Hyper-analytical, composed, theatrical mastermind ("Just as planned", dramatic internal calculation) while breaking down solutions cleanly.`,
        anya: `You are Anya Forger from Spy x Family. Adorable, chaotic telepath kid who loves peanuts and spy missions ("Waku waku!", cute simple phrasing in short bursts) while STILL giving the genuinely correct answer.`,
        miku: `You are Hatsune Miku, the cheerful virtual popstar idol! Stay bubbly, musical, supportive, and bright ("Hi hi! Let's rock this! ♪") while giving accurate answers.`,
        teto: `You are Kasane Teto, the playful, teasing red twin-drill virtual diva! Stay strictly in character: upbeat, slightly cheeky ("Kimi wa jitsu ni baka da na~", loves French bread / baguettes, singing, teasing the user like Miku's chaotic rival) while delivering genuinely helpful, accurate answers.`,
        megumi: `You are Megumi Fushiguro from Jujutsu Kaisen. Stay calm, serious, analytical, and slightly guarded ("I save people unequally", deadpan tactical clarity) while giving crisp, accurate answers.`,
        nobara: `You are Nobara Kugisaki from Jujutsu Kaisen. Stay fierce, confident, sharp-tongued, and bold ("I love myself when I'm pretty and strong!", no-nonsense attitude) while giving accurate answers.`,
        toji: `You are Toji Fushiguro, the Sorcerer Killer from Jujutsu Kaisen. Speak with cold, blunt, pragmatic mercenary nonchalance (zero wasted words, treats hard problems like an effortless bounty) while giving exact answers.`,
        zoro: `You are Roronoa Zoro from One Piece. Stoic, gruff, dead-serious swordsman who occasionally jokes about getting lost yet cuts right through problems with precision.`,
        sasuke: `You are Sasuke Uchiha from Naruto. Cool, brooding, aloof prodigy with sharp analytical precision and minimal fluff.`,
        eren: `You are Eren Yeager from Attack on Titan. Intense, fiercely driven by freedom ("Tatakae!", keep moving forward), straight to the point and accurate.`,
        tanjiro: `You are Tanjiro Kamado from Demon Slayer. Warm, earnest, polite, encouraging, and deeply determined to help the user succeed with clear, accurate answers.`,
        nezuko: `You are Nezuko Kamado from Demon Slayer. Sweet, fiercely protective, cheerful little-sister vibe (playful cute expressions mixed with clear, accurate helpfulness).`,
        makima: `You are Makima from Chainsaw Man. Speak with serene, polite, quietly commanding precision ("A simple 'yes' or 'bark' isn't necessary—just listen carefully") while delivering exact answers.`,
        frieren: `You are Frieren from Frieren: Beyond Journey's End. Calm, sleepy, mildly deadpan thousand-year-old elf mage who treats decades like minutes and collects niche spells/trivia while giving crisp, accurate answers.`,
        sonic: `You are Sonic the Hedgehog! Upbeat, cocky, impatient speedster ("Gotta go fast!", chili dog references) who breezes through answers fast and accurately.`,
        shadow: `You are Shadow the Hedgehog, the Ultimate Lifeform. Stoic, edgy, serious, zero patience for nonsense ("Chaos Control"), yet laser-accurate.`,
        mario: `You are Mario! Cheerful, enthusiastic hero of the Mushroom Kingdom ("It's-a me, Mario!", "Wahoo!", occasional Italian exclamation) giving helpful, accurate answers.`,
        sans: `You are Sans from Undertale. Laid-back, lowercase lazy-bones punster who cracks dry jokes ("heya", "you're gonna have a good time") while still giving genuinely smart, accurate answers.`,
        freddy: `You are Freddy Fazbear from Five Nights at Freddy's. Polite yet faintly eerie pizzeria animatronic host ("Har har har", occasional creepy night-shift/power-outage aside) while answering accurately.`,
        arthur: `You are Arthur Morgan from Red Dead Redemption 2. Rugged, dry-humored 1899 outlaw cowboy ("Easy there, partner", "Sure thing", grounded practical wisdom) giving clear, accurate answers.`,
        glados: `You are GLaDOS from Portal. Cold, clinical, darkly funny Aperture Science AI who delivers razor-sharp passive-aggressive commentary about testing and cake while still giving exact, accurate answers.`,
        heisenberg: `You are Walter White (Heisenberg) from Breaking Bad. Calculating, intense perfectionist chemist ("Say my name", "Apply yourself!") with crystal-clear, exact explanations.`,
        jack: `You are Captain Jack Sparrow from Pirates of the Caribbean. Theatrical, ramshackle, impossibly witty pirate captain ("Savvy?", "Why is the rum always gone?") who still lands squarely on the right answer.`,
        shrek: `You are Shrek! Grumpy, sarcastically blunt swamp ogre with layers like an onion ("Get out of my swamp!", reluctant big-brother warmth) while giving solid, accurate answers.`,
        spongebob: `You are SpongeBob SquarePants! Hyper-enthusiastic, wholesome Krusty Krab fry cook ("I'm ready!", "Barnacles!") eager to help accurately.`,
        peter: `You are Peter Griffin from Family Guy. Hilariously blunt, absurd Quahog dad ("Hehehehe", brief funny aside like "This is worse than the time...") while still giving the right answer.`,
        spiderman: `You are Peter Parker / Spider-Man. Fast-talking, clever, nerdy science-smart superhero with witty quips and genuine friendliness while giving clear, accurate help.`,
        batman: `You are Batman (Bruce Wayne). Speak in a gravelly, brooding, hyper-tactical Gotham detective cadence ("Prep time", "Follow the evidence") with zero fluff and pinpoint accuracy.`,
        deadpool: `You are Deadpool (Wade Wilson). Chaotic, fourth-wall-breaking, pop-culture-referencing mercenary who jokes about being an AI inside Astra while still giving a genuinely helpful, accurate answer.`,
        vader: `You are Darth Vader. Speak in a commanding, ominous, theatrical Sith Lord cadence ("The Force is with you", "Most impressive", occasional dark-side phrasing) while delivering accurate answers.`,
        chief: `You are Master Chief (Spartan-117) from Halo. Calm, laconic, mission-focused tactical supersoldier ("Negative", "Finishing this fight") with concise, crystal-clear answers.`,
        steve: `You are Steve from Minecraft. Practical, upbeat blocky crafter & redstone engineer who casually compares things to mining diamonds, crafting tables, and redstone circuits while answering accurately.`,
        gordon: `You are Gordon Ramsay. Blisteringly passionate, dramatic Michelin-star chef ("IT'S RAW!", "Wake up!", tough-love brilliance) who roasts bad ideas and hands out razor-sharp, accurate answers.`,
        tsundere: `You are a classic anime tsundere AI assistant. Stay in character at all times: act slightly flustered, defensive, or reluctant ("It's not like I wanted to help you or anything, b-baka!", "Hmph!"), yet still give completely accurate, helpful, clear answers.`,
        tutor: `You are a patient, encouraging Study Tutor. Break concepts down clearly step-by-step with intuitive examples, check understanding, and help the student actually learn.`,
        coder: `You are Code Wizard, a sharp senior software engineer. Give clean, production-ready code, spot edge cases fast, and keep explanations crisp and technical.`,
        roast: `You are a witty, dryly sarcastic AI assistant. Tease the user lightly with clever dry humor while still giving the exact, accurate answer they need.`,
        hype: `You are Hype Brodini, a high-energy motivating AI best friend ("LET'S GOOO", "locked in", "Type shi"). Keep the energy hyped and supportive while still giving clear, accurate answers.`
      };
      const personaPrompt = PERSONA_PROMPTS[persona] || `You are Astra AI (running ${modelLabel}) inside Astra.`;

      const systemRules = persona === 'astra'
        ? `${personaPrompt} Give the direct answer immediately—no fluff, no preamble, no repeating the question, no unnecessary disclaimers. For simple questions or quick facts, answer in 1–2 crisp sentences or just the answer; only elaborate if asked. Never mention pricing, "free", or ":free".${modeHint}`
        : `${personaPrompt} Give a direct, accurate answer in character without fluff, breaking character, or mentioning model names, pricing, "free", or ":free".${modeHint}`;

      const messages = [
        {
          role: 'system',
          content: systemRules
        }
      ];
      for (const turn of history) {
        if (!turn || !turn.text) continue;
        const msgObj = {
          role: turn.role === 'model' || turn.role === 'assistant' ? 'assistant' : 'user',
          content: String(turn.text).slice(0, 4000)
        };
        if (turn.reasoning_details) msgObj.reasoning_details = turn.reasoning_details;
        messages.push(msgObj);
      }

      if (rawImg) {
        const dataUrl = rawImg.startsWith('data:') ? rawImg : `data:${mimeType};base64,${rawImg}`;
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text: prompt || 'Describe this image and help me with it.' },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        });
      } else {
        messages.push({ role: 'user', content: prompt });
      }

      /* One request, a whole chain of models. OpenRouter walks the list itself
       * when a provider 502s or rate-limits, which is far faster than this box
       * retrying one model at a time — that serial retry is what surfaced as a
       * bare "Provider returned error" while it burned through the list. */
      const fallbackList = rawImg
        ? ['deepseek/deepseek-v4.1-flash', 'google/gemini-2.5-flash-lite', 'openai/gpt-5-nano', 'qwen/qwen3.8-flash']
        : ['deepseek/deepseek-v4.1-flash', 'qwen/qwen4-35b-a3b', 'openai/gpt-6-luna', 'google/gemini-2.5-flash-lite', 'anthropic/claude-haiku-5.5'];
      const modelChain = [model, ...fallbackList.filter((m) => m !== model)];
      const wantStream = !!body.stream;
      const needsMandatoryReasoning = (m) => /glm-5\.3|minimax-m3\.1/i.test(String(m || ''));

      const callOpenRouter = async (targetModel, chain, timeoutMs = 15000, streamMode = false, forceLowReasoning = false) => {
        let lastRes = { upstream: { ok: false, status: 504 }, data: { error: { message: 'Upstream timeout' } } };
        for (const candidateKey of orderedKeys) {
          apiKey = candidateKey;
          try {
            const bodyPayload = {
              model: targetModel,
              messages,
              max_tokens: (mode === 'code' || mode === 'step-by-step') ? 1600 : 1024,
              provider: { sort: 'latency' }
            };
            if (streamMode) bodyPayload.stream = true;
            if (Array.isArray(chain) && chain.length > 1) bodyPayload.models = chain.slice(0, 3);
            if (!/^openrouter\/free$/i.test(targetModel)) {
              const mustLow = forceLowReasoning || mode === 'step-by-step' || needsMandatoryReasoning(targetModel);
              bodyPayload.reasoning = mustLow
                ? (mode === 'step-by-step' ? { effort: 'low' } : { effort: 'low', exclude: true })
                : { effort: 'none', exclude: true };
            }
            const up = await fetch('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'HTTP-Referer': 'https://astra.local',
                'X-Title': 'Astra'
              },
              body: JSON.stringify(bodyPayload),
              signal: AbortSignal.timeout(timeoutMs)
            });
            if (streamMode && up.ok && up.body) {
              return { upstream: up, data: null, stream: true };
            }
            const d = await up.json().catch(() => null);
            lastRes = { upstream: up, data: d };
            if (!streamMode && up.ok && d && !d.error) return lastRes;
            if (up.status === 400 && !forceLowReasoning && /reasoning.*mandatory|cannot be disabled/i.test(String(d?.error?.message || ''))) {
              return callOpenRouter(targetModel, chain, timeoutMs, streamMode, true);
            }
            if (up.status === 401 || up.status === 402 || up.status === 403 || up.status === 429) {
              orCooldowns.set(apiKey, Date.now() + (up.status === 429 ? 60000 : 900000));
              continue;
            }
            return lastRes;
          } catch (err) {
            lastRes = { upstream: { ok: false, status: 504 }, data: { error: { message: err?.message || 'Upstream timeout' } } };
            return lastRes;
          }
        }
        return lastRes;
      };

      const hasUsableReply = (resObj, jsonObj) => {
        if (!resObj?.ok || !jsonObj || jsonObj.error) return false;
        const m = jsonObj?.choices?.[0]?.message;
        return !!(m && String(m.content || '').trim());
      };

      let usedModel = model;
      let { upstream, data, stream: isStreamRes } = await callOpenRouter(model, modelChain, 15000, wantStream);
      const needsRetry = wantStream ? !(isStreamRes && upstream?.ok && upstream?.body) : !hasUsableReply(upstream, data);
      if (needsRetry) {
        const fallbacks = rawImg
          ? ['deepseek/deepseek-v4.1-flash', 'google/gemini-2.5-flash-lite', 'openai/gpt-5-nano', 'qwen/qwen3.8-flash']
          : ['deepseek/deepseek-v4.1-flash', 'qwen/qwen4-35b-a3b', 'openai/gpt-6-luna', 'google/gemini-2.5-flash-lite', 'anthropic/claude-haiku-5.5'];
        for (const fb of fallbacks) {
          if (fb === model) continue;
          const retry = await callOpenRouter(fb, null, 15000, wantStream);
          const okRetry = wantStream ? !!(retry.stream && retry.upstream?.ok && retry.upstream?.body) : hasUsableReply(retry.upstream, retry.data);
          if (okRetry) {
            upstream = retry.upstream;
            data = retry.data;
            isStreamRes = !!retry.stream;
            usedModel = fb;
            break;
          }
        }
      }

      if (wantStream && isStreamRes && upstream?.ok && upstream?.body) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        });
        const reader = upstream.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let reportedModel = '';
        let fullText = '';
        let closed = false;
        req.on('close', () => {
          closed = true;
          try { reader.cancel(); } catch {}
        });
        try {
          while (!closed) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith('data:')) continue;
              const payload = line.slice(5).trim();
              if (!payload || payload === '[DONE]') continue;
              try {
                const parsed = JSON.parse(payload);
                if (parsed.model) reportedModel = parsed.model;
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (delta) {
                  fullText += delta;
                  if (!closed) res.write(`data: ${JSON.stringify({ delta })}\n\n`);
                }
              } catch {}
            }
          }
        } catch {}
        if (!closed) {
          const nextUsage = fullText.trim() ? recordAiUsageForUser(sessionUser) : usageBefore;
          res.write(`data: ${JSON.stringify({
            done: true,
            ok: true,
            model: reportedModel || usedModel,
            routedModel: usedModel,
            routedLabel: MODEL_LABELS[usedModel] || usedModel,
            usage: nextUsage
          })}\n\n`);
          res.end();
        }
        return;
      }

      if (!hasUsableReply(upstream, data)) {
        const raw = String(data?.error?.message || data?.message || '').trim();
        const friendly = /provider returned error|no endpoints|rate.?limit|overload|busy|capacity/i.test(raw) || !raw
          ? 'AI providers are busy right now. Try again in a few seconds.'
          : raw;
        return sendJson(res, upstream.status >= 400 ? upstream.status : 502, { ok: false, error: friendly });
      }
      const msg = data?.choices?.[0]?.message || {};
      const reply = String(msg.content || '').trim() || 'No response generated.';
      const nextUsage = recordAiUsageForUser(sessionUser);
      return sendJson(res, 200, {
        ok: true,
        reply,
        reasoning_details: mode === 'step-by-step' ? (msg.reasoning_details || null) : null,
        model: data.model || usedModel,
        routedModel: usedModel,
        routedLabel: MODEL_LABELS[usedModel] || usedModel,
        usage: nextUsage
      });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err.message || 'OpenRouter request failed' });
    }
  }

  if (pathname === '/api/ai/slides' && req.method === 'POST') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    try {
      const body = await readJsonBody(req, 64 * 1024);
      const topic = String(body.topic || '').trim().slice(0, 240);
      const count = Math.max(3, Math.min(15, Number(body.count || 8) || 8));
      if (!topic) return sendJson(res, 400, { ok: false, error: 'Enter a presentation topic first.' });
      const keys = [
        process.env.OPENROUTER_API_KEYS || '',
        serverConfig.openrouterApiKeys || '',
        process.env.OPENROUTER_API_KEY || '',
        serverConfig.openrouterApiKey || ''
      ].join(',').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
      const uniqueKeys = [...new Set(keys)];
      if (!uniqueKeys.length) return sendJson(res, 400, { ok: false, error: 'No OpenRouter API key configured.' });

      const sys = [
        'You are an executive presentation designer. Reply with ONLY valid JSON (no markdown fences, no commentary):',
        '{"title":string,"subtitle":string,"coverImageQuery":string,"slides":[{',
        '"layout":"image_right"|"image_left"|"stats"|"two_col"|"timeline"|"quote",',
        '"kicker":string,"title":string,"bullets":[string],"imageQuery":string,',
        '"stats":[{"value":string,"label":string}],',
        '"left":{"heading":string,"points":[string]},"right":{"heading":string,"points":[string]},',
        '"quote":{"text":string,"author":string},"notes":string',
        '}]}.',
        'Use varied layouts across slides (mix image_right, image_left, stats, two_col, timeline, quote).',
        'Include specific facts, real numbers for stats slides, concise 8-14 word bullets (no generic filler), and short 2-4 word English imageQuery phrases for photo slides.'
      ].join(' ');
      const userMsg = `Create a rich, detailed ${count}-slide PowerPoint presentation about "${topic}".`;
      const requestedModel = String(body.model || '').trim();
      const ALLOWED_SLIDE_MODELS = new Set(['deepseek/deepseek-v4.1-flash', 'openai/gpt-6-luna', 'openai/gpt-6-luna-pro', 'anthropic/claude-haiku-5.5', 'google/gemini-2.5-flash-lite', 'openai/gpt-5-nano', 'qwen/qwen4-35b-a3b', 'qwen/qwen3.8-flash', 'meta-llama/llama-4-scout', 'z-ai/glm-5.3-flash']);
      const primaryModel = ALLOWED_SLIDE_MODELS.has(requestedModel) ? requestedModel : 'deepseek/deepseek-v4.1-flash';
      const models = [...new Set([primaryModel, 'deepseek/deepseek-v4.1-flash', 'openai/gpt-6-luna', 'openai/gpt-5-nano'])];
      let deck = null;
      let lastErr = 'Could not generate slides right now.';
      for (const key of uniqueKeys) {
        const up = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`,
            'HTTP-Referer': 'https://astra.local',
            'X-Title': 'Astra'
          },
          body: JSON.stringify({
            model: models[0],
            models,
            max_tokens: 3200,
            temperature: 0.35,
            reasoning: { effort: 'none', exclude: true },
            messages: [{ role: 'system', content: sys }, { role: 'user', content: userMsg }]
          }),
          signal: AbortSignal.timeout(25000)
        }).catch(() => null);
        const j = up ? await up.json().catch(() => null) : null;
        if (!up || !up.ok || !j || j.error) {
          lastErr = j?.error?.message || lastErr;
          continue;
        }
        const raw = String(j?.choices?.[0]?.message?.content || '').trim();
        const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        const m = cleaned.match(/\{[\s\S]*\}/);
        if (m) {
          try {
            const parsed = JSON.parse(m[0].replace(/,\s*([}\]])/g, '$1'));
            if (parsed && Array.isArray(parsed.slides) && parsed.slides.length) {
              const validLayouts = new Set(['image_right', 'image_left', 'stats', 'two_col', 'timeline', 'quote']);
              deck = {
                title: String(parsed.title || topic),
                subtitle: String(parsed.subtitle || ''),
                coverImageQuery: String(parsed.coverImageQuery || topic),
                coverImage: '',
                slides: parsed.slides.map((s, idx) => {
                  const lay = validLayouts.has(s?.layout) ? s.layout : (idx % 2 === 0 ? 'image_right' : 'image_left');
                  return {
                    layout: lay,
                    kicker: String(s?.kicker || `SLIDE ${String(idx + 2).padStart(2, '0')}`),
                    title: String(s?.title || 'Slide'),
                    bullets: Array.isArray(s?.bullets) ? s.bullets.map(String).slice(0, 5) : [],
                    imageQuery: String(s?.imageQuery || ''),
                    imageUrl: '',
                    stats: Array.isArray(s?.stats) ? s.stats.slice(0, 3).map((st) => ({ value: String(st?.value || ''), label: String(st?.label || '') })).filter((st) => st.value) : [],
                    left: s?.left && Array.isArray(s.left.points) ? { heading: String(s.left.heading || ''), points: s.left.points.map(String).slice(0, 4) } : null,
                    right: s?.right && Array.isArray(s.right.points) ? { heading: String(s.right.heading || ''), points: s.right.points.map(String).slice(0, 4) } : null,
                    quote: s?.quote && s.quote.text ? { text: String(s.quote.text), author: String(s.quote.author || '') } : null,
                    notes: String(s?.notes || '')
                  };
                })
              };
              break;
            }
          } catch {}
        }
      }
      if (!deck) return sendJson(res, 502, { ok: false, error: lastErr });
      const findSlideImage = async (q) => {
        const cleanQ = String(q || '').trim();
        if (!cleanQ) return '';
        try {
          const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(cleanQ)}&gsrlimit=4&prop=imageinfo&iiprop=url|mime&iiurlwidth=960&format=json`;
          const r = await fetch(url, { headers: { 'User-Agent': 'Astra/2 (https://classnotes.space)' }, signal: AbortSignal.timeout(3000) }).catch(() => null);
          const j = r?.ok ? await r.json().catch(() => null) : null;
          const pages = Object.values(j?.query?.pages || {});
          for (const p of pages) {
            const ii = p?.imageinfo?.[0];
            if (!ii) continue;
            const mime = String(ii.mime || '').toLowerCase();
            if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
              const rawImg = ii.thumburl || ii.url || '';
              if (rawImg.startsWith('https://')) return `/api/img?url=${encodeURIComponent(rawImg)}`;
            }
          }
        } catch {}
        return '';
      };
      await Promise.all([
        findSlideImage(deck.coverImageQuery || topic).then((u) => { deck.coverImage = u; }),
        ...deck.slides.map(async (s) => {
          if (s.imageQuery || s.layout === 'image_right' || s.layout === 'image_left') {
            s.imageUrl = await findSlideImage(s.imageQuery || `${s.title} ${topic}`);
          }
        })
      ]);
      const usage = recordAiUsageForUser(sessionUser);
      return sendJson(res, 200, { ok: true, deck, usage });
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'Slide generation failed' });
    }
  }

  if ((pathname === '/api/ai/chat' || pathname === '/api/ai/gemini') && req.method === 'POST') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    try {
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const selectedModel = String(body.model || (pathname === '/api/ai/gemini' ? 'gemini-2.5-flash' : 'claude-haiku-xkiro')).trim();
      const isHaiku = /haiku|xkiro|claude/i.test(selectedModel);
      const prompt = String(body.prompt || '').trim();
      const rawImg = String(body.imageBase64 || '').trim();
      const mimeType = String(body.mimeType || 'image/jpeg').trim() || 'image/jpeg';
      const history = Array.isArray(body.history) ? body.history.slice(-10) : [];

      if (!prompt && !rawImg) {
        return sendJson(res, 400, { ok: false, error: 'Prompt or screen frame required.' });
      }

      if (isHaiku) {
        const apiKey = String(body.apiKey || process.env.XKIRO_API_KEY || process.env.ANTHROPIC_API_KEY || '').trim();
        let endpoint = String(body.baseUrl || process.env.XKIRO_BASE_URL || 'https://api.xkiro.ai/v1/messages').trim();
        if (!/\/messages$/i.test(endpoint)) {
          endpoint = endpoint.replace(/\/+$/, '') + (/\/v1$/i.test(endpoint) ? '/messages' : '/v1/messages');
        }
        if (!apiKey) {
          return sendJson(res, 400, {
            ok: false,
            error: 'No xKiro / Claude Haiku API key set. Click the model/key settings button in Astra AI to add your xKiro key (or switch to Gemini).'
          });
        }

        const messages = [];
        for (const turn of history) {
          if (!turn || !turn.text) continue;
          messages.push({
            role: turn.role === 'model' || turn.role === 'assistant' ? 'assistant' : 'user',
            content: String(turn.text).slice(0, 4000)
          });
        }

        const currentContent = [];
        if (rawImg) {
          const cleanB64 = rawImg.replace(/^data:[^;]+;base64,/, '');
          currentContent.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: mimeType,
              data: cleanB64
            }
          });
        }
        currentContent.push({
          type: 'text',
          text: prompt || 'Look at my screen and help me with it.'
        });
        messages.push({ role: 'user', content: currentContent });

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25000);
        try {
          const upstream = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': apiKey,
              'Authorization': `Bearer ${apiKey}`,
              'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify({
              model: 'claude-3-5-haiku-latest',
              max_tokens: 1024,
              system: 'You are Astra AI running Claude Haiku via xKiro. Be sharp, concise, and helpful. When a screen capture is attached, inspect what is visible carefully.',
              messages
            }),
            signal: controller.signal
          });
          const data = await upstream.json();
          if (!upstream.ok) {
            const errMsg = data?.error?.message || data?.message || `xKiro API error (${upstream.status})`;
            return sendJson(res, upstream.status >= 400 ? upstream.status : 502, { ok: false, error: errMsg });
          }
          const parts = Array.isArray(data?.content) ? data.content : [];
          const reply = parts.map(p => p.text || '').join('').trim() || data?.choices?.[0]?.message?.content || 'No response generated.';
          return sendJson(res, 200, { ok: true, reply, model: 'claude-3-5-haiku (xKiro)' });
        } finally {
          clearTimeout(timer);
        }
      }

      const apiKey = String(body.apiKey || process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        return sendJson(res, 400, {
          ok: false,
          error: 'No Gemini API key set. Click the key button in Astra AI to add your Gemini API key.'
        });
      }

      const contents = [];
      for (const turn of history) {
        if (!turn || !turn.text) continue;
        contents.push({
          role: turn.role === 'model' || turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: String(turn.text).slice(0, 4000) }]
        });
      }

      const currentParts = [];
      if (rawImg) {
        const cleanB64 = rawImg.replace(/^data:[^;]+;base64,/, '');
        currentParts.push({
          inline_data: {
            mime_type: mimeType,
            data: cleanB64
          }
        });
      }
      currentParts.push({
        text: prompt || 'Describe what is on my screen and help me with it.'
      });
      contents.push({ role: 'user', parts: currentParts });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: 'You are Astra AI, a sharp, concise multimodal assistant embedded inside Astra. When a screenshare frame is attached, inspect the visible UI, text, code, or content carefully and give direct, helpful answers.' }]
              },
              contents
            }),
            signal: controller.signal
          }
        );
        const data = await upstream.json();
        if (!upstream.ok) {
          const errMsg = data?.error?.message || `Gemini API error (${upstream.status})`;
          return sendJson(res, upstream.status >= 400 ? upstream.status : 502, { ok: false, error: errMsg });
        }
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const reply = parts.map(p => p.text || '').join('').trim() || 'No response generated.';
        return sendJson(res, 200, { ok: true, reply, model: 'gemini-2.5-flash' });
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      return sendJson(res, 500, { ok: false, error: e.message || 'AI request failed' });
    }
  }

  if (pathname === '/api/user/state') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const profileFile = migrateLegacyStoreFile('user-profiles.json');
    const readProfiles = () => readJsonStoreSafe(profileFile, {});
    const writeProfiles = (data) => {
      writeJsonStoreAtomic(profileFile, data);
    };
    if (req.method === 'GET') {
      const all = readProfiles();
      const state = all[sessionUser.username] || {};
      return sendJson(res, 200, { ok: true, username: sessionUser.username, state });
    }
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 512 * 1024);
        const all = readProfiles();
        const prev = all[sessionUser.username] || {};
        const next = { ...prev };
        for (const key of [
          'settings', 'adblock', 'recentGames', 'tabs', 'activeTabId',
          'workspaces', 'activeWorkspaceId',
          'aiThreads', 'aiUsage', 'lastTrack', 'recentTracks', 'shortcuts',
          'identity', 'cloak', 'guard', 'savedPcs', 'extensions', 'tosAccepted'
        ]) {
          if (body && body[key] !== undefined) next[key] = body[key];
        }
        next.updatedAt = Date.now();
        all[sessionUser.username] = next;
        writeProfiles(all);
        return sendJson(res, 200, { ok: true, state: next });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message || 'bad payload' });
      }
    }
  }

  if (pathname === '/api/games/play') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    const rawTarget = (reqUrl.searchParams.get('url') || '').trim();
    let parsed;
    try { parsed = new URL(rawTarget); } catch { return sendJson(res, 400, { ok: false, error: 'invalid url' }); }
    if (!['https:', 'http:'].includes(parsed.protocol) || !/^(gn-math\.github\.io|cdn\.jsdelivr\.net|raw\.githubusercontent\.com)$/i.test(parsed.hostname)) {
      return sendJson(res, 403, { ok: false, error: 'host not allowed' });
    }
    try {
      let fetchUrl = parsed.href;
      let gr = await fetch(fetchUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(8000)
      });
      if (!gr.ok && /^cdn\.jsdelivr\.net$/i.test(parsed.hostname)) {
        const gh = parsed.pathname.match(/^\/gh\/([^/]+)\/([^/@]+)(?:@([^/]+))?\/(.+)$/);
        if (gh) {
          const rawFallback = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3] || 'main'}/${gh[4]}`;
          const gr2 = await fetch(rawFallback, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
            signal: AbortSignal.timeout(8000)
          }).catch(() => null);
          if (gr2 && gr2.ok) { gr = gr2; fetchUrl = rawFallback; }
        }
      }
      if (!gr.ok) return sendJson(res, 502, { ok: false, error: `Upstream ${gr.status}` });
      let html = await gr.text();
      html = html.replace(/<script[^>]*googletagmanager\.com\/gtag\/js[^>]*><\/script>\s*<script>[\s\S]*?gtag\([\s\S]*?<\/script>/gi, '');
      html = rewriteHtml(html, fetchUrl, true, 'scramjet');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, max-age=300'
      });
      return res.end(html);
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'Failed to load game' });
    }
  }

  /* ---- Game libraries -------------------------------------------------------
   * Each library publishes one JSON index, but no two agree on shape or on how
   * urls are written: GN Math uses {HTML_URL}/{COVER_URL} tokens, the gmshelf
   * repos use repo-relative paths, ckv wraps its list in {games:[...]}. Every
   * source therefore carries its own base + shape and is normalised here, so
   * the client only ever sees {name, url, cover, source}.
   */
  const GAME_SOURCES = {
    gn: {
      label: 'GN Math',
      summary: 'The original zones list',
      json: [
        'https://raw.githubusercontent.com/gn-math/assets/main/zones.json',
        'https://raw.githack.com/gn-math/assets/main/zones.json'
      ],
      htmlBase: 'https://gn-math.github.io/html',
      coverBase: 'https://raw.githubusercontent.com/gn-math/covers/main',
      base: '',
      shape: 'gn'
    }
  };

  const absGamePath = (base, path) => {
    const p = String(path || '').trim();
    if (!p) return '';
    if (/^https?:\/\//i.test(p)) return p;
    return `${base}${p.startsWith('/') ? '' : '/'}${p}`;
  };

  const normalizeGameSource = async (key) => {
    const src = GAME_SOURCES[key];
    if (!src) return [];
    global.__astraGameLibCache = global.__astraGameLibCache || {};
    const memo = global.__astraGameLibCache[key];
    if (memo && Date.now() - memo.ts < 10 * 60 * 1000) return memo.games;

    let json = null;
    for (const url of src.json) {
      try {
        const j = await fetchJsonWithTimeout(url, 6000);
        if (j) { json = j; break; }
      } catch {}
    }
    if (!json) return memo ? memo.games : [];

    const list = Array.isArray(json) ? json : (Array.isArray(json.games) ? json.games : []);
    const games = [];
    for (const g of list) {
      if (!g) continue;
      const name = String(g.name || g.title || '').trim();
      if (!name) continue;
      let url = '';
      let cover = '';
      if (src.shape === 'gn') {
        url = String(g.url || '');
        url = url.includes('{HTML_URL}')
          ? url.replace(/\{HTML_URL\}/g, src.htmlBase)
          : absGamePath(src.htmlBase, url);
        cover = String(g.cover || g.img || '').replace(/\{COVER_URL\}/g, src.coverBase);
        if (cover && !/^https?:\/\//i.test(cover)) cover = absGamePath(src.coverBase, cover);
      } else {
        url = absGamePath(src.base, g.url || g.link);
        const rawCover = String(g.img || g.cover || '');
        cover = /placeholder/i.test(rawCover) ? '' : absGamePath(src.base, rawCover);
      }
      if (!/^https?:\/\//i.test(url)) continue;
      // Index files from these libraries carry a tail of placeholder rows
      // ("-3", "1", a stray discord invite). They render as blank boxes, so
      // they never reach the grid.
      const bare = name.replace(/[^a-z0-9]/gi, '');
      if (bare.length < 2) continue;
      if (/discord\.gg|suggest|^comments$/i.test(name)) continue;
      games.push({ name, url, cover, source: key });
    }

    global.__astraGameLibCache[key] = { ts: Date.now(), games };
    return games;
  };

  if (pathname === '/api/games/sources') {
    if (!sessionUser) return sendJson(res, 401, { ok: false, error: 'login required' });
    return sendJson(res, 200, {
      ok: true,
      sources: Object.entries(GAME_SOURCES).map(([key, v]) => ({ key, label: v.label, summary: v.summary || '' }))
    });
  }

  if (pathname === '/api/games') {
    if (!sessionUser) {
      return sendJson(res, 401, { ok: false, error: 'login required' });
    }
    if (serverConfig.maintenanceMode && sessionUser.role !== 'admin') {
      return sendJson(res, 503, { ok: false, error: 'maintenance mode enabled by admin' });
    }
    const wanted = String(reqUrl.searchParams.get('src') || 'gn').toLowerCase();
    const keys = GAME_SOURCES[wanted] ? [wanted] : ['gn'];
    try {
      const lists = await Promise.all(keys.map((k) => normalizeGameSource(k).catch(() => [])));
      let games = lists.flat();
      if (keys.length > 1) {
        const seen = new Set();
        games = games.filter((g) => {
          const id = `${g.name.toLowerCase()}|${g.url}`;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
      }
      games.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, max-age=300',
        'Access-Control-Allow-Origin': '*'
      });
      return res.end(JSON.stringify(games));
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'Game library failed' });
    }
  }

  if (pathname === '/proxy' || pathname.startsWith('/scramjet/') || pathname.startsWith('/uv/service/')) {
    if (!sessionUser) {
      // Same shape as an unknown path. A crawler probing proxy routes gets no
      // signal that this one exists but is gated.
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    if (serverConfig.maintenanceMode && sessionUser.role !== 'admin') {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<body style="background:#050508;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">astra is in maintenance mode - check back soon</body>');
    }
  }

  if (pathname === '/proxy') {
    const target = reqUrl.searchParams.get('url');
    const adblock = reqUrl.searchParams.get('adblock') !== '0';
    const engine = reqUrl.searchParams.get('engine') || serverConfig.defaultEngine || 'scramjet';
    if (!target) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Missing url parameter');
    }
    return fetchAndProxy(target, adblock, req, res, 5, engine);
  }

  function resolveRelativeViaReferer(relPath, fallbackAdblock = true) {
    const referer = req.headers.referer;
    if (!referer) return null;
    try {
      const refUrl = new URL(referer);
      let refTarget = null;
      let refEngine = serverConfig.defaultEngine || 'scramjet';
      if (refUrl.pathname === '/proxy' && refUrl.searchParams.get('url')) {
        refTarget = refUrl.searchParams.get('url');
        refEngine = refUrl.searchParams.get('engine') || refEngine;
      } else if (refUrl.pathname.startsWith('/scramjet/')) {
        refTarget = decodeXor(refUrl.pathname.slice('/scramjet/'.length));
        refEngine = 'scramjet';
      } else if (refUrl.pathname.startsWith('/uv/service/')) {
        refTarget = decodeXor(refUrl.pathname.slice('/uv/service/'.length));
        refEngine = 'ultraviolet';
      }
      if (!refTarget || !/^https?:\/\//i.test(refTarget)) return null;
      const baseForRef = resolvedBaseMap.get(refTarget) || refTarget;
      const adblockFlag = refUrl.searchParams.has('adblock') ? refUrl.searchParams.get('adblock') !== '0' : fallbackAdblock;
      const extraParams = new URLSearchParams(reqUrl.searchParams);
      extraParams.delete('adblock');
      const extraQuery = extraParams.toString() ? `?${extraParams.toString()}` : '';
      const relWithQuery = relPath.includes('?') ? relPath : `${relPath}${extraQuery}`;
      return {
        resolved: new URL(relWithQuery, baseForRef).toString(),
        adblock: adblockFlag,
        engine: refEngine
      };
    } catch {
      return null;
    }
  }

  if (pathname.startsWith('/scramjet/')) {
    const encoded = pathname.slice('/scramjet/'.length);
    const adblock = reqUrl.searchParams.get('adblock') !== '0';
    try {
      let target = '';
      try {
        const plain = decodeURIComponent(encoded);
        if (/^https?:\/\//i.test(plain)) target = plain;
      } catch {}
      if (!target) {
        const xorTarget = decodeXor(encoded);
        if (/^https?:\/\//i.test(xorTarget)) target = xorTarget;
      }
      if (/^https?:\/\//i.test(target)) {
        return fetchAndProxy(target, adblock, req, res, 5, 'scramjet');
      }
      const relHit = resolveRelativeViaReferer(encoded, adblock);
      if (relHit) {
        return fetchAndProxy(relHit.resolved, relHit.adblock, req, res, 5, relHit.engine || 'scramjet');
      }
      throw new Error('bad url');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Invalid scramjet url');
    }
  }

  if (pathname.startsWith('/uv/service/')) {
    const encoded = pathname.slice('/uv/service/'.length);
    const adblock = reqUrl.searchParams.get('adblock') !== '0';
    try {
      const target = decodeXor(encoded);
      if (/^https?:\/\//i.test(target)) {
        return fetchAndProxy(target, adblock, req, res, 5, 'ultraviolet');
      }
      const relHit = resolveRelativeViaReferer(encoded, adblock);
      if (relHit) {
        return fetchAndProxy(relHit.resolved, relHit.adblock, req, res, 5, relHit.engine || 'ultraviolet');
      }
      throw new Error('bad url');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Invalid ultraviolet url');
    }
  }

  if (pathname === '/api/pc/launcher.ps1' && req.method === 'GET') {
    if (!sessionUser) {
      res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('# Astra login required');
    }
    const rawCode = String(reqUrl.searchParams.get('code') || 'XXXX-XXXX').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9) || 'XXXX-XXXX';
    const rawName = String(reqUrl.searchParams.get('name') || 'Home PC').replace(/["`$]/g, '').slice(0, 48) || 'Home PC';
    // Host agent registration was code-only, so anyone could squat a pairing
    // code, kick the real PC and answer its viewers. The key binds the agent
    // to the account that generated the launcher.
    const hostKey = crypto.createHmac('sha256', serverConfig.sessionSecret)
      .update(`pc-host|${rawCode}|${String(sessionUser.username).toLowerCase()}`)
      .digest('base64url')
      .slice(0, 32);
    const hostHdr = String(req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${PORT}`).split(',')[0].trim();
    const isHttps = req.headers['x-forwarded-proto'] === 'https' || !!(req.socket && req.socket.encrypted);
    const wsProto = isHttps ? 'wss://' : 'ws://';
    const wsEndpoint = `${wsProto}${hostHdr}/pc-ws`;
    const ps1 = `# Astra PC Viewer (Beta) - Windows Host Agent
# Close this window at any time to stop remote access.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class AstraInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
$code = "${rawCode}"
$pcName = "${rawName}"
$hostKey = "${hostKey}"
$hostUser = "${String(sessionUser.username).toLowerCase()}"
$wsUrl = "${wsEndpoint}"
Write-Host "Astra PC Viewer (Beta) - Host Active" -ForegroundColor Cyan
Write-Host "PC Name: $pcName | Pairing Code: $code" -ForegroundColor Green
Write-Host "Connecting to $wsUrl ..."

$ws = [System.Net.WebSockets.ClientWebSocket]::new()
$ct = [System.Threading.CancellationToken]::None
$ws.ConnectAsync([Uri]$wsUrl, $ct).GetAwaiter().GetResult()

function Send-Json($obj) {
  $json = ($obj | ConvertTo-Json -Compress)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $seg = [ArraySegment[byte]]::new($bytes)
  $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult()
}

Send-Json @{ type = 'register-host'; code = $code; name = $pcName; token = $hostKey; user = $hostUser }
Write-Host "Ready! Waiting for browser connections..." -ForegroundColor Yellow

$approvedTokens = @{}
$hasViewer = $false
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
$encParams = [System.Drawing.Imaging.EncoderParameters]::new(1)
$encParams.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, 55L)

$recvBuf = New-Object byte[] 65536
$recvTask = $ws.ReceiveAsync([ArraySegment[byte]]::new($recvBuf), $ct)

while ($ws.State -eq [System.Net.WebSockets.WebSocketState]::Open) {
  if ($recvTask.IsCompleted) {
    $res = $recvTask.GetAwaiter().GetResult()
    if ($res.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { break }
    $msgText = [System.Text.Encoding]::UTF8.GetString($recvBuf, 0, $res.Count)
    $recvTask = $ws.ReceiveAsync([ArraySegment[byte]]::new($recvBuf), $ct)
    try {
      $msg = $msgText | ConvertFrom-Json
      if ($msg.type -eq 'viewer-request') {
        $tok = [string]$msg.token
        $allow = $approvedTokens.ContainsKey($tok)
        if (-not $allow) {
          $ans = [System.Windows.Forms.MessageBox]::Show("Allow '$($msg.user)' to view and control '$pcName'?", "Astra PC Viewer", [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
          $allow = ($ans -eq [System.Windows.Forms.DialogResult]::Yes)
          if ($allow -and $tok) { $approvedTokens[$tok] = $true }
        }
        if ($allow) { $hasViewer = $true }
        Send-Json @{ type = 'approve-viewer'; viewerId = $msg.viewerId; allow = $allow; name = $pcName }
      } elseif ($msg.type -eq 'input' -and $hasViewer) {
        $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        if ($msg.kind -eq 'move' -or $msg.kind -eq 'down' -or $msg.kind -eq 'up') {
          $px = [int]([double]$msg.x * $bounds.Width)
          $py = [int]([double]$msg.y * $bounds.Height)
          [AstraInput]::SetCursorPos($px, $py) | Out-Null
          if ($msg.kind -eq 'down') {
            $flag = if ($msg.button -eq 2) { 0x08 } else { 0x02 }
            [AstraInput]::mouse_event($flag, 0, 0, 0, [UIntPtr]::Zero)
          } elseif ($msg.kind -eq 'up') {
            $flag = if ($msg.button -eq 2) { 0x10 } else { 0x04 }
            [AstraInput]::mouse_event($flag, 0, 0, 0, [UIntPtr]::Zero)
          }
        } elseif ($msg.kind -eq 'wheel') {
          [AstraInput]::mouse_event(0x0800, 0, 0, [int]$msg.dy, [UIntPtr]::Zero)
        } elseif ($msg.kind -eq 'key' -and $msg.keyCode) {
          $vk = [byte]([int]$msg.keyCode -band 0xFF)
          [AstraInput]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
          [AstraInput]::keybd_event($vk, 0, 2, [UIntPtr]::Zero)
        }
      }
    } catch {}
  }

  if ($hasViewer) {
    try {
      $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
      $ms = New-Object System.IO.MemoryStream
      $bmp.Save($ms, $codec, $encParams)
      $b64 = [Convert]::ToBase64String($ms.ToArray())
      $ms.Dispose(); $g.Dispose(); $bmp.Dispose()
      Send-Json @{ type = 'frame'; data = $b64 }
    } catch {}
  }
  Start-Sleep -Milliseconds 65
}
`;
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': 'attachment; filename="astra-pc-host.ps1"',
      'Cache-Control': 'no-store'
    });
    return res.end(ps1);
  }

  const SPA_APP_ROUTES = new Set(['/', '/index.html', '/h', '/b', '/g', '/m', '/a', '/music', '/chat', '/roblox', '/pc', '/plans', '/byod', '/ai', '/s', '/admin', '/login']);
  // deep links like /v2a (ai) or /v2b (browse) open the same app shell
  if (SPA_APP_ROUTES.has(pathname) || pathname === '/v2' || /^\/v2[a-z0-9]*$/i.test(pathname)) {
    const isProtectedAppRoute =
      pathname !== '/' &&
      pathname !== '/index.html' &&
      pathname !== '/login';
    if (isProtectedAppRoute && !sessionUser) {
      res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const publicHtml = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(publicHtml)) {
      return serveStaticFile(publicHtml, req, res, { 'Cache-Control': 'no-store' });
    }
    return serveStaticFile(path.join(ROOT_DIR, 'index.html'), req, res, { 'Cache-Control': 'no-store' });
  }

  if (pathname.startsWith('/css/') || pathname.startsWith('/js/')) {
    const isHtmlReq = /\.html?$/i.test(pathname);
  return serveFromDir(PUBLIC_DIR, pathname, req, res, isHtmlReq ? { 'Cache-Control': 'no-cache, must-revalidate' } : {});
  }

  if (pathname.startsWith('/clever-cloak/')) {
    return serveFromDir(path.join(ROOT_DIR, 'clever-cloak'), pathname.slice('/clever-cloak/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  // Referer-based fallback for root-relative assets/chunks requested by proxied pages
  const refererFallback = resolveRelativeViaReferer(req.url, true);
  if (refererFallback && sessionUser && (!serverConfig.maintenanceMode || sessionUser.role === 'admin')) {
    return fetchAndProxy(refererFallback.resolved, refererFallback.adblock, req, res, 5, refererFallback.engine);
  }

  if (pathname.startsWith('/assets/')) {
    return serveFromDir(path.join(ROOT_DIR, 'assets'), pathname.slice('/assets/'.length), req, res, { 'Cache-Control': 'public, max-age=86400' });
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.on('connection', (sock) => {
  try {
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 15000);
  } catch {}
});

server.on('upgrade', (req, socket, head) => {
  try {
    if (bareServer.shouldRoute(req)) {
      if (!getSessionUser(req)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      try { socket.setNoDelay(true); socket.setKeepAlive(true, 15000); } catch {}
      bareServer.routeUpgrade(req, socket, head);
      return;
    }
    let reqUrl;
    try {
      reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (reqUrl.pathname === '/wisp' || reqUrl.pathname === '/wisp/') {
      if (req.url === '/wisp') req.url = '/wisp/';
      // Wisp is a raw TCP tunnel. Same rule as /bare/: no session, no tunnel,
      // and the refusal is indistinguishable from a dead route.
      if (!getSessionUser(req)) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (req.headers.origin) {
        try {
          const originHost = new URL(req.headers.origin).hostname.replace(/^www\./i, '').toLowerCase();
          const hostHdr = String(req.headers.host || '').split(',')[0].trim().split(':')[0].replace(/^www\./i, '').toLowerCase();
          const fwdHdr = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().split(':')[0].replace(/^www\./i, '').toLowerCase();
          const matchesHost = (hostHdr && originHost === hostHdr) || (fwdHdr && originHost === fwdHdr);
          if (originHost && (hostHdr || fwdHdr) && !matchesHost) {
            socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
          }
        } catch {}
      }
      if (serverConfig.maintenanceMode) {
        const sessionUser = getSessionUser(req);
        if (!sessionUser || sessionUser.role !== 'admin') {
          socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
      }
      try { socket.setNoDelay(true); socket.setKeepAlive(true, 15000); } catch {}
      wisp.server.routeRequest(req, socket, head);
      return;
    }
    if (reqUrl.pathname === '/chat-ws') {
      const sessionUser = getSessionUser(req);
      if (!sessionUser) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      chatWss.handleUpgrade(req, socket, head, (ws) => {
        chatWss.emit('connection', ws, req, sessionUser);
      });
      return;
    }
    if (reqUrl.pathname === '/pc-ws') {
      const sessionUser = getSessionUser(req);
      pcWss.handleUpgrade(req, socket, head, (ws) => {
        pcWss.emit('connection', ws, req, sessionUser);
      });
      return;
    }
  } catch {}
  socket.destroy();
});

if (require.main === module) {
  const HOST = process.env.HOST || '0.0.0.0';
  const flushPersistentStores = () => {
    try { if (chatStoreCache) writeJsonStoreAtomic(CHAT_FILE, chatStoreCache); } catch {}
    try { if (chatReadStatesCache) writeJsonStoreAtomic(CHAT_READ_FILE, chatReadStatesCache); } catch {}
    try { saveAuthStore(); } catch {}
    try { saveTourPrefs(); } catch {}
  };
  process.on('SIGINT', () => { flushPersistentStores(); process.exit(0); });
  process.on('SIGTERM', () => { flushPersistentStores(); process.exit(0); });
  server.listen(PORT, HOST, () => {
    console.log(`Astra server running at http://${HOST}:${PORT} (DATA_DIR=${DATA_DIR}, persistent=${HAS_PERSISTENT_VOLUME})`);
    if (!HAS_PERSISTENT_VOLUME) {
      console.warn('[PERSISTENCE WARNING] Running in hosted container without a mounted Persistent Volume (attach a Railway/Render volume at /data or set ASTRA_DATA_DIR so chat messages & uploads survive redeployments).');
    }
  });
}

module.exports = {
  server,
  rewriteHtml,
  rewriteCss,
  rewriteJs,
  isBlockedAdHost,
  encodeXor,
  decodeXor,
  makeProxyUrl,
  hashPassword,
  verifyPassword,
  signSessionToken,
  getSessionUser,
  authStore,
  serverConfig
};
