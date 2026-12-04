// Wallpapers: the Silk video, canvas scenes that react to you, or any YouTube video.
import { $, h, reduce, store } from "./util.js";
import { embed, youtubeId } from "./embed.js";
import { music } from "./player.js";
import { perf } from "./perf.js";

export const WALLPAPERS = [["meteors", "Meteors"], ["silk", "Silk"], ["dusk", "Dusk"], ["void", "Void"], ["waves", "Waves"], ["constellation", "Webs"], ["grid", "Grid"], ["rain", "Rain"], ["contour", "Contour"]];

const canvas = $("scene"), g = canvas.getContext("2d");
let W = 0, H = 0, name = "meteors", frame = 0, energy = 0;
const mouse = { x: -999, y: -999, sx: -999, sy: -999 }, ripples = [];
let dots = [], drops = [], stars = [];
const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--acc").trim();

function size() {
  const r = perf.lite ? 1 : Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  sky = [];
  canvas.width = W * r; canvas.height = H * r;
  g.setTransform(r, 0, 0, r, 0, 0);
  const n = Math.min(perf.lite ? 60 : 150, Math.round((W * H) / (perf.lite ? 20000 : 11000)));
  dots = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .25, vy: (Math.random() - .5) * .25 }));
  stars = Array.from({ length: 150 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.2 + .3, p: Math.random() * 6.28 }));
  drops = Array.from({ length: Math.round(W / 11) }, (_, i) => ({ x: i * 11 + Math.random() * 8, y: Math.random() * H, v: 2 + Math.random() * 4, l: 10 + Math.random() * 26 }));
}
// Distance-based push from recent clicks.
const wave = (x, y, t) => ripples.reduce((sum, r) => {
  const age = (t - r.t) / 1000, d = Math.hypot(x - r.x, y - r.y) - age * 380;
  return sum + (Math.abs(d) < 60 ? Math.cos((d / 60) * 1.57) * Math.max(0, 1 - age / 2) : 0);
}, 0);

// Stars twinkle, lean away from the pointer and ripple when you click.
function starfield(t) {
  g.fillStyle = "#fff";
  for (const s of stars) {
    const depth = s.r * 9, w = wave(s.x, s.y, t);
    const x = s.x - (mouse.x < -900 ? 0 : (mouse.sx / W - .5) * depth), y = s.y - (mouse.y < -900 ? 0 : (mouse.sy / H - .5) * depth) - w * 10;
    g.globalAlpha = Math.min(1, (reduce ? .6 : .25 + .5 * Math.abs(Math.sin(t / 1800 + s.p))) + Math.abs(w) * .5 + energy * .2);
    g.beginPath(); g.arc(x, y, s.r * (1 + energy * .35 * Math.abs(Math.sin(t / 240 + s.p))), 0, 6.28); g.fill();
  }
}
// A night sky: slow twinkling stars and meteors that streak past. Clicking sends one your way.
let sky = [], rocks = [], nextRock = 0, skyAt = 0;
const clicks = [];
addEventListener("pointerdown", (e) => { if (!reduce && !document.body.classList.contains("locked")) clicks.push({ x: e.clientX, y: e.clientY }); });
function makeSky() {
  const n = Math.round(Math.min(perf.lite ? 120 : 260, (W * H) / 5500));
  sky = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() < .08 ? 1.7 : Math.random() * 1 + .35, p: Math.random() * 6.28, s: .6 + Math.random() * 1.6, z: .2 + Math.random() }));
}
function launch(x, y, big) {
  const a = (200 + Math.random() * 26) * Math.PI / 180, v = (big ? 1100 : 650) + Math.random() * 700;
  rocks.push({ x, y, vx: Math.cos(a) * v, vy: -Math.sin(a) * v, len: (big ? 260 : 110) + Math.random() * 190, w: big ? 2.4 : 1.2 + Math.random() * .8, life: 1 });
}
function meteors(t) {
  const dt = Math.min(.05, skyAt ? (t - skyAt) / 1000 : .016);
  skyAt = t;
  if (sky.length === 0 || sky[0].gen !== W) { makeSky(); sky[0].gen = W; }
  const px = mouse.x < 0 ? 0 : (mouse.sx / W - .5), py = mouse.y < 0 ? 0 : (mouse.sy / H - .5);
  g.fillStyle = "#fff";
  for (const s of sky) {
    g.globalAlpha = .25 + .75 * (.5 + .5 * Math.sin(t / 1000 * s.s + s.p)) * (s.r > 1.5 ? 1 : .85);
    const x = s.x * W - px * 18 * s.z, y = s.y * H - py * 12 * s.z;
    g.fillRect(x, y, s.r, s.r);
  }
  // New meteors come from the upper right and fall toward the lower left.
  nextRock -= dt * (1 + energy * 1.5);
  if (nextRock <= 0 && !reduce) {
    nextRock = (perf.lite ? 1.6 : .7) + Math.random() * (perf.lite ? 2.4 : 1.8);
    launch(W * (.25 + Math.random() * .85), -20 + Math.random() * H * .3, Math.random() < .12);
  }
  for (const c of clicks.splice(0, 3)) for (let i = 0; i < 2; i++) launch(Math.min(W + 40, c.x + 180 + i * 90), Math.max(-20, c.y - 200 - i * 70), false);
  g.lineCap = "round";
  for (let i = rocks.length - 1; i >= 0; i--) {
    const r = rocks[i];
    r.x += r.vx * dt; r.y += r.vy * dt; r.life -= dt * .38;
    if (r.life <= 0 || r.x < -r.len || r.y > H + r.len) { rocks.splice(i, 1); continue; }
    const k = Math.hypot(r.vx, r.vy), tx = r.x - r.vx / k * r.len, ty = r.y - r.vy / k * r.len;
    const grad = g.createLinearGradient(r.x, r.y, tx, ty);
    grad.addColorStop(0, "rgba(255,255,255,.95)"); grad.addColorStop(.35, "rgba(255,255,255,.35)"); grad.addColorStop(1, "rgba(255,255,255,0)");
    g.globalAlpha = Math.min(1, r.life * 2.4);
    g.strokeStyle = grad; g.lineWidth = r.w;
    g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(tx, ty); g.stroke();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(r.x, r.y, r.w * .9, 0, 6.283); g.fill();
  }
  g.globalAlpha = 1;
}

const scenes = {
  meteors,
  dusk: starfield,
  void(t, c) {
    starfield(t);
    g.strokeStyle = c; g.lineWidth = 1;
    const cx = W / 2, cy = H / 2, m = Math.min(W, H);
    for (let k = 0; k < 4; k++) {
      const p = ((t / 9000) + k / 4) % 1;
      g.globalAlpha = (1 - p) * .12;
      g.beginPath(); g.arc(cx, cy, m * (.08 + p * .42), 0, 6.28); g.stroke();
    }
  },
  waves(t, c) {
    // Layered dunes: each ridge is a soft fill with a thin bright edge.
    const step = perf.lite ? 20 : 12;
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= W + step; x += step) {
        const near = Math.exp(-(((x - mouse.sx) / 220) ** 2));
        const base = H * (.5 + k * .09);
        const y = base + Math.sin(x / (230 + k * 24) + t / (2600 - k * 150) + k * 1.3) * (22 + k * 5 + energy * 24)
          + near * (mouse.sy - base) * .18 - wave(x, base, t) * 30;
        g.lineTo(x, y);
      }
      g.lineTo(W, H); g.closePath();
      g.fillStyle = `rgba(255,255,255,${.012 + k * .014})`; g.globalAlpha = 1; g.fill();
      g.strokeStyle = c; g.globalAlpha = .1 + k * .06; g.lineWidth = 1; g.stroke();
    }
  },
  constellation(t, c) {
    for (const d of dots) {
      d.x = (d.x + d.vx * (1 + energy * 3) + W) % W;
      d.y = (d.y + d.vy * (1 + energy * 3) + H) % H;
      const push = wave(d.x, d.y, t);
      d.px = d.x + push * 14; d.py = d.y - push * 14;
    }
    g.strokeStyle = c; g.fillStyle = "#fff";
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i];
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j], d = Math.hypot(a.px - b.px, a.py - b.py);
        if (d < 105) { g.globalAlpha = (1 - d / 105) * .35; g.beginPath(); g.moveTo(a.px, a.py); g.lineTo(b.px, b.py); g.stroke(); }
      }
      const m = Math.hypot(a.px - mouse.sx, a.py - mouse.sy);
      if (m < 190) { g.globalAlpha = 1 - m / 190; g.beginPath(); g.moveTo(a.px, a.py); g.lineTo(mouse.sx, mouse.sy); g.stroke(); }
      g.globalAlpha = .75; g.fillRect(a.px - 1, a.py - 1, 2, 2);
    }
  },
  grid(t, c) {
    const step = 30;
    g.fillStyle = c;
    for (let x = step / 2; x < W; x += step) for (let y = step / 2; y < H; y += step) {
      const dx = x - mouse.sx, dy = y - mouse.sy, d = Math.hypot(dx, dy) || 1;
      const lens = Math.max(0, 1 - d / 170), w = wave(x, y, t);
      const beat = energy * Math.max(0, Math.sin(Math.hypot(x - W / 2, y - H / 2) / 70 - t / 220));
      const s = 1.6 + lens * 4.5 + Math.abs(w) * 4 + beat * 2.4;
      g.globalAlpha = Math.min(1, (.22 + lens * .75 + Math.abs(w) * .7 + beat * .4) * (1 - Math.min(.8, Math.hypot(x - W / 2, y - H / 2) / Math.hypot(W, H) * 1.3)));
      g.fillRect(x + (dx / d) * lens * 13 - s / 2, y + (dy / d) * lens * 13 - s / 2 - w * 9, s, s);
    }
  },
  rain(t, c) {
    g.strokeStyle = c; g.lineWidth = 1.2;
    const wind = mouse.x < 0 ? .6 : (mouse.sx / W - .5) * 5;
    for (const d of drops) {
      d.y += d.v * (1 + energy * .8); d.x = (d.x + wind + W) % W;
      if (d.y > H) d.y = -d.l;
      // The pointer works like an umbrella.
      if (Math.hypot(d.x - mouse.sx, d.y - mouse.sy) < 90 && d.y < mouse.sy) continue;
      g.globalAlpha = .15 + d.v / 11;
      g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - wind * d.l / d.v, d.y - d.l); g.stroke();
    }
  },
  contour(t, c) {
    g.strokeStyle = c; g.lineWidth = 1.1;
    const cx = W * .62 + (mouse.x < 0 ? 0 : (mouse.sx - W / 2) * .12), cy = H * .55 + (mouse.y < 0 ? 0 : (mouse.sy - H / 2) * .12);
    for (let k = 1; k < 26; k++) {
      g.beginPath();
      for (let a = 0; a <= 6.30; a += .07) {
        const base = k * Math.max(W, H) / 30;
        const x0 = cx + Math.cos(a) * base, y0 = cy + Math.sin(a) * base * .72;
        const rr = base + Math.sin(a * 3 + t / 2600 + k * .35) * (9 + k * 1.6) + Math.cos(a * 5 - t / 3300 + k * .2) * 8 + wave(x0, y0, t) * 22 + energy * Math.sin(a * 9 + t / 200) * 5;
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * .72;
        a ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.globalAlpha = Math.max(.07, .55 - k * .018); g.stroke();
    }
  },
};

let lastDraw = 0;
function draw(t) {
  // Lite: about 30 frames a second, and nothing while the tab is hidden.
  if (!reduce && scenes[name] && (document.hidden || (perf.lite && t - lastDraw < 30))) { frame = requestAnimationFrame(draw); return; }
  lastDraw = t;
  g.globalAlpha = 1;
  g.clearRect(0, 0, W, H);
  mouse.sx += (mouse.x - mouse.sx) * .12; mouse.sy += (mouse.y - mouse.sy) * .12;
  energy += ((music.playing ? 1 : 0) - energy) * .03; // livelier while music plays
  while (ripples.length && t - ripples[0].t > 2000) ripples.shift();
  scenes[name]?.(t, accent());
  if (!reduce && scenes[name]) frame = requestAnimationFrame(draw);
}

function youtubeLayer(id) {
  const box = $("ytbg");
  box.replaceChildren();
  if (!id) return;
  const q = new URLSearchParams({ autoplay: "1", mute: "1", controls: "0", loop: "1", playlist: id, playsinline: "1", rel: "0", disablekb: "1", iv_load_policy: "3" });
  const f = embed(`https://www.youtube-nocookie.com/embed/${id}?${q}`, "Video wallpaper", "ytframe");
  f.tabIndex = -1;
  box.append(f);
}

export function setWallpaper(value) {
  const yt = value.startsWith("yt:") ? value.slice(3) : null;
  name = yt ? "youtube" : WALLPAPERS.some(([v]) => v === value) ? value : "meteors";
  store.set("wp", yt ? "yt:" + yt : name);
  for (const c of [...document.body.classList]) if (c.startsWith("w-")) document.body.classList.remove(c);
  document.body.classList.add("w-" + name);
  youtubeLayer(yt && /^[\w-]{11}$/.test(yt) ? yt : null);
  if (name === "silk" && !reduce && !perf.lite && ($("silk").getAttribute("src") || ($("silk").src = "/media/silk.mp4"))) $("silk").play().catch(() => {}); else $("silk").pause();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}

export function wallpaperPicker(refresh) {
  const current = store.get("wp", "meteors");
  const input = h("input", { class: "field", placeholder: "Paste a YouTube link", "aria-label": "YouTube video for wallpaper" });
  const err = h("small", { class: "muted" }, current.startsWith("yt:") ? "Using a YouTube video, muted and looped." : "");
  return [
    h("div", { class: "walls" }, WALLPAPERS.map(([v, label]) => h("button", { class: "wall wall-" + v + (v === current ? " sel" : ""),
      onclick: (e) => { e.stopPropagation(); setWallpaper(v); refresh(); } }, h("span", {}, label)))),
    h("form", { class: "yt-wall", onsubmit: (e) => {
      e.preventDefault();
      const id = youtubeId(input.value);
      if (!id) return (err.textContent = "That doesn't look like a YouTube video link.");
      setWallpaper("yt:" + id); refresh();
    } }, input, h("button", { class: "btn" }, "Set")), err,
  ];
}

addEventListener("pointermove", (e) => { if (mouse.x < -900) { mouse.sx = e.clientX; mouse.sy = e.clientY; } mouse.x = e.clientX; mouse.y = e.clientY; });
document.documentElement.addEventListener("pointerleave", () => { mouse.x = mouse.y = mouse.sx = mouse.sy = -999; });
addEventListener("pointerdown", (e) => { if (!reduce) ripples.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (ripples.length > 6) ripples.shift(); });
addEventListener("resize", () => { size(); if (reduce) requestAnimationFrame(draw); });
size();

perf.onChange = () => { size(); if (name === "silk") { if (!perf.lite) $("silk").play().catch(() => {}); } };
