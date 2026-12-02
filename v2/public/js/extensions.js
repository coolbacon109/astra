// Astra Extensions: Volume Booster (Music + Proxy Frames), Force Dark Mode, Ad Shield, FPS HUD
import { setMusicBooster } from '/js/music-engine.js';

const DEFAULT_EXT = {
  volumeBoost: 100,
  bassBoost: false,
  forceDark: false,
  adShield: false,
  fpsHud: false
};

let extState = { ...DEFAULT_EXT };
const boundMedia = new WeakMap();
let frameObserver = null;
let observedDoc = null;
let hudRafId = 0;

export function getExtensions() {
  return { ...extState };
}

function updateBadge() {
  const btn = document.getElementById('extensionsBtn');
  if (!btn) return;
  const activeCount =
    (extState.volumeBoost !== 100 ? 1 : 0) +
    (extState.bassBoost ? 1 : 0) +
    (extState.forceDark ? 1 : 0) +
    (extState.adShield ? 1 : 0) +
    (extState.fpsHud ? 1 : 0);
  btn.classList.toggle('ext-active', activeCount > 0);
  btn.dataset.badge = extState.volumeBoost !== 100 ? `${extState.volumeBoost}%` : (activeCount > 0 ? String(activeCount) : '');
}

function applyBoostToMedia(el, win) {
  if (!el || !win) return;
  try {
    let rec = boundMedia.get(el);
    if (!rec) {
      if (extState.volumeBoost === 100 && !extState.bassBoost) return;
      const Ctx = win.AudioContext || win.webkitAudioContext || window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const src = ctx.createMediaElementSource(el);
      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 140;
      bass.gain.value = 0;
      const gain = ctx.createGain();
      gain.gain.value = 1;
      src.connect(bass);
      bass.connect(gain);
      gain.connect(ctx.destination);
      rec = { ctx, gain, bass };
      boundMedia.set(el, rec);
    }
    if (rec.ctx.state === 'suspended') rec.ctx.resume().catch(() => {});
    rec.gain.gain.value = Math.max(0, Math.min(4, extState.volumeBoost / 100));
    rec.bass.gain.value = extState.bassBoost ? 6.5 : 0;
  } catch {}
}

function syncStyleTag(doc, id, enabled, cssText) {
  if (!doc || !doc.head) return;
  let el = doc.getElementById(id);
  if (enabled) {
    if (!el) {
      el = doc.createElement('style');
      el.id = id;
      doc.head.appendChild(el);
    }
    if (el.textContent !== cssText) el.textContent = cssText;
  } else if (el) {
    el.remove();
  }
}

export function applyExtensionsToFrame(frame) {
  if (!frame) return;
  let doc = null;
  let win = null;
  try {
    doc = frame.contentDocument;
    win = frame.contentWindow;
  } catch {
    return;
  }
  if (!doc || !doc.documentElement) return;

  // 1. Force Dark Mode
  syncStyleTag(
    doc,
    'astra-ext-dark',
    extState.forceDark,
    'html{filter:invert(0.92) hue-rotate(180deg)!important;background:#111!important;}img,video,canvas,picture,svg,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important;}'
  );

  // 2. Ad & Popup Shield
  syncStyleTag(
    doc,
    'astra-ext-adshield',
    extState.adShield,
    'ins.adsbygoogle,[id*="google_ads"],[id*="ad-banner"],[class*="ad-banner"],[class*="sponsored-card"],iframe[src*="doubleclick"],iframe[src*="googlesyndication"]{display:none!important;visibility:hidden!important;}'
  );

  // 3. Volume Booster + Bass Boost on all <audio> and <video>
  const mediaEls = doc.querySelectorAll('audio, video');
  mediaEls.forEach((m) => applyBoostToMedia(m, win));

  // Watch dynamically inserted media elements inside the same document
  if (observedDoc !== doc) {
    if (frameObserver) { try { frameObserver.disconnect(); } catch {} }
    observedDoc = doc;
    if (typeof MutationObserver === 'function') {
      frameObserver = new MutationObserver(() => {
        if (extState.volumeBoost === 100 && !extState.bassBoost) return;
        try {
          doc.querySelectorAll('audio, video').forEach((m) => applyBoostToMedia(m, win));
        } catch {}
      });
      frameObserver.observe(doc.documentElement, { childList: true, subtree: true });
    }
  }
}

function updateHud() {
  const wrap = document.getElementById('browseFrameWrap');
  if (!wrap) return;
  let hud = document.getElementById('astraExtHud');
  if (!extState.fpsHud) {
    if (hud) hud.remove();
    if (hudRafId) { cancelAnimationFrame(hudRafId); hudRafId = 0; }
    return;
  }
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'astraExtHud';
    hud.className = 'astra-ext-hud';
    wrap.appendChild(hud);
  }
  if (!hudRafId) {
    let frames = 0;
    let last = performance.now();
    const tick = (now) => {
      if (!extState.fpsHud) { hudRafId = 0; return; }
      frames += 1;
      if (now - last >= 600) {
        const fps = Math.round((frames * 1000) / (now - last));
        const boostLabel = extState.volumeBoost !== 100 ? ` · ${extState.volumeBoost}% Vol` : '';
        if (hud) hud.textContent = `${fps} FPS${boostLabel}`;
        frames = 0;
        last = now;
      }
      hudRafId = requestAnimationFrame(tick);
    };
    hudRafId = requestAnimationFrame(tick);
  }
}

export function applyAllExtensions(frame) {
  setMusicBooster(extState.volumeBoost, extState.bassBoost);
  updateBadge();
  updateHud();
  if (frame) applyExtensionsToFrame(frame);
}

export function hydrateExtensions(next) {
  if (!next || typeof next !== 'object') return;
  extState = {
    volumeBoost: Math.min(400, Math.max(0, Number(next.volumeBoost ?? 100) || 100)),
    bassBoost: !!next.bassBoost,
    forceDark: !!next.forceDark,
    adShield: !!next.adShield,
    fpsHud: !!next.fpsHud
  };
  applyAllExtensions(document.getElementById('browserFrame'));
}

export function updateExtensions(patch, silent = false) {
  extState = {
    ...extState,
    ...patch,
    volumeBoost: Math.min(400, Math.max(0, Number((patch && patch.volumeBoost !== undefined ? patch.volumeBoost : extState.volumeBoost)) || 0))
  };
  applyAllExtensions(document.getElementById('browserFrame'));
  if (!silent) {
    try { window.dispatchEvent(new CustomEvent('astra:sync-dirty')); } catch {}
  }
  try { window.dispatchEvent(new CustomEvent('astra:extensions-changed', { detail: getExtensions() })); } catch {}
}

export function openExtensionsModal({ openModal, closeModal, showToast }) {
  const s = getExtensions();
  openModal(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
      <div>
        <div style="font-size:17px;font-weight:800;color:var(--bright-text);">Extensions</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">Synced across your devices • Works in Music &amp; Browse</div>
      </div>
      <button type="button" class="tb-icon-btn" id="extCloseBtn">✕</button>
    </div>

    <div class="ext-list">
      <div class="ext-card ext-card-boost">
        <div class="ext-card-head">
          <div>
            <div class="ext-card-title">🔊 Volume Booster</div>
            <div class="ext-card-sub">Boost audio up to 400% on Music &amp; proxied sites</div>
          </div>
          <span class="ext-boost-pill" id="extBoostReadout">${s.volumeBoost}%</span>
        </div>
        <input type="range" class="music-range" id="extBoostRange" min="0" max="400" step="10" value="${s.volumeBoost}" style="width:100%;margin-top:10px;" />
        <div class="ext-preset-row">
          ${[100, 150, 200, 300, 400].map((v) => `<button type="button" class="btn ext-preset-btn ${s.volumeBoost === v ? 'btn-accent' : ''}" data-boost="${v}">${v}%</button>`).join('')}
          <label class="ext-inline-toggle">
            <input type="checkbox" id="extBassChk" ${s.bassBoost ? 'checked' : ''} />
            <span>Bass Boost</span>
          </label>
        </div>
      </div>

      <label class="ext-card ext-toggle-card">
        <div>
          <div class="ext-card-title">🌙 Force Dark Mode</div>
          <div class="ext-card-sub">Invert bright white sites inside the proxy</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extDarkChk" ${s.forceDark ? 'checked' : ''} />
      </label>

      <label class="ext-card ext-toggle-card">
        <div>
          <div class="ext-card-title">🛡️ Ad &amp; Popup Shield</div>
          <div class="ext-card-sub">Hide ad banners &amp; tracking frames in pages</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extAdChk" ${s.adShield ? 'checked' : ''} />
      </label>

      <label class="ext-card ext-toggle-card">
        <div>
          <div class="ext-card-title">📊 FPS &amp; Boost HUD</div>
          <div class="ext-card-sub">Show live FPS &amp; volume boost overlay while browsing</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extHudChk" ${s.fpsHud ? 'checked' : ''} />
      </label>
    </div>

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
      <button type="button" class="btn" id="extResetBtn">Reset All</button>
      <button type="button" class="btn btn-accent" id="extDoneBtn">Done</button>
    </div>
  `, (card) => {
    card.querySelector('#extCloseBtn')?.addEventListener('click', closeModal);
    card.querySelector('#extDoneBtn')?.addEventListener('click', closeModal);

    const range = card.querySelector('#extBoostRange');
    const readout = card.querySelector('#extBoostReadout');
    const presetBtns = card.querySelectorAll('.ext-preset-btn');

    const syncPresetUi = (val) => {
      if (readout) readout.textContent = `${val}%`;
      if (range && Number(range.value) !== val) range.value = String(val);
      presetBtns.forEach((b) => b.classList.toggle('btn-accent', Number(b.dataset.boost) === val));
    };

    range?.addEventListener('input', () => {
      const val = Number(range.value) || 0;
      syncPresetUi(val);
      updateExtensions({ volumeBoost: val });
    });

    presetBtns.forEach((b) => {
      b.addEventListener('click', () => {
        const val = Number(b.dataset.boost) || 100;
        syncPresetUi(val);
        updateExtensions({ volumeBoost: val });
      });
    });

    card.querySelector('#extBassChk')?.addEventListener('change', (e) => {
      updateExtensions({ bassBoost: !!e.target.checked });
    });
    card.querySelector('#extDarkChk')?.addEventListener('change', (e) => {
      updateExtensions({ forceDark: !!e.target.checked });
    });
    card.querySelector('#extAdChk')?.addEventListener('change', (e) => {
      updateExtensions({ adShield: !!e.target.checked });
    });
    card.querySelector('#extHudChk')?.addEventListener('change', (e) => {
      updateExtensions({ fpsHud: !!e.target.checked });
    });

    card.querySelector('#extResetBtn')?.addEventListener('click', () => {
      updateExtensions({ ...DEFAULT_EXT });
      syncPresetUi(100);
      const bass = card.querySelector('#extBassChk'); if (bass) bass.checked = false;
      const dark = card.querySelector('#extDarkChk'); if (dark) dark.checked = false;
      const ad = card.querySelector('#extAdChk'); if (ad) ad.checked = false;
      const hud = card.querySelector('#extHudChk'); if (hud) hud.checked = false;
      if (showToast) showToast('Extensions reset');
    });
  });
}
