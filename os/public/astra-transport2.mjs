// The connection Scramjet 2 uses to reach websites. It runs in the page, not in a worker.
//   "server": the server fetches pages (fast). WebSockets and anything the server can't fetch use the libcurl tunnel.
//   "libcurl": the browser does everything itself.
// Scramjet 2 passes headers as a list of [name, value] pairs. The server speaks plain objects, so they are converted both ways.
// Options: base (the address of the AstraOS server, when this runs on a partner site; empty on AstraOS itself) and token (the shared secret).

const toObject = (pairs) => {
  const o = {};
  for (const [k, v] of pairs || []) { const key = String(k).toLowerCase(); o[key] = key in o ? o[key] + (key === "cookie" ? "; " : ", ") + v : String(v); }
  return o;
};
const toPairs = (obj) => {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) for (const one of Array.isArray(v) ? v : [v]) out.push([k, String(one)]);
  return out;
};

// Some sites (TikTok, for one) refuse requests that come from a server but accept the browser's own tunnel. Once a site
// refuses with 403, its later requests skip the server and go straight to the tunnel.
const slow = new Set();
const siteOf = (h) => h.split(".").slice(-2).join(".");

export default class AstraTransport2 {
  ready = false;
  constructor(opts = {}) {
    this.opts = opts;
    this.mode = opts.mode === "server" ? "server" : "libcurl";
    this.ua = typeof opts.ua === "string" ? opts.ua.trim() : "";
    this.tp = null;
  }
  async init() {
    if (this.mode === "libcurl") await this.tunnel();
    this.ready = true;
  }
  // Started only when something needs it, so fast mode doesn't pay for the large download.
  tunnel() {
    this.tp ||= (async () => {
      const { LibcurlClient } = await import((this.opts.base || "") + "/libcurl2/index.mjs");
      const curl = new LibcurlClient({ wisp: this.opts.websocket, websocket: this.opts.websocket });
      // The engine loads in the background and refuses to start until it is done, so starting is retried for up to ten seconds.
      for (let i = 0; i < 100; i++) {
        try { await curl.init(); return curl; }
        catch (e) { if (!/wasm not loaded/i.test(String(e?.message))) throw e; await new Promise((ok) => setTimeout(ok, 100)); }
      }
      throw new Error("The connection engine didn't start.");
    })().catch((e) => { this.tp = null; throw e; });
    return this.tp;
  }
  withAgent(pairs) {
    if (!this.ua) return pairs;
    return [...pairs.filter(([k]) => String(k).toLowerCase() !== "user-agent"), ["user-agent", this.ua]];
  }
  // Timing of each request, kept in memory so the test page (sjtest.html) can show where the time goes.
  async request(remote, method, body, headers, signal) {
    const t0 = performance.now(), row = { url: remote.href.slice(0, 90), method, via: this.mode };
    (globalThis.__net ||= []).push(row); if (globalThis.__net.length > 300) globalThis.__net.shift();
    try {
      const r = await this.fetchOne(remote, method, body, headers, signal, row);
      row.status = r.status; row.firstMs = Math.round(performance.now() - t0);
      return r;
    } catch (e) { row.error = String(e?.message || e).slice(0, 80); row.firstMs = Math.round(performance.now() - t0); throw e; }
  }
  // Every request tries two ways to reach the site, the server and the browser's own tunnel, and uses whichever works.
  // Fast mode tries the server first; Direct mode tries the tunnel first. A thrown error from one way moves on to the other.
  async fetchOne(remote, method, body, headers, signal, row) {
    headers = this.withAgent(headers);
    const site = siteOf(remote.hostname);
    const payload = body && method !== "GET" && method !== "HEAD" ? await new Response(body).arrayBuffer() : null;
    const tunnel = async (via) => { const r = await (await this.tunnel()).request(remote, method, payload, headers, signal); row.via = via; return r; };
    const order = this.mode === "server" && !slow.has(site) ? ["server", "tunnel"] : ["tunnel", "server"];
    let first = null;
    for (const way of order) {
      if (signal?.aborted) break;
      try {
        if (way === "tunnel") return await tunnel(first ? "tunnel(after server failed)" : slow.has(site) ? "tunnel(site)" : "tunnel");
        const r = await this.viaServer(remote, method, payload, headers, signal, row, site);
        if (r) { if (first) row.via = "server(after tunnel failed)"; return r; }
        first ||= new Error("The server couldn't be used.");
      } catch (e) {
        if (signal?.aborted) throw e;
        first ||= e; row.tunnelError = String(e?.message || e).slice(0, 80);
      }
    }
    throw first || new Error("The proxy couldn't reach that site.");
  }
  // The server's way. Gives back nothing when the server can't be used (older version, or limits hit), so the tunnel is tried.
  async viaServer(remote, method, payload, headers, signal, row, site) {
    const base = this.opts.base || "";
    const r = await fetch(base + "/api/proxy/fetch", {
      method: "POST", signal, body: payload ?? undefined, credentials: base ? "omit" : "same-origin",
      headers: { ...(this.opts.token ? { "x-astra-token": this.opts.token } : {}), "x-astra-url": encodeURIComponent(remote.href), "x-astra-method": method, "x-astra-headers": encodeURIComponent(JSON.stringify(toObject(headers))) },
    });
    if (!r.headers.has("x-astra")) {
      const j = await r.json().catch(() => ({}));
      if ([404, 429, 503].includes(r.status)) return null;
      throw new Error(j.error || "The proxy couldn't fetch that (" + r.status + ").");
    }
    // The first bytes hold the status and headers: 4 bytes of length, then JSON. The rest is the page.
    const reader = r.body.getReader();
    let buf = new Uint8Array(0);
    const more = async () => { const { done, value } = await reader.read(); if (done) throw new Error("The connection closed early."); const n = new Uint8Array(buf.length + value.length); n.set(buf); n.set(value, buf.length); buf = n; };
    while (buf.length < 4) await more();
    const len = new DataView(buf.buffer, buf.byteOffset, 4).getUint32(0);
    while (buf.length < 4 + len) await more();
    const head = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + len)));
    // Some sites (TikTok) refuse the server but accept the tunnel. If the tunnel can't reach it either, the server's answer is used.
    if (head.status === 403 && (method === "GET" || method === "HEAD")) {
      try {
        const t = await (await this.tunnel()).request(remote, method, null, headers, signal);
        reader.cancel().catch(() => {}); slow.add(site); row.via = "tunnel(403)"; return t;
      } catch { row.via = "server(403, tunnel failed)"; }
    }
    const rest = buf.subarray(4 + len);
    const nobody = [101, 204, 205, 304].includes(head.status) || method === "HEAD";
    const stream = nobody ? (reader.cancel().catch(() => {}), null) : new ReadableStream({
      start(c) { if (rest.length) c.enqueue(rest); },
      async pull(c) { const { done, value } = await reader.read(); if (done) c.close(); else c.enqueue(value); },
      cancel() { return reader.cancel(); },
    });
    return { body: stream, headers: toPairs(head.headers), status: head.status, statusText: head.statusText };
  }
  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    requestHeaders = this.withAgent(requestHeaders);
    let real = null, closed = null; const queue = [];
    this.tunnel().then((c) => {
      if (closed) return onclose(closed[0], closed[1]);
      real = c.connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror);
      for (const d of queue) real[0](d);
    }, () => onerror("The tunnel couldn't start."));
    return [(d) => (real ? real[0](d) : queue.push(d)), (code, reason) => (real ? real[1](code, reason) : (closed = [code ?? 1000, reason ?? ""]))];
  }
}
