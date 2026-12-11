// AstraOS server: static files, accounts, chat, and the web proxy wiring.
// Accounts and chat use only Node built-ins. The proxy needs `npm install`.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import dns from "node:dns";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { searchSongs, VIDEOS } from "./ytmusic.js";
import { EventEmitter } from "node:events";
import { pipeAudio, diagnose } from "./ytstream.js";
import { blockedHosts, filteringLookup } from "./adblock.js";
import { cachedLookup, makeFetcher } from "./proxyfetch.js";
import { vault } from "./cookievault.js";
import { gameDb } from "./gamedb.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, "public");
// The same LineWize notice the front door uses. AstraOS loads it as a
// click-away cover, so the screen is the real page, not a re-drawing of it.
const blockedPage = (() => { try { return createRequire(import.meta.url)("../front/blocked.js"); } catch { return null; } })();
const FRONT_STATIC = path.join(ROOT, "..", "front", "static");
// Optional .env file next to server.js: KEY=value lines (for OPENROUTER_API_KEY and friends).
try {
  for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}
// Also find an OpenRouter key saved on the Desktop in something called "API" (a file, or a folder of files).
if (!process.env.OPENROUTER_API_KEY) {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const spots = ["OneDrive/Desktop", "Desktop"].flatMap((d) => ["API", "API.txt", "api", "api.txt", "API.env"].map((n) => path.join(home, d, n)));
  const pick = (t) => (String(t).match(/sk-or-[A-Za-z0-9_-]{20,}/) || [])[0];
  outer: for (const p of spots) {
    try {
      const st = fs.statSync(p);
      const files = st.isDirectory() ? fs.readdirSync(p).map((f) => path.join(p, f)) : [p];
      for (const f of files) {
        try { const k = fs.statSync(f).isFile() && fs.statSync(f).size < 20000 && pick(fs.readFileSync(f, "utf8")); if (k) { process.env.OPENROUTER_API_KEY = k; console.log("OpenRouter key found on the Desktop (Assistant is on)."); break outer; } } catch {}
      }
    } catch {}
  }
}
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const PORT = Number(process.env.PORT) || 6741;
const HOST = process.env.HOST || "0.0.0.0";
const INVITE_CODE = process.env.INVITE_CODE || "";
const TRUST_PROXY = process.env.TRUST_PROXY === "1"; // set when behind nginx/Caddy
const SESSION_MS = 30 * 24 * 3600 * 1000;
const KEEP_PER_CHANNEL = 500;
const scrypt = promisify(crypto.scrypt);

/* ---------- database (one JSON file, written atomically) ---------- */
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = {
  users: {}, sessions: {}, usage: {}, nextId: 1,
  channels: [
    { id: "general", name: "general", topic: "Say hi" },
    { id: "movies-anime", name: "movies-anime", topic: "What are you watching?" },
    { id: "random", name: "random", topic: "Anything goes" },
  ],
  messages: {},
};
if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
db.usage ||= {};
db.cookies ||= {};
const cookieVault = vault(DATA_DIR);

let saveTimer = null;
function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, DB_FILE);
}
function save() {
  if (!saveTimer) saveTimer = setTimeout(flush, 200);
}

// API keys can come from the environment, or be pasted in by the admin inside the apps.
const SERVICE = { youtube: "YOUTUBE_API_KEY", tmdb: "TMDB_KEY" };
const keyFor = (name) => process.env[SERVICE[name]] || db.settings?.[name] || "";

/* ---------- helpers ---------- */
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// OpenRouter helpers: the model list, key rotation, and Auto, where a small model picks the kind of model a message needs.
const FREE_FALLBACK = "openrouter/free";
const OR_URL = () => process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1/chat/completions";
const orCooldowns = new Map();
function orKeys() {
  const raw = [process.env.OPENROUTER_API_KEYS || "", process.env.OPENROUTER_API_KEY || ""].join(",");
  return [...new Set(raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}
function orderedOrKeys() {
  const now = Date.now(), keys = orKeys();
  const ready = keys.filter((k) => (orCooldowns.get(k) || 0) <= now);
  const cooling = keys.filter((k) => (orCooldowns.get(k) || 0) > now);
  return [...ready, ...cooling];
}
function coolOrKey(key, status) {
  if (!key) return;
  const ms = status === 401 || status === 402 || status === 403 ? 15 * 60 * 1000 : status === 429 ? 60 * 1000 : 0;
  if (ms) orCooldowns.set(key, Date.now() + ms);
}
let modelCache = { t: 0, list: [] };
async function freeModels() {
  if (Date.now() - modelCache.t < 3600000 && modelCache.list.length) return modelCache.list;
  const r = await fetch(process.env.OPENROUTER_MODELS_URL || "https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(6000) }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => null) : null;
  const list = (j?.data || [])
    .filter((m) => /:free$/.test(m.id) || (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0))
    .filter((m) => !/embed|guard|lyria|image-gen|moderation/i.test(m.id) && (m.context_length || 0) >= 8000 && !(m.architecture?.output_modalities || ["text"]).some((o) => o !== "text"))
    .map((m) => ({ id: m.id, name: String(m.name || m.id).replace(/\s*\(free\)\s*$/i, ""), ctx: m.context_length || 0, vision: !!m.architecture?.input_modalities?.includes("image") }))
    .sort((a, b) => b.ctx - a.ctx);
  if (list.length) modelCache = { t: Date.now(), list };
  return modelCache.list;
}
// The models Astra offers. Each is matched against the live list by id or name, and only the ones that exist are shown.
const CURATED = [
  { key: "gemma31", name: "Gemma 4 31B", note: "Super fast answers & vision", rx: /gemma[-\s]*4.*31b/i, vision: true },
  { key: "gemma26", name: "Gemma 4 26B", note: "Ultra-fast lightweight vision", rx: /gemma[-\s]*4.*26b/i, vision: true },
  { key: "light", name: "Nemotron 3.5 Lightning", note: "Fast everyday answers", rx: /nemotron.*3[.-]5.*lightning/i, vision: false },
  { key: "vl", name: "Nemotron 3.5 VL", note: "Deep vision & math reasoning", rx: /nemotron.*3[.-]5.*vl/i, vision: true },
  { key: "ultra", name: "Nemotron 3 Ultra 550B", note: "Deep coding & flagship writing", rx: /nemotron.*3[.-]ultra/i, vision: false },
  { key: "omni", name: "Nemotron 3 Omni", note: "Multimodal step-by-step reasoning", rx: /nemotron.*3[.-]omni/i, vision: true },
];
const PREFER = { vision: ["gemma31", "vl", "gemma26", "omni"], code: ["gemma31", "ultra", "omni"], reasoning: ["gemma31", "omni", "vl", "ultra"], quick: ["gemma26", "light", "gemma31"], general: ["gemma31", "gemma26", "light"] };
function curated(list) {
  const out = [];
  for (const c of CURATED) {
    const m = list.find((x) => c.rx.test(x.id + " " + x.name));
    if (m) out.push({ id: m.id, key: c.key, name: c.name, note: c.note, vision: c.vision || m.vision });
  }
  return out;
}
const KIND_RX = { code: /coder|code|devstral/i, reasoning: /r1|reason|think|qwq|gpt-oss|magistral/i, quick: /flash|mini|small|lite|nano|instant|\b([1-9]|1[0-2])b\b/i, general: /llama|qwen|gemma|mistral|deepseek|gpt-oss|glm|kimi|nemotron/i };
function pickModel(kind, list) {
  const own = curated(list);
  if (own.length) {
    for (const k of PREFER[kind] || PREFER.general) { const m = own.find((x) => x.key === k); if (m) return m.id; }
    return own[0].id;
  }
  const pool = kind === "vision" ? list.filter((m) => m.vision) : list;
  const hit = (k) => pool.find((m) => KIND_RX[k]?.test(m.id));
  return (kind === "vision" ? pool[0] : hit(kind) || hit("general") || pool[0])?.id || FREE_FALLBACK;
}
async function routeKind(text, hasImage, list, apiKey) {
  if (hasImage && (curated(list).some((m) => m.vision) || list.some((m) => m.vision))) return "vision";
  const guess = /```|function |class |def |traceback|stack ?trace|\bbug\b|regex|\bsql\b|\bcode\b|script|compile/i.test(text) ? "code"
    : /prove|step by step|solve|puzzle|calculate|\bmath\b|riddle|logic|analy[sz]e|compare/i.test(text) ? "reasoning" : text.length < 100 ? "quick" : "general";
  // Asking a model to classify first would add a second wait before every answer, so the instant guess above is used.
  if (!list.length || process.env.AI_ROUTER !== "1") return guess;
  // The router: a small model answers with one word. It has 2.5 seconds, otherwise the guess above is used.
  const r = await fetch(OR_URL(), {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + apiKey, "x-title": "AstraOS" },
    body: JSON.stringify({ model: pickModel("quick", list), max_tokens: 5, temperature: 0,
      messages: [{ role: "system", content: "Classify the user's message by what kind of model answers it best. Reply with exactly one word: chat (everyday questions, advice, writing), code (programming), reasoning (math, logic, multi-step analysis), or quick (a short, simple question)." }, { role: "user", content: text.slice(0, 600) }] }),
    signal: AbortSignal.timeout(2500),
  }).catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => null) : null;
  const w = String(j?.choices?.[0]?.message?.content || "").toLowerCase().match(/chat|code|reasoning|quick/)?.[0];
  return w === "chat" ? "general" : w || guess;
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...headers
  });
  res.end(JSON.stringify(body));
}

function isPrivateIp(ip) {
  const s = String(ip || "").toLowerCase().replace(/^::ffff:/, "");
  if (!s || s === "::1" || s === "::" || s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe80:")) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

async function assertSafeExternalHttps(rawUrl) {
  let target;
  try { target = new URL(rawUrl); } catch { throw new HttpError(400, "Bad audio url."); }
  if (target.protocol !== "https:") throw new HttpError(400, "HTTPS only.");
  if (isPrivateIp(target.hostname) || /^(localhost|.*\.local)$/i.test(target.hostname)) throw new HttpError(403, "Blocked host.");
  const addrs = await dns.promises.lookup(target.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new HttpError(403, "Blocked host.");
  return target;
}
class HttpError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}
function readBody(req, max = 16384) {
  return new Promise((resolve, reject) => {
    if (!(req.headers["content-type"] || "").startsWith("application/json"))
      return reject(new HttpError(415, "Send JSON."));
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > max) { reject(new HttpError(413, "Too much data.")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString() || "{}");
        if (!v || typeof v !== "object") throw new Error();
        resolve(v);
      } catch { reject(new HttpError(400, "Bad JSON.")); }
    });
    req.on("error", reject);
  });
}
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true; // non-browser clients; cookies are SameSite=Lax anyway
  try {
    const oh = new URL(o).hostname.replace(/^www\./i, "").toLowerCase();
    const h1 = String(req.headers.host || "").split(",")[0].trim().split(":")[0].replace(/^www\./i, "").toLowerCase();
    const h2 = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().split(":")[0].replace(/^www\./i, "").toLowerCase();
    return (h1 && oh === h1) || (h2 && oh === h2);
  } catch { return false; }
}
// Partner sites (like Astra v2) can use this server's proxy. It is off unless both PARTNER_ORIGINS (the sites' addresses, comma
// separated) and PARTNER_TOKEN (a secret of at least 16 characters) are set in .env. A partner needs its own address and the token.
const PARTNER_ORIGINS = String(process.env.PARTNER_ORIGINS || "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);
const PARTNER_TOKEN = String(process.env.PARTNER_TOKEN || "");
const partnerOn = PARTNER_ORIGINS.length > 0 && PARTNER_TOKEN.length >= 16;
if (process.env.PARTNER_ORIGINS && !partnerOn) console.warn("Partner access is off: PARTNER_TOKEN needs at least 16 characters.");
const partnerOrigin = (req) => (partnerOn && PARTNER_ORIGINS.includes(req.headers.origin || "") ? req.headers.origin : null);
function partnerOk(req, given) {
  if (!partnerOrigin(req)) return false;
  const a = Buffer.from(String(given || "")), b = Buffer.from(PARTNER_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function clientIp(req) {
  if (TRUST_PROXY) {
    const f = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim();
    if (f) return f;
  }
  return req.socket.remoteAddress || "?";
}
const buckets = new Map();
function limit(key, max, ms) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter((t) => now - t < ms);
  if (hits.length >= max) throw new HttpError(429, "Slow down a moment, then try again.");
  hits.push(now);
  buckets.set(key, hits);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets) if (!v.some((t) => now - t < 600000)) buckets.delete(k);
  for (const [k, s] of Object.entries(db.sessions)) if (s.exp < now) { delete db.sessions[k]; save(); }
  // Drop guest identities whose browser hasn't been back in a month.
  const alive = new Set(Object.values(db.sessions).map((x) => x.user));
  for (const [k, u] of Object.entries(db.users)) if (u.guest && !alive.has(k)) { delete db.users[k]; save(); }
}, 600000).unref();

/* ---------- sessions ---------- */
function tokenOf(req) {
  const m = /(?:^|;\s*)astra=([a-f0-9]{64})/.exec(req.headers.cookie || "");
  return m ? m[1] : null;
}
function auth(req) {
  const t = tokenOf(req);
  if (!t) return null;
  const key = sha(t);
  const s = has(db.sessions, key) ? db.sessions[key] : null;
  if (!s || s.exp < Date.now()) return null;
  return has(db.users, s.user) ? { ...db.users[s.user], key: s.user, session: key } : null;
}
/* ---------- who is who ----------
   Sign-in is off. identify() is the one place that decides who a request is from.
   Right now every browser gets its own guest identity, kept in the "astra" cookie, so chat names, notes,
   playlists and message counts stay per browser. To add a real system later (a code, a link, a login
   from another site), change this function and nothing else. Set OPEN_ACCESS=0 in .env to go back to
   requiring accounts. Unknown requests only get a guest if the IP hasn't made too many lately. */
const OPEN_ACCESS = process.env.OPEN_ACCESS === "1";
function identify(req, res) {
  const me = auth(req);
  if (me || !OPEN_ACCESS) return me;
  limit("guest:" + clientIp(req), 30, 3600000);
  let id;
  do id = "guest_" + crypto.randomBytes(3).toString("hex"); while (has(db.users, id));
  db.users[id] = { name: "Guest-" + id.slice(6), guest: true, created: Date.now() };
  const token = crypto.randomBytes(32).toString("hex");
  db.sessions[sha(token)] = { user: id, exp: Date.now() + SESSION_MS };
  save();
  res.setHeader("Set-Cookie", cookie(req, token, SESSION_MS / 1000));
  return { ...db.users[id], key: id, session: sha(token) };
}
function cookie(req, value, maxAge) {
  const secure = process.env.SECURE_COOKIE === "1" ||
    (TRUST_PROXY && req.headers["x-forwarded-proto"] === "https");
  return `astra=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}
function startSession(req, res, key) {
  const token = crypto.randomBytes(32).toString("hex");
  db.sessions[sha(token)] = { user: key, exp: Date.now() + SESSION_MS };
  save();
  send(res, 200, { user: publicUser(db.users[key]) }, { "Set-Cookie": cookie(req, token, SESSION_MS / 1000) });
}
const publicUser = (u) => {
  const k = String(u.key || u.name || "").toLowerCase();
  return { name: u.name, admin: !!u.admin, adFree: !!(u.admin || u.pro || k === "coolbacon" || PRO_NAMES.has(k)) };
};

/* ---------- live events (Server-Sent Events) ---------- */
const streams = new Set(); // { res, user, session }
function emit(type, data) {
  const frame = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const s of streams) s.res.write(frame);
}
function presence() {
  const online = new Set([...streams].map((s) => s.user));
  emit("presence", Object.entries(db.users).filter(([k, u]) => !u.guest || online.has(k)).map(([k, u]) => ({ ...publicUser(u), online: online.has(k) })));
}
setInterval(() => { for (const s of streams) s.res.write(": ping\n\n"); }, 25000).unref();

async function outside(target, failure) {
  const r = await fetch(target, { headers: { "User-Agent": "AstraOS/4" }, signal: AbortSignal.timeout(9000) }).catch(() => null);
  const data = r?.ok ? await r.json().catch(() => null) : null;
  if (!data) throw new HttpError(502, failure);
  return data;
}

const cache = new Map();
async function cached(key, ms, make) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await make();
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  cache.set(key, { value, until: Date.now() + ms });
  return value;
}
async function youtube(what, params, key = keyFor("youtube")) {
  const target = new URL("https://www.googleapis.com/youtube/v3/" + what);
  for (const [k, v] of Object.entries({ ...params, key })) target.searchParams.set(k, v);
  const r = await fetch(target, { signal: AbortSignal.timeout(9000) }).catch(() => null);
  if (r?.ok) return r.json();
  const reason = (await r?.json().catch(() => null))?.error?.errors?.[0]?.reason || "";
  throw new HttpError(502, !r ? "Couldn't reach YouTube." : /quota/i.test(reason) ? "Today's YouTube searches are used up. They reset at midnight Pacific time."
    : "YouTube refused that request. Check that the key is right and the YouTube Data API v3 is turned on.");
}
async function tmdb(where, params, key = keyFor("tmdb")) {
  const target = new URL("https://api.themoviedb.org/3/" + where);
  for (const [k, v] of Object.entries(params)) target.searchParams.set(k, v);
  const headers = {};
  if (key.length > 40) headers.Authorization = "Bearer " + key;
  else target.searchParams.set("api_key", key);
  const r = await fetch(target, { headers, signal: AbortSignal.timeout(9000) }).catch(() => null);
  if (r?.ok) return r.json();
  throw new HttpError(502, !r ? "Couldn't reach TMDB." : r.status === 401 ? "TMDB says that key is wrong." : "TMDB didn't answer.");
}

/* ---------- usage: free accounts get 100 messages/day, pro accounts get 1500/day, owner is unlimited ---------- */
const FREE_DAILY = Number(process.env.FREE_DAILY_MESSAGES) || 100;
const PRO_DAILY = Number(process.env.PRO_DAILY_MESSAGES) || 1500;
const PRO_NAMES = new Set(String(process.env.PRO_USERS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
const today = () => new Date().toLocaleDateString("en-CA"); // the server's own day, so it resets at midnight where the server runs
const isOwner = (me) => !!(me.admin || String(me.key || "").toLowerCase() === "coolbacon");
const isPro = (me) => !!(isOwner(me) || me.pro || PRO_NAMES.has(me.key));
function used(key) { const u = db.usage[key]; return u && u.day === today() ? u.n : 0; }
function usageOf(me) {
  const owner = isOwner(me), pro = isPro(me), n = used(me.key);
  const limit = owner ? null : (pro ? PRO_DAILY : FREE_DAILY);
  const next = new Date(); next.setHours(24, 0, 0, 0);
  const pay = /^https:\/\/[^\s]+$/.test(process.env.PAYMENT_URL || "") ? process.env.PAYMENT_URL : "";
  return { plan: pro ? "pro" : "free", used: n, limit, remaining: limit === null ? null : Math.max(0, limit - n), resetsAt: next.getTime(), now: Date.now(), payUrl: pay, price: process.env.PRO_PRICE || "$5 a month" };
}
function checkUsage(me) {
  const u = usageOf(me);
  if (u.limit !== null && u.used >= u.limit)
    throw new HttpError(429, `You've used all ${u.limit} messages for today. They come back at midnight.`);
}
function spend(me) {
  if (isOwner(me)) return;
  db.usage[me.key] = { day: today(), n: used(me.key) + 1 };
  save();
}
const usageHeader = (me) => { const u = usageOf(me); return u.limit === null ? "pro" : `${u.used}/${u.limit}`; };

/* ---------- API ---------- */
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  // A partner site's proxy request: it carries the shared token instead of a sign-in.
  if (route === "POST /api/proxy/fetch" && partnerOrigin(req)) {
    if (!partnerOk(req, req.headers["x-astra-token"])) throw new HttpError(403, "That token isn't right.");
    if (!proxy.ready) throw new HttpError(503, "The web proxy is off.");
    limit("pfetch:partner:" + clientIp(req), 3000, 60000);
    return fetchForProxy(req, res);
  }
  if (req.method !== "GET" && !sameOrigin(req)) throw new HttpError(403, "Wrong origin.");

  if (route === "GET /api/config")
    return send(res, 200, { proxy: proxy.ready, proxyNote: proxy.ready ? "" : proxy.note, invite: !!INVITE_CODE, tmdb: !!keyFor("tmdb"), youtube: !!keyFor("youtube"), ai: orKeys().length > 0 });

  // A health check for the person running the server. It only answers requests that come from this same computer,
  // reports what works and what doesn't, and never includes any key or password.
  // Loopback only, like the check below. Runs the fast fetch on a few fixed sites and says what came back. Takes no input.
  if (route === "GET /api/selftest/fast") {
    const a = req.socket.remoteAddress || "";
    if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(a) || req.headers["x-forwarded-for"]) throw new HttpError(403, "Only available on the computer running the server.");
    const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const one = (target) => new Promise((done) => {
      const t0 = Date.now(); let first = 0, bytes = 0, head = null, code = 0, tail = Buffer.alloc(0);
      const r = Object.assign(new EventEmitter(), { headers: { "x-astra-url": encodeURIComponent(target), "x-astra-method": "GET", "x-astra-headers": encodeURIComponent(JSON.stringify({ accept: "text/html", "user-agent": UA })) }, resume() {}, pipe() {} });
      const w = Object.assign(new EventEmitter(), { headersSent: false,
        writeHead(c) { if (!code) code = c; this.headersSent = true; }, write(b) { b = Buffer.from(b); if (!first) first = Date.now() - t0; bytes += b.length; if (tail.length < 6000) tail = Buffer.concat([tail, b]); return true; },
        end(b) { if (b) this.write(b); this.finish(); }, destroy() { this.finish(); },
        finish() { if (this.done) return; this.done = true; try { const n = tail.readUInt32BE(0); head = JSON.parse(tail.subarray(4, 4 + n).toString()); } catch { head = tail.toString().slice(0, 200); }
          done({ target, http: code, firstMs: first, totalMs: Date.now() - t0, bytesWithHead: bytes, status: head?.status, type: head?.headers?.["content-type"]?.[0], location: head?.headers?.location?.[0], error: head && !head.status ? head : undefined }); } });
      w.pipe = undefined; w.on = EventEmitter.prototype.on.bind(w);
      fetchForProxy(r, w).catch((e) => done({ target, error: String(e.message || e) }));
      setTimeout(() => w.finish(), 15000);
    });
    const sites = ["https://example.com/", "https://www.speedtest.net/", "https://www.tiktok.com/", "https://www.youtube.com/"];
    const results = []; for (const t of sites) results.push(await one(t));
    // How long a fresh name takes to look up, the filter DNS against the normal one.
    const dnsTimes = [];
    for (const host of ["redirector.googlevideo.com", "i.ytimg.com", "www.reddit.com"]) {
      const time = async (fn) => { const t = Date.now(); try { const r = await fn(); return { ms: Date.now() - t, address: String(r?.address || r?.[0] || r).slice(0, 40) }; } catch (e) { return { ms: Date.now() - t, error: e.code || e.message }; } };
      const r = new dns.promises.Resolver({ timeout: 1200, tries: 1 }); r.setServers(["94.140.14.14"]);
      dnsTimes.push({ host, adguard: await time(() => r.resolve4(host)), system4: await time(() => dns.promises.lookup(host, { family: 4 })), systemAny: await time(() => dns.promises.lookup(host)) });
    }
    return send(res, 200, { results, dnsTimes, bench: await fetchForProxy.bench("https://speed.cloudflare.com/__down?bytes=25000000") });
  }
  if (route === "GET /api/selftest") {
    const a = req.socket.remoteAddress || "";
    if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(a) || req.headers["x-forwarded-for"]) throw new HttpError(403, "Only available on the computer running the server.");
    const out = { node: process.version, time: new Date().toISOString() };
    const step = async (name, fn) => { const t = Date.now(); try { out[name] = { ok: true, ms: Date.now() - t, ...(await fn()) }; } catch (e) { out[name] = { ok: false, ms: Date.now() - t, error: String(e.message || e).slice(0, 300) }; } };
    await Promise.all([
      step("proxy", async () => {
        if (!proxy.ready) throw new Error(proxy.note);
        const seen = {};
        for (const [mount, dir] of proxy.mounts) seen[mount] = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(js|mjs|wasm)$/.test(f)).slice(0, 6) : "MISSING " + dir;
        return { mounts: seen };
      }),
      step("internet", async () => { const r = await fetch("https://example.com/", { signal: AbortSignal.timeout(6000) }); return { status: r.status }; }),
      step("musicSearch", async () => { const f = await searchSongs("gods plan drake"); if (!f.length) throw new Error("YouTube Music returned no songs"); return { count: f.length, first: f[0].title + " - " + f[0].artist, id: f[0].id }; }),
      step("musicStream", async () => {
        const d = await diagnose("dQw4w9WgXcQ");
        if (!d.some((x) => x.ok)) throw new Error(d.map((x) => x.client + ": " + x.error).join(" | "));
        return { clients: d.map((x) => x.client + (x.ok ? " ok" : " FAILED: " + x.error)) };
      }),
      step("musicBackup", async () => { const r = await fetch((process.env.ITUNES_URL || "https://itunes.apple.com/search") + "?media=music&entity=song&limit=1&term=gods+plan", { signal: AbortSignal.timeout(6000) }); const j = await r.json(); return { previews: j.results?.length || 0 }; }),
      step("ai", async () => {
        const key = process.env.OPENROUTER_API_KEY;
        if (!key) throw new Error("No OPENROUTER_API_KEY. Put it in a .env file next to server.js, or in API.txt on your Desktop.");
        const list = await freeModels();
        const own = curated(list);
        const res = { freeModels: list.length, curatedFound: own.map((m) => m.name), curatedMissing: CURATED.filter((c) => !own.some((m) => m.key === c.key)).map((c) => c.name), sampleIds: list.slice(0, 6).map((m) => m.id) };
        const model = own[0]?.id || list[0]?.id || FREE_FALLBACK;
        const r = await fetch(OR_URL(), { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + key, "x-title": "AstraOS" },
          body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "Say hi" }] }), signal: AbortSignal.timeout(20000) });
        const text = await r.text();
        res.testModel = model; res.status = r.status;
        res.reply = r.ok ? String((JSON.parse(text).choices?.[0]?.message?.content || "").slice(0, 60)) : text.slice(0, 300);
        if (!r.ok) throw Object.assign(new Error("OpenRouter answered " + r.status + ": " + text.slice(0, 250)), {});
        return res;
      }),
    ]);
    return send(res, 200, out);
  }

  if (route === "POST /api/internal/usage-reset") {
    const addr = String(req.socket?.remoteAddress || "");
    const loop = addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
    if (!loop || req.headers["x-forwarded-for"] || req.headers["x-real-ip"]) {
      throw new HttpError(404, "Not found.");
    }
    const body = await readBody(req, 4096);
    if (body.all) {
      db.usage = {};
    } else if (body.username) {
      delete db.usage[String(body.username).trim().toLowerCase()];
    }
    save();
    return send(res, 200, { ok: true });
  }

  if (route === "POST /api/register" || route === "POST /api/login") {
    limit("auth:" + clientIp(req), 12, 300000);
    const body = await readBody(req);
    const name = String(body.username || "").trim();
    const pass = String(body.password || "");
    const key = name.toLowerCase();

    if (url.pathname === "/api/register") {
      if (INVITE_CODE && body.invite !== INVITE_CODE) throw new HttpError(403, "That invite code isn't right.");
      if (!/^[A-Za-z0-9_]{3,20}$/.test(name) || ["__proto__", "constructor", "prototype"].includes(key))
        throw new HttpError(400, "Usernames are 3–20 letters, numbers or underscores.");
      if (pass.length < 8 || pass.length > 128) throw new HttpError(400, "Passwords need at least 8 characters.");
      if (has(db.users, key)) throw new HttpError(409, "That username is taken.");
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = (await scrypt(pass, salt, 64)).toString("hex");
      if (has(db.users, key)) throw new HttpError(409, "That username is taken.");
      db.users[key] = { name, salt, hash, admin: key === "coolbacon", created: Date.now() };
      startSession(req, res, key);
      return presence();
    }

    let u = has(db.users, key) ? db.users[key] : null;
    // Also verify against Astra v2's auth-store.json so all v2 accounts & passwords work seamlessly in AstraOS.
    let v2Authed = false;
    let v2Rec = null;
    for (const p of [path.join(DATA_DIR, "..", "v2", "auth-store.json"), "/var/astra-data/v2/auth-store.json"]) {
      try {
        const parsed = JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
        if (parsed?.users && has(parsed.users, key)) { v2Rec = parsed.users[key]; break; }
      } catch {}
    }
    if (v2Rec) {
      const pairs = [
        v2Rec.salt && v2Rec.hash ? { salt: v2Rec.salt, hash: v2Rec.hash } : null,
        ...(Array.isArray(v2Rec.extraHashes) ? v2Rec.extraHashes : [])
      ].filter((x) => x && x.salt && x.hash);
      for (const pair of pairs) {
        try {
          const derived = await scrypt(pass.slice(0, 128), pair.salt, 64);
          const stored = Buffer.from(pair.hash, "hex");
          if (derived.length === stored.length && crypto.timingSafeEqual(derived, stored)) {
            v2Authed = true;
            const isAdFree = !!(v2Rec.role === "admin" || v2Rec.adFree === true || (v2Rec.adFreeUntil && Number(v2Rec.adFreeUntil) > Date.now()));
            db.users[key] = {
              ...(u || {}),
              name: String(v2Rec.displayName || v2Rec.username || name),
              salt: pair.salt,
              hash: pair.hash,
              admin: key === "coolbacon" || v2Rec.role === "admin",
              pro: isAdFree,
              created: u?.created || Date.now()
            };
            u = db.users[key];
            save();
            break;
          }
        } catch {}
      }
    }
    if (!v2Authed) {
      // Hash even for unknown names so timing doesn't reveal which accounts exist.
      const hash = await scrypt(pass.slice(0, 128), u?.salt || "no-such-user", 64);
      if (!u || !u.hash || !crypto.timingSafeEqual(hash, Buffer.from(u.hash, "hex")))
        throw new HttpError(401, "Wrong username or password.");
    }
    return startSession(req, res, key);
  }

  const me = identify(req, res);
  if (!me) throw new HttpError(401, "Sign in first.");

  if (route === "GET /api/me") return send(res, 200, { user: publicUser(me) });

  if (route === "POST /api/logout") {
    delete db.sessions[me.session];
    save();
    for (const s of streams) if (s.session === me.session) s.res.end();
    return send(res, 200, {}, { "Set-Cookie": cookie(req, "", 0) });
  }

  if (route === "GET /api/events") {
    if ([...streams].filter((s) => s.user === me.key).length >= 6) throw new HttpError(429, "Too many open tabs.");
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
    res.write("retry: 3000\n\n");
    const s = { res, user: me.key, session: me.session };
    streams.add(s);
    res.on("close", () => { streams.delete(s); presence(); });
    return presence();
  }

  if (route === "GET /api/channels") return send(res, 200, { channels: db.channels });

  if (route === "POST /api/channels") {
    if (!me.admin) throw new HttpError(403, "Only the admin can add channels.");
    const body = await readBody(req);
    const name = String(body.name || "").trim().toLowerCase().replace(/\s+/g, "-");
    if (!/^[a-z0-9-]{2,24}$/.test(name)) throw new HttpError(400, "Channel names are 2–24 letters, numbers or dashes.");
    if (db.channels.length >= 40 || db.channels.some((c) => c.name === name)) throw new HttpError(409, "Can't add that channel.");
    const channel = { id: "c" + db.nextId++, name, topic: "" };
    db.channels.push(channel);
    save();
    emit("channel", channel);
    return send(res, 200, { channel });
  }

  if (url.pathname === "/api/messages") {
    const body = req.method === "GET" ? {} : await readBody(req);
    const cid = String(req.method === "GET" ? url.searchParams.get("channel") : body.channel);
    if (!db.channels.some((c) => c.id === cid)) throw new HttpError(404, "No such channel.");
    const list = has(db.messages, cid) ? db.messages[cid] : (db.messages[cid] = []);
    if (req.method === "GET") return send(res, 200, { messages: list.slice(-100) });
    if (req.method === "POST") {
      limit("msg:" + me.key, 8, 10000);
      const text = String(body.text || "").trim();
      if (!text || text.length > 2000) throw new HttpError(400, "Messages are 1–2000 characters.");
      const msg = { id: db.nextId++, channel: cid, user: me.name, text, at: Date.now() };
      list.push(msg);
      if (list.length > KEEP_PER_CHANNEL) list.splice(0, list.length - KEEP_PER_CHANNEL);
      save();
      emit("message", msg);
      return send(res, 200, { message: msg });
    }
    if (req.method === "DELETE") {
      const i = list.findIndex((m) => m.id === body.id);
      if (i < 0) throw new HttpError(404, "Already gone.");
      if (list[i].user !== me.name && !me.admin) throw new HttpError(403, "That isn't your message.");
      list.splice(i, 1);
      save();
      emit("delete", { channel: cid, id: body.id });
      return send(res, 200, {});
    }
  }

  if (route === "POST /api/typing") {
    limit("typing:" + me.key, 10, 10000);
    const body = await readBody(req);
    emit("typing", { channel: String(body.channel).slice(0, 40), user: me.name });
    return send(res, 200, {});
  }

  // Lyrics and song titles go through the server, so the page never leaves AstraOS.
  if (route === "GET /api/lyrics") {
    limit("lyrics:" + me.key, 30, 60000);
    const track = (url.searchParams.get("track") || "").slice(0, 150), artist = (url.searchParams.get("artist") || "").slice(0, 100);
    if (!track) throw new HttpError(400, "Type a song title.");
    const lrc = async (set) => {
      const t = new URL("https://lrclib.net/api/search");
      for (const [k, v] of Object.entries(set)) t.searchParams.set(k, v);
      const r = await fetch(t, { headers: { "User-Agent": "AstraOS/4 (https://github.com/astraos)" }, signal: AbortSignal.timeout(9000) }).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      return Array.isArray(j) ? j : [];
    };
    const found = await cached("ly:" + (artist + "|" + track).toLowerCase(), 3600000, async () => {
      let f = await lrc(artist ? { track_name: track, artist_name: artist } : { track_name: track });
      if (!f.length) f = await lrc({ q: `${artist} ${track}`.trim() });
      // Backup source: plain, untimed lyrics.
      if (!f.length && artist) {
        const r = await fetch(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(track)}`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
        const j = r?.ok ? await r.json().catch(() => null) : null;
        if (j?.lyrics) f = [{ trackName: track, artistName: artist, duration: 0, plainLyrics: String(j.lyrics).slice(0, 20000) }];
      }
      return f.slice(0, 12);
    });
    if (!found.length) cache.delete("ly:" + (artist + "|" + track).toLowerCase());
    return send(res, 200, { results: found });
  }

  if (route === "GET /api/yt/info") {
    limit("ytinfo:" + me.key, 40, 60000);
    const id = url.searchParams.get("id") || "";
    if (!/^[\w-]{11}$/.test(id)) throw new HttpError(400, "That isn't a video ID.");
    const target = new URL("https://www.youtube.com/oembed?format=json");
    target.searchParams.set("url", "https://www.youtube.com/watch?v=" + id);
    const d = await outside(target, "Couldn't read that video's title.");
    return send(res, 200, { title: String(d.title || ""), author: String(d.author_name || "") });
  }

  if (route === "GET /api/favicon") {
    const host = (url.searchParams.get("host") || "").toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) || host.length > 80) throw new HttpError(400, "Bad host.");
    limit("fav:" + me.key, 120, 60000);
    const hit = await cached("fav:" + host, 7 * 86400000, async () => {
      const r = await fetch(`https://icons.duckduckgo.com/ip3/${host}.ico`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (!r || !r.ok) throw new HttpError(404, "No icon.");
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > 100000) throw new HttpError(404, "No icon.");
      return { type: r.headers.get("content-type") || "image/x-icon", data: buf.toString("base64") };
    });
    res.writeHead(200, { "Content-Type": hit.type, "Cache-Control": "private, max-age=604800" });
    return res.end(Buffer.from(hit.data, "base64"));
  }

  // Website logins (cookies) kept per account, so signing in to a site on one computer works on the next.
  if (route === "GET /api/proxy/cookies") {
    const box = has(db.cookies, me.key) ? db.cookies[me.key] : null;
    const data = box && cookieVault.open(box);
    return send(res, 200, { t: data ? box.t : 0, scram: data?.scram ?? null, uv: data?.uv ?? null });
  }
  if (route === "PUT /api/proxy/cookies") {
    limit("cookies:" + me.key, 60, 60000);
    const body = await readBody(req, 2000000);
    const scram = typeof body.scram === "string" ? body.scram : null, uv = Array.isArray(body.uv) ? body.uv : null;
    if ((scram?.length || 0) + JSON.stringify(uv || []).length > 1500000) throw new HttpError(413, "Too many saved logins.");
    if (!scram && !(uv && uv.length)) delete db.cookies[me.key];
    else db.cookies[me.key] = { t: Date.now(), ...cookieVault.seal({ scram, uv }) };
    save();
    return send(res, 200, { t: db.cookies[me.key]?.t || 0 });
  }

  // Can this address be shown in a frame? If not, the page offers to open it through the proxy instead.
  if (route === "GET /api/embedcheck") {
    limit("embed:" + me.key, 120, 60000);
    const target = url.searchParams.get("url") || "";
    const hit = embedSeen.get(target);
    if (hit && hit.t > Date.now()) return send(res, 200, hit.v);
    let v;
    try { v = await fetchForProxy.probe(target); } catch { v = { ok: false }; }
    embedSeen.set(target, { t: Date.now() + 600000, v });
    if (embedSeen.size > 500) embedSeen.delete(embedSeen.keys().next().value);
    return send(res, 200, v);
  }

  // Speed test, leg one: how fast the server itself can download from the internet.
  if (route === "GET /api/proxy/bench") {
    limit("bench:" + me.key, 6, 60000);
    return send(res, 200, await fetchForProxy.bench("https://speed.cloudflare.com/__down?bytes=25000000"));
  }

  // The game catalog, with which games answered the last check. The page hides the ones that didn't.
  if (route === "GET /api/games") {
    const h = games.health(), ok = {};
    // Only games that clearly failed are hidden. A game that couldn't be reached at all is left in, since that can be the network.
    let good = 0, bad = 0;
    for (const [k, v] of Object.entries(h.games)) { if (v.ok === true) { ok[k] = 1; good++; } else if (v.ok === false) { ok[k] = 0; bad++; } }
    // If most games fail, the check itself is probably what's wrong, so nothing is hidden.
    if (good + bad >= 50 && good < (good + bad) * 0.25) for (const k of Object.keys(ok)) delete ok[k];
    return send(res, 200, { games: games.compact(), ok, checkedAt: h.checkedAt || 0, running: games.state.running, done: games.state.done, total: games.state.total });
  }
  if (route === "GET /api/gameicon") {
    limit("gicon:" + me.key, 600, 60000);
    const k = url.searchParams.get("k") || "", src = games.iconOf(k);
    if (!src) throw new HttpError(404, "No icon.");
    const hit = await cached("gi:" + k, 7 * 86400000, async () => {
      const r = await fetchForProxy.get(src, 200000).catch(() => null);
      if (!r || r.status !== 200 || !/^image\//.test(r.type) || !r.buf.length || r.truncated) throw new HttpError(404, "No icon.");
      return { type: r.type.split(";")[0], data: r.buf.toString("base64") };
    });
    res.writeHead(200, { "Content-Type": hit.type, "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" });
    return res.end(Buffer.from(hit.data, "base64"));
  }
  if (route === "POST /api/admin/games/check") {
    if (!me.admin) throw new HttpError(403, "Only the admin can start this.");
    games.check().catch(() => {});
    return send(res, 200, { started: true, total: games.count() });
  }

  // Fast mode: the server fetches the page for the proxy (see proxyfetch.js).
  if (route === "POST /api/proxy/fetch") {
    if (!proxy.ready) throw new HttpError(503, "The web proxy is off.");
    limit("pfetch:" + me.key, 1500, 60000);
    return fetchForProxy(req, res);
  }

  if (route === "GET /api/usage") return send(res, 200, usageOf(me));

  // Plans. Only the admin (the first account made) can change them. A name in PRO_USERS in .env is also always pro.
  if (route === "GET /api/admin/users") {
    if (!me.admin) throw new HttpError(403, "Only the admin can see this.");
    return send(res, 200, { limit: FREE_DAILY, users: Object.entries(db.users).map(([k, u]) => ({ name: u.name, plan: isPro({ ...u, key: k }) ? "pro" : "free", locked: !!(u.admin || PRO_NAMES.has(k)), used: used(k) })) });
  }
  if (route === "POST /api/admin/plan") {
    if (!me.admin) throw new HttpError(403, "Only the admin can change plans.");
    const body = await readBody(req, 2000), k = String(body.username || "").trim().toLowerCase();
    if (!has(db.users, k)) throw new HttpError(404, "No account with that name.");
    db.users[k].pro = body.plan === "pro";
    save();
    return send(res, 200, { ok: true });
  }

  if (route === "POST /api/admin/usage-reset") {
    if (!me.admin) throw new HttpError(403, "Only the admin can reset usage.");
    const body = await readBody(req, 2000);
    if (body.all) db.usage = {};
    else if (body.username) delete db.usage[String(body.username).trim().toLowerCase()];
    save();
    return send(res, 200, { ok: true });
  }

  if (route === "GET /api/ai/models") {
    const all = await freeModels(), own = curated(all);
    const paidCurated = [
      { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek v4.1 Flash", note: "Ultra-fast flagship reasoning & chat", vision: false },
      { id: "openai/gpt-6-luna", name: "GPT-6 Luna", note: "Fast next-gen OpenAI all-rounder", vision: false },
      { id: "openai/gpt-6-luna-pro", name: "GPT-6 Luna Pro", note: "High-accuracy OpenAI Luna chat", vision: false },
      { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", note: "Fast sharp writing, analysis & coding", vision: false },
      { id: "google/gemini-2.5-flash-lite", name: "Gemini 2.5 Flash Lite", note: "Fast Google multimodal chat", vision: true },
      { id: "openai/gpt-5-nano", name: "GPT-5 Nano", note: "Fast OpenAI lightweight chat & vision", vision: true },
      { id: "qwen/qwen4-35b-a3b", name: "Qwen 4 35B", note: "Ultra-fast lightweight all-rounder", vision: false },
      { id: "qwen/qwen3.8-flash", name: "Qwen 3.8 Flash", note: "Fast coding, math & vision", vision: true },
      { id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash", note: "Snappy multilingual chat & coding", vision: false },
      { id: "minimax/minimax-m3.1-flash", name: "MiniMax M3.1 Flash", note: "Fast creative & everyday assistant", vision: false },
      { id: "nvidia/nemotron-3.5-super-vl", name: "Nemotron 3.5 Super VL", note: "Vision, math & structured tasks", vision: true }
    ];
    const extra = (own.length ? own : all.slice(0, 8)).map((m) => ({ id: m.id, name: m.name, note: m.note || "", vision: m.vision }));
    const seen = new Set(paidCurated.map((m) => m.id));
    return send(res, 200, { models: [...paidCurated, ...extra.filter((m) => !seen.has(m.id))] });
  }

  if (route === "POST /api/ai") {
    const keys = orderedOrKeys();
    if (!keys.length) throw new HttpError(503, "The assistant needs an OpenRouter key. Make one at openrouter.ai/keys, add OPENROUTER_API_KEY=... (or OPENROUTER_API_KEYS=...) to a .env file next to server.js, then restart.");
    let apiKey = keys[0];
    limit("ai:" + me.key, 20, 60000);
    checkUsage(me);
    const body = await readBody(req, 6000000);
    const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-20)
      .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 8000) }))
      .filter((m) => m.content.trim());
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") throw new HttpError(400, "Say something first.");
    // Up to three attached pictures, plus the screenshot when the screen is being shared.
    const okPic = (v, max) => typeof v === "string" && v.length < max && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
    const pictures = (Array.isArray(body.images) ? body.images : []).filter((v) => okPic(v, 1500000)).slice(0, 3);
    if (okPic(body.image, 1500000)) pictures.push(body.image);
    if (pictures.reduce((n, v) => n + v.length, 0) > 4200000) throw new HttpError(413, "Those pictures are too big. Try smaller ones.");
    const image = pictures.length ? pictures : null;
    const list = await freeModels();
    const OS_PAID_ALLOW = new Set(["deepseek/deepseek-v4.1-flash", "openai/gpt-6-luna", "openai/gpt-6-luna-pro", "anthropic/claude-haiku-5.5", "google/gemini-2.5-flash-lite", "openai/gpt-5-nano", "qwen/qwen4-35b-a3b", "qwen/qwen3.8-flash", "z-ai/glm-5.3-flash", "minimax/minimax-m3.1-flash", "nvidia/nemotron-3.5-super-vl"]);
    let kind = "general", model = FREE_FALLBACK;
    if (body.model && body.model !== "auto" && (OS_PAID_ALLOW.has(body.model) || list.some((m) => m.id === body.model) || body.model === FREE_FALLBACK) && (!image || list.find((m) => m.id === body.model)?.vision)) { model = body.model; kind = "chosen"; }
    else if (!image && (!body.model || body.model === "auto")) { model = "deepseek/deepseek-v4.1-flash"; kind = "auto-fast"; }
    else { kind = await routeKind(msgs[msgs.length - 1].content, !!image, list, apiKey); model = pickModel(kind, list); }
    const last = msgs[msgs.length - 1];
    const wire = msgs.map((m) => m === last && image ? { role: "user", content: [{ type: "text", text: m.content }, ...image.map((url) => ({ type: "image_url", image_url: { url } }))] } : m);
    const ctl = new AbortController();
    res.on("close", () => ctl.abort());
    const ask = (id, key) => {
      const mustLow = /glm-5\.3|minimax-m3\.1/i.test(id);
      return fetch(OR_URL(), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + key, "x-title": "AstraOS" },
        body: JSON.stringify({ model: id, stream: true, max_tokens: 1200, temperature: 0.3, provider: { sort: "latency" }, ...(!/^openrouter\/free$/i.test(id) ? { reasoning: { effort: mustLow ? "low" : "none", exclude: true } } : {}),
          messages: [{ role: "system", content: "You are Astra, the assistant inside AstraOS. Answer straight away with the answer itself. No greeting, no preamble, no restating the question, no filler, no apologies, no sign-off, no offers of more help. Use the fewest words that fully answer. Plain sentences by default; a list or code block only when it is clearly better. Never use emojis. If a screenshot is attached it shows the user's screen: use it only when relevant. If you don't know, say so in one sentence." }, ...wire] }),
        signal: ctl.signal,
      }).catch(() => null);
    };
    let up = await ask(model, apiKey);
    if (up && !up.ok && (up.status === 401 || up.status === 402 || up.status === 403 || up.status === 429)) {
      coolOrKey(apiKey, up.status);
      for (const k of keys.slice(1)) {
        apiKey = k;
        up = await ask(model, apiKey);
        if (up?.ok) break;
        if (up) coolOrKey(apiKey, up.status);
      }
    }
    // Free models get rate-limited now and then. If one is busy or down, the next one is tried, then OpenRouter's own free pick.
    if (!up || !up.ok) {
      const next = [...curated(list).map((m) => m.id), FREE_FALLBACK].filter((id) => id !== model && (kind !== "vision" || id === FREE_FALLBACK || list.find((m) => m.id === id)?.vision));
      for (const id of next.slice(0, 4)) {
        if (up?.status === 401) break;
        model = id; up = await ask(id, apiKey);
        if (up?.ok) break;
      }
    }
    if (!up) throw new HttpError(502, "Could not reach OpenRouter from this server.");
    if (!up.ok) {
      const j = await up.json().catch(() => ({}));
      throw new HttpError(502, up.status === 401 ? "The OpenRouter key was rejected." : up.status === 429 ? "The models are busy. Try again in a minute." : (j.error?.message || "The model returned an error.").slice(0, 200));
    }
    spend(me);
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Model": model, "X-Kind": kind, "X-Usage": usageHeader(me), "Access-Control-Expose-Headers": "X-Model, X-Kind, X-Usage" });
    let buf = "", wrote = false;
    try {
      for await (const chunk of up.body) {
        buf += Buffer.from(chunk).toString("utf8");
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
          try { const t = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content; if (t) { res.write(t); wrote = true; } } catch {}
        }
      }
    } catch {}
    if (!wrote) res.write("The model sent nothing back. Try again.");
    return res.end();
  }

  if (route === "POST /api/ai/slides") {
    const keys = orderedOrKeys();
    if (!keys.length) throw new HttpError(503, "Slides need an OpenRouter key.");
    limit("slides:" + me.key, 10, 60000);
    checkUsage(me); spend(me);
    const body = await readBody(req, 16384);
    const topic = String(body.topic || "").trim().slice(0, 240);
    const count = Math.max(3, Math.min(15, Number(body.count || 8) || 8));
    if (!topic) throw new HttpError(400, "Enter a presentation topic first.");
    const sys = 'You are a presentation designer. Reply with ONLY valid JSON (no markdown fences, no commentary): {"title":string,"subtitle":string,"slides":[{"title":string,"bullets":[string],"notes":string}]}.';
    const userMsg = `Create a ${count}-slide PowerPoint presentation about "${topic}". Each slide needs a clear "title", 3-4 concise "bullets", and a 1-sentence "notes" speaker note.`;
    const models = ["deepseek/deepseek-v4.1-flash", "openai/gpt-6-luna", "openai/gpt-5-nano"];
    let deck = null, lastErr = "Could not generate slides right now.";
    for (const key of keys) {
      const r = await fetch(OR_URL(), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + key, "x-title": "AstraOS" },
        body: JSON.stringify({ model: models[0], models, max_tokens: 3000, temperature: 0.3, reasoning: { effort: "none", exclude: true },
          messages: [{ role: "system", content: sys }, { role: "user", content: userMsg }] }),
        signal: AbortSignal.timeout(20000)
      }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      if (!r || !r.ok || !j || j.error) {
        if (r && (r.status === 401 || r.status === 402 || r.status === 403 || r.status === 429)) coolOrKey(key, r.status);
        lastErr = j?.error?.message || lastErr;
        continue;
      }
      const raw = String(j?.choices?.[0]?.message?.content || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const parsed = JSON.parse(m[0].replace(/,\s*([}\]])/g, "$1"));
          if (parsed && Array.isArray(parsed.slides) && parsed.slides.length) {
            deck = {
              title: String(parsed.title || topic),
              subtitle: String(parsed.subtitle || ""),
              slides: parsed.slides.map((s) => ({ title: String(s?.title || "Slide"), bullets: Array.isArray(s?.bullets) ? s.bullets.map(String) : [], notes: String(s?.notes || "") }))
            };
            break;
          }
        } catch {}
      }
    }
    if (!deck) throw new HttpError(502, lastErr);
    return send(res, 200, { deck, usage: usageOf(me) });
  }

  if (route === "POST /api/writing") {
    const keys = orderedOrKeys();
    if (!keys.length) throw new HttpError(503, "Writing tools need an OpenRouter key. Make one at openrouter.ai/keys, add OPENROUTER_API_KEY=... (or OPENROUTER_API_KEYS=...) to a .env file next to server.js, then restart.");
    limit("writing:" + me.key, 12, 60000);
    checkUsage(me); spend(me);
    const body = await readBody(req, 40000);
    const text = String(body.text || "").trim().slice(0, 12000);
    if (text.split(/\s+/).length < 40 && body.mode === "detect") throw new HttpError(400, "Paste at least 40 words so there is enough to judge.");
    if (!text) throw new HttpError(400, "Paste some writing first.");
    const tone = ["humanize", "clearer", "simpler", "more formal", "more casual", "shorter"].includes(body.tone) ? body.tone : "clearer";
    const detect = body.mode !== "rewrite";
    const system = detect
      ? 'You estimate how likely a piece of writing was generated by an AI language model. Be honest that this is an estimate: no detector is reliable, and clear formal writing by people, or writing by non-native speakers, often looks "AI-like". Judge from concrete evidence in the text (uniform rhythm, generic phrasing, hedging boilerplate, empty transitions, lack of specifics or personal detail) and also note evidence of human writing (specific detail, uneven rhythm, errors, voice). Reply with ONLY a JSON object: {"score": integer 0-100 (likelihood AI-generated), "verdict": one of "likely human"|"mixed or unclear"|"likely AI", "summary": one or two plain sentences, "signals": [up to 5 short strings, each citing a specific pattern], "flagged": [up to 4 objects {"quote": exact short excerpt under 20 words from the text, "why": short reason}]}. No emojis.'
      : tone === "humanize"
        ? `You rewrite AI-sounding text so it reads naturally like a real person wrote it. Vary sentence length, replace robotic transitions and generic phrasing with natural human wording, keep the original meaning and facts, and avoid sounding overly polished. Reply with ONLY a JSON object: {"text": the humanized text, "changes": [up to 4 short strings describing what changed]}. No emojis.`
        : `You edit writing. Rewrite the user's text so it is ${tone}, keeping the meaning, facts and the author's voice. Do not add new claims. Reply with ONLY a JSON object: {"text": the rewritten text, "changes": [up to 4 short strings describing what changed]}. No emojis.`;
    const ask = async () => {
      let r = null;
      for (const key of keys) {
        r = await fetch(process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + key, "x-title": "AstraOS" },
          body: JSON.stringify({ model: process.env.WRITING_MODEL || "deepseek/deepseek-v4.1-flash", max_tokens: 2000, temperature: 0.2,
            messages: [{ role: "system", content: system }, { role: "user", content: text }] }),
          signal: AbortSignal.timeout(90000),
        }).catch(() => null);
        if (r && r.ok) break;
        if (r && (r.status === 401 || r.status === 402 || r.status === 403 || r.status === 429)) coolOrKey(key, r.status);
        else break;
      }
      if (!r) throw new HttpError(502, "Could not reach OpenRouter from this server.");
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new HttpError(502, r.status === 401 ? "The OpenRouter key was rejected." : r.status === 429 ? "The models are busy. Try again in a minute." : (j.error?.message || "The model returned an error.").slice(0, 200));
      const raw = j.choices?.[0]?.message?.content || "";
      return JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    };
    let out;
    // Models sometimes answer in the wrong shape, so try twice.
    for (let i = 0; i < 2 && !out; i++) {
      try { out = await ask(); if (detect ? typeof out.score === "undefined" : typeof out.text !== "string") out = null; }
      catch (e) { if (e instanceof HttpError) throw e; out = null; }
    }
    if (!out) throw new HttpError(502, "The model's answer could not be read. Try again.");
    if (detect) out.score = Math.max(0, Math.min(100, Math.round(Number(out.score) || 0)));
    return send(res, 200, out);
  }

  if (route === "POST /api/settings") {
    if (!me.admin) throw new HttpError(403, "Only the admin can change this.");
    limit("settings:" + me.key, 10, 60000);
    const body = await readBody(req);
    const service = String(body.service || ""), value = String(body.key || "").trim();
    if (!has(SERVICE, service)) throw new HttpError(400, "Unknown service.");
    if (value) {
      if (!/^[A-Za-z0-9._-]{20,400}$/.test(value)) throw new HttpError(400, "That doesn't look like an API key.");
      // Try the key once, so a typo is caught now.
      if (service === "youtube") await youtube("videos", { part: "id", id: "dQw4w9WgXcQ" }, value);
      else await tmdb("configuration", {}, value);
    }
    db.settings = { ...db.settings, [service]: value };
    cache.clear();
    save();
    return send(res, 200, { youtube: !!keyFor("youtube"), tmdb: !!keyFor("tmdb") });
  }

  if (route === "GET /api/spotify/playlist") {
    const m = /(?:playlist[/:])([A-Za-z0-9]{22})/.exec(url.searchParams.get("url") || "");
    if (!m) throw new HttpError(400, "That doesn't look like a Spotify playlist link.");
    limit("spotify:" + me.key, 10, 60000);
    const data = await cached("sp:" + m[1], 600000, async () => {
      const r = await fetch("https://open.spotify.com/embed/playlist/" + m[1], { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0", "Accept-Language": "en" }, signal: AbortSignal.timeout(12000) }).catch(() => null);
      if (!r || !r.ok) throw new HttpError(502, r?.status === 404 ? "Spotify couldn't find that playlist. It must be public." : "Could not reach Spotify from this server.");
      const html = await r.text();
      const raw = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
      let json = null; try { json = JSON.parse(raw); } catch {}
      const walk = (n, key, out = []) => { if (Array.isArray(n)) n.forEach((x) => walk(x, key, out)); else if (n && typeof n === "object") for (const [k, v] of Object.entries(n)) k === key ? out.push(v) : walk(v, key, out); return out; };
      const list = walk(json, "trackList")[0] || [];
      const tracks = list.map((t) => ({ title: String(t.title || "").trim(), artist: String(t.subtitle || t.artist || "").replace(/\u00a0/g, " ").trim(), duration: Math.round((Number(t.duration) || 0) / 1000) })).filter((t) => t.title).slice(0, 200);
      if (!tracks.length) throw new HttpError(502, "Spotify didn't list any songs. The playlist must be public.");
      const ent = walk(json, "entity")[0]; const name = (typeof ent?.name === "string" && ent.name) || (typeof ent?.title === "string" && ent.title) || (/<title>([^<]*)<\/title>/.exec(html)?.[1] || "Spotify playlist").replace(/\s*\|\s*Spotify.*/, "");
      return { name: String(name).slice(0, 40), tracks };
    });
    return send(res, 200, data);
  }

  if (route === "GET /api/music/search") {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
    if (!q) return send(res, 200, { items: [] });
    const alt = url.searchParams.get("alt") === "1";
    const items = await cached((alt ? "ytv:" : "ytm:") + q.toLowerCase(), 3600000, async () => {
      limit("music:" + me.key, 60, 60000);
      let found = [];
      try { found = await searchSongs(q, alt ? VIDEOS : undefined); }
      catch (e) { console.warn("YouTube Music search failed:", e.message); }
      // An empty answer is treated as a failure, so it isn't remembered for an hour.
      if (!found.length) throw new HttpError(502, "YouTube Music didn't return any songs. Try again in a moment.");
      return found;
    });
    return send(res, 200, { items });
  }

  // A backup for when YouTube blocks playback: Audius has plain audio streams that need no sign in.
  if (route === "GET /api/music/backup") {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
    if (!q) return send(res, 200, { items: [] });
    const base = process.env.AUDIUS_URL || "https://api.audius.co";
    const items = await cached("bk:" + q.toLowerCase(), 1800000, async () => {
      limit("backup:" + me.key, 40, 60000);
      const r = await fetch(`${base}/v1/tracks/search?app_name=AstraOS&query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) }).catch(() => null);
      const j = r && r.ok ? await r.json().catch(() => null) : null;
      const full = (j?.data || []).filter((x) => x.is_streamable !== false && x.id).slice(0, 8).map((x) => ({
        id: "au" + x.id, title: String(x.title || "").slice(0, 120), artist: String(x.user?.name || "").slice(0, 80), duration: x.duration || 0,
        art: x.artwork?.["480x480"] || x.artwork?.["150x150"] || "", url: `${base}/v1/tracks/${encodeURIComponent(x.id)}/stream?app_name=AstraOS`,
      }));
      // Last resort: Apple's 30 second previews, which cover almost every mainstream song.
      const ib = process.env.ITUNES_URL || "https://itunes.apple.com/search";
      const ir = await fetch(`${ib}?media=music&entity=song&limit=6&term=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) }).catch(() => null);
      const ij = ir && ir.ok ? await ir.json().catch(() => null) : null;
      const previews = (ij?.results || []).filter((x) => x.previewUrl).map((x) => ({
        id: "it" + x.trackId, title: String(x.trackName || "").slice(0, 120), artist: String(x.artistName || "").slice(0, 80), duration: Math.round((x.trackTimeMillis || 0) / 1000),
        art: String(x.artworkUrl100 || "").replace("100x100", "400x400"), url: x.previewUrl, preview: true,
      }));
      return [...full, ...previews];
    });
    return send(res, 200, { items });
  }

  // Plays a YouTube song as plain audio, with no YouTube player (and no bot check) involved.
  // If YouTube refuses from this server, fall back immediately to Audius/iTunes using title/artist.
  if (route === "GET /api/music/stream") {
    const id = url.searchParams.get("id") || "";
    if (!/^[\w-]{11}$/.test(id)) throw new HttpError(400, "That isn't a YouTube video id.");
    limit("stream:" + me.key, 120, 60000);
    try { return await pipeAudio(req, res, id); }
    catch (e) {
      if (res.headersSent) return res.destroy();
      const q = `${url.searchParams.get("title") || ""} ${url.searchParams.get("artist") || ""}`.trim();
      if (q) {
        try {
          let backupUrl = "";
          const base = process.env.AUDIUS_URL || "https://api.audius.co";
          const ar = await fetch(`${base}/v1/tracks/search?app_name=AstraOS&query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(4500) }).catch(() => null);
          const aj = ar?.ok ? await ar.json().catch(() => null) : null;
          const auHit = (aj?.data || []).find((x) => x && x.id);
          if (auHit) backupUrl = `${base}/v1/tracks/${encodeURIComponent(auHit.id)}/stream?app_name=AstraOS`;
          if (!backupUrl) {
            const ib = process.env.ITUNES_URL || "https://itunes.apple.com/search";
            const ir = await fetch(`${ib}?media=music&entity=song&limit=5&term=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(4500) }).catch(() => null);
            const ij = ir?.ok ? await ir.json().catch(() => null) : null;
            const itHit = (ij?.results || []).find((x) => x && x.previewUrl);
            if (itHit) backupUrl = itHit.previewUrl;
          }
          if (backupUrl) {
            const hdrs = { "User-Agent": "AstraOS/4 (https://github.com/astraos)" };
            if (req.headers.range) hdrs.Range = String(req.headers.range);
            let curUrl = backupUrl;
            let up = null;
            for (let hop = 0; hop < 5; hop++) {
              const target = await assertSafeExternalHttps(curUrl);
              up = await fetch(target.href, { headers: hdrs, redirect: "manual", signal: AbortSignal.timeout(15000) }).catch(() => null);
              if (!up) break;
              if ([301, 302, 303, 307, 308].includes(up.status) && up.headers.get("location")) {
                curUrl = new URL(up.headers.get("location"), target.href).href;
                try { await up.body?.cancel(); } catch {}
                up = null;
                continue;
              }
              break;
            }
            if (up && (up.ok || up.status === 206)) {
              const outHdrs = { "Cache-Control": "private, max-age=300", "Accept-Ranges": up.headers.get("accept-ranges") || "bytes", "X-Content-Type-Options": "nosniff" };
              for (const k of ["content-type", "content-length", "content-range"]) {
                const v = up.headers.get(k);
                if (v) outHdrs[k] = v;
              }
              res.writeHead(up.status, outHdrs);
              if (!up.body) return res.end();
              const { Readable } = await import("node:stream");
              const ns = Readable.fromWeb(up.body);
              req.on("close", () => { try { ns.destroy(); } catch {} });
              ns.on("error", () => { try { res.destroy(); } catch {} });
              return ns.pipe(res);
            }
          }
        } catch {}
      }
      console.warn("Music stream failed for " + id + ":", e.message);
      throw new HttpError(502, "Couldn't get the audio for that song.");
    }
  }

  // Proxy external audio streams (Audius, iTunes previews, Archive) same-origin so school filters don't block them.
  if (route === "GET /api/music/proxy") {
    limit("mproxy:" + me.key, 120, 60000);
    const hdrs = { "User-Agent": "AstraOS/4 (https://github.com/astraos)" };
    if (req.headers.range) hdrs.Range = String(req.headers.range);
    let curUrl = url.searchParams.get("url") || "";
    let up = null;
    for (let hop = 0; hop < 5; hop++) {
      const target = await assertSafeExternalHttps(curUrl);
      up = await fetch(target.href, { headers: hdrs, redirect: "manual", signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (!up) break;
      if ([301, 302, 303, 307, 308].includes(up.status) && up.headers.get("location")) {
        curUrl = new URL(up.headers.get("location"), target.href).href;
        try { await up.body?.cancel(); } catch {}
        up = null;
        continue;
      }
      break;
    }
    if (!up || (!up.ok && up.status !== 206)) throw new HttpError(502, "Couldn't reach audio stream.");
    const outHdrs = { "Cache-Control": "private, max-age=300", "Accept-Ranges": up.headers.get("accept-ranges") || "bytes", "X-Content-Type-Options": "nosniff" };
    for (const k of ["content-type", "content-length", "content-range"]) {
      const v = up.headers.get(k);
      if (v) outHdrs[k] = v;
    }
    res.writeHead(up.status, outHdrs);
    if (!up.body) return res.end();
    const { Readable } = await import("node:stream");
    const nodeStream = Readable.fromWeb(up.body);
    req.on("close", () => { try { nodeStream.destroy(); } catch {} });
    nodeStream.on("error", () => { try { res.destroy(); } catch {} });
    return nodeStream.pipe(res);
  }

  // Open /api/music/diag in the browser to see which ways of reaching YouTube work from this computer.
  if (route === "GET /api/music/diag") {
    limit("diag:" + me.key, 6, 60000);
    return send(res, 200, { results: await diagnose(/^[\w-]{11}$/.test(url.searchParams.get("id") || "") ? url.searchParams.get("id") : "dQw4w9WgXcQ") });
  }

  if (route === "GET /api/yt/search") {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
    if (!keyFor("youtube")) throw new HttpError(404, "YouTube search isn't set up.");
    if (!q) return send(res, 200, { items: [] });
    // Searches are cached, because a free key allows only a limited number a day.
    const items = await cached("yt:" + q.toLowerCase(), 3600000, async () => {
      limit("ytsearch:" + me.key, 10, 60000);
      const d = await youtube("search", { part: "snippet", type: "video", videoEmbeddable: "true", videoCategoryId: "10", maxResults: "25", q });
      const plain = (t) => String(t).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
      const found = (d.items || []).map((x) => ({ id: x.id.videoId, title: plain(x.snippet.title), author: plain(x.snippet.channelTitle), duration: 0 }));
      const more = found.length && await youtube("videos", { part: "contentDetails", id: found.map((x) => x.id).join(",") }).catch(() => null);
      for (const v of more?.items || []) {
        const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(v.contentDetails.duration) || [];
        const hit = found.find((x) => x.id === v.id);
        if (hit) hit.duration = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
      }
      return found;
    });
    return send(res, 200, { items });
  }

  // Movie lists through TMDB, so the API key stays on the server.
  if (route === "GET /api/tmdb") {
    if (!keyFor("tmdb")) throw new HttpError(404, "TMDB isn't set up.");
    limit("tmdb:" + me.key, 90, 60000);
    const q = (url.searchParams.get("q") || "").slice(0, 100);
    const id = url.searchParams.get("id") || "", genre = url.searchParams.get("genre") || "", list = url.searchParams.get("list") || "";
    const lists = { trending: "trending/movie/week", popular: "movie/popular", top: "movie/top_rated", now: "movie/now_playing", soon: "movie/upcoming" };
    let where = lists.trending, params = {};
    if (/^\d+$/.test(id)) { where = `movie/${id}`; params = { append_to_response: "videos,recommendations,credits" }; }
    else if (q) { where = "search/movie"; params = { query: q }; }
    else if (/^\d+$/.test(genre)) { where = "discover/movie"; params = { with_genres: genre, sort_by: "popularity.desc" }; }
    else if (has(lists, list)) where = lists[list];
    return send(res, 200, await cached("tmdb:" + where + JSON.stringify(params), 600000, () => tmdb(where, params)));
  }

  throw new HttpError(404, "Not found.");
}

/* ---------- proxy engines (optional until `npm install`) ---------- */
const sharedLookup = cachedLookup(filteringLookup());
const embedSeen = new Map();
const games = gameDb({ root: ROOT, dataDir: DATA_DIR, get: (u, n) => fetchForProxy.get(u, n) });
// Games are checked in the background a minute after start, and again when the last check is three days old.
setTimeout(() => { if (games.count() && Date.now() - (games.health().checkedAt || 0) > 3 * 86400000) games.check().catch(() => {}); }, 60000).unref();
const fetchForProxy = makeFetcher(process.env.AD_BLOCK === "0" ? cachedLookup(async (host) => (await dns.promises.lookup(host)).address) : sharedLookup);
const proxy = { ready: false, wisp: null, mounts: [], note: "The proxy engines aren't installed. Run npm install, then restart the server." };
// Railway's Acceptable Use Policy bans running proxies, so it stays off there.
const onRailway = !!process.env.RAILWAY_PROJECT_ID;
if (onRailway || process.env.DISABLE_PROXY === "1") {
  proxy.note = onRailway ? "The web proxy is turned off on this host, whose rules don't allow proxies." : "The web proxy is turned off.";
} else try {
  const [{ scramjetPath }, { libcurlPath }, { baremuxPath }, { uvPath }, { server: wisp, logging }] = await Promise.all([
    import("@mercuryworkshop/scramjet/path"),
    import("@mercuryworkshop/libcurl-transport"),
    import("@mercuryworkshop/bare-mux/node"),
    import("@titaniumnetwork-dev/ultraviolet"),
    import("@mercuryworkshop/wisp-js/server"),
  ]);
  logging.set_level(logging.NONE);
  // Never let the proxy reach this machine or the network it sits on.
  Object.assign(wisp.options, { allow_udp_streams: false, allow_private_ips: false, allow_loopback_ips: false });
  // Ad blocking for proxied pages. Set AD_BLOCK=0 to turn it off.
  if (process.env.AD_BLOCK !== "0") Object.assign(wisp.options, { hostname_blacklist: blockedHosts, dns_method: sharedLookup });
  proxy.wisp = wisp;
  // Scramjet 2 is made of a few packages; their browser files are served from where npm put them.
  const nm = (...p) => path.join(ROOT, "node_modules", ...p);
  const controllerPath = nm("@mercuryworkshop", "scramjet-controller", "dist"), libcurl2Path = nm("libcurl-transport-v2", "dist");
  for (const need of [controllerPath, libcurl2Path]) if (!fs.existsSync(need)) throw new Error("Missing " + need + ". Run npm install again.");
  proxy.mounts = [["/scram/", scramjetPath], ["/controller/", controllerPath], ["/libcurl2/", libcurl2Path], ["/libcurl/", libcurlPath], ["/baremux/", baremuxPath], ["/uv/", uvPath]];
  proxy.ready = true;
} catch (e) {
  console.warn("Web proxy is off (run `npm install` to enable it):", e.code || "", e.message);
}

/* ---------- static files ---------- */
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".wasm": "application/wasm",
  ".mp4": "video/mp4", ".woff": "font/woff", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};
// Text files are compressed once and kept in memory, so slow computers don't wait on big downloads.
const SQUEEZE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg"]);
const squeezed = new Map();
function squeeze(file, st, how) {
  const key = how + file;
  const hit = squeezed.get(key);
  if (hit && hit.m === st.mtimeMs) return hit.p;
  const raw = fs.readFileSync(file);
  const p = new Promise((ok, no) => (how === "br"
    ? zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }, (e, b) => (e ? no(e) : ok(b)))
    : zlib.gzip(raw, { level: 6 }, (e, b) => (e ? no(e) : ok(b)))));
  squeezed.set(key, { m: st.mtimeMs, p });
  return p;
}
function serveFile(req, res, root, rel) {
  const file = path.resolve(root, "." + path.posix.normalize("/" + rel));
  if (!file.startsWith(path.resolve(root) + path.sep)) return send(res, 404, { error: "Not found." });
  fs.stat(file, async (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: "Not found." });
    const ext = path.extname(file);
    const etag = `W/"${st.size}-${Math.round(st.mtimeMs)}"`;
    const headers = {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      // Code is checked on every load (a 304 costs almost nothing); pictures and video can wait a day.
      "Cache-Control": ext === ".mp4" || ext === ".jpg" || ext === ".png" || ext === ".woff" || ext === ".woff2" ? "public, max-age=86400" : "no-cache",
      "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", "Last-Modified": st.mtime.toUTCString(), ETag: etag, Vary: "Accept-Encoding",
    };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
    const accepts = String(req.headers["accept-encoding"] || "");
    const how = SQUEEZE.has(ext) && !req.headers.range && st.size > 1024 ? (/\bbr\b/.test(accepts) ? "br" : /\bgzip\b/.test(accepts) ? "gzip" : null) : null;
    if (how) {
      try {
        const body = await squeeze(file, st, how);
        headers["Content-Encoding"] = how;
        headers["Content-Length"] = body.length;
        res.writeHead(200, headers);
        return res.end(req.method === "HEAD" ? undefined : body);
      } catch { delete headers["Content-Encoding"]; }
    }
    let start = 0, end = st.size - 1, code = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ""); // Safari needs this for video
    if (range && (range[1] || range[2])) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
      else start = Math.max(0, st.size - Number(range[2]));
      if (start > end || start >= st.size) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); return res.end(); }
      code = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${st.size}`;
    }
    headers["Content-Length"] = Math.max(0, end - start + 1);
    res.writeHead(code, headers);
    if (req.method === "HEAD" || st.size === 0) return res.end();
    fs.createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
  });
}

const server = http.createServer({ maxHeaderSize: 65536, keepAliveTimeout: 30000 }, async (req, res) => {
  // Partner sites are allowed to read this server's answers from their own pages.
  const partner = partnerOrigin(req);
  if (partner) {
    res.setHeader("Access-Control-Allow-Origin", partner);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Expose-Headers", "x-astra");
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "x-astra-url, x-astra-method, x-astra-headers, x-astra-token, content-type", "Access-Control-Max-Age": "86400" });
      return res.end();
    }
  }
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "Method not allowed." });
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: "Bad path." }); }
    if (p.includes("\0")) return send(res, 400, { error: "Bad path." });
    // The click-away cover. Same template as the front door, with the entry
    // challenge and cache-clearing left out so it can sit inside the app.
    if (p === "/__linewize") {
      if (!blockedPage) return send(res, 404, { error: "Not found." });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
      });
      return res.end(blockedPage.page({ host: blockedPage.requestHost(req), ip: blockedPage.clientIp(req), path: "", shield: true }));
    }
    // Its artwork lives with the front door. Served here too, so the cover
    // still draws when AstraOS runs on its own port.
    if (p.startsWith("/static/media/") || p.startsWith("/static/fonts/"))
      return serveFile(req, res, FRONT_STATIC, p.slice("/static/".length));
    if (p === "/favicon.svg") return serveFile(req, res, path.join(ROOT, "..", "front"), "favicon.svg");
    if (p === "/uv/uv.config.js") return serveFile(req, res, PUBLIC, "uv.config.js");
    if (p === "/vendor/pptxgen/pptxgen.bundle.js") {
      const pf = path.join(ROOT, "..", "v2", "node_modules", "pptxgenjs", "dist", "pptxgen.bundle.js");
      if (fs.existsSync(pf)) {
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
        return fs.createReadStream(pf).pipe(res);
      }
    }
    for (const [prefix, dir] of proxy.mounts)
      if (p.startsWith(prefix)) return serveFile(req, res, dir, p.slice(prefix.length));
    return serveFile(req, res, PUBLIC, p === "/" ? "index.html" : p.slice(1));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (!res.headersSent) send(res, e instanceof HttpError ? e.code : 500, { error: e instanceof HttpError ? e.message : "Something broke on the server." });
    else res.end();
  }
});

// The proxy tunnel is only open to signed-in users on this site.
server.on("upgrade", (req, socket, head) => {
  let path = "", token = "";
  try { const u = new URL(req.url, "http://x"); path = u.pathname; token = u.searchParams.get("token") || ""; } catch {}
  // Signed-in users of this site, or a partner site that has the shared token.
  if (proxy.ready && path === "/wisp/" && ((sameOrigin(req) && auth(req)) || partnerOk(req, token))) { req.url = "/wisp/"; socket.setNoDelay(true); proxy.wisp.routeRequest(req, socket, head); }
  else socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
});

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { if (saveTimer) flush(); process.exit(0); });
let osListenRetries = 0;
server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE" && osListenRetries < 6) {
    osListenRetries++;
    setTimeout(() => { try { server.close(); } catch {} server.listen(PORT, HOST); }, 500);
    return;
  }
  console.error("[os] server error:", err);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`AstraOS is running at http://localhost:${PORT}  (proxy ${proxy.ready ? "on" : "off"})`));
