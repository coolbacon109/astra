import { h, store, api } from "./util.js";

// Embedded players are sandboxed without popups or top navigation,
// so nothing inside them can send you to another website.
// If a site refuses to be shown in a frame, or can't be reached, the player is swapped for the same address opened
// through the web proxy. The check is made by the server, so it costs the page almost nothing.
const tried = new Set();
export function embed(src, title, cls = "player") {
  const frame = h("iframe", {
    class: cls, title, sandbox: "allow-scripts allow-same-origin allow-presentation",
    allow: "autoplay; encrypted-media; fullscreen", allowfullscreen: "", referrerpolicy: "strict-origin-when-cross-origin",
  });
  const load = () => { frame.src = src; };
  if (!/^https?:/i.test(src) || store.get("autoproxy", "on") !== "on") { load(); return frame; }
  api("embedcheck?url=" + encodeURIComponent(src), undefined, "GET").catch(() => ({ ok: true, framable: true })).then(async (r) => {
    if (r.ok !== false && r.framable !== false) return load();
    const { session } = await import("./apps.js");
    if (!session.config.proxy) return load();
    const open = async () => (await import("./wm.js")).openApp("web", src);
    const note = h("div", { class: cls + " embed-blocked" }, h("p", {}, "This player can't be shown here, so it opens through the proxy."),
      h("button", { type: "button", class: "opt", onclick: open }, "Open through the proxy"));
    const swap = () => { frame.isConnected ? frame.replaceWith(note) : setTimeout(swap, 50); };
    swap();
    if (!tried.has(src)) { tried.add(src); open(); }
  });
  return frame;
}

export function youtubeId(text) {
  let u;
  try { u = new URL(/^https?:/i.test(text.trim()) ? text.trim() : "https://" + text.trim()); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  let id = null;
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com")
    id = u.searchParams.get("v") || /^\/(?:embed|shorts|live)\/([^/]+)/.exec(u.pathname)?.[1];
  return /^[\w-]{11}$/.test(id || "") ? id : null;
}
