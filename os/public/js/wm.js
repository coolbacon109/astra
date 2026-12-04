import { $, h, icon, morph, reduce } from "./util.js";
import { APPS } from "./apps.js";
import { appIcon } from "./icons.js";

export const wins = new Map(); // id -> { el, app, ctl }
let z = 10;
let onChange = () => {};
export const onWindows = (fn) => (onChange = fn);
export const topId = () => {
  let top = null, best = -1;
  for (const [id, w] of wins) if (!w.el.classList.contains("min") && +w.el.style.zIndex > best) { best = +w.el.style.zIndex; top = id; }
  return top;
};
function sync() {
  const top = topId();
  for (const [id, w] of wins) w.el.classList.toggle("f", id === top);
  document.body.classList.toggle("has-win", wins.size > 0);
  onChange();
}
const dockRect = (id) => ($("rail-" + id) || $("dock-" + id)?.getBoundingClientRect().width ? $("dock-" + id) : $("isle")).getBoundingClientRect();

export function raise(id) { wins.get(id).el.style.zIndex = ++z; sync(); }

export function openApp(id, arg, from) {
  let w = wins.get(id);
  if (w) {
    const hidden = w.el.classList.contains("min");
    w.el.classList.remove("min");
    raise(id);
    if (hidden) morph(w.el, from || dockRect(id));
    if (arg !== undefined) w.ctl?.open?.(arg);
    return;
  }
  const app = APPS[id], n = wins.size % 6;
  const width = Math.min(app.w || 680, innerWidth - 40), height = Math.min(app.h || 500, innerHeight - 150);
  const body = h("div", { class: "bd" });
  const btn = (name, label, fn) => h("button", { "aria-label": label, onclick: fn }, icon(name));
  const head = h("div", { class: "hd" }, appIcon(id, 20), h("b", {}, app.name),
    btn("min", "Minimize", () => minimize(id)), btn("max", "Maximize", () => toggleMax(id)), btn("close", "Close", () => closeApp(id)));
  const el = h("section", { class: "win", "aria-label": app.name }, head, body);
  setRect(el, { l: Math.max(railW() + 12, (innerWidth - width) / 2 + (n - 1) * 30), t: Math.max(44, (innerHeight - height) / 2 - 40 + n * 24), w: width, h: height });
  $("windows").append(el);
  w = { el, app };
  wins.set(id, w);
  el.addEventListener("pointerdown", () => raise(id));
  head.addEventListener("dblclick", (e) => !e.target.closest("button") && toggleMax(id));
  drag(w, head);
  // Apps load on first use, so the desktop starts fast. A small spinner shows until the app is ready.
  w.ctl = {};
  const wait = h("div", { class: "app-wait", "aria-hidden": "true" }, h("i"));
  body.append(wait);
  Promise.resolve().then(() => app.mount(body, arg)).then((ctl) => { w.ctl = ctl || {}; wait.remove(); },
    () => wait.replaceChildren(h("p", {}, "Couldn't load this app. Check your connection and reopen it.")));
  raise(id);
  morph(el, from || dockRect(id));
}
export async function minimize(id) {
  const w = wins.get(id);
  if (!w || w.busy) return;
  w.busy = true;
  await morph(w.el, dockRect(id), true);
  w.busy = false;
  w.el.classList.add("min");
  sync();
}
export async function closeApp(id) {
  const w = wins.get(id);
  if (!w || w.busy) return;
  w.busy = true;
  w.ctl.close?.();
  w.el.remove();
  wins.delete(id);
  sync();
}
export function dockClick(id, from) {
  const w = wins.get(id);
  if (w && !w.el.classList.contains("min") && topId() === id) minimize(id);
  else openApp(id, undefined, from);
}

const setRect = (el, r) => Object.assign(el.style, { left: r.l + "px", top: r.t + "px", width: r.w + "px", height: r.h + "px" });
// Windows stay clear of the side rail, so a maximized window never slides underneath it.
const railW = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rw")) || 0;
function rectFor(mode) {
  const L = railW() + 10, R = 16, W = innerWidth - L - R, H = innerHeight - 124, t = 42, half = (W - 8) / 2;
  if (mode === "left") return { l: L, t, w: half, h: H };
  if (mode === "right") return { l: L + half + 8, t, w: half, h: H };
  if (/^[tb][lr]$/.test(mode)) return { l: mode.endsWith("l") ? L : L + half + 8, t: mode.startsWith("t") ? t : t + H / 2 + 4, w: half, h: H / 2 - 4 };
  return { l: L, t, w: W, h: H };
}
function snapTo(w, mode) {
  if (!w.prev) { const r = w.el.getBoundingClientRect(); w.prev = { l: r.left, t: r.top, w: r.width, h: r.height }; }
  ease(w.el);
  setRect(w.el, rectFor(mode));
  w.el.classList.add("full");
}
const ease = (el) => { el.classList.add("ease"); setTimeout(() => el.classList.remove("ease"), 380); };
export function toggleMax(id) {
  const w = wins.get(id);
  if (!w.prev) return snapTo(w, "max");
  ease(w.el);
  setRect(w.el, w.prev);
  w.prev = null;
  w.el.classList.remove("full");
}
function drag(w, head) {
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    const r = w.el.getBoundingClientRect();
    let dx = e.clientX - r.left, dy = e.clientY - r.top, mode = null, moved = false, lastX = e.clientX, settle;
    head.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      if (!moved) {
        moved = true;
        document.body.classList.add("dragging-win");
        if (w.prev) { setRect(w.el, w.prev); w.prev = null; w.el.classList.remove("full"); dx = w.el.offsetWidth / 2; dy = 18; }
      }
      if (!reduce) { // the window swings a little with the pointer
        w.el.style.rotate = Math.max(-2.5, Math.min(2.5, (ev.clientX - lastX) * .12)) + "deg";
        clearTimeout(settle);
        settle = setTimeout(() => (w.el.style.rotate = "0deg"), 90);
      }
      lastX = ev.clientX;
      w.el.style.left = Math.max(railW() + 4, ev.clientX - dx) + "px";
      w.el.style.top = Math.min(innerHeight - 110, Math.max(10, ev.clientY - dy)) + "px";
      const side = ev.clientX < 20 ? "l" : ev.clientX > innerWidth - 20 ? "r" : "";
      mode = side ? (ev.clientY < 110 ? "t" + side : ev.clientY > innerHeight - 150 ? "b" + side : side === "l" ? "left" : "right") : ev.clientY < 16 ? "max" : null;
      const s = $("snap");
      s.style.display = mode ? "block" : "none";
      if (mode) setRect(s, rectFor(mode));
    };
    const up = () => {
      head.removeEventListener("pointermove", move);
      head.removeEventListener("pointerup", up);
      head.removeEventListener("pointercancel", up);
      document.body.classList.remove("dragging-win");
      clearTimeout(settle);
      w.el.style.rotate = "0deg";
      $("snap").style.display = "none";
      if (mode) snapTo(w, mode);
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", up);
    head.addEventListener("pointercancel", up);
  });
}

// Alt+Shift+arrows tile the front window: left and right for halves, up to fill the screen, down to restore or minimize.
addEventListener("keydown", (e) => {
  if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable) return;
  const id = topId(), w = id && wins.get(id);
  if (!w) return;
  e.preventDefault();
  if (e.key === "ArrowDown") return w.prev ? toggleMax(id) : minimize(id);
  snapTo(w, e.key === "ArrowLeft" ? "left" : e.key === "ArrowRight" ? "right" : "max");
});
