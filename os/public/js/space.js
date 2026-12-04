// The Web app's space scenery: a starfield, the orbiting shortcuts and the warp jump.
import { h, reduce } from "./util.js";

// Runs a frame loop for as long as the element is on the page.
function frames(el, draw) {
  let seen = false, waited = 0, last = performance.now();
  const tick = (now) => {
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (el.isConnected) {
      seen = true;
      if (el.offsetParent !== null && !document.hidden) draw(dt, now / 1000);
    } else if (seen || ++waited > 120) return;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function fit(canvas) {
  const d = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, hh = canvas.clientHeight;
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(hh * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(hh * d); }
  const g = canvas.getContext("2d");
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, w, hh);
  return { g, w, h: hh };
}

const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#a99cff";

// Stars drift with the pointer. Clicking empty sky sends a shooting star from that spot.
export function sky(area) {
  const canvas = h("canvas", { class: "br-sky", "aria-hidden": "true" });
  const stars = Array.from({ length: 150 }, (_, i) => ({ x: Math.random(), y: Math.random(), z: 1 + (i % 3), p: Math.random() * 6.3 }));
  const shots = [];
  let px = 0, py = 0, sx = 0, sy = 0, next = 2, color = accent(), checked = 0;
  const shoot = (x, y) => shots.push({ x, y, vx: -(260 + Math.random() * 240), vy: 110 + Math.random() * 150, life: 1 });
  area.addEventListener("pointermove", (e) => {
    const r = area.getBoundingClientRect();
    px = (e.clientX - r.left) / r.width - .5;
    py = (e.clientY - r.top) / r.height - .5;
  });
  area.addEventListener("pointerdown", (e) => {
    if (reduce || e.target.closest("button,input,form,.br-pop")) return;
    const r = area.getBoundingClientRect();
    for (let i = 0; i < 3; i++) shoot(e.clientX - r.left + i * 26, e.clientY - r.top - i * 14);
  });
  const draw = (dt, t) => {
    const { g, w, h: height } = fit(canvas);
    if (t - checked > 1) { color = accent(); checked = t; }
    sx += (px - sx) * Math.min(1, dt * 4);
    sy += (py - sy) * Math.min(1, dt * 4);
    for (const s of stars) {
      const x = ((((s.x * w - sx * s.z * 18 + (reduce ? 0 : t * s.z * 2.2)) % w) + w) % w);
      const y = s.y * height - sy * s.z * 12;
      g.globalAlpha = .22 + .5 * Math.abs(Math.sin(t * .8 + s.p)) * (s.z / 3);
      g.fillStyle = s.z === 3 && s.p > 3 ? color : "#fff";
      g.beginPath();
      g.arc(x, y, s.z * .48, 0, 6.3);
      g.fill();
    }
    if ((next -= dt) < 0) { shoot(w * (.4 + Math.random() * .7), Math.random() * height * .35); next = 2.5 + Math.random() * 4; }
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt * 1.1;
      if (s.life <= 0) { shots.splice(i, 1); continue; }
      const line = g.createLinearGradient(s.x, s.y, s.x - s.vx * .22, s.y - s.vy * .22);
      line.addColorStop(0, "#fff");
      line.addColorStop(1, "transparent");
      g.globalAlpha = Math.min(1, s.life * 1.6);
      g.strokeStyle = line;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(s.x - s.vx * .22, s.y - s.vy * .22);
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  if (reduce) new ResizeObserver(() => draw(0, 1)).observe(canvas);
  else frames(canvas, draw);
  return canvas;
}

// Shortcuts circle the sun on tilted orbits and slow down so you can catch them.
export function system(rings, sun, onPick) {
  const box = h("div", { class: "br-system" });
  const bodies = [];
  rings.forEach((ring, r) => {
    const [rx, ry] = [[25, 27], [43, 43]][r];
    box.append(h("div", { class: "br-ring", style: `width:${rx * 2}%;height:${ry * 2}%` }));
    ring.forEach(([name, url, hue, ringed], i) => {
      const el = h("button", { type: "button", class: "br-planet" + (ringed ? " ringed" : ""), style: `--h:${hue}`, "aria-label": name, onclick: () => onPick(url, el) },
        h("b", {}, name[0]), h("small", {}, name));
      bodies.push({ el, rx, ry, a: (6.283 / ring.length) * i + r * .9, speed: r ? -.11 : .19 });
      box.append(el);
    });
  });
  box.append(sun);
  let rate = 1, over = false, onPlanet = false;
  box.onpointerenter = () => (over = true);
  box.onpointerleave = () => (over = onPlanet = false);
  box.onpointerover = (e) => (onPlanet = !!e.target.closest(".br-planet"));
  const place = (dt) => {
    const want = onPlanet || box.querySelector(".br-planet:focus-visible") ? 0 : over ? .3 : 1;
    rate += (want - rate) * Math.min(1, dt * 7);
    for (const b of bodies) {
      b.a += b.speed * rate * dt;
      const near = (Math.sin(b.a) + 1) / 2; // 0 is the back of the orbit, 1 the front
      b.el.style.left = 50 + Math.cos(b.a) * b.rx + "%";
      b.el.style.top = 50 + Math.sin(b.a) * b.ry + "%";
      b.el.style.setProperty("--s", (.74 + near * .36).toFixed(3));
      b.el.style.zIndex = Math.sin(b.a) > 0 ? 3 : 1;
    }
  };
  place(0);
  if (!reduce) frames(box, place);
  return box;
}

// The jump to a new page: stars stretch past you until it has loaded.
export function warp(pane, label) {
  pane.querySelector(".br-warp")?.remove();
  if (reduce) return () => {};
  const canvas = h("canvas", { "aria-hidden": "true" });
  const el = h("div", { class: "br-warp" }, canvas, h("p", {}, label));
  pane.append(el);
  const color = accent(), began = performance.now();
  const stars = Array.from({ length: 220 }, () => ({ a: Math.random() * 6.283, d: Math.random(), v: .35 + Math.random() }));
  let speed = .15;
  frames(canvas, (dt) => {
    const { g, w, h: height } = fit(canvas);
    const reach = Math.hypot(w, height) / 2;
    speed = Math.min(2.4, speed + dt * 3.2);
    for (const s of stars) {
      const from = s.d;
      s.d += dt * speed * s.v * (.15 + s.d * 1.6);
      const x = Math.cos(s.a), y = Math.sin(s.a);
      g.strokeStyle = s.v > 1 ? color : "#fff";
      g.globalAlpha = Math.min(1, s.d * 2.2);
      g.lineWidth = .6 + s.d * 2;
      g.beginPath();
      g.moveTo(w / 2 + x * from * reach, height / 2 + y * from * reach);
      g.lineTo(w / 2 + x * (s.d + speed * .05) * reach, height / 2 + y * (s.d + speed * .05) * reach);
      g.stroke();
      if (s.d > 1) { s.d = Math.random() * .2; s.a = Math.random() * 6.283; }
    }
    g.globalAlpha = 1;
  });
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 450); }, Math.max(0, 850 - (performance.now() - began)));
  };
  setTimeout(end, 3500);
  return end;
}
