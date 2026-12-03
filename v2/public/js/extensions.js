// Astra Extensions: Volume Booster (Music + Proxy Frames), Force Dark Mode, Ad Shield, FPS HUD
import { setMusicBooster } from '/js/music-engine.js';

const DEFAULT_EXT = {
  volumeBoost: 100,
  bassBoost: false,
  forceDark: false,
  adShield: false,
  fpsHud: false,
  allowCopy: false,
  customExts: []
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

  // 2b. Unlock Copy & Right-Click
  syncStyleTag(
    doc,
    'astra-ext-allowcopy',
    extState.allowCopy,
    '*,*::before,*::after{user-select:text!important;-webkit-user-select:text!important;}'
  );
  if (extState.allowCopy && !doc.__astraCopyUnlocked) {
    doc.__astraCopyUnlocked = true;
    ['copy', 'cut', 'paste', 'contextmenu', 'selectstart'].forEach((evName) => {
      doc.addEventListener(evName, (ev) => ev.stopPropagation(), true);
    });
  }

  // 2c. Custom User Extensions (JS / CSS)
  const customList = Array.isArray(extState.customExts) ? extState.customExts : [];
  customList.forEach((ext) => {
    if (!ext || !ext.id) return;
    if (ext.kind === 'css') {
      syncStyleTag(doc, `astra-cext-${ext.id}`, !!ext.enabled, String(ext.code || ''));
    } else if (ext.kind === 'js' && ext.enabled) {
      const runKey = `__astraCextRan_${ext.id}`;
      if (!doc[runKey]) {
        doc[runKey] = true;
        try {
          const sEl = doc.createElement('script');
          sEl.textContent = `(function(){try{\n${String(ext.code || '')}\n}catch(e){console.warn('[astra-ext]',e);}})();`;
          (doc.head || doc.documentElement).appendChild(sEl);
        } catch {}
      }
    }
  });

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
    fpsHud: !!next.fpsHud,
    allowCopy: !!next.allowCopy,
    customExts: Array.isArray(next.customExts) ? next.customExts.slice(0, 20) : []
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
            <div class="ext-card-title">Volume Booster</div>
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
          <div class="ext-card-title">Force Dark Mode</div>
          <div class="ext-card-sub">Invert bright white sites inside the proxy</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extDarkChk" ${s.forceDark ? 'checked' : ''} />
      </label>

      <label class="ext-card ext-toggle-card">
        <div>
          <div class="ext-card-title">Ad &amp; Popup Shield</div>
          <div class="ext-card-sub">Hide ad banners &amp; tracking frames in pages</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extAdChk" ${s.adShield ? 'checked' : ''} />
      </label>

      <label class="ext-card ext-toggle-card">
        <div>
          <div class="ext-card-title">FPS &amp; Boost HUD</div>
          <div class="ext-card-sub">Show live FPS &amp; volume boost overlay while browsing</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extHudChk" ${s.fpsHud ? 'checked' : ''} />
      </label>

      <label class="ext-card ext-toggle-card">
        <div>
          <div class="ext-card-title">Unlock Copy &amp; Right-Click</div>
          <div class="ext-card-sub">Re-enable text selection, copy &amp; context menu on sites</div>
        </div>
        <input type="checkbox" class="ext-switch" id="extCopyChk" ${s.allowCopy ? 'checked' : ''} />
      </label>

      <div class="ext-card" style="display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div>
            <div class="ext-card-title">Custom Extensions (Userscripts &amp; CSS)</div>
            <div class="ext-card-sub">Install your own JS or CSS extensions for proxied sites</div>
          </div>
          <button type="button" class="btn btn-accent" id="extAddOpenBtn" style="height:28px;padding:0 10px;font-size:11.5px;">+ Add</button>
        </div>
        <div id="extCustomList" style="display:flex;flex-direction:column;gap:6px;"></div>
        <form id="extAddForm" style="display:none;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--border-4);">
          <div style="display:flex;gap:8px;">
            <input type="text" id="extNewName" class="field-input" placeholder="Extension name (e.g. Auto Skip)" style="flex:1;height:30px;font-size:12px;" required />
            <select id="extNewKind" class="field-input" style="width:86px;height:30px;font-size:12px;">
              <option value="js">JS</option>
              <option value="css">CSS</option>
            </select>
          </div>
          <textarea id="extNewCode" class="field-input" rows="3" placeholder="Paste JavaScript or CSS..." style="width:100%;padding:8px;font-family:var(--font-mono);font-size:11.5px;resize:vertical;" required></textarea>
          <div style="display:flex;justify-content:flex-end;gap:6px;">
            <button type="button" class="btn" id="extAddCancelBtn" style="height:28px;font-size:11.5px;">Cancel</button>
            <button type="submit" class="btn btn-accent" style="height:28px;font-size:11.5px;">Install</button>
          </div>
        </form>
      </div>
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
    card.querySelector('#extCopyChk')?.addEventListener('change', (e) => {
      updateExtensions({ allowCopy: !!e.target.checked });
    });

    const customListEl = card.querySelector('#extCustomList');
    const addFormEl = card.querySelector('#extAddForm');
    const esc = (str) => String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const renderCustomExts = () => {
      const list = Array.isArray(extState.customExts) ? extState.customExts : [];
      if (!customListEl) return;
      if (!list.length) {
        customListEl.innerHTML = `<div style="font-size:11.5px;color:var(--text-muted);">No custom extensions installed yet.</div>`;
        return;
      }
      customListEl.innerHTML = list.map((ext) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:9px;background:var(--bg-2-base);border:1px solid var(--border-4);">
          <div style="min-width:0;flex:1;">
            <div style="font-size:12px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ext.name)}</div>
            <div style="font-size:10.5px;color:var(--text-muted);">${ext.kind === 'css' ? 'CSS Style' : 'JavaScript'}</div>
          </div>
          <input type="checkbox" class="ext-switch" data-cext-toggle="${esc(ext.id)}" ${ext.enabled ? 'checked' : ''} />
          <button type="button" class="btn" data-cext-del="${esc(ext.id)}" style="height:24px;padding:0 8px;font-size:11px;">Remove</button>
        </div>
      `).join('');
      customListEl.querySelectorAll('[data-cext-toggle]').forEach((chk) => {
        chk.onchange = () => {
          const id = chk.dataset.cextToggle;
          const next = (extState.customExts || []).map((x) => x.id === id ? { ...x, enabled: !!chk.checked } : x);
          updateExtensions({ customExts: next });
        };
      });
      customListEl.querySelectorAll('[data-cext-del]').forEach((btn) => {
        btn.onclick = () => {
          const id = btn.dataset.cextDel;
          const next = (extState.customExts || []).filter((x) => x.id !== id);
          updateExtensions({ customExts: next });
          renderCustomExts();
        };
      });
    };
    renderCustomExts();

    card.querySelector('#extAddOpenBtn')?.addEventListener('click', () => {
      if (addFormEl) addFormEl.style.display = addFormEl.style.display === 'none' ? 'flex' : 'none';
    });
    card.querySelector('#extAddCancelBtn')?.addEventListener('click', () => {
      if (addFormEl) addFormEl.style.display = 'none';
    });
    addFormEl?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = card.querySelector('#extNewName')?.value.trim();
      const kind = card.querySelector('#extNewKind')?.value === 'css' ? 'css' : 'js';
      const code = card.querySelector('#extNewCode')?.value || '';
      if (!name || !code.trim()) return;
      const next = [...(extState.customExts || []), { id: 'ce_' + Date.now().toString(36), name: name.slice(0, 40), kind, code: code.slice(0, 12000), enabled: true }];
      updateExtensions({ customExts: next });
      addFormEl.reset();
      addFormEl.style.display = 'none';
      renderCustomExts();
      if (showToast) showToast(`Installed ${name}`);
    });

    card.querySelector('#extResetBtn')?.addEventListener('click', () => {
      updateExtensions({ ...DEFAULT_EXT });
      syncPresetUi(100);
      const bass = card.querySelector('#extBassChk'); if (bass) bass.checked = false;
      const dark = card.querySelector('#extDarkChk'); if (dark) dark.checked = false;
      const ad = card.querySelector('#extAdChk'); if (ad) ad.checked = false;
      const hud = card.querySelector('#extHudChk'); if (hud) hud.checked = false;
      const copy = card.querySelector('#extCopyChk'); if (copy) copy.checked = false;
      renderCustomExts();
      if (showToast) showToast('Extensions reset');
    });
  });
}
