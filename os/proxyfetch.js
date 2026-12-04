// Fast mode for the web proxy. The browser's own proxy transport (libcurl) does the secure connection to each website
// inside the page, which is slow and heavy on weak computers. Here the server makes the request instead, with a normal
// connection that is reused between requests, and streams the answer back. WebSockets still use the normal tunnel.
// It keeps the same rules as the tunnel: no private addresses, and the same ad filter.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import dns from "node:dns";
import { blockedHosts } from "./adblock.js";

const priv = new net.BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]]) priv.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) priv.addSubnet(a, n, "ipv6");
const ALLOW_PRIVATE = () => process.env.FETCH_ALLOW_PRIVATE === "1";
const isPrivate = (ip) => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]; const a = v4 || ip; return priv.check(a, net.isIPv6(a) ? "ipv6" : "ipv4"); };

// Looked-up names are remembered for five minutes, so a page with many images doesn't ask DNS for each one.
export function cachedLookup(find) {
  const seen = new Map();
  return async (host) => {
    const hit = seen.get(host);
    if (hit && hit.t > Date.now()) return hit.p;
    const p = Promise.resolve(find(host));
    seen.set(host, { t: Date.now() + 300000, p });
    p.catch(() => seen.delete(host));
    if (seen.size > 2000) seen.delete(seen.keys().next().value);
    return p;
  };
}

export function makeFetcher(resolveHost) {
  const lookup = (hostname, opts, cb) => {
    resolveHost(hostname).then((address) => {
      if (!ALLOW_PRIVATE() && isPrivate(address)) return cb(new Error("That address is private."));
      opts?.all ? cb(null, [{ address, family: net.isIPv6(address) ? 6 : 4 }]) : cb(null, address, net.isIPv6(address) ? 6 : 4);
    }, (e) => cb(e));
  };
  const agents = { "https:": new https.Agent({ keepAlive: true, maxSockets: 16, maxFreeSockets: 16, lookup }), "http:": new http.Agent({ keepAlive: true, maxSockets: 16, maxFreeSockets: 16, lookup }) };
  const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "content-length", "host", "expect"]);

  // Asks a site for its headers only, to learn whether it can be shown inside a frame here.
  async function probe(target) {
    const u = new URL(target);
    if (!/^https?:$/.test(u.protocol)) return { ok: false };
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (process.env.AD_BLOCK !== "0" && blockedHosts.some((rx) => rx.test(host))) return { ok: false, framable: false };
    if (net.isIP(host) && !ALLOW_PRIVATE() && isPrivate(host)) return { ok: false };
    return new Promise((done) => {
      const lib = u.protocol === "https:" ? https : http;
      const r = lib.request({ protocol: u.protocol, hostname: host, port: u.port || undefined, path: u.pathname + u.search, method: "GET", agent: agents[u.protocol], timeout: 6000,
        headers: { host: u.host, range: "bytes=0-0", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", accept: "text/html,*/*" } }, (resp) => {
        const xfo = String(resp.headers["x-frame-options"] || "").toLowerCase();
        const fa = /frame-ancestors\s+([^;]*)/i.exec(String(resp.headers["content-security-policy"] || ""))?.[1]?.trim() || "";
        const blocked = /deny|sameorigin/.test(xfo) || (fa && !/(^|\s)\*(\s|$)/.test(fa));
        resp.destroy();
        done({ ok: resp.statusCode < 400, status: resp.statusCode, framable: !blocked });
      });
      r.on("timeout", () => { r.destroy(); done({ ok: false }); });
      r.on("error", () => done({ ok: false }));
      r.end();
    });
  }

  // Downloads a real test file and times it, to measure how fast this server's own connection to the internet is.
  function bench(target, maxBytes = 25000000) {
    const u = new URL(target), t0 = Date.now();
    return new Promise((done) => {
      const r = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: "GET", agent: agents["https:"], timeout: 20000, headers: { host: u.host, "accept-encoding": "identity" } }, (resp) => {
        const first = Date.now(); let n = 0;
        resp.on("data", (c) => { n += c.length; if (n >= maxBytes) resp.destroy(); });
        const end = () => { const ms = Math.max(1, Date.now() - first); done({ ok: n > 0, bytes: n, ttfbMs: first - t0, mbps: +((n * 8) / ms / 1000).toFixed(1) }); };
        resp.on("end", end); resp.on("close", end); resp.on("error", end);
      });
      r.on("timeout", () => { r.destroy(); done({ ok: false }); });
      r.on("error", () => done({ ok: false }));
      r.end();
    });
  }

  // A plain download of one address, up to a size limit, following a few redirects. Used for game icons and the game check.
  async function get(target, maxBytes = 200000, hops = 3) {
    const u = new URL(target);
    if (!/^https?:$/.test(u.protocol)) throw new Error("Only web addresses work.");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && !ALLOW_PRIVATE() && isPrivate(host)) throw new Error("That address is private.");
    return new Promise((done, fail) => {
      const lib = u.protocol === "https:" ? https : http;
      const r = lib.request({ protocol: u.protocol, hostname: host, port: u.port || undefined, path: u.pathname + u.search, method: "GET", agent: agents[u.protocol], timeout: 12000,
        headers: { host: u.host, "accept-encoding": "gzip, deflate, br", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", accept: "*/*" } }, (resp) => {
        if ([301, 302, 303, 307, 308].includes(resp.statusCode) && resp.headers.location && hops > 0) {
          resp.resume();
          return get(new URL(resp.headers.location, u).href, maxBytes, hops - 1).then(done, fail);
        }
        const enc = String(resp.headers["content-encoding"] || "").toLowerCase();
        const dec = enc === "gzip" ? zlib.createGunzip() : enc === "deflate" ? zlib.createInflate() : enc === "br" ? zlib.createBrotliDecompress() : null;
        const src = dec ? resp.pipe(dec) : resp;
        const chunks = []; let n = 0, over = false;
        const finish = () => done({ status: resp.statusCode, type: String(resp.headers["content-type"] || "").toLowerCase(), buf: Buffer.concat(chunks), truncated: over, finalUrl: u.href });
        src.on("data", (c) => { n += c.length; chunks.push(c); if (n >= maxBytes) { over = true; resp.destroy(); src.destroy?.(); finish(); } });
        src.on("end", finish); src.on("error", finish); resp.on("error", finish);
      });
      r.on("timeout", () => r.destroy(new Error("The site took too long to answer.")));
      r.on("error", (e) => fail(e));
      r.end();
    });
  }

  const proxyFetch = async function (req, res) {
    const fail = (code, error) => { if (code >= 500 || code === 403) console.warn("[fast fetch]", code, String(req.headers["x-astra-url"] || "").slice(0, 120), error); if (!res.headersSent) { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify({ error })); } else res.destroy(); };
    let target, headers, method;
    try {
      target = new URL(decodeURIComponent(req.headers["x-astra-url"] || ""));
      headers = JSON.parse(decodeURIComponent(req.headers["x-astra-headers"] || "{}"));
      method = String(req.headers["x-astra-method"] || "GET").toUpperCase();
    } catch { return fail(400, "Bad request."); }
    if (!/^https?:$/.test(target.protocol)) return fail(400, "Only web addresses work.");
    if (!/^[A-Z]{3,10}$/.test(method)) return fail(400, "Bad method.");
    const host = target.hostname.replace(/^\[|\]$/g, "");
    if (process.env.AD_BLOCK !== "0" && blockedHosts.some((rx) => rx.test(host))) return fail(403, "Blocked by the ad filter: " + host);
    if (net.isIP(host) && !ALLOW_PRIVATE() && isPrivate(host)) return fail(403, "That address is private.");

    const out = {};
    for (const [k, v] of Object.entries(headers || {})) { const key = k.toLowerCase(); if (!HOP.has(key) && /^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(key)) out[key] = v; }
    out.host = target.host;
    out["accept-encoding"] = "gzip, deflate, br";

    const ac = new AbortController();
    res.on("close", () => ac.abort());
    const lib = target.protocol === "https:" ? https : http;
    const up = lib.request({ protocol: target.protocol, hostname: host, port: target.port || undefined, path: target.pathname + target.search, method, headers: out, agent: agents[target.protocol], signal: ac.signal, timeout: 30000 }, (r) => {
      const enc = String(r.headers["content-encoding"] || "").toLowerCase();
      const dec = enc === "gzip" || enc === "x-gzip" ? zlib.createGunzip() : enc === "deflate" ? zlib.createInflate() : enc === "br" ? zlib.createBrotliDecompress() : null;
      const resp = {};
      for (const [k, v] of Object.entries(r.headersDistinct)) { if (HOP.has(k) || (dec && k === "content-encoding")) continue; resp[k] = v; }
      // The answer starts with its status and headers (4 byte length, then JSON), and the page's own bytes follow.
      const head = Buffer.from(JSON.stringify({ status: r.statusCode, statusText: r.statusMessage || "", headers: resp }));
      const len = Buffer.alloc(4); len.writeUInt32BE(head.length);
      if (r.statusCode >= 400) console.warn("[fast fetch]", r.statusCode, target.href.slice(0, 120));
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store", "X-Astra": "1", "X-Accel-Buffering": "no" });
      res.write(Buffer.concat([len, head]));
      const body = dec ? r.pipe(dec) : r;
      body.on("error", () => res.destroy());
      body.pipe(res);
    });
    up.on("timeout", () => up.destroy(new Error("The site took too long to answer.")));
    up.on("error", (e) => fail(502, e.code === "ENOTFOUND" ? "Couldn't find " + host : (e.message || "Couldn't reach the site.").slice(0, 160)));
    if (method === "GET" || method === "HEAD") { req.resume(); up.end(); } else req.pipe(up);
  };
  proxyFetch.probe = probe;
  proxyFetch.bench = bench;
  proxyFetch.get = get;
  return proxyFetch;
}
