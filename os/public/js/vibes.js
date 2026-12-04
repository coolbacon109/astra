// A little box of dots that cannot get out, bouncing harder when music plays.
import { h } from "./util.js";

export function dots(music, count = 34) {
  const cv = h("canvas", { class: "vb", "aria-hidden": "true" });
  const ctx = cv.getContext("2d");
  const ds = Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random(), vx: (Math.random() - .5) * .5, vy: (Math.random() - .5) * .5, r: 2 + Math.random() * 3.2, ph: Math.random() * 6.28 }));
  let running = false, last = 0, beat = 0, energy = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function frame(now) {
    if (!cv.isConnected) { running = false; return; }
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
    const w = cv.clientWidth, hgt = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (!w || !hgt) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); }
    const on = music.playing && !reduce;
    // About 120 beats a minute. The page cannot hear the song, so the beat is a steady pulse.
    beat += dt * 2;
    const pulse = on ? Math.pow(Math.max(0, Math.sin(beat * Math.PI)), 6) : 0;
    energy += ((on ? 1 : .08) - energy) * Math.min(1, dt * 3);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    for (const d of ds) {
      // A kick on every beat: each dot shoves off in its own direction, then hits the wall.
      if (on && pulse > .9 && !d.kicked) { const a = Math.random() * 6.28, s = .5 + Math.random() * .9; d.vx += Math.cos(a) * s; d.vy += Math.sin(a) * s; d.kicked = true; }
      if (pulse < .3) d.kicked = false;
      const sp = .25 + energy * 1.1;
      d.x += d.vx * dt * sp * (320 / w); d.y += d.vy * dt * sp * (320 / hgt);
      if (d.x < 0) { d.x = 0; d.vx = Math.abs(d.vx); } else if (d.x > 1) { d.x = 1; d.vx = -Math.abs(d.vx); }
      if (d.y < 0) { d.y = 0; d.vy = Math.abs(d.vy); } else if (d.y > 1) { d.y = 1; d.vy = -Math.abs(d.vy); }
      const m = Math.hypot(d.vx, d.vy); if (m > 1.4) { d.vx *= 1.4 / m; d.vy *= 1.4 / m; } else if (m < .12) { d.vx += (Math.random() - .5) * .1; d.vy += (Math.random() - .5) * .1; }
      const r = d.r * (1 + pulse * .55 * energy);
      const px = 10 + d.x * (w - 20), py = 10 + d.y * (hgt - 20);
      ctx.globalAlpha = .45 + .55 * Math.min(1, energy);
      ctx.fillStyle = "#fff"; ctx.shadowColor = "#fff"; ctx.shadowBlur = on ? 10 + pulse * 14 : 0;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 6.2832); ctx.fill();
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  cv.kick = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } };
  return cv;
}
