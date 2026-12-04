// The proxy's connection to websites, loaded by the bare-mux worker. Two modes:
//   "server": the server fetches pages (fast, light on the browser). WebSockets still use the libcurl tunnel.
//   "libcurl": the browser does everything itself, as before.
// It also swaps in the chosen user agent on every request.
import Libcurl from "/libcurl/index.mjs";

// Sites that refuse the server with 403 are sent through the browser's own tunnel from then on.
const slow = new Set();
const siteOf = (h) => h.split(".").slice(-2).join(".");

export default class AstraTransport {
  ready = false;
  constructor(opts = {}) {
    this.opts = opts;
    this.mode = opts.mode === "server" ? "server" : "libcurl";
    this.ua = typeof opts.ua === "string" ? opts.ua.trim() : "";
    this.curl = null;
    this.tp = null;
  }
  async init() {
    if (this.mode === "libcurl") await this.tunnel();
    this.ready = true;
  }
  async meta() {}
  // The libcurl part is only started when something needs it, so fast mode doesn't pay for its large download.
  tunnel() {
    // libcurl loads its engine in the background and refuses to start until that is done, so starting is retried for up to ten seconds.
    this.tp ||= (async () => {
      const curl = new Libcurl({ websocket: this.opts.websocket });
      for (let i = 0; i < 100; i++) {
        try { await curl.init(); this.curl = curl; return curl; }
        catch (e) { if (!/wasm not loaded/i.test(String(e?.message))) throw e; await new Promise((ok) => setTimeout(ok, 100)); }
      }
      throw new Error("The connection engine didn't start.");
    })().catch((e) => { this.tp = null; throw e; });
    return this.tp;
  }
  withAgent(headers) {
    const h = { ...headers };
    if (this.ua) { for (const k of Object.keys(h)) if (k.toLowerCase() === "user-agent") delete h[k]; h["user-agent"] = this.ua; }
    return h;
  }
  // Every request tries two ways to reach the site, the server and the browser's own tunnel, and uses whichever works.
  // Fast mode tries the server first; Direct mode tries the tunnel first. A thrown error from one way moves on to the other.
  async request(remote, method, body, headers, signal) {
    headers = this.withAgent(headers);
    const site = siteOf(remote.hostname);
    const payload = body && method !== "GET" && method !== "HEAD" ? await new Response(body).arrayBuffer() : undefined;
    const order = this.mode === "server" && !slow.has(site) ? ["server", "tunnel"] : ["tunnel", "server"];
    let first = null;
    for (const way of order) {
      if (signal?.aborted) break;
      try {
        if (way === "tunnel") return await (await this.tunnel()).request(remote, method, payload ?? body, headers, signal);
        const r = await this.viaServer(remote, method, payload, headers, signal, site);
        if (r) return r;
        first ||= new Error("The server couldn't be used.");
      } catch (e) { if (signal?.aborted) throw e; first ||= e; }
    }
    throw first || new Error("The proxy couldn't reach that site.");
  }
  // The server's way. Gives back nothing when the server can't be used (older version, or limits hit), so the tunnel is tried.
  async viaServer(remote, method, payload, headers, signal, site) {
    const r = await fetch("/api/proxy/fetch", {
      method: "POST", signal, body: payload, credentials: "same-origin",
      headers: { "x-astra-url": encodeURIComponent(remote.href), "x-astra-method": method, "x-astra-headers": encodeURIComponent(JSON.stringify(headers)) },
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
    // Some sites refuse the server but accept the tunnel. If the tunnel can't reach it either, the server's answer is used.
    if (head.status === 403 && (method === "GET" || method === "HEAD")) {
      try {
        const t = await (await this.tunnel()).request(remote, method, null, headers, signal);
        reader.cancel().catch(() => {}); slow.add(site); return t;
      } catch {}
    }
    const rest = buf.subarray(4 + len);
    const nobody = [101, 204, 205, 304].includes(head.status) || method === "HEAD";
    const stream = nobody ? (reader.cancel().catch(() => {}), null) : new ReadableStream({
      start(c) { if (rest.length) c.enqueue(rest); },
      async pull(c) { const { done, value } = await reader.read(); if (done) c.close(); else c.enqueue(value); },
      cancel() { return reader.cancel(); },
    });
    return { body: stream, headers: head.headers, status: head.status, statusText: head.statusText };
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
