// Pre-warmed Scramjet + Ultraviolet Proxy Runtime, Watchdog Fallback, Identity Spoof & Account Cookie Vault Sync
let scramjetController = null;
let scramjetFrame = null;
let bareMuxConn = null;
let runtimeReadyPromise = null;
let frameWatchdogTimer = null;

/* Scramjet 3 (3.0.0-alpha) runs beside the 1.x engine rather than replacing it.
 * 1.x cannot hydrate YouTube or TikTok — the rewriter changed between majors and
 * those two are its worst case — so anything that needs them is sent here. The
 * controller is per-tab: it mints a prefix of /sj3/<id>/ and the service worker
 * only claims paths under it, which is why both engines can live in one SW. */
let scramjet3 = null;
let scramjet3Promise = null;
let astraosState = null;

function loadClassicScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-astra-src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.dataset.astraSrc = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function initAstraOsRuntime(cfg) {
  const base = String(cfg.base || '').replace(/\/+$/, '');
  const token = String(cfg.token || '');
  if (!base || !token) return false;

  // Ensure /controller/controller.api.js is loaded for Scramjet 2's $scramjetController
  await loadClassicScript('/controller/controller.api.js');
  if (!window.$scramjetController || typeof window.$scramjetController.Controller !== 'function') {
    throw new Error('AstraOS Scramjet 2 controller API unavailable');
  }

  let sw = null;
  if (navigator.serviceWorker?.register) {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    if (reg.active) {
      try { reg.update().catch(() => {}); } catch {}
    } else {
      try { await reg.update(); } catch {}
    }
    if (reg.waiting) {
      try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch {}
    }
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      try { reg.active?.postMessage('astra:claim'); } catch {}
      await new Promise((r) => {
        navigator.serviceWorker.addEventListener('controllerchange', r, { once: true });
        setTimeout(r, 2000);
      });
    }
    sw = navigator.serviceWorker.controller || reg.active;
  }
  if (!sw) throw new Error('no service worker for AstraOS proxy');

  const baseUrl = new URL(base);
  const wsProto = baseUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  const websocket = `${wsProto}//${baseUrl.host}/wisp/?token=${encodeURIComponent(token)}`;
  const { default: AstraTransport2 } = await import(`${base}/astra-transport2.mjs`);
  const transport = new AstraTransport2({
    base,
    token,
    websocket,
    mode: 'server'
  });
  if (typeof transport.init === 'function') await transport.init();

  const controller = new window.$scramjetController.Controller({
    serviceworker: sw,
    transport,
    config: {
      scramjetPath: '/scram2/scramjet.js',
      wasmPath: '/scram2/scramjet.wasm',
      injectPath: '/controller/controller.inject.js'
    }
  });
  await controller.wait();
  astraosState = { base, token, controller, frames: new WeakMap(), ready: true };
  window.__astraOsProxy = astraosState;
  return true;
}

export const proxyPrefs = {
  engine: 'scramjet', // scramjet is always primary default
  transport: 'libcurl', // libcurl (stable with astra3 patch) | epoxy
  adblock: true,
  identityMode: 'mirror', // mirror | disguise
  devicePreset: 'default',
  customUa: ''
};

export const DEVICE_UA_PRESETS = {
  default: { label: 'Browser Default (Mirror)', ua: '', platform: '', touch: 0 },
  'win-chrome': {
    label: 'Windows 11 Chrome',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    platform: 'Win32',
    touch: 0
  },
  'mac-safari': {
    label: 'macOS Safari',
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    platform: 'MacIntel',
    touch: 0
  },
  'iphone-ios': {
    label: 'iPhone (iOS 18)',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    touch: 5
  },
  'android-chrome': {
    label: 'Android Mobile Chrome',
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv81',
    touch: 5
  },
  'chromebook': {
    label: 'Chromebook ChromeOS',
    ua: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    platform: 'Linux x86_64',
    touch: 0
  }
};

export function isTikTokUrl(url) {
  try {
    const h = new URL(String(url)).hostname.toLowerCase();
    return h === 'tiktok.com' || h.endsWith('.tiktok.com') || h === 'tiktokv.com' || h.endsWith('.tiktokv.com');
  } catch {
    return /(?:^|\/\/|\.)tiktokv?\.com/i.test(String(url || ''));
  }
}

let navSeq = 0;
let activeLoadHandler = null;
// True while a 3.x navigation is in flight, so the blank intermediate document
// its frame loads first is not mistaken for the result.
let v3Pending = false;

// Per-URL hint WITHOUT mutating user's saved global engine preference!
export function resolveEngineForUrl(url, explicitOverride = null) {
  if (explicitOverride === 'scramjet' || explicitOverride === 'ultraviolet') return explicitOverride;
  // TikTok used to be pinned to Ultraviolet because Scramjet 1.x could not
  // hydrate it. 3.x can, so the pin only applies while 3.x is unavailable.
  if (isTikTokUrl(url) && !scramjet3) return 'ultraviolet';
  return proxyPrefs.engine === 'ultraviolet' ? 'ultraviolet' : 'scramjet';
}

export function createScramjetFrameFor(iframeEl) {
  if (!iframeEl || !scramjetController || typeof scramjetController.createFrame !== 'function') return null;
  try { return scramjetController.createFrame(iframeEl); } catch { return null; }
}

export function encodeXor(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    out += i % 2 === 1 ? String.fromCharCode(str.charCodeAt(i) ^ 2) : str[i];
  }
  return encodeURIComponent(out);
}

export function decodeProxyClientUrl(url) {
  const s = String(url || '').trim();
  if (!s) return s;
  try {
    if (astraosState?.ready && astraosState.controller) {
      if (typeof astraosState.controller.decodeUrl === 'function') {
        const dec = astraosState.controller.decodeUrl(s);
        if (/^https?:\/\//i.test(dec)) return dec;
      }
      if (astraosState.controller.prefix && s.includes(astraosState.controller.prefix) && astraosState.controller.codec?.decode) {
        const tail = (s.split(astraosState.controller.prefix)[1] || '').split('#')[0];
        const encoded = tail.includes('/') ? tail.slice(tail.indexOf('/') + 1) : tail;
        const dec = astraosState.controller.codec.decode(encoded);
        if (/^https?:\/\//i.test(dec)) return dec;
      }
    }
    if (scramjet3 && s.includes(scramjet3.prefix)) {
      // /sj3/<controllerId>/<frameId>/<encodedUrl> — the frame id is in the way.
      const tail = (s.split(scramjet3.prefix)[1] || '').split('#')[0];
      const encoded = tail.slice(tail.indexOf('/') + 1);
      const dec = scramjet3.codec.decode(encoded);
      if (/^https?:\/\//i.test(dec)) return dec;
    }
    if (/\/scramjet\//i.test(s) && scramjetController?.decodeUrl) {
      const dec = scramjetController.decodeUrl(s);
      if (/^https?:\/\//i.test(dec)) return dec;
    }
    if (/\/uv\/service\//i.test(s) && window.__uv$config?.decodeUrl) {
      const part = (s.split('/uv/service/')[1] || '').split('#')[0];
      const dec = window.__uv$config.decodeUrl(part);
      if (/^https?:\/\//i.test(dec)) return dec;
    }
  } catch {}
  return s;
}

export function syncIdentityToSw() {
  const ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!ctrl) return;
  const preset = DEVICE_UA_PRESETS[proxyPrefs.devicePreset] || DEVICE_UA_PRESETS.default;
  const ua = (proxyPrefs.devicePreset === 'custom' ? proxyPrefs.customUa : preset.ua) || '';
  const active = proxyPrefs.identityMode === 'disguise' && ua;
  ctrl.postMessage({
    type: 'astra-identity',
    mode: active ? 'disguise' : 'mirror',
    userAgent: active ? ua : '',
    platform: preset.platform || 'Win32',
    touchPoints: Number(preset.touch || 0)
  });
  ctrl.postMessage({ type: 'astra-adblock', enabled: !!proxyPrefs.adblock });
}

// A $scramjet IndexedDB without its 'config' store means Scramjet can never hand its config to the SW (pages then fall to the server-side fallback).
function healStaleScramjetDb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('$scramjet');
      let created = false;
      req.onupgradeneeded = () => { created = true; };
      req.onerror = () => resolve();
      req.onsuccess = () => {
        const db = req.result;
        const missing = created || !db.objectStoreNames.contains('config');
        db.close();
        if (!missing) return resolve();
        const del = indexedDB.deleteDatabase('$scramjet');
        del.onsuccess = del.onerror = del.onblocked = () => resolve();
      };
    } catch { resolve(); }
  });
}

/* The 3.x controller takes its transport directly instead of going through
 * bare-mux, and the SW only routes — the page does the fetching. So the
 * transport is built here, handed over, and `wait()` resolves once the worker
 * has answered the handshake. Without a transport the worker has no way to open
 * a connection and every request times out. */
export async function ensureScramjet3() {
  if (scramjet3) return scramjet3;
  if (scramjet3Promise) return scramjet3Promise;
  scramjet3Promise = (async () => {
    const api = window.$scramjetController;
    const core = window.$scramjet;
    if (!api || typeof api.Controller !== 'function') {
      throw new Error('scramjet 3 controller not loaded');
    }
    const reg = await navigator.serviceWorker.ready;
    const sw = navigator.serviceWorker.controller || reg.active;
    if (!sw) throw new Error('no service worker for scramjet 3');

    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const wisp = `${proto}${location.host}/wisp/`;
    const primaryUrl = proxyPrefs.transport === 'epoxy' ? '/epoxy3/index.mjs' : '/libcurl3/index.mjs';
    const fallbackUrl = proxyPrefs.transport === 'epoxy' ? '/libcurl3/index.mjs' : '/epoxy3/index.mjs';
    const initV3Transport = async (url) => {
      const mod = await import(url);
      const Transport = mod.default || mod.LibcurlClient || mod.EpoxyClient;
      const tp = new Transport({ wisp });
      for (let i = 0; i < 50; i++) {
        try {
          await tp.init();
          return tp;
        } catch (err) {
          if (!/wasm not loaded/i.test(String(err?.message || err))) throw err;
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      throw new Error('v3 transport wasm timeout');
    };
    let transport;
    try {
      transport = await initV3Transport(primaryUrl);
    } catch {
      transport = await initV3Transport(fallbackUrl);
    }

    const codec = {
      encode: (u) => encodeURIComponent(String(u)),
      decode: (s) => { try { return decodeURIComponent(String(s)); } catch { return String(s); } }
    };
    const controller = new api.Controller({
      serviceworker: sw,
      transport,
      config: {
        prefix: '/sj3/',
        scramjetPath: '/scram3/scramjet3.js',
        wasmPath: '/scram3/scramjet3.wasm',
        injectPath: '/scram3/controller3.inject.js',
        codec
      },
      scramjetConfig: core && core.defaultConfig ? { ...core.defaultConfig } : {}
    });
    await controller.wait();
    scramjet3 = { controller, prefix: controller.prefix || '/sj3/', codec };
    window.__astraScramjet3 = scramjet3;
    return scramjet3;
  })().catch((err) => {
    scramjet3Promise = null;
    console.warn('[astra] scramjet 3 unavailable', err);
    throw err;
  });
  return scramjet3Promise;
}

export async function ensureProxyRuntimeReady(browserFrameEl = null) {
  if (!runtimeReadyPromise) {
    runtimeReadyPromise = (async () => {
      try {
        try {
          const cfgRes = await fetch('/api/proxy/config', { credentials: 'same-origin' });
          if (cfgRes.ok) {
            const cfg = await cfgRes.json();
            if (cfg && cfg.backend === 'astraos' && cfg.base && cfg.token) {
              const ok = await initAstraOsRuntime(cfg);
              if (ok) return true;
            }
          }
        } catch (err) {
          console.warn('[astra] astraos proxy init failed, falling back to local', err);
          astraosState = null;
        }
        await healStaleScramjetDb();
        if (typeof $scramjetLoadController === 'function') {
          const { ScramjetController } = $scramjetLoadController();
          scramjetController = new ScramjetController({
            files: {
              wasm: '/scram/scramjet.wasm.wasm',
              all: '/scram/scramjet.all.js',
              sync: '/scram/scramjet.sync.js'
            },
            prefix: '/scramjet/'
          });
          window.__scramjet$controller = scramjetController;
          // init BEFORE the SW is registered: the SW opens the $scramjet DB without a schema, so if it wins the race the 'config' store never exists and init() throws forever.
          try { await scramjetController.init(); } catch (err) { console.warn('[astra] scramjet pre-init failed', err); }
        }
        if (navigator.serviceWorker?.register) {
          const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
          const pingSw = (sw) => new Promise((resolve) => {
            if (!sw) return resolve(false);
            let done = false;
            const t = setTimeout(() => { if (!done) { done = true; resolve(false); } }, 450);
            try {
              const mc = new MessageChannel();
              mc.port1.onmessage = (e) => {
                if (!done) { done = true; clearTimeout(t); resolve(!!(e.data && e.data.sw === 'proxy')); }
              };
              sw.postMessage({ type: 'astra-ping' }, [mc.port2]);
            } catch {
              if (!done) { done = true; clearTimeout(t); resolve(false); }
            }
          });
          const isProxySw = await pingSw(navigator.serviceWorker.controller || reg.active);
          if (!isProxySw) {
            try { await reg.update(); } catch {}
          } else if (reg.active) {
            try { reg.update().catch(() => {}); } catch {}
          }
          if (reg.waiting) {
            try { reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch {}
          }
          await navigator.serviceWorker.ready;
          if (!navigator.serviceWorker.controller || !isProxySw) {
            try { reg.active?.postMessage({ type: 'CLAIM_CLIENTS' }); } catch {}
            await new Promise((r) => {
              navigator.serviceWorker.addEventListener('controllerchange', r, { once: true });
              setTimeout(r, 2000);
            });
          }
          if (scramjetController) await scramjetController.init();
          syncIdentityToSw();
        }
        if (window.BareMux?.BareMuxConnection) {
          bareMuxConn = new window.BareMux.BareMuxConnection('/baremux/worker.js');
          const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
          const wispUrl = `${proto}${location.host}/wisp/`;
          const target = proxyPrefs.transport === 'libcurl' ? '/libcurl/index.mjs?v=astra3' : '/epoxy/index.mjs';
          const fallback = proxyPrefs.transport === 'libcurl' ? '/epoxy/index.mjs' : '/libcurl/index.mjs?v=astra3';
          try {
            await bareMuxConn.setTransport(target, [{ wisp: wispUrl }]);
          } catch {
            await bareMuxConn.setTransport(fallback, [{ wisp: wispUrl }]);
          }
        }
        // Warm Scramjet 3 in the background for TikTok without blocking 1.x/UV startup.
        ensureScramjet3().catch(() => {});
        return true;
      } catch {
        runtimeReadyPromise = null;
        return false;
      }
    })();
  }
  const ok = await runtimeReadyPromise;
  if (browserFrameEl && scramjetController && !scramjetFrame) {
    try { scramjetFrame = scramjetController.createFrame(browserFrameEl); } catch {}
  }
  return ok;
}

export async function switchTransport(mode) {
  proxyPrefs.transport = mode === 'epoxy' ? 'epoxy' : 'libcurl';
  if (!bareMuxConn) return;
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  const wispUrl = `${proto}${location.host}/wisp/`;
  const target = proxyPrefs.transport === 'epoxy' ? '/epoxy/index.mjs' : '/libcurl/index.mjs?v=astra3';
  await bareMuxConn.setTransport(target, [{ wisp: wispUrl }]);
}

export function buildProxyUrl(cleanUrl, engineOverride = null) {
  const engine = resolveEngineForUrl(cleanUrl, engineOverride);
  if (engine === 'ultraviolet') {
    if (window.__uv$config?.encodeUrl) return `${location.origin}${window.__uv$config.prefix}${window.__uv$config.encodeUrl(cleanUrl)}`;
    return `${location.origin}/uv/service/${encodeXor(cleanUrl)}`;
  }
  if (scramjetController?.encodeUrl) return `${location.origin}${scramjetController.encodeUrl(cleanUrl)}`;
  return `${location.origin}/scramjet/${encodeURIComponent(cleanUrl)}`;
}

/* Scramjet 3 needs the controller to own the frame. The service worker asks the
 * page which frame a request belongs to, and a bare `iframe.src = ...` was never
 * registered, so every request came back "No frame found". createFrame() does
 * that registration once; go() navigates. The 1.x path keeps using src. */
const scramjet3Frames = new WeakMap();

export async function loadProxiedFrame(frameEl, cleanUrl, engineOverride = null) {
  const engine = resolveEngineForUrl(cleanUrl, engineOverride);
  if (engine !== 'ultraviolet' && astraosState?.ready && astraosState.controller) {
    try {
      let frame = astraosState.frames.get(frameEl);
      if (!frame) {
        frame = astraosState.controller.createFrame(frameEl);
        astraosState.frames.set(frameEl, frame);
      }
      await frame.go(cleanUrl);
      return { engine: 'scramjet2', url: cleanUrl };
    } catch (err) {
      console.warn('[astra] astraos scramjet 2 navigation failed', err);
      astraosState.frames.delete(frameEl);
    }
  }
  if (engine !== 'ultraviolet' && isTikTokUrl(cleanUrl) && scramjet3) {
    try {
      let frame = scramjet3Frames.get(frameEl);
      if (!frame) {
        frame = scramjet3.controller.createFrame(frameEl);
        scramjet3Frames.set(frameEl, frame);
      }
      await frame.go(cleanUrl);
      return { engine: 'scramjet3', url: cleanUrl };
    } catch (err) {
      console.warn('[astra] scramjet 3 navigation failed, falling back to 1.x', err);
      scramjet3Frames.delete(frameEl);
    }
  }
  frameEl.src = buildProxyUrl(cleanUrl, engineOverride);
  return { engine, url: cleanUrl };
}

// Per-User Cross-Device Proxy Cookie Sync (IndexedDB <-> Backend /api/proxy/cookies)
function idbReadAll(dbName, storeName, key = null) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(dbName);
      let upgraded = false;
      req.onupgradeneeded = () => { upgraded = true; };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        if (upgraded || !db.objectStoreNames.contains(storeName)) {
          try { db.close(); if (upgraded) indexedDB.deleteDatabase(dbName); } catch {}
          return resolve(null);
        }
        const tx = db.transaction(storeName, 'readonly').objectStore(storeName);
        const r = key !== null ? tx.get(key) : tx.getAll();
        r.onsuccess = () => { try { db.close(); } catch {} resolve(r.result || null); };
        r.onerror = () => { try { db.close(); } catch {} resolve(null); };
      };
    } catch { resolve(null); }
  });
}

function idbWriteStore(dbName, storeName, entries, singleKey = null) {
  return new Promise((resolve) => {
    try {
      let created = false;
      const req = indexedDB.open(dbName);
      req.onupgradeneeded = () => { created = true; };
      req.onerror = () => resolve(false);
      req.onsuccess = () => {
        try {
          const db = req.result;
          if (created || !db.objectStoreNames.contains(storeName)) { db.close(); if (created) { try { indexedDB.deleteDatabase(dbName); } catch {} } return resolve(false); }
          const tx = db.transaction(storeName, 'readwrite');
          const os = tx.objectStore(storeName);
          if (singleKey !== null) {
            os.put(entries, singleKey);
          } else if (Array.isArray(entries)) {
            os.clear();
            entries.forEach((item) => { try { os.put(item); } catch {} });
          }
          tx.oncomplete = () => { try { db.close(); } catch {} resolve(true); };
          tx.onerror = () => { try { db.close(); } catch {} resolve(false); };
        } catch { resolve(false); }
      };
    } catch { resolve(false); }
  });
}

function hydrateUvCookieEntry(item) {
  if (!item || typeof item !== 'object') return null;
  const copy = { ...item };
  if (copy.set !== undefined) {
    const ds = copy.set instanceof Date ? copy.set : new Date(copy.set);
    copy.set = Number.isNaN(ds.getTime()) ? new Date() : ds;
  } else {
    copy.set = new Date();
  }
  if (copy.expires !== undefined) {
    const de = copy.expires instanceof Date ? copy.expires : new Date(copy.expires);
    if (Number.isNaN(de.getTime())) delete copy.expires;
    else copy.expires = de;
  }
  if (copy.maxAge !== undefined) {
    const ma = Number(copy.maxAge);
    if (Number.isFinite(ma)) copy.maxAge = ma;
    else delete copy.maxAge;
  }
  return copy;
}

async function repairUvCookieDatesInIdb() {
  const existing = await idbReadAll('__op', 'cookies', null);
  if (!Array.isArray(existing) || !existing.length) return;
  const needsRepair = existing.some(
    (r) =>
      r &&
      typeof r === 'object' &&
      ((r.set !== undefined && !(r.set instanceof Date)) ||
        (r.expires !== undefined && !(r.expires instanceof Date)) ||
        (r.maxAge !== undefined && typeof r.maxAge !== 'number'))
  );
  if (!needsRepair) return;
  const fixed = existing.map(hydrateUvCookieEntry).filter(Boolean);
  if (fixed.length) await idbWriteStore('__op', 'cookies', fixed, null);
}

export async function restoreProxyCookiesFromAccount() {
  try {
    const r = await fetch('/api/proxy/cookies', { credentials: 'same-origin' });
    if (!r.ok) return;
    const j = await r.json();
    const c = j && j.cookies;
    if (!c) {
      await repairUvCookieDatesInIdb();
      return;
    }
    if (c.scramjet) await idbWriteStore('$scramjet', 'cookies', c.scramjet, 'cookies');
    if (Array.isArray(c.uv) && c.uv.length) {
      const hydrated = c.uv.map(hydrateUvCookieEntry).filter(Boolean);
      if (hydrated.length) await idbWriteStore('__op', 'cookies', hydrated, null);
    } else {
      await repairUvCookieDatesInIdb();
    }
    if (Array.isArray(c.cobalt) && c.cobalt.length) {
      localStorage.setItem('cobalt-cookies', JSON.stringify(c.cobalt));
    }
  } catch {
    try { await repairUvCookieDatesInIdb(); } catch {}
  }
}

let cookieSyncTimer = null;
export function scheduleProxyCookieUpload() {
  clearTimeout(cookieSyncTimer);
  cookieSyncTimer = setTimeout(async () => {
    try {
      const [sj, uv] = await Promise.all([
        idbReadAll('$scramjet', 'cookies', 'cookies'),
        idbReadAll('__op', 'cookies', null)
      ]);
      let cobalt = [];
      try { cobalt = JSON.parse(localStorage.getItem('cobalt-cookies') || '[]') || []; } catch {}
      await fetch('/api/proxy/cookies', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scramjet: sj || null, uv: Array.isArray(uv) ? uv : [], cobalt })
      });
    } catch {}
  }, 1500);
}

// --- Roblox session relay: per-user server jar <-> live Scramjet cookie store ---
// When a user signs in on roblox.com inside the proxy, the SW captures
// .ROBLOSECURITY but it never reaches the server-side per-user jar - and a
// session saved on another device never reaches this browser's proxy. Scramjet's
// service worker natively accepts {scramjet$type:'cookie'} messages and merges
// them into the cookie store it attaches to every proxied request, so the
// injection direction is just a postMessage; no library internals to patch.
let rbxSyncLastTs = 0;
let rbxSyncedToServer = ''; // cookie value last submitted to /api/roblox/verify
let rbxInjectedCookie = ''; // cookie value last checked against the server jar
let rbxJarCookie = ''; // cookie value last written into the local player jar

export function askSwForRobloxCookie() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (value) return resolve(value);
      // No worker answered, which is normal on the very first load. The worker
      // also writes every session it catches into this origin's store, so read
      // that instead of giving up.
      readRobloxCookieFromPageIdb().then((stored) => resolve(stored || ''));
    };
    try {
      const ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!ctrl || !ctrl.postMessage) return finish('');
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => finish(String((e && e.data && e.data.cookie) || ''));
      ch.port1.onerror = () => finish('');
      ctrl.postMessage({ type: 'astra-get-roblox-cookie' }, [ch.port2]);
      setTimeout(() => finish(''), 2500);
    } catch { finish(''); }
  });
}

function readRobloxCookieFromPageIdb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('$astra_rbx');
      req.onerror = () => resolve('');
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) { db.close(); return resolve(''); }
        const r = db.transaction('kv', 'readonly').objectStore('kv').get('cookie');
        r.onsuccess = () => { const v = r.result; db.close(); resolve(typeof v === 'string' ? v : ''); };
        r.onerror = () => { db.close(); resolve(''); };
      };
    } catch { resolve(''); }
  });
}

function injectRobloxCookieIntoScramjet(cookieVal) {
  try {
    const ctrl = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!ctrl || !cookieVal) return false;
    ctrl.postMessage({
      scramjet$type: 'cookie',
      cookie: `.ROBLOSECURITY=${cookieVal}; Domain=.roblox.com; Path=/; Secure; HttpOnly; SameSite=None`,
      url: 'https://www.roblox.com/'
    });
    return true;
  } catch { return false; }
}

export async function syncRobloxSession({ force = false, showToast = null } = {}) {
  const now = Date.now();
  if (!force && now - rbxSyncLastTs < 20000) return;
  rbxSyncLastTs = now;
  try {
    const swCookie = await askSwForRobloxCookie();

    // 1) A session captured inside the proxy that the server jar doesn't have yet
    //    → verify it with Roblox and save it to THIS user's account (per user, forever).
    if (swCookie && swCookie !== rbxSyncedToServer) {
      rbxSyncedToServer = swCookie;
      try {
        const j = await fetch('/api/roblox/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cookie: swCookie })
        }).then((r) => r.json());
        if (j && j.signedIn && showToast) showToast(`Roblox linked as @${(j.user && j.user.name) || 'you'} - you stay signed in`);
      } catch {}
    }

    // 2) Whatever login Astra has saved for this account (signed in here, or on
    //    another device). One read per sync; both stores below are fed from it.
    let serverCookie = '';
    try {
      const j = await fetch('/api/roblox/status', { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      serverCookie = (j && j.cookie) || '';
    } catch {}

    // 2a) Put it into the proxy store too, so roblox.com opens already logged in.
    //     Skipped once this browser already has a session unless that one changes.
    if (serverCookie && serverCookie !== rbxInjectedCookie) {
      rbxInjectedCookie = serverCookie;
      if (serverCookie !== swCookie) injectRobloxCookieIntoScramjet(serverCookie);
    }

    // 2b) The player Astra hosts reads the login from this browser's own jar, not
    //     from the proxy store. A login saved after the player last asked (signing
    //     in on this page) has to reach the jar, so it is rewritten on every change.
    if (serverCookie && serverCookie !== rbxJarCookie) {
      try {
        const arr = [];
        try { arr.push(...JSON.parse(localStorage.getItem('cobalt-cookies') || '[]')); } catch {}
        const cleaned = arr.filter((c) => !(c && (c.n === '.ROBLOSECURITY' || c.name === '.ROBLOSECURITY')));
        for (const d of ['roblox.com', 'rbxcdn.com', 'robloxlabs.com']) {
          cleaned.push({ n: '.ROBLOSECURITY', v: serverCookie, d, h: false, p: '/', s: true, o: true, e: 0, ss: 'none' });
        }
        localStorage.setItem('cobalt-cookies', JSON.stringify(cleaned));
        rbxJarCookie = serverCookie;
      } catch {}
    }
  } catch {}
}

export async function navigateFrameWithFallback(browserFrameEl, cleanUrl, options = {}) {
  const { forceReload = false, engineOverride = null, onStatus = () => {}, onLoaded = () => {} } = options;
  await ensureProxyRuntimeReady(browserFrameEl);
  if (isTikTokUrl(cleanUrl) && !scramjet3) {
    await ensureScramjet3().catch(() => null);
  }
  syncIdentityToSw();

  const chosenEngine = resolveEngineForUrl(cleanUrl, engineOverride);
  if (!forceReload && browserFrameEl.dataset.loadedUrl === cleanUrl && browserFrameEl.dataset.loadedEngine === chosenEngine) {
    onLoaded({ url: cleanUrl, engine: chosenEngine });
    return;
  }

  const seq = ++navSeq;
  clearTimeout(frameWatchdogTimer);
  if (activeLoadHandler) {
    try { browserFrameEl.removeEventListener('load', activeLoadHandler); } catch {}
    activeLoadHandler = null;
  }

  let currentFrameHref = '';
  try { currentFrameHref = browserFrameEl.contentWindow?.location?.href || ''; } catch {}
  const targetProxyUrl = buildProxyUrl(cleanUrl, chosenEngine);
  const prevEngine = browserFrameEl.dataset.loadedEngine || '';
  const sameExactTarget = forceReload && currentFrameHref && currentFrameHref !== 'about:blank' && browserFrameEl.dataset.loadedUrl === cleanUrl && prevEngine === chosenEngine;

  browserFrameEl.dataset.loadedUrl = cleanUrl;
  browserFrameEl.dataset.loadedEngine = chosenEngine;
  onStatus({ loading: true, engine: chosenEngine, text: `Loading via ${chosenEngine}...` });

  const fallbackEngine = chosenEngine === 'scramjet' ? 'ultraviolet' : 'scramjet';
  const alreadyRetried = !!options._isFallback;

  const detachLoad = () => {
    if (activeLoadHandler) {
      try { browserFrameEl.removeEventListener('load', activeLoadHandler); } catch {}
      activeLoadHandler = null;
    }
  };

  const triggerFallback = async (reason) => {
    if (alreadyRetried || seq !== navSeq) return;
    detachLoad();
    onStatus({ loading: true, engine: fallbackEngine, text: `Auto-fixing proxy (${reason}), retrying via ${fallbackEngine}...` });
    try {
      if (navigator.serviceWorker?.register && !navigator.serviceWorker.controller) {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => null);
        try { reg?.active?.postMessage({ type: 'CLAIM_CLIENTS' }); } catch {}
      }
      if (!astraosState?.ready) {
        await switchTransport(proxyPrefs.transport === 'libcurl' ? 'epoxy' : 'libcurl').catch(() => {});
      }
    } catch {}
    if (seq !== navSeq) return;
    navigateFrameWithFallback(browserFrameEl, cleanUrl, {
      forceReload: true,
      engineOverride: fallbackEngine,
      _isFallback: true,
      onStatus,
      onLoaded
    });
  };

  frameWatchdogTimer = setTimeout(() => {
    if (seq !== navSeq) return;
    try {
      const doc = browserFrameEl.contentDocument;
      const htmlLen = doc?.documentElement?.innerHTML?.length || 0;
      const bodyLen = (doc?.body?.innerText || '').trim().length;
      const hrefNow = browserFrameEl.contentWindow?.location?.href || '';
      if (!doc || !hrefNow || hrefNow === 'about:blank' || (htmlLen < 180 && bodyLen === 0)) {
        if (!alreadyRetried) {
          triggerFallback('stalled');
        } else {
          detachLoad();
          onStatus({ loading: false, engine: chosenEngine, text: '' });
          onLoaded({ url: cleanUrl, engine: chosenEngine, title: doc?.title || '' });
        }
      }
    } catch {
      if (!alreadyRetried) {
        triggerFallback('blocked');
      } else {
        detachLoad();
        onStatus({ loading: false, engine: chosenEngine, text: '' });
        onLoaded({ url: cleanUrl, engine: chosenEngine, title: '' });
      }
    }
  }, 9500);

  activeLoadHandler = () => {
    if (seq !== navSeq) return;
    // A 3.x frame fires a load for its intermediate blank document before the
    // real navigation starts; treating that as the result would trip the
    // blank-page fallback every time.
    if (v3Pending) return;
    let hrefNow = '';
    try { hrefNow = browserFrameEl.contentWindow?.location?.href || ''; } catch {}
    if (!hrefNow || hrefNow === 'about:blank') return;

    detachLoad();
    clearTimeout(frameWatchdogTimer);
    try {
      const doc = browserFrameEl.contentDocument;
      const bodyText = (doc?.body?.innerText || '').trim();
      const failedFetch = /Failed to fetch/i.test(bodyText);
      const brokenProxy =
        failedFetch ||
        (doc?.title === 'Scramjet' && !!doc?.getElementById('errorTrace')) ||
        /Something went wrong\.\s*Refresh the page/i.test(bodyText) ||
        /could not reach site/i.test(bodyText) ||
        /Error processing your request/i.test(bodyText) ||
        /^Internal Server Error/i.test(bodyText) ||
        (/Invalid URL/i.test(doc?.title || '') && /The requested URL/i.test(bodyText));
      if (!alreadyRetried && (brokenProxy || (doc && doc.readyState === 'complete' && (doc.body?.innerHTML || '').trim().length < 40 && !bodyText))) {
        triggerFallback(failedFetch ? 'failed-to-fetch' : 'blank/error');
        return;
      }
      const realLoc = decodeProxyClientUrl(hrefNow);
      scheduleProxyCookieUpload();
      syncRobloxSession();
      onStatus({ loading: false, engine: chosenEngine, text: '' });
      onLoaded({ url: /^https?:\/\//i.test(realLoc) ? realLoc : cleanUrl, engine: chosenEngine, title: doc?.title || '' });
    } catch {
      onStatus({ loading: false, engine: chosenEngine, text: '' });
      onLoaded({ url: cleanUrl, engine: chosenEngine, title: '' });
    }
  };
  browserFrameEl.addEventListener('load', activeLoadHandler);

  if (sameExactTarget) {
    try {
      browserFrameEl.contentWindow.location.reload();
      return;
    } catch {}
  }

  if (chosenEngine === 'scramjet' && ((astraosState?.ready && astraosState.controller) || (isTikTokUrl(cleanUrl) && scramjet3))) {
    v3Pending = true;
    let res;
    try {
      res = await loadProxiedFrame(browserFrameEl, cleanUrl);
    } finally {
      v3Pending = false;
    }
    if (res && (res.engine === 'scramjet3' || res.engine === 'scramjet2')) {
      browserFrameEl.dataset.loadedEngine = 'scramjet';
      onStatus({ loading: false, engine: 'scramjet', text: '' });
      onLoaded({ url: cleanUrl, engine: 'scramjet', title: '' });
      clearTimeout(frameWatchdogTimer);
      return;
    }
  }

  if (chosenEngine === 'scramjet') {
    if (!scramjetFrame && scramjetController) {
      try { scramjetFrame = scramjetController.createFrame(browserFrameEl); } catch {}
    }
    if (scramjetFrame && prevEngine === 'scramjet' && !/\/uv\/service\//i.test(currentFrameHref)) {
      scramjetFrame.go(cleanUrl);
    } else {
      browserFrameEl.src = targetProxyUrl;
    }
  } else {
    browserFrameEl.src = targetProxyUrl;
  }
}

export async function fetchViaProxy(targetUrl, fetchOpts = {}, onFixing) {
  const absUrl = /^https?:\/\//i.test(targetUrl)
    ? targetUrl
    : new URL(targetUrl, location.origin).href;
  try {
    return await fetch(targetUrl, fetchOpts);
  } catch (err) {
    if (typeof onFixing === 'function') {
      try { onFixing('Failed to fetch, automatically fixing...'); } catch {}
    }
    try { await prewarmProxyRuntime(); } catch {}
    const engines = getPreferredEngine(absUrl) === 'ultraviolet'
      ? ['ultraviolet', 'scramjet']
      : ['scramjet', 'ultraviolet'];
    let lastErr = err;
    for (const eng of engines) {
      try {
        const proxiedUrl = buildProxyUrl(absUrl, eng);
        const r = await fetch(proxiedUrl, fetchOpts);
        if (r && (r.ok || r.status < 500)) return r;
      } catch (e2) {
        lastErr = e2;
      }
    }
    throw lastErr;
  }
}
window.__astraFetchViaProxy = fetchViaProxy;
