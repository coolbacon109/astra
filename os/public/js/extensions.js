// Extensions for the Web app: small add-ons that change the pages opened through the proxy.
// Each one is switched on or off here, and applied to every open page a few times a second.
import { h, store, icon } from "./util.js";

const on = (id) => id === "adblock" ? store.get("adblock", "on") === "on" : store.get("ext:" + id, "off") === "on";
const val = (id, d) => Number(store.get("extv:" + id, String(d)));

let audio = null;
const css = (doc, id, text) => {
  let el = doc.getElementById("astra-x-" + id);
  if (!text) return el?.remove();
  if (!el) { el = doc.createElement("style"); el.id = "astra-x-" + id; (doc.head || doc.documentElement).append(el); }
  if (el.textContent !== text) el.textContent = text;
};

export const EXTENSIONS = [
  { id: "adblock", name: "Ad blocker", blurb: "Hides ad boxes and skips video ads.", legacy: "adblock" },
  { id: "volume", name: "Volume booster", blurb: "Make quiet videos louder, up to 500 percent.", range: { key: "volume", min: 100, max: 500, step: 25, def: 200, unit: "%" },
    apply(doc, win) {
      const gain = on("volume") ? val("volume", 200) / 100 : 1;
      for (const el of doc.querySelectorAll("video, audio")) {
        try {
          if (!el._astra) {
            if (gain === 1) continue;
            audio ||= new AudioContext();
            const g = audio.createGain();
            audio.createMediaElementSource(el).connect(g).connect(audio.destination);
            el._astra = g;
          }
          if (audio?.state === "suspended") audio.resume().catch(() => {});
          if (el._astra.gain.value !== gain) el._astra.gain.value = gain;
        } catch { el._astra = el._astra || { gain: { value: 1 } }; }
      }
    } },
  { id: "dark", name: "Dark pages", blurb: "Turns bright pages dark. Pictures and video stay as they are.",
    apply(doc) { css(doc, "dark", on("dark") ? "html{filter:invert(1) hue-rotate(180deg)!important;background:#fff}img,video,picture,canvas,iframe,[style*='background-image']{filter:invert(1) hue-rotate(180deg)!important}" : ""); } },
  { id: "speed", name: "Video speed", blurb: "Play every video faster or slower.", range: { key: "speed", min: 25, max: 300, step: 25, def: 100, unit: "%" },
    apply(doc) {
      if (!on("speed")) return;
      const r = val("speed", 100) / 100;
      for (const el of doc.querySelectorAll("video, audio")) if (el._astraRate !== r) { el._astraRate = r; try { el.playbackRate = r; } catch {} }
    } },
  { id: "cookies", name: "Cookie banner hider", blurb: "Hides most cookie and consent pop-ups.",
    apply(doc) { css(doc, "cookies", on("cookies") ? "#onetrust-consent-sdk,#onetrust-banner-sdk,#CybotCookiebotDialog,.cookie-banner,.cookie-consent,.cc-window,[id*='cookie-banner'],[id*='cookie-consent'],[class*='cookie-banner'],[class*='cookieConsent'],.fc-consent-root,#qc-cmp2-container{display:none!important}body{overflow:auto!important}" : ""); } },
  { id: "select", name: "Allow copy", blurb: "Lets you select and copy text on pages that block it.",
    apply(doc) { css(doc, "select", on("select") ? "*{user-select:text!important;-webkit-user-select:text!important}" : ""); } },
  { id: "wide", name: "Bigger text", blurb: "Makes text larger on every page.", range: { key: "wide", min: 100, max: 200, step: 10, def: 120, unit: "%" },
    apply(doc) { css(doc, "wide", on("wide") ? `html{font-size:${val("wide", 120)}%!important}` : ""); } },
];

// Extensions written by the person, kept on this device: a name, the sites they apply to, and styles or a script.
const customs = () => { try { return JSON.parse(store.get("ext:custom", "[]")); } catch { return []; } };
const saveCustoms = (l) => store.set("ext:custom", JSON.stringify(l));

function runCustom(doc, win, host) {
  for (const c of customs()) {
    if (!c.on || (c.site && !host.includes(c.site.toLowerCase()))) { css(doc, "c" + c.id, ""); continue; }
    css(doc, "c" + c.id, c.css || "");
    if (c.js && !doc.documentElement.dataset["astraC" + c.id]) {
      doc.documentElement.dataset["astraC" + c.id] = "1";
      try { win.eval(c.js); } catch (e) { console.warn("extension " + c.name + ":", e.message); }
    }
  }
}

// Watches one proxied frame for as long as it is on the page.
export function watch(frame, address) {
  let seen = false;
  const timer = setInterval(() => {
    if (!frame.isConnected) { if (seen) clearInterval(timer); return; }
    seen = true;
    try {
      const doc = frame.contentDocument, win = frame.contentWindow;
      if (!doc || !win) return;
      let host = ""; try { host = new URL(address()).hostname; } catch {}
      for (const x of EXTENSIONS) if (x.apply) x.apply(doc, win);
      runCustom(doc, win, host);
    } catch {}
  }, 400);
}

export function extensionsApp(body) {
  const root = h("div", { class: "ext" });
  const draw = () => {
    const card = (x) => {
      const state = on(x.id);
      const row = h("div", { class: "ext-card" },
        h("div", { class: "ext-text" }, h("b", {}, x.name), h("small", { class: "muted" }, x.blurb)),
        h("button", { type: "button", class: "opt" + (state ? " sel" : ""), "aria-pressed": String(state),
          onclick: () => { store.set("ext:" + x.id, state ? "off" : "on"); if (x.legacy) store.set(x.legacy, state ? "off" : "on"); draw(); } }, state ? "Added" : "Add"));
      if (x.range) {
        const out = h("span", { class: "muted" }, val(x.range.key, x.range.def) + x.range.unit);
        const slider = h("input", { type: "range", min: x.range.min, max: x.range.max, step: x.range.step, value: val(x.range.key, x.range.def), "aria-label": x.name + " amount",
          oninput: () => { store.set("extv:" + x.range.key, slider.value); out.textContent = slider.value + x.range.unit; } });
        row.append(h("div", { class: "ext-range" }, slider, out));
      }
      return row;
    };
    const mine = customs();
    const name = h("input", { class: "br-input", placeholder: "Name", "aria-label": "Extension name" });
    const site = h("input", { class: "br-input", placeholder: "Only on sites containing (optional)", "aria-label": "Site" });
    const style = h("textarea", { class: "br-input", rows: 3, placeholder: "Styles (CSS)", "aria-label": "Styles" });
    const code = h("textarea", { class: "br-input", rows: 3, placeholder: "Script (JavaScript), runs once per page", "aria-label": "Script" });
    root.replaceChildren(
      h("div", { class: "ext-top" }, h("h3", {}, "Extensions"),
        h("div", { class: "opts" },
          h("button", { type: "button", class: "opt", onclick: () => { for (const x of EXTENSIONS) { store.set("ext:" + x.id, "on"); if (x.legacy) store.set(x.legacy, "on"); } draw(); } }, "Add all"),
          h("button", { type: "button", class: "opt", onclick: () => { for (const x of EXTENSIONS) { store.set("ext:" + x.id, "off"); if (x.legacy) store.set(x.legacy, "off"); } draw(); } }, "Remove all"))),
      h("small", { class: "muted" }, "They work on pages opened in the Web app. Changes apply within a second."),
      ...EXTENSIONS.map(card),
      h("h3", {}, "Your own"),
      ...mine.map((c) => h("div", { class: "ext-card" },
        h("div", { class: "ext-text" }, h("b", {}, c.name), h("small", { class: "muted" }, c.site ? "On " + c.site : "On every site")),
        h("div", { class: "opts" },
          h("button", { type: "button", class: "opt" + (c.on ? " sel" : ""), onclick: () => { c.on = !c.on; saveCustoms(mine); draw(); } }, c.on ? "Added" : "Add"),
          h("button", { type: "button", class: "opt", "aria-label": "Delete " + c.name, onclick: () => { saveCustoms(mine.filter((x) => x !== c)); draw(); } }, icon("trash"))))),
      h("form", { class: "ext-new", onsubmit: (e) => { e.preventDefault(); if (!name.value.trim() || !(style.value.trim() || code.value.trim())) return;
        saveCustoms([...mine, { id: Date.now().toString(36), name: name.value.trim().slice(0, 40), site: site.value.trim(), css: style.value, js: code.value, on: true }]); draw(); } },
        name, site, style, code, h("button", { type: "submit", class: "opt" }, "Add extension")));
  };
  draw();
  body.append(root);
  return {};
}
