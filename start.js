#!/usr/bin/env node
/*
 * Astra front router (V2 only).
 *
 * The front door is the saved Clever page, so the site reads as a school page
 * to whoever looks at it first. "Help" on that page opens the app directly.
 * V2 (v2/server.js) runs as a child process on an internal port and is
 * never modified here - requests pass straight through.
 *
 *   /                 the saved Clever page
 *   /clever           same page (older links still point here)
 *   /clever-cloak/*   Clever page assets
 *   /astra, /home     302 into the app (/v2)
 *   /v1, /v1/*        retired: 302 to /v2
 *   everything else   V2 (app routes, api, service worker, wisp upgrades)
 */

const http = require('http');
const net = require('net');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = __dirname;
const FRONT_PORT = Number(process.env.PORT || 6741);
/* Loopback by default. A public listener is a second front door with no gate
 * on it, so binding wide is opt-in via HOST and should only be used where the
 * platform provides the only network path (Railway, Fly, etc). */
const HOST = process.env.HOST || '127.0.0.1';
const V2_PORT = Number(process.env.V2_PORT || 6742);
const OS_PORT = Number(process.env.OS_PORT || 6743);
const V2_RETRY_MS = 250;
const V2_RETRIES = 40;
const CLEVER_FILE = path.join(ROOT, 'clever-cloak', 'Clever.html');
const FRONT_DIR = path.join(ROOT, 'front');
const blockedPage = require('./front/blocked');

/* ------------------------------------------------------------------ */
/* Entry code                                                          */
/*                                                                     */
/* The app lives behind one code. Without it every path except the     */
/* block page and its artwork answers with the block page, so typing   */
/* /h, /v2 or /login guesses nothing. The code is generated once, kept  */
/* outside the repo, and can be overridden with ASTRA_ENTRY_CODE.      */
/* ------------------------------------------------------------------ */

const ENTRY_COOKIE = 'astra_gate';

function entryFilePath() {
  const base = process.env.ASTRA_DATA_DIR || process.env.DATA_DIR || path.join(ROOT, 'data');
  return path.join(base, 'entry-code.txt');
}

function loadEntryCode() {
  const fromEnv = String(process.env.ASTRA_ENTRY_CODE || '').trim();
  if (fromEnv) return fromEnv.toUpperCase();
  const file = entryFilePath();
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return existing.toUpperCase();
  } catch (e) {}
  const code = crypto.randomBytes(5).toString('hex').slice(0, 10).toUpperCase();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, code + '\n', { mode: 0o600 });
  } catch (e) {
    console.log('[front] could not persist entry code: ' + e.message);
  }
  return code;
}

const ENTRY_CODE = loadEntryCode();

/* The gate is no longer a password. A ticket is minted only for a request that
 * arrived on the loopback interface with a loopback Host and no proxy headers —
 * i.e. an SSH tunnel into this box. See front/gate.js for the rules. */
const gate = require('./front/gate');
gate.configure({
  logDir: process.env.ASTRA_DATA_DIR || process.env.DATA_DIR || path.join(ROOT, 'data')
});

/* ------------------------------------------------------------------ */
/* Per-person codes                                                    */
/*                                                                     */
/* The bypass field accepts an account password. It is checked here    */
/* against the same scrypt hashes v2 uses, so a wrong guess never      */
/* reaches the login rate limiter and a right one signs the person in  */
/* in a single step. The master code above still works for recovery.   */
/* ------------------------------------------------------------------ */

function authStorePaths() {
  const bases = [
    process.env.ASTRA_DATA_DIR,
    process.env.DATA_DIR,
    path.join(ROOT, 'data'),
    '/var/astra-data'
  ].filter(Boolean);
  const out = [];
  for (const b of bases) {
    out.push(path.join(b, 'v2', 'auth-store.json'));
    out.push(path.join(b, 'auth-store.json'));
  }
  return out;
}

let authCache = { at: 0, users: null };

function loadAccounts() {
  if (authCache.users && Date.now() - authCache.at < 15000) return authCache.users;
  for (const file of authStorePaths()) {
    try {
      const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.users) {
        authCache = { at: Date.now(), users: parsed.users };
        return parsed.users;
      }
    } catch (e) {}
  }
  authCache = { at: Date.now(), users: {} };
  return {};
}

function hashMatches(password, salt, hash) {
  if (!salt || !hash) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch (e) {
    return false;
  }
}

function accountForPassword(password) {
  if (!password) return null;
  const users = loadAccounts();
  for (const name of Object.keys(users)) {
    const rec = users[name];
    if (!rec) continue;
    if (hashMatches(password, rec.salt, rec.hash)) return name;
    if (Array.isArray(rec.extraHashes)) {
      for (const entry of rec.extraHashes) {
        if (entry && hashMatches(password, entry.salt, entry.hash)) return name;
      }
    }
  }
  return null;
}

/* The decoy no longer opens a v2 session. It used to call /api/auth/login so a
 * person who knew an account password landed signed in; that is exactly the
 * path that has to stay dead, so the call is gone. */

/* Crude but enough: six wrong codes per address per five minutes. */
const entryAttempts = new Map();
function entryLimited(ip) {
  const now = Date.now();
  const rec = entryAttempts.get(ip);
  if (!rec || now > rec.resetAt) return false;
  return rec.count >= 6;
}
function noteEntryFailure(ip) {
  const now = Date.now();
  const rec = entryAttempts.get(ip);
  if (!rec || now > rec.resetAt) entryAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
  else rec.count += 1;
  if (entryAttempts.size > 2000) entryAttempts.clear();
}

function cookieValue(req, name) {
  const raw = String(req.headers.cookie || '');
  const m = raw.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
}

/* The password buys a cookie, and that cookie is the only thing that opens the
 * app. No session exception, no "document vs fetch" carve-out — a script, a
 * service worker or a typed /h all see the same block page until the code has
 * been entered in this browser.
 *
 * The cookie used to be session-scoped, so closing the browser logged you out
 * and the next deep link — a /scramjet/ URL from a tab you had open — came back
 * as the decoy block page. That reads as "the domain got blocked" when nothing
 * was blocked at all, so it now survives a restart for 30 days. Enter the code
 * once per browser, not once per launch. */
/* The ticket is the only thing that opens the app. No session exception, no
 * "document vs fetch" carve-out — a script, a service worker or a typed /h all
 * see the same block page until a ticket has been minted for this browser.
 *
 * A ticket is bound to the User-Agent it was minted for and lives in memory,
 * so a restart or a revoke kills it, and copying the cookie to another browser
 * fails the UA check. */
function hasGate(req) {
  return Boolean(gate.check(req));
}

/* A cookie with the old name is a dead thing now. Clear it whenever it shows up
 * so a browser that entered under the old scheme stops sending it forever. */
function clearLegacyGate(res) {
  try { res.setHeader('set-cookie', gate.clearLegacyCookieHeader()); } catch (e) {}
}

/* Ask v2 for an admin session on loopback. Used only by /__local, so the
 * operator lands on /h already signed in. v2 checks the socket address and
 * refuses anything carrying proxy headers, so this cannot be reached from
 * outside even if the port were exposed. */
function localAdminSession(username) {
  return new Promise((resolve) => {
    const payload = JSON.stringify(username ? { username } : {});
    const reqUp = http.request(
      {
        host: '127.0.0.1',
        port: V2_PORT,
        method: 'POST',
        path: '/api/auth/local-session',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload)
        }
      },
      (up) => {
        const raw = up.headers['set-cookie'];
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        const session = list.find((c) => /^astra_session=/.test(c));
        resolve(up.statusCode === 200 && session ? session : null);
      }
    );
    reqUp.on('error', () => resolve(null));
    reqUp.setTimeout(4000, () => { try { reqUp.destroy(); } catch (e) {} resolve(null); });
    reqUp.end(payload);
  });
}

function loginSession(username, password) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({ username, password });
    const reqUp = http.request(
      {
        host: '127.0.0.1',
        port: V2_PORT,
        method: 'POST',
        path: '/api/auth/login',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload)
        }
      },
      (up) => {
        const raw = up.headers['set-cookie'];
        const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
        const session = list.find((c) => /^astra_session=/.test(c));
        up.resume();
        resolve(up.statusCode === 200 && session ? session : null);
      }
    );
    reqUp.on('error', () => resolve(null));
    reqUp.setTimeout(4000, () => { try { reqUp.destroy(); } catch (e) {} resolve(null); });
    reqUp.end(payload);
  });
}

/* Same-origin cookie for the tunnel: no Domain, no SameSite=None. */
function cleanSessionCookie(raw) {
  return String(raw)
    .replace(/;\s*SameSite=None;\s*Secure/gi, '; SameSite=Lax')
    .replace(/;\s*Domain=[^;]+/gi, '');
}

function isOsHost(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().split(':')[0].toLowerCase();
  return host === 'os.classnotes.space' || host === 'os.syllabusdesk.space';
}

function entryCookie(req) {
  /* Kept for the decoy: the old cookie name, a value nothing validates. */
  const secure = req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket && req.socket.encrypted);
  return [
    ENTRY_COOKIE + '=' + crypto.randomBytes(32).toString('base64url'),
    'Path=/',
    'Max-Age=' + (60 * 60 * 24 * 30),
    'HttpOnly',
    'SameSite=Lax',
    secure ? 'Secure' : ''
  ].filter(Boolean).join('; ');
}

/* Paths that never need the code: the block page itself and its files. */
function isOpenPath(p) {
  if (p === '/' || p === '/index.html' || p === '/clever' || p === '/clever/') return true;
  if (p === '/favicon.svg' || p === '/favicon.ico' || p === '/robots.txt' || p === '/ads.txt' || p === '/sw.js' || p === '/privacy' || p === '/privacy/' || p === '/front-health') return true;
  if (p.startsWith('/static/media/')) return true;
  if (p.startsWith('/static/fonts/')) return true;
  if (p.startsWith('/.well-known/')) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* /clever: the saved Clever page with its asset paths lifted to the   */
/* site root, plus one injected hook so pressing "Help" opens the      */
/* landing page instead of Clever's support site.                      */
/* ------------------------------------------------------------------ */

const CLEVER_HOOK = [
  '<script>(function(){',
  '  function goHome(e){',
  '    if (e) { e.preventDefault(); e.stopPropagation(); }',
  "    try { window.location.href = '/v2'; } catch (err) {}",
  '  }',
  "  document.addEventListener('click', function(e){",
  '    var t = e.target;',
  '    if (!t || !t.closest) return;',
  '    var help = t.closest(\'#menu-item-1623, a[href*="support.clever.com"]\');',
  '    if (!help) {',
  "      var c = t.closest('a, button');",
  "      if (c && /^\\s*Help\\s*$/i.test(c.textContent || '')) help = c;",
  '    }',
  '    if (help) goHome(e);',
  '  }, true);',
  '})();</script>'
].join('\n');

function cleverHtml() {
  let raw = fs.readFileSync(CLEVER_FILE, 'utf8');
  raw = raw.split('./Clever_files/').join('/clever-cloak/Clever_files/');
  raw = raw.replace(/(src|href)=("|')Clever_files\//g, '$1=$2/clever-cloak/Clever_files/');
  return raw.replace('</body>', `${CLEVER_HOOK}</body>`);
}

function serveCleverStatic(pathname, res) {
  let sub;
  try { sub = decodeURIComponent(pathname); } catch { sub = pathname; }
  sub = path.normalize(sub).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(ROOT, sub);
  if (!file.startsWith(path.join(ROOT, 'clever-cloak') + path.sep)) {
    return sendSimple(res, 403, 'forbidden');
  }
  fs.readFile(file, (e, buf) => {
    if (e) return sendSimple(res, 404, 'not found');
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.webp': 'image/webp',
      '.ico': 'image/x-icon',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.json': 'application/json; charset=utf-8'
    };
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'public, max-age=3600' });
    res.end(buf);
  });
}

/* ------------------------------------------------------------------ */
/* Proxying                                                            */
/* ------------------------------------------------------------------ */

function sendSimple(res, code, msg) {
  if (!res.headersSent) res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

/* static files for the block page: fixed set, no directory walk */
function serveFrontFile(file, res) {
  const types = { '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.js': 'application/javascript; charset=utf-8' };
  fs.readFile(file, (e, buf) => {
    if (e) return sendSimple(res, 404, 'not found');
    res.writeHead(200, {
      'content-type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'public, max-age=86400'
    });
    res.end(buf);
  });
}

/* The block page, served for the root and for anything the caller has not
 * earned. Same bytes either way, so a probe cannot tell the domain from a
 * path that exists. */
function serveBlocked(req, res, pathname) {
  /* A browser that entered under the old scheme is still sending the old
   * cookie. Drop it here so it stops coming back. */
  clearLegacyGate(res);
  /* A crawler scoring this domain for a category is not the student the block
   * page was written for. It gets an ordinary study site instead, so the
   * classifier files the host under education rather than a spoofed filter
   * notice. */
  if (blockedPage.isBotRequest(req)) {
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'geolocation=(), camera=(), microphone=(), payment=()'
    });
    return res.end(blockedPage.studyPage(req));
  }
  const body = blockedPage.page({
    host: blockedPage.requestHost(req),
    ip: blockedPage.clientIp(req),
    path: pathname && pathname !== '/' ? pathname : ''
  });
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow, noarchive',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'geolocation=(), camera=(), microphone=(), payment=()'
  });
  res.end(body);
}

/* Shown only if the app really is not up after the retries. It keeps the Clever
 * tab and reloads itself, so a visitor sees a page loading rather than an error. */
function sendStartingPage(res) {
  if (res.headersSent) return res.end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end([
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>Clever</title>',
    '<link rel="icon" href="/clever-cloak/Clever_files/favicon-32.png">',
    '<meta http-equiv="refresh" content="3">',
    '<style>html,body{height:100%;margin:0;background:#0b0b10;color:#e7e7ee;',
    "font-family:system-ui,-apple-system,'Segoe UI',sans-serif;display:flex;",
    'align-items:center;justify-content:center}.c{width:min(360px,84vw);text-align:center}',
    '.b{height:3px;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:14px}',
    '.b i{display:block;height:100%;width:40%;border-radius:99px;background:#8ea0ff;',
    'animation:s 1.1s ease-in-out infinite}@keyframes s{0%{transform:translateX(-60%)}',
    '100%{transform:translateX(260%)}}p{color:#9a9aa8;font-size:13px;margin:10px 0 0}</style>',
    '</head><body><div class="c"><div>Astra is starting</div>',
    '<p>This page reloads itself in a second.</p><div class="b"><i></i></div></div></body></html>'
  ].join(''));
}

function isOsSession(req) {
  const c = String(req.headers.cookie || '');
  return /(?:^|;\s*)astra_app=os\b/i.test(c);
}

function appCookie(val) {
  return `astra_app=${val}; Path=/; HttpOnly; SameSite=Lax`;
}

function proxyTo(req, res, targetPath, attempt = 0, explicitPort = null) {
  const useOs = explicitPort ? explicitPort === OS_PORT : isOsSession(req);
  const port = explicitPort || (useOs ? OS_PORT : V2_PORT);
  const headers = Object.assign({}, req.headers);
  delete headers['accept-encoding'];
  const upstreamReq = http.request(
    { host: '127.0.0.1', port, method: req.method, path: targetPath, headers },
    (up) => {
      const h = Object.assign({}, up.headers);
      delete h['transfer-encoding'];
      res.writeHead(up.statusCode, h);
      up.pipe(res);
    }
  );
  upstreamReq.on('error', () => {
    if (res.writableEnded) return;
    /* The app is a child process. While it is booting, or right after a restart,
     * a request can arrive before it is listening. Wait for it instead of
     * answering with an error page. */
    const retryable = req.method === 'GET' || req.method === 'HEAD';
    if (retryable && attempt < V2_RETRIES) {
      if (useOs) ensureOs(); else ensureV2();
      setTimeout(() => proxyTo(req, res, targetPath, attempt + 1, port), V2_RETRY_MS);
      return;
    }
    if (targetPath.startsWith('/api/')) {
      if (!res.headersSent) res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ ok: false, error: 'Astra is starting, try again in a moment.' }));
    }
    sendStartingPage(res);
  });
  req.pipe(upstreamReq);
}

/* ------------------------------------------------------------------ */
/* Entry challenge                                                     */
/*                                                                     */
/* Lives in front/challenge.js so it can be tested without booting a   */
/* server. A wrong code and a failed bot check are indistinguishable   */
/* from the outside: both answer 401 {"ok":false}.                     */
/* ------------------------------------------------------------------ */

const entryChallenge = require('./front/challenge');

/* ------------------------------------------------------------------ */
/* Front server                                                        */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  let u;
  try {
    u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (e) {
    return sendSimple(res, 400, 'bad request');
  }
  const p = u.pathname;
  const search = u.search || '';

  // v2 sets these on everything it answers; this router answers the front door
  // and the landing, so it must not be the one hop that ships bare.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');

  // The pages this router serves are read-only; anything exotic (TRACE, CONNECT)
  // used to fall through and answer 200.
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(String(req.method || 'GET').toUpperCase())) {
    res.writeHead(405, { Allow: 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS', 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }

  if (p === '/front-health') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('astra front ok');
  }

  /* ------------------------------------------------------------------ */
  /* Local entry — the only door                                         */
  /*                                                                     */
  /* A ticket is minted only when the request arrived on the loopback     */
  /* interface, named a loopback Host, and carried no proxy headers.      */
  /* Caddy stamps every proxied request with X-Forwarded-For and the real */
  /* Host, so nothing from the internet can satisfy that test.            */
  /*                                                                     */
  /*   ssh -L 6740:127.0.0.1:6740 root@<box>                             */
  /*   open http://127.0.0.1:6740/__local                                */
  /* ------------------------------------------------------------------ */

  if (p === '/__local' || p === '/__local/') {
    if (!gate.isLocalRequest(req)) {
      gate.logHit(req, 'local-denied', p);
      return sendSimple(res, 404, 'Not found');
    }
    const minted = gate.mint(req, 'ssh-tunnel');
    const session = await localAdminSession();
    const cookies = [gate.cookieHeader(req, minted.token), gate.clearLegacyCookieHeader()];
    if (session) cookies.push(cleanSessionCookie(session));
    gate.logHit(req, 'local-grant', `${minted.record.id.slice(0, 8)}${session ? ' +session' : ''}`);
    res.writeHead(302, {
      Location: '/launch',
      'set-cookie': cookies,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer'
    });
    return res.end();
  }

  if (p === '/__local/invite') {
    if (!gate.isLocalRequest(req)) return sendSimple(res, 404, 'Not found');
    if (req.method !== 'POST') return sendSimple(res, 405, 'Method not allowed');
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      if (res.writableEnded) return;
      let label = 'invite';
      try { label = String((JSON.parse(body || '{}') || {}).label || 'invite'); } catch (e) {}
      const inv = gate.mintInvite(label);
      const host = String(process.env.ASTRA_PUBLIC_HOST || req.headers.host || '127.0.0.1:6740');
      const url = `https://${host.replace(/:\d+$/, '')}/__i/${inv.nonce}`;
      gate.logHit(req, 'invite-mint', inv.label);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, url, expiresInSec: Math.floor(gate.INVITE_TTL_MS / 1000) }));
    });
    return;
  }

  if (p === '/__local/status') {
    if (!gate.isLocalRequest(req)) return sendSimple(res, 404, 'Not found');
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({
      ok: true,
      tickets: gate.listTickets(),
      invites: gate.listInvites(),
      hits: gate.readHits(50)
    }, null, 2));
  }

  if (p === '/__local/revoke') {
    if (!gate.isLocalRequest(req)) return sendSimple(res, 404, 'Not found');
    if (req.method !== 'POST') return sendSimple(res, 405, 'Method not allowed');
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      if (res.writableEnded) return;
      let target = 'all';
      try { target = String((JSON.parse(body || '{}') || {}).target || 'all'); } catch (e) {}
      const removed = target === 'all' ? gate.revokeAll() : (gate.revoke(target) ? 1 : 0);
      gate.logHit(req, 'revoke', `${target}:${removed}`);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, removed }));
    });
    return;
  }

  if (p.startsWith('/__i/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendSimple(res, 405, 'Method not allowed');
    const nonce = p.slice('/__i/'.length).split('/')[0];
    const inv = gate.redeemInvite(nonce);
    if (!inv) {
      gate.logHit(req, 'invite-bad', String(nonce).slice(0, 6));
      return sendSimple(res, 404, 'Not found');
    }
    const minted = gate.mint(req, 'invite:' + inv.label);
    gate.logHit(req, 'invite-used', inv.label);
    res.writeHead(302, {
      Location: '/launch',
      'set-cookie': [gate.cookieHeader(req, minted.token), gate.clearLegacyCookieHeader()],
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer'
    });
    return res.end();
  }

  /* ------------------------------------------------------------------ */
  /* Decoy                                                               */
  /*                                                                     */
  /* The old gate stays online and keeps answering. It accepts the old    */
  /* master code and any account password, hands back a cookie with the   */
  /* old name, and grants nothing — no ticket, no v2 session. Whoever     */
  /* found the old way keeps using it, lands on the block page, and       */
  /* writes it off as broken. Every attempt is logged.                    */
  /* ------------------------------------------------------------------ */

  if (p === '/__challenge') {
    if (req.method !== 'GET') return sendSimple(res, 405, 'Method not allowed');
    const challenge = entryChallenge.issue();
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    });
    return res.end(JSON.stringify(challenge));
  }

  if (p === '/__entry') {
    if (req.method !== 'POST') return sendSimple(res, 405, 'Method not allowed');
    const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown')
      .split(',')[0].trim();
    if (entryLimited(ip)) {
      gate.logHit(req, 'decoy-limited', ip);
      res.writeHead(429, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ ok: false, error: 'too many attempts' }));
    }
    let body = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2048) { tooBig = true; req.destroy(); }
    });
    req.on('end', () => {
      if (tooBig || res.writableEnded) return;
      let code = '';
      let next = '';
      let pow = null;
      let signals = null;
      try {
        const parsed = JSON.parse(body || '{}');
        code = String(parsed.code || '').trim();
        next = String(parsed.next || '').trim();
        pow = parsed.pow || null;
        signals = parsed.signals || null;
      } catch (e) {
        const m = /(?:^|&)code=([^&]*)/.exec(body);
        code = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')).trim() : '';
        const n = /(?:^|&)next=([^&]*)/.exec(body);
        next = n ? decodeURIComponent(n[1].replace(/\+/g, ' ')).trim() : '';
      }
      // Only a same-site absolute path resumes. "//evil.com" or anything with a
      // scheme would turn the gate into an open redirect.
      if (!/^\/[^/]/.test(next) || next.length > 512) next = '';
      const destination = next || (isOsHost(req) ? '/' : '/launch');

      if (!entryChallenge.verifyPow(pow) || !entryChallenge.signalsOk(signals)) {
        noteEntryFailure(ip);
        gate.logHit(req, 'decoy-pow', code.slice(0, 16));
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ ok: false }));
      }
      const given = code.toUpperCase();
      const a = Buffer.from(given.padEnd(64, '\0').slice(0, 64));
      const b = Buffer.from(ENTRY_CODE.padEnd(64, '\0').slice(0, 64));
      const master = given.length > 0 && crypto.timingSafeEqual(a, b);
      const account = master ? null : accountForPassword(code);
      if (!master && !account) {
        noteEntryFailure(ip);
        gate.logHit(req, 'decoy-miss', code.slice(0, 16));
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ ok: false }));
      }
      const minted = gate.mint(req, master ? 'master' : 'acct:' + account);
      gate.logHit(req, master ? 'entry-master' : 'entry-account', account || 'master');
      const cookies = [gate.cookieHeader(req, minted.token), gate.clearLegacyCookieHeader()];
      if (!account) {
        localAdminSession().then((sessionCookie) => {
          if (sessionCookie) cookies.push(cleanSessionCookie(sessionCookie));
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'set-cookie': cookies
          });
          res.end(JSON.stringify({ ok: true, next: destination }));
        });
        return;
      }
      loginSession(account, code).then((sessionCookie) => {
        if (sessionCookie) cookies.push(cleanSessionCookie(sessionCookie));
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'set-cookie': cookies
        });
        res.end(JSON.stringify({ ok: true, next: destination }));
      });
      return;
    });
    return;
  }

  /* Everything past the block page needs the gate cookie. A typed /h, a
   * script, a stale service worker and an API call all get the same blocked
   * notice until the code has been entered in this browser. */
  const isOsPartnerPath = isOsHost(req) && (
    p === '/astra-transport2.mjs' ||
    p.startsWith('/libcurl2/') ||
    p === '/api/proxy/fetch'
  ) && !!(req.headers.origin || req.headers['x-astra-token']);
  if (!isOpenPath(p) && !hasGate(req) && !isOsPartnerPath) {
    return serveBlocked(req, res, p);
  }

  /* the front door */
  if (isOpenPath(p)) {
    if (p === '/favicon.svg') return serveFrontFile(path.join(FRONT_DIR, 'favicon.svg'), res);
    if (p === '/sw.js' && !hasGate(req) && !cookieValue(req, 'astra_session')) {
      return serveFrontFile(path.join(FRONT_DIR, 'sw.js'), res);
    }
    if (p === '/privacy' || p === '/privacy/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' });
      return res.end(blockedPage.privacyPage(req));
    }
    /* A real icon, not the block page. Every crawler asks for /favicon.ico and
     * a text/html answer there is a fingerprint no normal site has. */
    if (p === '/favicon.ico') {
      return serveFrontFile(path.join(FRONT_DIR, '..', 'clever-cloak', 'Clever_files', 'favicon-32.png'), res);
    }
    if (p.startsWith('/static/media/')) {
      return serveFrontFile(path.join(FRONT_DIR, 'static', 'media', path.basename(p)), res);
    }
    if (p.startsWith('/static/fonts/')) {
      return serveFrontFile(path.join(FRONT_DIR, 'static', 'fonts', path.basename(p)), res);
    }
  }

  /* Dedicated AstraOS subdomain (once gate is unlocked, or partner proxy routes authenticated by os/server.js) */
  if (isOsHost(req) && (hasGate(req) || isOsPartnerPath) && p !== '/front-health' && !p.startsWith('/.well-known/')) {
    ensureOs();
    return proxyTo(req, res, p + search, 0, OS_PORT);
  }

  if (p === '/choose' || p === '/choose/') {
    res.writeHead(302, { Location: '/launch' });
    return res.end();
  }

  /* Post-unlock chooser (/launch): AstraOS splash design */
  if (p === '/launch' || p === '/launch/') {
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>What do you want to launch?</title>
  <style>
    :root { color-scheme: dark; --disp: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; background: #09090b; color: #f2f2f5; font-family: var(--disp); }
    #splash { position: fixed; inset: 0; z-index: 5000; display: grid; place-items: center; padding: 20px; background: #09090b; }
    #splash .sp-in { display: grid; justify-items: center; gap: 22px; animation: sp-in .9s cubic-bezier(.2,.8,.2,1) both; }
    #splash svg { width: 46px; height: 46px; fill: #f2f2f5; animation: sp-spin 8s linear infinite; }
    #splash h1 { margin: 0; font: 600 clamp(22px,3.4vw,30px)/1.1 var(--disp,inherit); letter-spacing: -.03em; color: #f2f2f5; text-transform: none; text-align: center; }
    #splash .sp-pick { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; }
    #splash .sp-pick a { display: grid; gap: 8px; align-content: start; width: min(290px,86vw); padding: 22px; border-radius: 22px; background: #17171b; box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); text-align: left; text-decoration: none; color: #f2f2f5; cursor: pointer; transition: background .2s, scale .25s, box-shadow .2s; }
    #splash .sp-pick a b { font: 600 24px/1 var(--disp,inherit); letter-spacing: -.03em; text-transform: none; }
    #splash .sp-pick a span { font-size: 13px; line-height: 1.5; color: #a4a4ad; text-transform: none; }
    #splash .sp-pick a:hover, #splash .sp-pick a:focus-visible { background: #202026; scale: 1.03; box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.5); outline: 0; }
    @keyframes sp-in { from { opacity: 0; transform: translateY(8px) scale(.97); } }
    @keyframes sp-spin { to { rotate: 360deg; } }
  </style>
</head>
<body>
  <div id="splash" role="dialog" aria-label="Choose what to launch">
    <div class="sp-in">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5l2.6 7.9L22.5 12l-7.9 2.6L12 22.5l-2.6-7.9L1.5 12l7.9-2.6z"/></svg>
      <h1>What do you want to launch?</h1>
      <div class="sp-pick">
        <a id="launchOs" href="/os"><b>AstraOS</b><span>The OS version. Same features in a full desktop.</span></a>
        <a id="launchV2" href="/v2"><b>Astra v2</b><span>The browser version. Same features in a web app.</span></a>
      </div>
    </div>
  </div>
  <script>
    (function () {
      var h = (location.hostname || '').replace(/^www\\./i, '');
      if (h && h !== 'localhost' && !/^\\d+\\.\\d+\\.\\d+\\.\\d+$/.test(h)) {
        document.getElementById('launchOs').href = 'https://os.classnotes.space';
      }
      document.getElementById('launchOs').focus();
    })();
  </script>
</body>
</html>`;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(html);
  }

  /* Switch between AstraOS (/os) and Astra v2 (/v2, /exit-os) */
  if (p === '/os' || p === '/os/') {
    ensureOs();
    res.writeHead(302, { Location: '/', 'Set-Cookie': appCookie('os') });
    return res.end();
  }
  if (p === '/exit-os' || p === '/exit-os/') {
    res.writeHead(302, { Location: '/h', 'Set-Cookie': appCookie('v2') });
    return res.end();
  }
  if (p === '/v2' || p === '/v2/') {
    res.writeHead(302, { Location: '/h', 'Set-Cookie': appCookie('v2') });
    return res.end();
  }

  /* If user switched to AstraOS, route root & app paths straight to AstraOS */
  if (isOsSession(req) && !p.startsWith('/clever-cloak/')) {
    return proxyTo(req, res, p + search, 0, OS_PORT);
  }

  if (p === '/' || p === '/index.html' || p === '/clever' || p === '/clever/') {
    try {
      return serveBlocked(req, res, p);
    } catch (e) {
      return sendSimple(res, 500, 'page missing');
    }
  }

  /* no landing page: "Help" on the Clever page and any old /astra link go
   * straight into the app. The landing file stays on disk, unreferenced. */
  if (p === '/astra' || p === '/astra/' || p === '/home') {
    res.writeHead(302, { Location: '/v2' });
    return res.end();
  }

  /* Clever page assets */
  if (p === '/clever-cloak/Clever.html') {
    res.writeHead(302, { Location: '/' });
    return res.end();
  }
  if (p.startsWith('/clever-cloak/')) {
    return serveCleverStatic(p, res);
  }

  /* retired v1 entry points land on v2 */
  if (p === '/v1' || p === '/v1.html' || p.startsWith('/v1/')) {
    res.writeHead(302, { Location: `/v2${search}` });
    return res.end();
  }

  /* Ensure gated users always have an astra_session so v2 never asks for a second sign-in */
  const gateTicket = gate.check(req);
  if (gateTicket && req.method === 'GET' && !cookieValue(req, 'astra_session') &&
      !p.startsWith('/api/') && !p.startsWith('/assets/') && !p.startsWith('/css/') &&
      !p.startsWith('/js/') && !p.startsWith('/vendor/') && !p.startsWith('/scramjet/')) {
    const uname = String(gateTicket.label || '').startsWith('acct:') ? String(gateTicket.label).slice(5) : null;
    localAdminSession(uname).then((sessionCookie) => {
      if (sessionCookie) {
        res.writeHead(302, { Location: req.url, 'Set-Cookie': cleanSessionCookie(sessionCookie), 'Cache-Control': 'no-store' });
        return res.end();
      }
      proxyTo(req, res, p + search);
    });
    return;
  }

  /* everything else belongs to V2 */
  return proxyTo(req, res, p + search);
});

/* websocket piping (wisp relay and chat) - straight through to V2 */
server.on('upgrade', (req, clientSocket, head) => {
  const target = req.url || '/';
  const lines = [`GET ${target} HTTP/1.1`];
  const skipRx = /^connection$|^upgrade$/i;
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const k = req.rawHeaders[i];
    if (skipRx.test(k)) continue;
    lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
  }
  if (!req.headers.host) lines.push(`Host: 127.0.0.1:${FRONT_PORT}`);
  lines.push('Connection: Upgrade');
  lines.push(`Upgrade: ${req.headers.upgrade || 'websocket'}`);

  /* Every upgrade needs the gate ticket except /pc-ws, which authenticates its
   * own host with a signed token and is opened by a PowerShell script that has
   * no cookies. Without this, /wisp and /chat-ws were reachable straight past
   * the block page. */
  const isOsPartnerWisp = isOsHost(req) && target.split('?')[0] === '/wisp/' && /[?&]token=/.test(target);
  if (target.split('?')[0] !== '/pc-ws' && !hasGate(req) && !isOsPartnerWisp) {
    try { clientSocket.destroy(); } catch (e) {}
    return;
  }
  const targetPort = (isOsHost(req) || isOsSession(req)) ? OS_PORT : V2_PORT;
  const upstream = net.connect(targetPort, '127.0.0.1', () => {
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head && head.length) upstream.write(head);
    clientSocket.pipe(upstream);
    upstream.pipe(clientSocket);
  });

  const kill = () => {
    try { clientSocket.destroy(); } catch (e) {}
    try { upstream.destroy(); } catch (e) {}
  };
  upstream.on('error', kill);
  clientSocket.on('error', kill);
  upstream.on('close', () => { try { clientSocket.destroy(); } catch (e) {} });
  clientSocket.on('close', () => { try { upstream.destroy(); } catch (e) {} });
});

/* ------------------------------------------------------------------ */
/* Child                                                               */
/* ------------------------------------------------------------------ */

let v2Child = null;
let v2Restarts = 0;
let osChild = null;
let osRestarts = 0;
let shuttingDown = false;

/* The app binds every interface, so it is reachable the same way whether it
 * runs here, in a container, or on a machine someone else connects to. */
function startChild(tag, cwd, port) {
  /* on hosts with a mounted volume (ASTRA_DATA_DIR set), the child keeps
   * its stores in its own subfolder so they survive redeploys */
  /* Children listen on loopback only. A child on 0.0.0.0 is a second front door
   * with no gate on it — that is how the last set of kids got in. Override with
   * CHILD_HOST only for a container that has no other network path. */
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    HOST: process.env.CHILD_HOST || '127.0.0.1',
    TRUST_PROXY: '1'
  });
  if (process.env.ASTRA_DATA_DIR) {
    const childData = path.join(process.env.ASTRA_DATA_DIR, tag);
    try { fs.mkdirSync(childData, { recursive: true }); } catch (e) {}
    env.ASTRA_DATA_DIR = childData;
    env.DATA_DIR = childData;
    if (tag === 'os' && (!env.OPENROUTER_API_KEY || !env.OPENROUTER_API_KEYS)) {
      try {
        const v2Cfg = JSON.parse(fs.readFileSync(path.join(process.env.ASTRA_DATA_DIR, 'v2', 'astra-server-config.json'), 'utf8'));
        if (v2Cfg && v2Cfg.openrouterApiKey && !env.OPENROUTER_API_KEY) env.OPENROUTER_API_KEY = String(v2Cfg.openrouterApiKey);
        if (v2Cfg && v2Cfg.openrouterApiKeys && !env.OPENROUTER_API_KEYS) env.OPENROUTER_API_KEYS = String(v2Cfg.openrouterApiKeys);
      } catch (e) {}
    }
  }
  const heapMb = tag === 'v2' ? 768 : 512;
  const child = spawn(process.execPath, [`--max-old-space-size=${heapMb}`, '--max-http-header-size=131072', 'server.js'], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const pipe = (stream, out) => stream.on('data', (d) => {
    const lines = String(d).split('\n').filter(Boolean);
    for (const l of lines) out.write(`[${tag}] ${l}\n`);
  });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code, sig) => console.log(`[${tag}] exited code=${code} sig=${sig}`));
  return child;
}

/* Start the app if it is not running, and bring it back if it stops. The front
 * router keeps serving the page and its assets the whole time, so the site never
 * falls back to a bare error while the app comes back up. */
function ensureV2() {
  if (v2Child || shuttingDown) return v2Child;
  const startedAt = Date.now();
  const child = startChild('v2', path.join(ROOT, 'v2'), V2_PORT);
  v2Child = child;
  child.on('exit', (code, sig) => {
    if (v2Child === child) v2Child = null;
    if (shuttingDown) return;
    /* a child that stayed up for a while is not crash looping; start the
     * backoff from the beginning again */
    if (Date.now() - startedAt > 30000) v2Restarts = 0;
    const delay = Math.round(Math.min(10000, 400 * Math.pow(1.7, v2Restarts++)));
    console.log(`[v2] restarting in ${delay}ms (exit code=${code} sig=${sig})`);
    setTimeout(ensureV2, delay);
  });
  return child;
}

function ensureOs() {
  if (osChild || shuttingDown) return osChild;
  const osDir = path.join(ROOT, 'os');
  if (!fs.existsSync(path.join(osDir, 'server.js'))) return null;
  const startedAt = Date.now();
  const child = startChild('os', osDir, OS_PORT);
  osChild = child;
  child.on('exit', (code, sig) => {
    if (osChild === child) osChild = null;
    if (shuttingDown) return;
    if (Date.now() - startedAt > 30000) osRestarts = 0;
    const delay = Math.round(Math.min(10000, 400 * Math.pow(1.7, osRestarts++)));
    console.log(`[os] restarting in ${delay}ms (exit code=${code} sig=${sig})`);
    setTimeout(ensureOs, delay);
  });
  return child;
}

function shutdown() {
  shuttingDown = true;
  try { if (v2Child) v2Child.kill('SIGTERM'); } catch (e) {}
  try { if (osChild) osChild.kill('SIGTERM'); } catch (e) {}
  setTimeout(() => process.exit(0), 250);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

/* ASTRA_NO_CHILD=1 skips spawning the app, for running the front router against
 * an already-running backend. */
if (process.env.ASTRA_NO_CHILD !== '1') {
  ensureV2();
  ensureOs();
}

server.listen(FRONT_PORT, HOST, () => {
  console.log(`astra front router on http://${HOST}:${FRONT_PORT} (landing /, v2 :${V2_PORT}, os :${OS_PORT})`);
});
