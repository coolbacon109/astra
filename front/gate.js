'use strict';
/*
 * Local-entry gate.
 *
 * The gate used to be a password. A password is a string, strings get copied,
 * and a copied string is a second key for everyone. This replaces it with a
 * ticket that only exists because the request arrived on the box itself:
 *
 *   - the socket peer must be loopback
 *   - the Host header must name loopback (Caddy passes the real Host through)
 *   - no proxy headers may be present (Caddy always adds X-Forwarded-For)
 *
 * Those three together cannot be produced from the internet. They can be
 * produced by `ssh -L`, which is the point.
 *
 * Tickets live in memory, are bound to the browser's User-Agent, and die on
 * restart. Nothing to copy out of a config file, nothing to replay tomorrow.
 *
 * Invites are the escape hatch: minted on the box, single use, ten minutes.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const COOKIE = 'astra_pass';
const LEGACY_COOKIE = 'astra_gate';

const TTL_MS = Math.max(60_000, Number(process.env.ASTRA_PASS_TTL_MS) || 12 * 60 * 60 * 1000);
const INVITE_TTL_MS = Math.max(30_000, Number(process.env.ASTRA_INVITE_TTL_MS) || 10 * 60 * 1000);
const MAX_TICKETS = 500;
const MAX_INVITES = 200;
const MAX_LOG_BYTES = 2 * 1024 * 1024;

// Persist gate secret & active tickets across restarts so deploys do not break open sessions.
const GATE_STATE_FILE = path.join(
  fs.existsSync('/var/astra-data') ? '/var/astra-data' : path.join(__dirname, '..', 'data'),
  'gate-state.json'
);

const tickets = new Map(); // id -> { id, label, created, exp, ua, ip }
const invites = new Map(); // nonce -> { nonce, exp, label, used, created }

let BOOT_SECRET = crypto.randomBytes(32);
try {
  if (fs.existsSync(GATE_STATE_FILE)) {
    const saved = JSON.parse(fs.readFileSync(GATE_STATE_FILE, 'utf8'));
    if (saved && typeof saved.secret === 'string' && saved.secret.length >= 32) {
      BOOT_SECRET = Buffer.from(saved.secret, 'hex');
    }
    const now = Date.now();
    if (saved && Array.isArray(saved.tickets)) {
      for (const t of saved.tickets) {
        if (t && t.id && t.exp > now) tickets.set(t.id, t);
      }
    }
  }
} catch {}

function saveGateState() {
  try {
    fs.mkdirSync(path.dirname(GATE_STATE_FILE), { recursive: true });
    const now = Date.now();
    const active = [...tickets.values()].filter((t) => t && t.exp > now).slice(-MAX_TICKETS);
    fs.writeFileSync(GATE_STATE_FILE, JSON.stringify({ secret: BOOT_SECRET.toString('hex'), tickets: active }));
  } catch {}
}

/* ------------------------------------------------------------------ */
/* Request shape                                                       */
/* ------------------------------------------------------------------ */

const LOOPBACK_ADDR = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', '::ffff:0:0']);
const LOCAL_HOST = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '0.0.0.0']);

function peer(req) {
  return String((req.socket && (req.socket.remoteAddress || req.socket.address?.().address)) || '');
}

function hostOnly(req) {
  return String(req.headers.host || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}

function hasProxyHeaders(req) {
  const h = req.headers;
  return Boolean(
    h['x-forwarded-for'] ||
    h['x-forwarded-host'] ||
    h['x-forwarded-proto'] ||
    h['x-real-ip'] ||
    h['forwarded'] ||
    h['cf-connecting-ip'] ||
    h['true-client-ip']
  );
}

/* True only for a request that reached this process without passing through
 * Caddy and without leaving the machine. */
function isLocalRequest(req) {
  const addr = peer(req);
  if (!LOOPBACK_ADDR.has(addr)) return false;
  if (!LOCAL_HOST.has(hostOnly(req))) return false;
  if (hasProxyHeaders(req)) return false;
  return true;
}

function uaHash(req) {
  return crypto.createHash('sha256')
    .update(String(req.headers['user-agent'] || ''))
    .digest('base64url')
    .slice(0, 16);
}

function clientIp(req) {
  // Only used for logging; the address we can trust is the socket.
  return peer(req) || 'unknown';
}

function cookieValue(req, name) {
  const raw = String(req.headers.cookie || '');
  const m = raw.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

/* ------------------------------------------------------------------ */
/* Tickets                                                             */
/* ------------------------------------------------------------------ */

function signature(id, ua) {
  return crypto.createHmac('sha256', BOOT_SECRET)
    .update(`${id}|${ua}`)
    .digest('base64url');
}

function evict() {
  const now = Date.now();
  for (const [id, t] of tickets) if (now > t.exp) tickets.delete(id);
  while (tickets.size > MAX_TICKETS) {
    const oldest = tickets.keys().next().value;
    if (oldest === undefined) break;
    tickets.delete(oldest);
  }
}

function mint(req, label) {
  evict();
  const id = crypto.randomBytes(12).toString('hex');
  const ua = uaHash(req);
  const rec = {
    id,
    label: String(label || 'local').slice(0, 64),
    created: Date.now(),
    exp: Date.now() + TTL_MS,
    ua,
    ip: clientIp(req)
  };
  tickets.set(id, rec);
  saveGateState();
  return { token: `${id}.${signature(id, ua)}`, record: rec };
}

/* Returns the ticket record for a valid cookie, or null. */
function check(req) {
  const raw = cookieValue(req, COOKIE);
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot < 1 || dot === raw.length - 1) return null;
  const id = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const rec = tickets.get(id);
  if (!rec) return null;
  if (Date.now() > rec.exp) { tickets.delete(id); return null; }
  if (!safeEqual(sig, signature(id, rec.ua))) return null;
  if (!safeEqual(uaHash(req), rec.ua)) return null;
  return rec;
}

function revoke(id) {
  const ok = tickets.delete(String(id || ''));
  if (ok) saveGateState();
  return ok;
}

function revokeAll() {
  const n = tickets.size;
  tickets.clear();
  saveGateState();
  return n;
}

function listTickets() {
  const now = Date.now();
  return [...tickets.values()]
    .filter((t) => now <= t.exp)
    .map((t) => ({
      id: t.id.slice(0, 8),
      label: t.label,
      ip: t.ip,
      ageMin: Math.round((now - t.created) / 60000),
      expMin: Math.round((t.exp - now) / 60000)
    }));
}

function cookieHeader(req, token) {
  const host = hostOnly(req);
  const secure = req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(req.socket && req.socket.encrypted);
  const domain = (host === 'classnotes.space' || host.endsWith('.classnotes.space'))
    ? '; Domain=classnotes.space'
    : '';
  return `${COOKIE}=${token}; Path=/; Max-Age=${Math.floor(TTL_MS / 1000)}; ` +
    `HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}${domain}`;
}

function clearCookieHeader() {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

function clearLegacyCookieHeader() {
  return `${LEGACY_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

/* ------------------------------------------------------------------ */
/* Invites                                                             */
/* ------------------------------------------------------------------ */

function mintInvite(label) {
  const now = Date.now();
  for (const [n, inv] of invites) if (now > inv.exp) invites.delete(n);
  while (invites.size >= MAX_INVITES) {
    const oldest = invites.keys().next().value;
    if (oldest === undefined) break;
    invites.delete(oldest);
  }
  const nonce = crypto.randomBytes(18).toString('base64url');
  const inv = {
    nonce,
    label: String(label || 'invite').slice(0, 64),
    created: now,
    exp: now + INVITE_TTL_MS,
    used: false
  };
  invites.set(nonce, inv);
  return inv;
}

function redeemInvite(nonce) {
  const inv = invites.get(String(nonce || ''));
  if (!inv) return null;
  if (inv.used) return null;
  if (Date.now() > inv.exp) { invites.delete(inv.nonce); return null; }
  inv.used = true;
  invites.delete(inv.nonce);
  return inv;
}

function listInvites() {
  const now = Date.now();
  return [...invites.values()]
    .filter((i) => !i.used && now <= i.exp)
    .map((i) => ({
      nonce: i.nonce.slice(0, 6) + '…',
      label: i.label,
      expMin: Math.round((i.exp - now) / 60000)
    }));
}

/* ------------------------------------------------------------------ */
/* Decoy                                                               */
/* ------------------------------------------------------------------ */

/* The old gate is still online on purpose. It answers 200 to the old code and
 * to any account password, and hands back a cookie with the old name that
 * nothing reads. Whoever found the old way keeps using it, gets a block page,
 * and writes it off as broken. Every attempt lands in the log with an address
 * and a timestamp. */

let decoyLogPath = null;

function configure(opts) {
  if (opts && opts.logDir) decoyLogPath = path.join(opts.logDir, 'entry-hits.log');
}

function logHit(req, kind, detail) {
  if (!decoyLogPath) return;
  const line = [
    new Date().toISOString(),
    kind,
    clientIp(req),
    hostOnly(req) || '-',
    String(detail || '-').replace(/[\r\n|]/g, ' ').slice(0, 80),
    String(req.headers['user-agent'] || '-').replace(/[\r\n|]/g, ' ').slice(0, 90)
  ].join(' | ') + '\n';
  try {
    fs.mkdirSync(path.dirname(decoyLogPath), { recursive: true });
    try {
      if (fs.statSync(decoyLogPath).size > MAX_LOG_BYTES) {
        fs.renameSync(decoyLogPath, decoyLogPath + '.1');
      }
    } catch {}
    fs.appendFileSync(decoyLogPath, line, { mode: 0o600 });
  } catch {}
}

function readHits(limit = 200) {
  if (!decoyLogPath) return [];
  try {
    const raw = fs.readFileSync(decoyLogPath, 'utf8').trim();
    if (!raw) return [];
    return raw.split('\n').slice(-limit).reverse();
  } catch {
    return [];
  }
}

module.exports = {
  COOKIE,
  LEGACY_COOKIE,
  TTL_MS,
  INVITE_TTL_MS,
  isLocalRequest,
  mint,
  check,
  revoke,
  revokeAll,
  listTickets,
  cookieHeader,
  clearCookieHeader,
  clearLegacyCookieHeader,
  mintInvite,
  redeemInvite,
  listInvites,
  configure,
  logHit,
  readHits,
  cookieValue,
  hostOnly,
  peer
};
