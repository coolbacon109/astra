// Picks how much visual effort this device can afford. Chromebooks and other small machines
// get "lite": no blur, no looping video, calmer effects. Settings can force it either way.
import { store } from "./util.js";

const nav = navigator;
const weak = !!(nav.connection?.saveData || (nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4));
export const perf = { mode: store.get("perf", "auto"), lite: false, share: store.get("share", "0") === "1", onChange: () => {} };

function apply(lite) {
  perf.lite = lite;
  document.documentElement.classList.toggle("lite", lite);
  const v = document.getElementById("silk");
  if (v) {
    if (lite) { v.pause(); v.removeAttribute("src"); v.load(); }
    else if (document.body.classList.contains("w-silk")) { if (!v.getAttribute("src")) v.src = "/media/silk.mp4"; v.play().catch(() => {}); }
  }
  perf.onChange(lite);
}
const wantLite = () => perf.share || perf.mode === "lite" || (perf.mode === "auto" && weak);
// Screen share mode: lighter effects so the capture stays smooth, and no chat pop-ups showing on the shared screen.
export function setShare(on) {
  perf.share = !!on;
  store.set("share", on ? "1" : "0");
  document.documentElement.classList.toggle("share", perf.share);
  apply(wantLite());
}
export function fullscreen() {
  if (document.fullscreenElement) return document.exitFullscreen();
  return document.documentElement.requestFullscreen?.().catch(() => {});
}
export function setPerf(mode) {
  perf.mode = mode;
  store.set("perf", mode);
  apply(wantLite());
  if (mode === "auto") watch();
}

// If the first seconds are choppy, switch to lite by ourselves.
let watching = false;
function watch() {
  if (watching || perf.mode !== "auto" || perf.lite) return;
  watching = true;
  let last = 0, slow = 0, frames = 0;
  const tick = (t) => {
    if (document.hidden) { last = 0; return requestAnimationFrame(tick); }
    if (last && t - last > 34) slow++;
    last = t;
    if (++frames >= 150) {
      watching = false;
      if (perf.mode === "auto" && slow > 40) apply(true);
      return;
    }
    requestAnimationFrame(tick);
  };
  setTimeout(() => requestAnimationFrame(tick), 2500);
}

document.documentElement.classList.toggle("share", perf.share);
apply(wantLite());
watch();
// A hidden tab shouldn't keep a video decoding.
document.addEventListener("visibilitychange", () => {
  const v = document.getElementById("silk");
  if (!v || !v.getAttribute("src")) return;
  if (document.hidden) v.pause(); else if (document.body.classList.contains("w-silk")) v.play().catch(() => {});
});
