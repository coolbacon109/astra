// Shared pieces so every app looks and moves the same way.
import { h, reduce } from "./util.js";
import { perf } from "./perf.js";

export const message = (text, art = "•") => h("div", { class: "empty" }, h("div", { class: "float" }, art), h("p", { class: "muted" }, text));
export const skeleton = (n = 12) => h("div", { class: "posters", "aria-label": "Loading" }, Array.from({ length: n }, (_, i) => h("div", { class: "skel", style: `--i:${i}` })));

// A row of pill buttons with a highlight that slides to the chosen one.
export function chips(options, onPick) {
  const glide = h("i", { class: "glide" });
  const row = h("div", { class: "pills" }, glide);
  let active;
  const move = (b) => { glide.style.width = b.offsetWidth + "px"; glide.style.translate = b.offsetLeft + "px 0"; };
  const choose = (b) => { active?.classList.remove("on"); (active = b).classList.add("on"); move(b); };
  options.forEach(([label, value], i) => {
    const b = h("button", { type: "button", onclick: () => { choose(b); onPick(value); } }, label);
    row.append(b);
    if (i === 0) requestAnimationFrame(() => !active && choose(b));
  });
  new ResizeObserver(() => active && move(active)).observe(row);
  return row;
}

// Cards lean toward the pointer, with a glare that follows it.
export function tilt(el) {
  if (reduce) return el;
  el.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--rx", (0.5 - y) * 16 + "deg");
    el.style.setProperty("--ry", (x - 0.5) * 18 + "deg");
    el.style.setProperty("--gx", x * 100 + "%");
    el.style.setProperty("--gy", y * 100 + "%");
  });
  el.addEventListener("pointerleave", () => { el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); });
  return el;
}

export function burst(x, y, count = 10, glyph = "•") {
  if (reduce) return;
  if (perf.lite) count = Math.min(count, 4);
  for (let i = 0; i < count; i++) {
    const s = h("span", { class: "spark", style: `left:${x}px;top:${y}px` }, glyph);
    document.body.append(s);
    const a = (i / count) * 6.283 + Math.random(), d = 35 + Math.random() * 60;
    s.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
      { transform: `translate(${Math.cos(a) * d - 8}px,${Math.sin(a) * d - 8}px) scale(.2) rotate(180deg)`, opacity: 0 }],
      { duration: 550 + Math.random() * 300, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => s.remove();
  }
}
