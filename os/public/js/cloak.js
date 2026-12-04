// Click-away cover: the real LineWize block page.
//
// A browser tab only reads two things at a glance: its title and its icon.
// When the window loses focus, both become the filter notice, and the page
// behind them is replaced by the same screen the front door serves. One click
// anywhere brings AstraOS back.
//
// The frame loads /__linewize from this server, so the artwork, fonts and
// wording are the front door's, not a copy that can drift.
import { store } from "./util.js";

const KEY = "cloak";
const TITLE = "Content Blocked by Linewize";

let el = null;
let frame = null;
let timer = 0;
let up = false;
let wasTitle = "";
let wasIcon = null;

const wanted = () => store.get(KEY, "on") !== "off";

function build() {
  if (el) return el;
  el = document.createElement("div");
  el.id = "astra-cloak";
  el.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:none;background:#fff;";

  frame = document.createElement("iframe");
  frame.title = TITLE;
  frame.setAttribute("tabindex", "-1");
  frame.src = "/__linewize";
  frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff;";

  // Sits above the frame so the click lands here, not on a link in the notice.
  const catcher = document.createElement("div");
  catcher.style.cssText = "position:absolute;inset:0;cursor:default;";
  catcher.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    drop();
  }, true);

  el.append(frame, catcher);
  (document.body || document.documentElement).append(el);
  return el;
}

function iconLink() {
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  return link;
}

export function raise() {
  if (!wanted() || !document.body) return;
  build();
  if (!up) {
    wasTitle = document.title;
    wasIcon = iconLink().getAttribute("href") || "/media/icon.svg";
    try { iconLink().setAttribute("href", "/favicon.svg"); } catch {}
  }
  if (document.title !== TITLE) document.title = TITLE;
  el.style.display = "block";
  up = true;
}

export function drop() {
  if (el) el.style.display = "none";
  if (!up) return;
  up = false;
  document.title = wasTitle || "AstraOS";
  try { iconLink().setAttribute("href", wasIcon || "/media/icon.svg"); } catch {}
}

export function initCloak() {
  window.addEventListener("blur", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!wanted()) return;
      // Clicking into one of the app's own frames also blurs the window; that
      // is still the person working, so the cover stays down.
      const ae = document.activeElement;
      if (ae && (ae.tagName === "IFRAME" || ae.tagName === "VIDEO")) return;
      if (typeof document.hasFocus === "function" && document.hasFocus()) return;
      raise();
    }, 250);
  });

  window.addEventListener("focus", () => {
    clearTimeout(timer);
    drop();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) raise();
    else {
      clearTimeout(timer);
      drop();
    }
  });

  // Coming back to the tab without a focus event (some Chromium builds do
  // this) still leaves the cover clickable; pointerdown drops it.
  return { raise, drop };
}
