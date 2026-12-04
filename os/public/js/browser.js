import { h, icon, store } from "./util.js";
import { burst } from "./ui.js";
import { sky } from "./space.js";
import { guard } from "./adblock.js";
import { watch } from "./extensions.js";
import { startSync, forget } from "./cookiesync.js";

const ENGINES = { scramjet: "Scramjet", uv: "Ultraviolet" };
const SEARCH = { duck: "https://duckduckgo.com/?q=", brave: "https://search.brave.com/search?q=", google: "https://www.google.com/search?q=" };
const SEARCH_NAMES = { duck: "DuckDuckGo", brave: "Brave", google: "Google" };
const SITES = [["Wikipedia", "wikipedia.org"], ["GitHub", "github.com"], ["Reddit", "reddit.com"], ["YouTube", "youtube.com"],
  ["Internet Archive", "archive.org"], ["MDN", "developer.mozilla.org"], ["itch.io", "itch.io"], ["DuckDuckGo", "duckduckgo.com"]];

const list = (key) => { try { const v = JSON.parse(store.get(key, "[]")); return Array.isArray(v) ? v : []; } catch { return []; } };
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const hue = (text) => { let n = 0; for (const c of text) n = (n * 31 + c.charCodeAt(0)) % 360; return n; };
const isAddress = (s) => /^https?:\/\//i.test(s) || /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(s);
const full = (s) => (/^https?:\/\//i.test(s) ? s : "https://" + s);

// Shortcut tiles on the new tab page. Starts with a few sites; star adds the current page.
// The site's own icon, fetched by our server. If it can't be had, the letter stays.
function siteIcon(u, box) {
  const hst = host(u);
  if (!hst || !hst.includes(".")) return;
  const img = new Image();
  img.alt = ""; img.decoding = "async"; img.loading = "lazy";
  img.onload = () => { if (img.naturalWidth > 1) { box.classList.add("ico"); box.replaceChildren(img); } };
  img.src = "/api/favicon?host=" + encodeURIComponent(hst);
}
function shortcuts() {
  try {
    const v = JSON.parse(store.get("shortcuts", ""));
    if (Array.isArray(v)) return v.filter((s) => s && typeof s.url === "string");
  } catch {}
  return [...SITES.map(([name, u]) => ({ name, url: "https://" + u })), ...list("marks").map((u) => ({ name: host(u), url: u }))];
}
const saveShortcuts = (s) => store.set("shortcuts", JSON.stringify(s.slice(0, 24)));

function toURL(input) {
  const s = input.trim();
  if (isAddress(s)) return full(s);
  return (SEARCH[store.get("search", "duck")] || SEARCH.duck) + encodeURIComponent(s);
}

const script = (src) => new Promise((ok, no) => document.head.append(h("script", { src, onload: ok, onerror: () => no(new Error("Couldn't load " + src)) })));
let booting, scramjet, scramKey = "";
// Scramjet 2 reaches websites through a transport that lives in this page; Ultraviolet uses the shared worker (setTransport below).
const netOpts = () => ({ websocket: `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`, mode: store.get("net", "server") === "direct" ? "libcurl" : "server", ua: store.get("ua", "") });
async function scramTransport() {
  const o = netOpts();
  const { default: T } = await import("/astra-transport2.mjs");
  const t = new T(o); await t.init(); scramKey = o.mode + "|" + o.ua;
  return t;
}
function bootProxy() {
  booting ||= (async () => {
    if (!("serviceWorker" in navigator)) throw new Error("The proxy needs HTTPS (or localhost) and a browser with service workers.");
    for (const s of ["/baremux/index.js", "/scram/scramjet.js", "/controller/controller.api.js", "/uv/uv.bundle.js", "/uv/uv.config.js"]) await script(s);
    // A worker left over from an older version, or one that failed to install, is removed first so it can't get in the way.
    for (const r of await navigator.serviceWorker.getRegistrations()) {
      const url = (r.active || r.waiting || r.installing)?.scriptURL || "";
      if (!url.endsWith("/astra-sw.js")) await r.unregister();
    }
    const reg = await navigator.serviceWorker.register("/astra-sw.js");
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((ok, no) => {
        navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true });
        (reg.active || navigator.serviceWorker.ready.then((r) => r.active))?.postMessage?.("astra:claim");
        Promise.resolve(reg.active || navigator.serviceWorker.ready.then((r) => r.active)).then((w) => w?.postMessage("astra:claim"));
        setTimeout(() => no(new Error("Reload the page once to finish setting up the proxy.")), 8000);
      });
    // The worker says which engines started. If the chosen one didn't, the other is used, and the real error is shown if neither works.
    const st = await new Promise((ok) => {
      const t = setTimeout(() => ok(null), 2000);
      navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.astra === "status") { clearTimeout(t); ok(e.data); } });
      (navigator.serviceWorker.controller || reg.active)?.postMessage("astra:status");
    });
    if (st) {
      const want = store.get("engine", "scramjet") === "uv" ? "uv" : "scram", other = want === "uv" ? "scram" : "uv";
      if (st[want] && !st[other]) store.set("engine", other === "uv" ? "uv" : "scramjet");
      else if (st[want] && st[other]) throw new Error("The proxy couldn't start. Scramjet: " + (st.scram || "ok") + " | Ultraviolet: " + (st.uv || "ok"));
    }
    if (!st || !st.scram) {
      // Scramjet 2 needs the worker to exist first, because it talks to it directly.
      const worker = navigator.serviceWorker.controller || reg.active;
      scramjet = new window.$scramjetController.Controller({
        serviceworker: worker, transport: await scramTransport(),
        config: { scramjetPath: "/scram/scramjet.js", wasmPath: "/scram/scramjet.wasm", injectPath: "/controller/controller.inject.js" },
      });
      await scramjet.wait();
      // The worker is shut down when idle; this keeps it awake while the page is open.
      setInterval(() => navigator.serviceWorker.controller?.postMessage("keepalive"), 15000);
    }
  })().catch((e) => { booting = null; throw e; });
  return booting;
}
let applied = "";
async function setTransport() {
  const connection = new window.BareMux.BareMuxConnection("/baremux/worker.js");
  const wisp = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/wisp/`;
  const mode = store.get("net", "server") === "direct" ? "libcurl" : "server", ua = store.get("ua", "");
  const key = mode + "|" + ua;
  // The worker outlives the page, so the first call after a reload always sets it again.
  if (applied !== key) { await connection.setTransport("/astra-transport.mjs", [{ websocket: wisp, mode, ua }]); applied = key; }
  if (scramjet && scramKey !== key) scramjet.setTransport(await scramTransport());
}

export function browser(body, first, session) {
  const tabs = [];
  let cur, drag, splitTab = null;
  const pinKey = "pins:" + (session.user?.name || "");
  const visitKey = "visits:" + (session.user?.name || "");
  const remember = (url) => store.set(visitKey, JSON.stringify([url, ...list(visitKey).filter((u) => u !== url)].slice(0, 60)));

  const app = h("div", { class: "br-app" });
  const listEl = h("div", { class: "br-list", role: "tablist", "aria-label": "Tabs" });
  const stage = h("div", { class: "br-stage" });

  // Suggestions under a search field: what you typed, then places you know.
  function suggest(input, go) {
    const box = h("div", { class: "br-suggest", role: "listbox", hidden: true });
    let items = [], at = -1;
    const close = () => { box.hidden = true; at = -1; };
    const choose = (value) => { close(); input.blur(); go(value); };
    const light = () => [...box.children].forEach((c, i) => { c.classList.toggle("on", i === at); c.setAttribute("aria-selected", String(i === at)); });
    function fill() {
      const q = input.value.trim(), low = q.toLowerCase();
      const saved = shortcuts().map((s) => s.url), past = list(visitKey);
      const known = [...new Set([...past, ...saved])];
      items = known.filter((u) => u.toLowerCase().includes(low) && u !== q).slice(0, q ? 4 : 5)
        .map((u) => ({ art: saved.includes(u) ? "star" : "clock", text: host(u), small: u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") === host(u) ? "" : u.replace(/^https?:\/\//, ""), value: u }));
      if (q) items.unshift(isAddress(q) ? { art: "web", text: "Go to " + q, value: q }
        : { art: "search", text: `Search ${SEARCH_NAMES[store.get("search", "duck")] || "DuckDuckGo"} for “${q}”`, value: q });
      at = -1;
      box.replaceChildren(...items.map((it) => h("button", { type: "button", role: "option",
        onpointerdown: (e) => e.preventDefault(), onclick: () => choose(it.value) }, icon(it.art), h("span", {}, it.text), it.small ? h("small", {}, it.small) : null)));
      box.hidden = !items.length;
    }
    input.setAttribute("autocomplete", "off");
    input.addEventListener("input", fill);
    input.addEventListener("focus", () => { input.select(); fill(); });
    input.addEventListener("blur", close);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !box.hidden) { e.stopPropagation(); return close(); }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
        e.preventDefault();
        if (box.hidden) return fill();
        at = (at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length;
        light();
      }
      if (e.key === "Enter" && at >= 0) { e.preventDefault(); choose(items[at].value); }
    });
    input.form?.addEventListener("submit", close);
    return box;
  }

  // ---- toolbar ----
  const address = h("input", { class: "br-input", placeholder: "Search or enter a URL", "aria-label": "Address" });
  const nav = (name, label, fn) => h("button", { class: "ico br-nav-" + name, type: "button", "aria-label": label, title: label, onclick: fn }, icon(name));
  const win = () => { try { return cur.frame.contentWindow; } catch { return null; } };
  const back = nav("back", "Back (Alt+Left)", () => { try { win()?.history.back(); } catch {} });
  const fwd = nav("fwd", "Forward (Alt+Right)", () => { try { win()?.history.forward(); } catch {} });
  const reloadBtn = nav("reload", "Reload (Ctrl+R)", () => (cur?.busy ? stop() : reload()));
  const star = nav("star", "Add shortcut", (e) => {
    if (!cur?.url) return;
    const all = shortcuts(), had = all.some((s) => s.url === cur.url);
    saveShortcuts(had ? all.filter((s) => s.url !== cur.url) : [...all, { name: host(cur.url), url: cur.url }]);
    if (!had) { const r = e.currentTarget.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 8); }
    paint();
  });
  const lead = h("i", { class: "br-lead", "aria-hidden": "true" }, icon("search"));

  // ---- menu ----
  const choice = (title, key, def, options) => {
    const row = h("div", { class: "br-seg", role: "group", "aria-label": title });
    const draw = () => row.replaceChildren(...Object.entries(options).map(([value, name]) => h("button", { type: "button",
      class: store.get(key, def) === value ? "on" : "", "aria-pressed": String(store.get(key, def) === value),
      onclick: () => { store.set(key, value); draw(); } }, name)));
    draw();
    return [h("h4", {}, title), row];
  };
  const zoomText = h("span", {}, "100%");
  const forgetBtn = h("button", { type: "button", class: "br-clear", onclick: async () => { forgetBtn.textContent = "Clearing…"; await forget(); forgetBtn.textContent = "Site logins cleared"; } }, "Clear saved site logins");
  const clear = h("button", { type: "button", class: "br-clear", onclick: () => { store.set(visitKey, "[]"); clear.textContent = "History cleared"; } }, "Clear history");
  const item = (art, text, hint, fn) => h("button", { type: "button", class: "br-item", onclick: () => { pop.hidden = true; fn(); } }, icon(art), h("span", {}, text), hint ? h("kbd", {}, hint) : null);
  const pop = h("div", { class: "br-pop", hidden: true },
    item("plus", "New tab", "Ctrl+T", () => add()), item("search", "Command palette", "Ctrl+K", () => openPalette()), item("reload", "Reopen closed tab", "Ctrl+Shift+T", () => reopen()), item("clock", "History", "", () => showHistory()), item("plus", "Extensions", "", () => import("./wm.js").then((m) => m.openApp("extensions"))), item("search", "Find in page", "Ctrl+F", () => openFind()),
    h("div", { class: "br-zoom" }, h("span", {}, "Zoom"),
      h("button", { type: "button", "aria-label": "Zoom out", onclick: () => zoom(-0.1) }, "−"), zoomText,
      h("button", { type: "button", "aria-label": "Zoom in", onclick: () => zoom(0.1) }, "+")),
    choice("Search engine", "search", "duck", SEARCH_NAMES), choice("Proxy engine", "engine", "scramjet", ENGINES), choice("Connection", "net", "server", { server: "Fast (server)", direct: "Direct" }),
    choice("Ad blocker", "adblock", "on", { on: "On", off: "Off" }), clear, forgetBtn);
  const menu = nav("menu", "Menu", () => { pop.hidden = !pop.hidden; clear.textContent = "Clear history"; menu.setAttribute("aria-expanded", String(!pop.hidden)); });
  app.addEventListener("pointerdown", (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !menu.contains(e.target)) pop.hidden = true;
    if (!ctx.hidden && !ctx.contains(e.target)) ctx.hidden = true;
  });

  const omni = h("div", { class: "br-omni" }, lead, address, star);
  const bar = h("form", { class: "br-bar", onsubmit: (e) => { e.preventDefault(); if (address.value.trim()) { go(cur, address.value); address.blur(); } } },
    back, fwd, reloadBtn, omni, menu, h("i", { class: "br-load", "aria-hidden": "true" }));
  omni.append(suggest(address, (v) => go(cur, v)));

  // ---- find in page ----
  const findInput = h("input", { class: "br-input", placeholder: "Find in page", "aria-label": "Find in page" });
  const find = (backwards) => { const w = win(); if (w && findInput.value) try { w.find(findInput.value, false, backwards, true); } catch {} };
  const findBar = h("form", { class: "br-find", hidden: true, onsubmit: (e) => { e.preventDefault(); find(false); } }, findInput,
    h("button", { type: "button", class: "ico", "aria-label": "Previous match", onclick: () => find(true) }, icon("back")),
    h("button", { type: "button", class: "ico", "aria-label": "Next match", onclick: () => find(false) }, icon("fwd")),
    h("button", { type: "button", class: "ico", "aria-label": "Close find", onclick: () => { findBar.hidden = true; } }, icon("close")));
  findInput.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); findBar.hidden = true; } });
  function openFind() { findBar.hidden = false; findInput.focus(); findInput.select(); }

  // ---- right click on a tab ----
  const ctx = h("div", { class: "br-ctx", hidden: true });
  function tabMenu(e, tab) {
    e.preventDefault();
    const row = (text, fn) => h("button", { type: "button", onclick: () => { ctx.hidden = true; fn(); } }, text);
    ctx.replaceChildren(row("New tab", () => add()), row(tab.pinned ? "Unpin tab" : "Pin tab", () => pin(tab)),
      row(splitTab === tab ? "Close split view" : tab === cur ? "Split with a new tab" : "Open in split view", () => (splitTab === tab ? setSplit(null) : tab === cur ? add(undefined, { split: true }) : setSplit(tab))),
      row("Duplicate", () => add(tab.url || undefined)), row("Reload", () => { pick(tab); reload(); }),
      row(tab.asleep ? "Wake up" : "Put to sleep", () => (tab.asleep ? wake(tab) : tab !== cur && sleep(tab))),
      row("Close other tabs", () => tabs.slice().forEach((t) => t !== tab && !t.pinned && close(t))), row("Close tab", () => close(tab)));
    const r = app.getBoundingClientRect();
    ctx.style.left = Math.min(e.clientX - r.left, r.width - 170) + "px";
    ctx.style.top = Math.min(e.clientY - r.top, r.height - 170) + "px";
    ctx.hidden = false;
  }

  // ---- history page ----
  function showHistory() {
    const panel = h("div", { class: "br-panel" });
    const draw = () => {
      const visits = list(visitKey);
      panel.replaceChildren(
        h("div", { class: "br-panel-head" }, h("h3", {}, "History"),
          h("button", { type: "button", class: "btn", onclick: () => { store.set(visitKey, "[]"); draw(); } }, "Clear"),
          h("button", { type: "button", class: "ico", "aria-label": "Close history", onclick: () => panel.remove() }, icon("close"))),
        visits.length ? h("div", { class: "br-rows" }, ...visits.map((u) => h("button", { type: "button", class: "br-row", onclick: () => { panel.remove(); go(cur, u); } },
          h("i", { class: "br-fav site", style: `--h:${hue(host(u))}` }, (host(u)[0] || "?").toUpperCase()), h("span", {}, host(u)), h("small", {}, u.replace(/^https?:\/\//, "")))))
          : h("p", { class: "muted" }, "Pages you visit will show up here."));
    };
    draw();
    stage.querySelector(".br-panel")?.remove();
    stage.append(panel);
  }

  // ---- tab bookkeeping ----
  function label(tab, url) {
    tab.url = url;
    tab.name.textContent = url ? host(url) : "New tab";
    tab.fav.replaceChildren(); tab.fav.classList.remove("ico"); if (url) { tab.fav.append(icon("web")); siteIcon(url, tab.fav); }
    tab.fav.style.setProperty("--h", url ? hue(host(url)) : "");
    tab.chip.classList.toggle("site", !!url);
    if (tab === cur) { address.value = url; paint(); }
  }
  function pick(tab) {
    // Choosing the tab beside you in split view swaps their places, so the address bar follows what you clicked.
    if (splitTab === tab && cur && cur !== tab) splitTab = cur;
    if (splitTab === tab) splitTab = null;
    cur = tab; tab.seen = Date.now();
    stage.classList.toggle("split", !!splitTab);
    for (const t of tabs) {
      t.pane.hidden = t !== tab && t !== splitTab;
      t.pane.classList.toggle("cur", t === tab); t.pane.classList.toggle("peer", t === splitTab);
      t.chip.classList.toggle("on", t === tab); t.chip.classList.toggle("peer", t === splitTab); t.chip.setAttribute("aria-selected", String(t === tab));
    }
    if (tab.asleep) wake(tab);
    address.value = tab.url;
    zoomText.textContent = Math.round(tab.zoom * 100) + "%";
    paint();
    tab.chip.scrollIntoView?.({ block: "nearest" });
  }
  function paint() {
    const on = !!cur?.url && shortcuts().some((s) => s.url === cur.url);
    star.classList.toggle("on", on);
    star.setAttribute("aria-pressed", String(on));
    star.title = star.ariaLabel = on ? "Remove shortcut" : "Add shortcut";
    lead.classList.toggle("site", !!cur?.url);
    if (lead.dataset.u !== (cur?.url || "")) {
      lead.dataset.u = cur?.url || ""; lead.classList.remove("ico");
      lead.replaceChildren(icon(cur?.url ? "web" : "search"));
      if (cur?.url) siteIcon(cur.url, lead);
    }
    app.classList.toggle("busy", !!cur?.busy);
    reloadBtn.replaceChildren(icon(cur?.busy ? "close" : "reload"));
    reloadBtn.title = reloadBtn.ariaLabel = cur?.busy ? "Stop" : "Reload (Ctrl+R)";
    cur?.refill?.();
  }
  function busy(tab, on) { tab.busy = on; tab.chip.classList.toggle("busy", on); if (tab === cur) paint(); }
  function applyZoom(tab) { try { tab.frame.contentDocument.documentElement.style.zoom = tab.zoom; } catch {} }
  function zoom(step) {
    if (!cur) return;
    cur.zoom = Math.min(2, Math.max(0.5, Math.round((cur.zoom + step) * 10) / 10));
    zoomText.textContent = Math.round(cur.zoom * 100) + "%";
    applyZoom(cur);
  }
  function stop() { try { cur.frame?.contentWindow.stop(); } catch {} busy(cur, false); }
  function reload() {
    if (!cur?.url) return;
    try { cur.frame.contentWindow.location.reload(); busy(cur, true); setTimeout(() => busy(cur, false), 12000); } catch { go(cur, cur.url); }
  }

  // ---- pinned tabs, sleeping tabs, split view ----
  const savePins = () => store.set(pinKey, JSON.stringify(tabs.filter((t) => t.pinned && t.url).map((t) => t.url)));
  function pin(tab) {
    tab.pinned = !tab.pinned;
    tab.chip.classList.toggle("pinned", tab.pinned);
    tabs.splice(tabs.indexOf(tab), 1);
    const at = tabs.filter((t) => t.pinned).length;
    tabs.splice(at, 0, tab);
    tab.chip.remove();
    listEl.insertBefore(tab.chip, listEl.children[at] || null);
    savePins();
  }
  const sleepView = (tab) => h("div", { class: "br-note" }, h("p", { class: "muted" }, "This tab is asleep to save memory."),
    h("div", { class: "br-note-row" }, h("button", { type: "button", class: "btn", onclick: () => wake(tab) }, "Wake up")));
  function sleep(tab) {
    if (!tab.url) return;
    tab.ticket = (tab.ticket || 0) + 1; tab.frame = null; tab.sj = null; tab.busy = false;
    tab.asleep = true; tab.chip.classList.add("zzz"); tab.chip.classList.remove("busy");
    tab.view.replaceChildren(sleepView(tab));
  }
  function wake(tab) {
    if (!tab.asleep) return;
    tab.asleep = false; tab.chip.classList.remove("zzz");
    go(tab, tab.url);
  }
  // A tab you haven't looked at for ten minutes is put to sleep, unless it's playing something.
  setInterval(() => {
    if (!app.isConnected) return;
    for (const t of tabs) {
      if (t === cur || t === splitTab || !t.frame || Date.now() - (t.seen || 0) < 600000) continue;
      try { if ([...t.frame.contentDocument.querySelectorAll("video,audio")].some((m) => !m.paused)) continue; } catch {}
      sleep(t);
    }
  }, 60000);
  function setSplit(tab) {
    splitTab = tab && tab !== cur ? tab : null;
    if (splitTab?.asleep) wake(splitTab);
    pick(cur);
  }
  const reopen = () => { if (closed.length) add(closed.pop()); };

  // ---- command palette (Ctrl+K): tabs, shortcuts, history and actions in one place ----
  const palette = h("div", { class: "br-pal", hidden: true });
  function openPalette() {
    const input = h("input", { class: "br-input", placeholder: "Type a command, tab or address", "aria-label": "Command palette", autocomplete: "off" });
    const rows = h("div", { class: "br-pal-rows", role: "listbox" });
    let items = [], at = 0;
    const shut = () => { palette.hidden = true; palette.replaceChildren(); (cur?.frame || address).focus?.(); };
    const actions = [
      ["plus", "New tab", () => add()], ["reload", "Reopen closed tab", reopen], ["search", "Find in page", () => openFind()],
      ["clock", "History", () => showHistory()], ["star", cur?.pinned ? "Unpin this tab" : "Pin this tab", () => cur && pin(cur)],
      ["web", splitTab ? "Close split view" : "Split view with a new tab", () => (splitTab ? setSplit(null) : add(undefined, { split: true }))],
      ["close", "Close other tabs", () => tabs.slice().forEach((t) => t !== cur && !t.pinned && close(t))],
    ];
    function draw() {
      const q = input.value.trim(), low = q.toLowerCase(), m = (x) => !low || x.toLowerCase().includes(low);
      items = [];
      const lookup = q && { art: isAddress(q) ? "web" : "search", text: isAddress(q) ? "Go to " + q : "Search for “" + q + "”", run: () => go(cur, q) };
      if (lookup && isAddress(q)) items.push(lookup);
      for (const [art, text, run] of actions) if (m(text)) items.push({ art, text, run });
      for (const t of tabs) if (t !== cur && m(t.name.textContent + " " + t.url)) items.push({ art: "web", text: t.name.textContent, small: "Switch to tab", run: () => pick(t) });
      for (const sc of shortcuts()) if (low && m(sc.name + " " + sc.url)) items.push({ art: "star", text: sc.name, small: host(sc.url), run: () => go(cur, sc.url) });
      for (const u of list(visitKey)) if (low && m(u) && items.length < 14) items.push({ art: "clock", text: host(u), small: u.replace(/^https?:\/\//, ""), run: () => go(cur, u) });
      if (lookup && !isAddress(q)) items.splice(Math.min(items.length, 4), 0, lookup);
      items = items.slice(0, 12); at = Math.min(at, items.length - 1);
      rows.replaceChildren(...items.map((it, i) => h("button", { type: "button", role: "option", class: i === at ? "on" : "",
        onpointermove: () => { at = i; [...rows.children].forEach((c, j) => c.classList.toggle("on", j === at)); }, onclick: () => { shut(); it.run(); } },
        icon(it.art), h("span", {}, it.text), it.small ? h("small", {}, it.small) : null)));
    }
    input.addEventListener("input", () => { at = 0; draw(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); shut(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; draw(); rows.children[at]?.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "Enter" && items[at]) { e.preventDefault(); const it = items[at]; shut(); it.run(); }
    });
    palette.onpointerdown = (e) => { if (e.target === palette) shut(); };
    palette.replaceChildren(h("div", { class: "br-pal-box" }, icon("search"), input, rows));
    palette.hidden = false; draw(); input.focus();
  }

  // New tab page: search, then shortcut tiles.
  function home(tab) {
    const q = h("input", { class: "br-input", placeholder: "Search or ask Astra", "aria-label": "Search the web or ask Astra" });
    const root = h("div", { class: "br-home" });
    const form = h("form", { class: "br-omni br-launch", onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) go(tab, q.value); } },
      icon("search"), q,
      h("button", { type: "button", class: "br-ask", title: "Ask Astra instead", "aria-label": "Ask Astra", onclick: async () => (await import("./wm.js")).openApp("ai", q.value.trim() ? { prompt: q.value.trim() } : undefined) }, icon("ai")),
      h("button", { class: "br-send", type: "submit", "aria-label": "Go" }, icon("fwd")));
    form.append(suggest(q, (v) => go(tab, v)));
    const logo = h("button", { type: "button", class: "br-logo", "aria-label": "Hello", onclick: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, 14);
    } }, h("b", {}, "Hey, " + (session.user?.name || "there")));
    const tiles = h("div", { class: "br-tiles" });
    const fill = () => {
      const all = shortcuts();
      tiles.replaceChildren(...all.map((s, i) => h("div", { class: "br-tile", style: `--h:${hue(host(s.url))};--i:${i}` },
        h("button", { type: "button", title: s.url, onclick: () => go(tab, s.url) }, (() => { const b = h("b", {}, icon("web")); siteIcon(s.url, b); return b; })(), h("span", {}, s.name)),
        h("button", { type: "button", class: "x", "aria-label": "Remove " + s.name, onclick: () => { saveShortcuts(shortcuts().filter((t) => t.url !== s.url)); paint(); } }, "×"))),
        h("div", { class: "br-tile add" }, h("button", { type: "button", onclick: addTile }, h("b", {}, icon("plus")), h("span", {}, "Add shortcut"))));
    };
    function addTile() {
      const input = h("input", { class: "br-input", placeholder: "Address, then Enter", "aria-label": "Shortcut address" });
      const f = h("form", { class: "br-omni br-adder", onsubmit: (e) => {
        e.preventDefault();
        if (!input.value.trim() || !isAddress(input.value.trim())) return input.focus();
        const url = full(input.value.trim());
        saveShortcuts([...shortcuts().filter((s) => s.url !== url), { name: host(url), url }]);
        paint();
      } }, input, h("button", { class: "br-go", type: "submit" }, "Add"));
      tiles.append(f);
      input.focus();
    }
    fill();
    tab.refill = () => { if (tiles.isConnected) fill(); };
    root.append(sky(root), h("div", { class: "br-scroll" }, logo, form, tiles,
      !session.config.proxy && h("p", { class: "br-off" }, session.config.proxyNote || "The web proxy is off.")));
    return root;
  }
  // Links that ask for a new window stay inside this tab instead. Shortcuts work inside pages too.
  function contain(frame) {
    frame.addEventListener("load", () => {
      try {
        const d = frame.contentDocument;
        d.addEventListener("click", (e) => { const a = e.target.closest?.("a[target]"); if (a) a.target = "_self"; }, true);
        d.addEventListener("keydown", keys, true);
      } catch {}
    });
  }
  // While the proxy starts, a little card with a joke on it keeps things from feeling stuck.
  const JOKES = ["Convincing the packets to behave", "Teaching the hamsters to route traffic", "Warming up the tubes", "Asking the internet nicely",
    "Untangling the wires", "Bribing the firewall with snacks", "Reticulating splines", "Dusting off the servers", "Looking for the any key",
    "Downloading more RAM", "Telling the packets to take the scenic route", "Almost there, probably", "Blowing on the cartridge", "Checking under the couch for bandwidth"];
  function deploying(tab) {
    const line = h("p", { class: "dp-joke" }, JOKES[Math.floor(Math.random() * JOKES.length)]);
    let i = Math.floor(Math.random() * JOKES.length);
    const timer = setInterval(() => {
      if (!line.isConnected) return clearInterval(timer);
      i = (i + 1 + Math.floor(Math.random() * 3)) % JOKES.length;
      line.classList.add("out");
      setTimeout(() => { line.textContent = JOKES[i]; line.classList.remove("out"); }, 220);
    }, 2000);
    return h("div", { class: "br-note br-deploy" }, h("div", { class: "dp-card" },
      h("b", { class: "dp-title" }, "Deploying proxy"), h("div", { class: "dp-bar", "aria-hidden": "true" }, h("i")), line));
  }
  function note(tab, text, working) {
    tab.frame = null;
    if (working) return tab.view.replaceChildren(deploying(tab));
    tab.view.replaceChildren(h("div", { class: "br-note" }, h("div", { class: "br-spin", "aria-hidden": "true" }), h("p", { class: "muted" }, text),
      h("div", { class: "br-note-row" },
        tab.url ? h("button", { type: "button", class: "btn", onclick: () => go(tab, tab.url) }, "Try again") : null,
        h("button", { type: "button", class: "btn", onclick: () => reset(tab) }, "New tab page"))));
  }
  function reset(tab) {
    cover(tab, false);
    tab.frame = null;
    tab.ticket = (tab.ticket || 0) + 1;
    busy(tab, false);
    tab.view.replaceChildren(home(tab));
    label(tab, "");
  }
  // The "Deploying proxy" card stays over the page until it has something to show, so a blank white frame is never seen.
  function cover(tab, on) {
    clearInterval(tab.cvt);
    if (!on) { tab.cv?.remove(); tab.cv = null; return; }
    if (!tab.cv) { tab.cv = deploying(tab); tab.cv.classList.add("br-cover"); tab.pane.append(tab.cv); }
    const t0 = Date.now();
    tab.cvt = setInterval(() => {
      let ready = false;
      try {
        const d = tab.frame?.contentDocument, b = d?.body;
        ready = !!b && d.readyState !== "loading" && (b.innerText.trim().length > 12 || !!b.querySelector("img,video,canvas,svg,iframe,input,button"));
      } catch { ready = true; }
      // A page that never shows anything is revealed after 45 seconds, so the card can't hide a working page forever.
      if (ready || Date.now() - t0 > 45000 || !tabs.includes(tab)) cover(tab, false);
    }, 300);
  }
  async function go(tab, input) {
    const url = toURL(input);
    const ticket = (tab.ticket = (tab.ticket || 0) + 1);
    const fail = (text) => { cover(tab, false); busy(tab, false); note(tab, text); };
    if (!session.config.proxy) return fail(session.config.proxyNote || "The web proxy is off.");
    label(tab, url);
    busy(tab, true);
    if (!tab.frame) note(tab, "Starting the proxy…", true);
    try {
      await bootProxy();
      await setTransport();
      startSync();
    } catch (e) { return ticket === tab.ticket ? fail(e.message) : undefined; }
    if (ticket !== tab.ticket || !tabs.includes(tab)) return;
    const kind = store.get("engine", "scramjet") === "uv" ? "uv" : "scramjet";
    if (!tab.frame || tab.kind !== kind) {
      const frame = h("iframe", { title: "Page", sandbox: "allow-scripts allow-same-origin allow-forms allow-modals allow-downloads", allow: "fullscreen" });
      contain(frame);
      guard(frame, () => tab.url, () => store.get("adblock", "on") === "on");
      watch(frame, () => tab.url);
      frame.addEventListener("load", () => { if (tab.frame === frame) { busy(tab, false); applyZoom(tab); } });
      tab.view.replaceChildren(frame);
      tab.frame = frame;
      tab.kind = kind;
      if (kind === "scramjet") {
        if (!scramjet) return fail("Scramjet isn't available right now. Pick Ultraviolet in Settings, or reload the page.");
        tab.sj = scramjet.createFrame(frame);
        // The address bar follows the page: the frame's address holds the real one after the proxy prefix.
        frame.addEventListener("load", () => {
          try {
            const href = frame.contentWindow.location.href, base = location.origin + tab.sj.prefix;
            const real = href.startsWith(base) ? decodeURIComponent(href.slice(base.length)) : href;
            if (/^https?:\/\//.test(real) && !real.startsWith(location.origin)) label(tab, real);
          } catch {}
        });
      } else {
        frame.addEventListener("load", () => {
          try {
            const { prefix, decodeUrl } = window.__uv$config;
            const path = frame.contentWindow.location.pathname;
            if (path.startsWith(prefix)) label(tab, decodeUrl(path.slice(prefix.length)));
          } catch {}
        });
      }
    }
    remember(url);
    cover(tab, true);
    setTimeout(() => tab.ticket === ticket && busy(tab, false), 12000);
    if (kind === "scramjet") tab.sj.go(url);
    else tab.frame.src = window.__uv$config.prefix + window.__uv$config.encodeUrl(url);
  }
  function close(tab) {
    const i = tabs.indexOf(tab);
    if (i < 0) return;
    tabs.splice(i, 1);
    if (splitTab === tab) splitTab = null;
    tab.ticket = (tab.ticket || 0) + 1;
    cover(tab, false);
    if (tab.url) closed.push(tab.url);
    tab.chip.remove();
    tab.pane.remove();
    if (tab.pinned) savePins();
    if (!tabs.length) add(); else if (cur === tab) pick(tabs[Math.max(0, i - 1)]); else pick(cur);
  }
  function add(input, opt = {}) {
    const fav = h("i", { class: "br-fav", "aria-hidden": "true" });
    const name = h("span", {}, "New tab");
    const view = h("div", { class: "br-view" });
    const tab = { url: "", name, fav, view, zoom: 1, pane: h("div", { class: "br-pane" }, view) };
    tab.chip = h("div", { class: "br-tab", role: "tab", draggable: "true", onauxclick: (e) => e.button === 1 && close(tab), oncontextmenu: (e) => tabMenu(e, tab),
      ondragstart: (e) => { drag = tab; e.dataTransfer.effectAllowed = "move"; }, ondragend: () => { drag = null; },
      ondragover: (e) => { if (drag && drag !== tab) e.preventDefault(); },
      ondrop: (e) => {
        e.preventDefault();
        if (!drag || drag === tab) return;
        const a = tabs.indexOf(drag), b = tabs.indexOf(tab);
        tabs.splice(a, 1);
        tabs.splice(b, 0, drag);
        listEl.insertBefore(drag.chip, a < b ? tab.chip.nextSibling : tab.chip);
        drag = null;
      } },
      h("button", { type: "button", class: "pick", title: "Switch to this tab", onclick: () => pick(tab) }, fav, name),
      h("button", { type: "button", class: "x", "aria-label": "Close tab", onclick: () => close(tab) }, "×"));
    if (opt.pinned) { tab.pinned = true; tab.chip.classList.add("pinned"); }
    tabs.push(tab);
    listEl.append(tab.chip);
    stage.append(tab.pane);
    view.append(home(tab));
    if (opt.lazy) {
      // A pinned tab from last time: shown in the strip, loaded only when you open it.
      tab.pane.hidden = true; label(tab, input); tab.asleep = true; tab.chip.classList.add("zzz"); view.replaceChildren(sleepView(tab));
      return tab;
    }
    if (opt.split && cur) { const keep = cur; pick(tab); splitTab = keep; pick(tab); }
    else pick(tab);
    if (input) go(tab, input);
  }

  function keys(e) {
    const m = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (m && k === "t") { e.preventDefault(); add(); }
    else if (m && k === "w") { e.preventDefault(); close(cur); }
    else if (m && k === "l") { e.preventDefault(); address.focus(); }
    else if (m && k === "r") { e.preventDefault(); reload(); }
    else if (m && k === "f") { e.preventDefault(); openFind(); }
    else if (m && e.shiftKey && k === "t") { e.preventDefault(); reopen(); }
    else if (m && k === "k") { e.preventDefault(); openPalette(); }
    else if (e.altKey && /^[1-9]$/.test(k) && tabs[+k - 1]) { e.preventDefault(); pick(tabs[+k - 1]); }
    else if (e.altKey && k === "arrowleft") { e.preventDefault(); back.click(); }
    else if (e.altKey && k === "arrowright") { e.preventDefault(); fwd.click(); }
  }
  app.addEventListener("keydown", keys);

  // Tab names follow the page title.
  let seen = false;
  const closed = [];
  const titles = setInterval(() => {
    if (!app.isConnected) { if (seen) clearInterval(titles); return; }
    seen = true;
    for (const t of tabs) {
      try {
        const title = t.frame?.contentDocument?.title;
        if (title && t.url && title !== t.name.textContent) { t.name.textContent = title; t.chip.title = title; }
      } catch {}
    }
  }, 1000);

  const newBtn = h("button", { type: "button", class: "br-new", "aria-label": "New tab (Ctrl+T)", title: "New tab (Ctrl+T)", onclick: () => add() }, icon("plus"));
  app.append(h("div", { class: "br-main" }, h("div", { class: "br-strip" }, listEl, newBtn), bar, stage, findBar, pop, ctx, palette));
  body.append(app);
  try { for (const u of list(pinKey).slice(0, 8)) add(u, { pinned: true, lazy: true }); } catch {}
  add(first);
  return { open: add };
}
