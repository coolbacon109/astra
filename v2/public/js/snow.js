// Astra Winter Snowfall - one lightweight canvas layer inside #bgStage.
// Capped DPR + ~30fps throttle, auto-pauses when hidden or browsing, and respects
// prefers-reduced-motion / saveData.

let snowExternalPaused = false;
let snowPauseListeners = [];

export function setSnowPaused(paused) {
  snowExternalPaused = !!paused;
  for (const fn of snowPauseListeners) {
    try { fn(snowExternalPaused); } catch {}
  }
}

export function startSnowfall() {
  const stage = document.getElementById('bgStage');
  if (!stage || stage.querySelector('.snow-canvas')) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (navigator.connection && navigator.connection.saveData) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  stage.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); return; }

  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let w = 0;
  let h = 0;
  let flakes = [];
  let rafId = 0;
  let running = !snowExternalPaused && !document.hidden;
  let last = performance.now();

  function makeFlake(fromTop) {
    return {
      x: Math.random() * w,
      y: fromTop ? -10 - Math.random() * 20 : Math.random() * h,
      r: 0.9 + Math.random() * 2.1,
      a: 0.22 + Math.random() * 0.56,
      vy: 16 + Math.random() * 46,
      vx: -10 + Math.random() * 24,
      swayAmp: 8 + Math.random() * 16,
      phase: Math.random() * Math.PI * 2,
      swayFreq: 0.4 + Math.random() * 0.9
    };
  }

  function resize() {
    w = stage.clientWidth;
    h = stage.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(55, Math.max(28, (w * h) / 36000)));
    flakes = Array.from({ length: count }, () => makeFlake(false));
  }

  function syncRunning() {
    const shouldRun = !document.hidden && !snowExternalPaused;
    if (shouldRun && !running) {
      running = true;
      last = performance.now();
      rafId = requestAnimationFrame(tick);
    } else if (!shouldRun && running) {
      running = false;
      cancelAnimationFrame(rafId);
    }
  }

  function tick(now) {
    if (!running) return;
    if (now - last < 30) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.06, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    for (const f of flakes) {
      f.phase += f.swayFreq * dt;
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(f.phase) * f.swayAmp) * dt;
      if (f.y > h + 12) Object.assign(f, makeFlake(true));
      if (f.x < -14) f.x = w + 12;
      else if (f.x > w + 14) f.x = -12;
      ctx.globalAlpha = f.a * (0.72 + 0.28 * Math.sin(f.phase * 2));
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    rafId = requestAnimationFrame(tick);
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', syncRunning);
  snowPauseListeners.push(syncRunning);

  if (running) rafId = requestAnimationFrame(tick);
}
