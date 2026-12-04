import { $, h, reduce, store } from "./util.js";
import { burst } from "./ui.js";
import { perf, setPerf, setShare, fullscreen } from "./perf.js";

export function desktopFx({ openApp, nextWallpaper, nextAccent }) {
  const locked = () => document.body.classList.contains("locked");
  const empty = (t) => t.classList?.contains("wp") || t === document.body || t.id === "windows";

  // Dock icons swell as the pointer gets close.
  const dock = $("dockApps");
  dock.addEventListener("pointermove", (e) => {
    if (reduce || perf.lite || e.pointerType !== "mouse" || innerWidth <= 700) return;
    for (const b of dock.children) {
      const r = b.getBoundingClientRect(), near = Math.max(0, 1 - Math.abs(e.clientX - r.left - r.width / 2) / 90);
      b.style.scale = 1 + near * .28;
    }
  });
  dock.addEventListener("pointerleave", () => { for (const b of dock.children) b.style.scale = ""; });

  // The dock shows a handful of apps at a time. The mouse wheel (or a swipe) slides through the rest.
  dock.addEventListener("wheel", (e) => {
    if (dock.scrollWidth <= dock.clientWidth) return;
    e.preventDefault();
    dock.scrollBy({ left: Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX });
  }, { passive: false });
  const edges = () => {
    dock.classList.toggle("more-l", dock.scrollLeft > 4);
    dock.classList.toggle("more-r", dock.scrollLeft + dock.clientWidth < dock.scrollWidth - 4);
  };
  dock.addEventListener("scroll", edges, { passive: true });
  addEventListener("resize", edges);
  setTimeout(edges, 400);
  // One label that follows the hovered icon, because the scrolling strip would clip a label inside it.
  const label = h("div", { class: "dock-tip" });
  document.body.append(label);
  dock.addEventListener("pointerover", (e) => {
    const b = e.target.closest?.("button[data-label]");
    if (!b || e.pointerType === "touch") return;
    const r = b.getBoundingClientRect();
    label.textContent = b.dataset.label;
    label.style.left = r.left + r.width / 2 + "px";
    label.style.top = r.top - 12 + "px";
    label.classList.add("on");
  });
  dock.addEventListener("pointerout", () => label.classList.remove("on"));
  dock.addEventListener("pointerdown", () => label.classList.remove("on"));

  function shootingStar() {
    if (reduce || perf.lite || document.hidden) return;
    const s = h("i", { class: "shoot", style: `left:${20 + Math.random() * 75}%;top:${4 + Math.random() * 30}%` });
    document.body.append(s);
    setTimeout(() => s.remove(), 1400);
  }
  (function schedule() { setTimeout(() => { shootingStar(); schedule(); }, 5000 + Math.random() * 9000); })();

  // The clock drifts against the pointer for a bit of depth.
  addEventListener("pointermove", (e) => {
    if (reduce || perf.lite || e.pointerType !== "mouse") return;
    document.querySelector(".desk-clock").style.translate = `${(e.clientX / innerWidth - .5) * -14}px ${(e.clientY / innerHeight - .5) * -10}px`;
  });

  let menu;
  const shut = () => { menu?.remove(); menu = null; };
  addEventListener("pointerdown", (e) => {
    if (menu && !menu.contains(e.target)) shut();
    if (!locked() && e.button === 0 && empty(e.target)) burst(e.clientX, e.clientY, 7);
  });
  const show = (e, items) => {
    shut();
    menu = h("div", { class: "menu" }, ...items.map((it) => it === "-" ? h("hr") : h("button", { onclick: () => { shut(); it[1](); } }, it[0])));
    document.body.append(menu);
    menu.style.left = Math.max(8, Math.min(e.clientX, innerWidth - menu.offsetWidth - 16)) + "px";
    menu.style.top = Math.max(8, Math.min(e.clientY, innerHeight - menu.offsetHeight - 16)) + "px";
  };
  addEventListener("contextmenu", (e) => {
    if (locked() || !empty(e.target)) return;
    e.preventDefault();
    show(e, [
      ["new note", () => openApp("notes")], ["open chat", () => openApp("chat")], "-",
      ["next wallpaper", nextWallpaper], ["next accent", nextAccent], "-",
      [perf.share ? "screen share mode: on" : "screen share mode: off", () => setShare(!perf.share)],
      [document.fullscreenElement ? "exit full screen" : "full screen", fullscreen],
      [perf.lite ? "full effects" : "lite mode (faster)", () => setPerf(perf.lite ? "full" : "lite")],
      ["make a wish", () => { for (let i = 0; i < 9; i++) setTimeout(shootingStar, i * 130); }],
    ]);
  });
  addEventListener("keydown", (e) => e.key === "Escape" && shut());
}
