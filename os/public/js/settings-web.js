// The web proxy part of Settings: which engine, how pages are fetched, the browser identity, and a few page add-ons.
import { h, store, api } from "./util.js";
import { EXTENSIONS } from "./extensions.js";

const UA = {
  Desktop: [
    ["Chrome · Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
    ["Chrome · macOS", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
    ["Safari · macOS", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"],
    ["Firefox · Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"],
    ["Edge · Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"],
  ],
  Mobile: [
    ["Safari · iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"],
    ["Safari · iPad", "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"],
    ["Chrome · Android", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"],
  ],
  TV: [
    ["Google TV / Chromecast", "Mozilla/5.0 (Linux; Android 12; Chromecast) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 CrKey/1.56.500000"],
    ["YouTube TV (Cobalt)", "Mozilla/5.0 (Linux armv7l) Cobalt/23.lts.4.304585-gold (unlike Gecko) v8/8.8.278.8-jit gles Starboard/15, SystemIntegratorName_2023_TV/2023 (Generic, GenericTV, )"],
    ["Samsung TV (Tizen)", "Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36"],
    ["LG TV (webOS)", "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 WebAppManager"],
    ["Amazon Fire TV", "Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.0 like Chrome/120.0.0.0 Safari/537.36"],
    ["Apple TV (tvOS)", "AppleTV11,1/11.1"],
  ],
  Console: [
    ["PlayStation 5", "Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15"],
    ["Xbox Series X", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edge/120.0.0.0"],
    ["Nintendo Switch", "Mozilla/5.0 (Nintendo Switch; WifiWebAuthApplet) AppleWebKit/609.4 (KHTML, like Gecko) NF/6.0.2.22.5 NintendoBrowser/5.1.0.23165"],
  ],
};

const BENCH = "https://speed.cloudflare.com/__down?bytes=25000000";
// Times the same file two ways: the server downloading it alone, and the page getting it through the server.
async function runBench(out) {
  out.textContent = "Testing the server's connection…";
  const a = await api("proxy/bench").catch(() => null);
  out.textContent = a?.ok ? `Server to internet: ${a.mbps} Mbps (first byte ${a.ttfbMs} ms). Testing through the proxy…` : "The server couldn't reach the test file.";
  if (!a?.ok) return;
  const t0 = performance.now();
  const r = await fetch("/api/proxy/fetch", { method: "POST", headers: { "x-astra-url": encodeURIComponent(BENCH), "x-astra-method": "GET", "x-astra-headers": "%7B%7D" } });
  const reader = r.body.getReader(); let n = 0, first = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; if (!first) first = performance.now(); n += value.length; }
  const ms = Math.max(1, performance.now() - (first || t0)), mbps = ((n * 8) / ms / 1000).toFixed(1);
  out.textContent = `Server to internet: ${a.mbps} Mbps. Page through the server: ${mbps} Mbps. ` + (Number(mbps) < a.mbps * 0.6 ? "The slow part is between the server and this page." : "The server leg and the page leg match, so a slow site is slow inside the proxy engine.");
}

export function webSettings(redraw) {
  const seg = (title, key, def, options, note) => {
    const cur = store.get(key, def);
    return [h("h3", {}, title), h("div", { class: "opts" }, Object.entries(options).map(([v, name]) =>
      h("button", { type: "button", class: "opt" + (cur === v ? " sel" : ""), "aria-pressed": String(cur === v), onclick: () => { store.set(key, v); redraw(); } }, name))),
      note ? h("small", { class: "muted" }, note) : null].filter(Boolean);
  };
  const benchOut = h("small", { class: "muted", role: "status" }, "");
  const ua = store.get("ua", "");
  const known = Object.values(UA).flat().some(([, v]) => v === ua);
  const area = h("textarea", { class: "ua-custom", rows: 3, placeholder: "Custom user agent. Leave empty to use the default.", "aria-label": "Custom user agent" }, known ? "" : ua);
  area.addEventListener("change", () => { store.set("ua", area.value.trim()); redraw(); });
  const vol = EXTENSIONS.find((x) => x.id === "volume");
  const level = h("span", { class: "muted" }, Number(store.get("extv:volume", "200")) + "%");
  const slider = h("input", { type: "range", min: vol.range.min, max: vol.range.max, step: vol.range.step, value: store.get("extv:volume", "200"), "aria-label": "Volume booster amount",
    oninput: () => { store.set("extv:volume", slider.value); level.textContent = slider.value + "%"; } });
  const volOn = store.get("ext:volume", "off") === "on";
  return [
    h("h3", {}, "web proxy"),
    ...seg("engine", "engine", "scramjet", { scramjet: "Scramjet", uv: "Ultraviolet" }, "Scramjet is newer and fastest on most sites. Ultraviolet is older and works on some sites Scramjet doesn't. Open pages switch the next time you load them."),
    ...seg("connection", "net", "server", { server: "Fast (server)", direct: "Direct" }, "Fast has this server fetch pages for you, which is quicker and lighter on slow computers. Direct does it all in your browser."),
    ...seg("saved logins", "cookiesync", "on", { on: "Sync to account", off: "This device only" }, "Site logins follow your account to other computers. They are stored encrypted on the server, and whoever runs the server could still read them, so turn this off on a shared account."),
    ...seg("blocked players", "autoproxy", "on", { on: "Open through the proxy", off: "Leave as is" }, "When a movie or trailer player refuses to load here, it opens in the Web app through the proxy instead."),
    h("div", { class: "opts" }, h("button", { type: "button", class: "opt", onclick: (e) => { e.currentTarget.disabled = true; runBench(benchOut).finally(() => (e.currentTarget.disabled = false)); } }, "Test proxy speed")),
    benchOut,
    h("h3", {}, "user agent"),
    h("small", { class: "muted" }, "Sent with every proxied request. Presets bring matching hints along; a hand-written one is sent as it is. Sites often serve a lighter page to TVs and consoles."),
    h("div", { class: "ua-groups" },
      h("button", { type: "button", class: "ua-default" + (!ua ? " sel" : ""), onclick: () => { store.set("ua", ""); redraw(); } }, h("b", {}, "Default"), h("small", {}, "use this browser's own")),
      ...Object.entries(UA).map(([group, list]) => h("div", {}, h("small", { class: "muted" }, group),
        h("div", { class: "opts" }, list.map(([name, v]) => h("button", { type: "button", class: "opt" + (ua === v ? " sel" : ""), onclick: () => { store.set("ua", v); redraw(); } }, name)))))),
    area,
    h("h3", {}, "volume booster"),
    h("div", { class: "opts" }, h("button", { type: "button", class: "opt" + (volOn ? " sel" : ""), onclick: () => { store.set("ext:volume", volOn ? "off" : "on"); redraw(); } }, volOn ? "On" : "Off"), slider, level),
    h("small", { class: "muted" }, "Makes quiet videos in the Web app louder."),
    h("div", { class: "opts" }, h("button", { type: "button", class: "opt", onclick: () => import("./wm.js").then((m) => m.openApp("extensions")) }, "More in Extensions")),
  ];
}
