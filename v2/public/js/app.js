// Astra v2 Core Shell & Lazy Route Orchestrator

/* One cache-bust number for every lazily loaded view module and its CSS. Bump
 * this when those files change; the shell HTML carries the matching ?v= for
 * app.js itself. */
const ASSET_V = '33';

import { applyRailIcons } from '/js/icons.js';
import { startSnowfall, setSnowPaused } from '/js/snow.js';
import {
  subscribeMusic, togglePlayPause, nextTrack, prevTrack, stopAndExitMusic, loadLibraryData,
  getRecentTracks, hydrateRecentTracks
} from '/js/music-engine.js';
import {
  proxyPrefs, ensureProxyRuntimeReady, restoreProxyCookiesFromAccount,
  syncIdentityToSw, resolveEngineForUrl, decodeProxyClientUrl, syncRobloxSession, buildProxyUrl
} from '/js/proxy-engine.js';
import { initTabCloak, applyCloak, getCloak, hydrateCloak } from '/js/cloak.js';
import { initGuard, guardOn, setGuard } from '/js/guard.js';
import { initStealth } from '/js/stealth.js';
import {
  getExtensions, hydrateExtensions, openExtensionsModal, applyAllExtensions, applyExtensionsToFrame
} from '/js/extensions.js';

// The tab reads as the saved cloak (Clever by default) from the first paint.
initTabCloak();
initGuard();
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initStealth);
else initStealth();

(function initTopClock() {
  let showSec = false;
  const update = () => {
    const el = document.getElementById('topClockPill');
    if (!el) return;
    const now = new Date();
    el.textContent = now.toLocaleTimeString([], showSec
      ? { hour: 'numeric', minute: '2-digit', second: '2-digit' }
      : { hour: 'numeric', minute: '2-digit' });
  };
  document.addEventListener('click', (e) => {
    if (e.target.closest('#topClockPill')) { showSec = !showSec; update(); }
  });
  setInterval(update, 1000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', update);
  else update();
})();

export const appState = {
  user: null,
  serverConfig: { motd: '', motdList: [], defaultEngine: 'scramjet', adblockDefault: true, dnsMode: 'cloudflare', dnsAdFilter: true, version: 'v2.0.0' },
  theme: 'void',
  wallpaper: 'achromaon-bg', // achromaon-bg | aether-silk | dot-grid | black-hole | lunar-moon | solar-eclipse | saturn-cosmos | milky-way | backrooms
  customAccent: '',
  reduceMotion: false,
  panicEnabled: true,
  panicKey: '`',
  panicUrl: 'https://docs.google.com/',
  shortcuts: null,
  bookmarks: [],
  tabs: [{ id: 1, route: '/h', title: 'Home', url: null, loading: false, engine: null }],
  activeTabId: 1,
  nextTabId: 2,
  workspaces: [{ id: 'main', name: 'Main', tabs: [{ id: 1, route: '/h', title: 'Home', url: null, loading: false, engine: null }], activeTabId: 1 }],
  activeWorkspaceId: 'main',
  onlineCount: 1,
  bootStartMs: performance.now()
};

const ROUTE_TITLES = {
  '/h': 'Home',
  '/b': 'Browse',
  '/g': 'Games',
  '/m': 'Movies',
  '/a': 'Anime',
  '/music': 'Music',
  '/chat': 'Chat',
  '/roblox': 'Roblox',
  '/pc': 'PC Viewer',
  '/plans': 'Plans & TOS',
  '/byod': 'The Basement',
  '/links': 'Link Generator',
  '/ai': 'AI',
  '/s': 'Settings',
  '/admin': 'Admin'
};

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(msg, ms = 2600) {
  const host = document.getElementById('toastHost');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast-pill';
  el.textContent = String(msg || '');
  host.appendChild(el);
  setTimeout(() => { el.remove(); }, ms);
}

export function openModal(html, onMount) {
  const host = document.getElementById('modalHost');
  if (!host) return;
  host.innerHTML = `<div class="modal-card">${html}</div>`;
  host.classList.add('open');
  host.onclick = (e) => { if (e.target === host) closeModal(); };
  if (typeof onMount === 'function') onMount(host.firstElementChild);
}

export function closeModal() {
  const host = document.getElementById('modalHost');
  if (!host) return;
  host.classList.remove('open');
  host.innerHTML = '';
}

export function ensureCssLoaded(href) {
  if (document.querySelector(`link[data-lazy-css="${href}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `${href}${href.includes('?') ? '&' : '?'}v=${ASSET_V}`;
  l.dataset.lazyCss = href;
  document.head.appendChild(l);
}

export function applyTheme(themeId) {
  const clean = (!themeId || themeId === 'cherri') ? 'rose' : themeId; // cherri = old name for the rose look
  appState.theme = clean;
  document.documentElement.setAttribute('data-theme', clean);
}

export function applyWallpaper(mode) {
  const bgStage = document.getElementById('bgStage');
  const bgVideo = document.getElementById('bgVideoLayer');
  appState.wallpaper = mode || 'achromaon-bg';
  if (!bgStage) return;

  if (bgVideo) {
    try { bgVideo.pause(); } catch {}
    bgVideo.style.display = 'none';
    bgVideo.style.opacity = '';
    bgVideo.removeAttribute('src');
    try { bgVideo.load(); } catch {}
  }
  bgStage.classList.remove('custom-image', 'aether-silk', 'aurora-borealis', 'crimson-horizon', 'cyber-grid', 'christmas');
  document.documentElement.classList.remove('xmas-theme');
  bgStage.style.backgroundImage = '';
  try { window.__astraStopFluid?.(); } catch {}

  const imgMap = {
    'nebula-drift': '/assets/themes/nebula-drift.jpg',
    'obsidian-prism': '/assets/themes/obsidian-prism.jpg',
    'lunar-moon': '/assets/themes/lunar-moon.jpg',
    'black-hole': '/assets/themes/black-hole.jpg',
    'saturn-cosmos': '/assets/themes/saturn-cosmos.jpg',
    'solar-eclipse': '/assets/themes/solar-eclipse.jpg',
    'milky-way': '/assets/themes/milky-way.jpg'
  };
  const vidMap = {
    'backrooms': '/assets/themes/backrooms.mp4',
    'electric-space': '/assets/themes/electric-space.mp4',
    'bw-topo': '/assets/themes/bw-topo-lines.mp4',
    'bw-abstract': '/assets/themes/bw-abstract.mp4',
    'dreamy-aquatic': '/assets/themes/dreamy-aquatic.mp4',
    'grey-3d-topo': '/assets/themes/grey-3d-topo.mp4',
    'achromaon-bg': '/assets/themes/achromaon-bg.mp4'
  };
  /* The ACH clip is mostly dark with a warm glow, so it needs more of itself on
   * screen than the brighter loops do. */
  const vidOpacity = {
    'achromaon-bg': '0.62'
  };
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  if (appState.wallpaper === 'christmas') {
    bgStage.classList.add('christmas');
    document.documentElement.classList.add('xmas-theme');
    appState.snowEnabled = true;
    applySnow();
  } else if (appState.wallpaper === 'webgl-fluid' && !saveData) {
    import('/js/fluid.js?v=1').then((m) => {
      window.__astraStopFluid = m.stopFluidBg;
      if (appState.wallpaper === 'webgl-fluid') m.startFluidBg();
    }).catch(() => {});
  } else if (appState.wallpaper === 'yt-video') {
    const vid = appState.wallpaperVideo;
    if (vid && vid.id && bgVideo && !saveData) {
      // Streamed straight from Astra's server (raw progressive mp4) - no YouTube
      // player, so no ads, no tracking pixels, muted + looped.
      bgVideo.src = `/api/wallpaper/video/${encodeURIComponent(vid.id)}`;
      bgVideo.style.display = 'block';
      if (!browseStage?.classList.contains('visible')) bgVideo.play().catch(() => {});
    } else {
      appState.wallpaper = 'dot-grid';
    }
  } else if (imgMap[appState.wallpaper]) {
    bgStage.classList.add('custom-image');
    bgStage.style.backgroundImage = `linear-gradient(rgba(8,6,10,0.45), rgba(8,6,10,0.65)), url("${imgMap[appState.wallpaper]}")`;
  } else if (vidMap[appState.wallpaper] && bgVideo && !saveData) {
    bgVideo.src = vidMap[appState.wallpaper];
    bgVideo.style.opacity = vidOpacity[appState.wallpaper] || '';
    bgVideo.style.display = 'block';
    if (!browseStage?.classList.contains('visible')) bgVideo.play().catch(() => {});
  } else if (['aether-silk', 'aurora-borealis', 'crimson-horizon', 'cyber-grid'].includes(appState.wallpaper)) {
    bgStage.classList.add(appState.wallpaper);
  } else if (appState.wallpaper !== 'dot-grid' && appState.wallpaper !== 'yt-video') {
    /* A saved wallpaper that is no longer shipped falls back to the default
     * instead of leaving the page with no active choice. */
    appState.wallpaper = 'dot-grid';
  }
}

function setStageBackgroundActive(active) {
  setSnowPaused(!active);
  const bgVideo = document.getElementById('bgVideoLayer');
  if (!bgVideo || !bgVideo.getAttribute('src')) return;
  try {
    if (active) bgVideo.play().catch(() => {});
    else bgVideo.pause();
  } catch {}
}

function syncCurrentWorkspaceSnapshot() {
  if (!Array.isArray(appState.workspaces) || !appState.workspaces.length) {
    appState.workspaces = [{ id: 'main', name: 'Main', tabs: [], activeTabId: appState.activeTabId }];
    appState.activeWorkspaceId = 'main';
  }
  const cleanTabs = Array.isArray(appState.tabs)
    ? appState.tabs.slice(0, 12).map((t) => ({
        id: Number(t.id) || 1,
        route: String(t.route || '/h'),
        title: String(t.title || 'Home').slice(0, 48),
        url: t.url || null,
        engine: t.engine || null
      }))
    : [];
  const cur = appState.workspaces.find((w) => w && w.id === appState.activeWorkspaceId) || appState.workspaces[0];
  if (cur) {
    cur.tabs = cleanTabs;
    cur.activeTabId = appState.activeTabId;
  }
  return appState.workspaces.slice(0, 8);
}

function updateWorkspacePill() {
  const lbl = document.getElementById('workspaceLabel');
  const cur = (appState.workspaces || []).find((w) => w && w.id === appState.activeWorkspaceId) || appState.workspaces?.[0];
  if (lbl && cur) lbl.textContent = cur.name || 'Main';
}

function switchWorkspace(id) {
  syncCurrentWorkspaceSnapshot();
  const target = (appState.workspaces || []).find((w) => w && w.id === id);
  if (!target) return;
  appState.activeWorkspaceId = target.id;
  const restored = Array.isArray(target.tabs) && target.tabs.length
    ? target.tabs.filter((t) => t && ROUTE_TITLES[t.route]).map((t) => ({
        id: Number(t.id) || appState.nextTabId++,
        route: t.route,
        title: t.title || ROUTE_TITLES[t.route],
        url: t.url || null,
        loading: false,
        engine: t.engine || null
      }))
    : [{ id: appState.nextTabId++, route: '/h', title: 'Home', url: null, loading: false, engine: null }];
  appState.tabs = restored;
  const maxId = Math.max(...restored.map((t) => t.id));
  appState.nextTabId = Math.max(appState.nextTabId, maxId + 1);
  appState.activeTabId = restored.some((t) => t.id === target.activeTabId) ? target.activeTabId : restored[0].id;
  updateWorkspacePill();
  renderTabs();
  syncActiveTabView();
  saveUserState();
}

function openWorkspacesModal() {
  syncCurrentWorkspaceSnapshot();
  const renderList = (card) => {
    const listEl = card.querySelector('#wsList');
    if (!listEl) return;
    listEl.innerHTML = appState.workspaces.map((w) => {
      const isAct = w.id === appState.activeWorkspaceId;
      const count = Array.isArray(w.tabs) ? w.tabs.length : 0;
      return `
        <div class="ws-card ${isAct ? 'active' : ''}" data-ws-id="${escapeHtml(w.id)}">
          <div>
            <div style="font-size:13.5px;font-weight:700;color:var(--bright-text);">${escapeHtml(w.name)}</div>
            <div style="font-size:11.5px;color:var(--text-muted);">${count} tab${count === 1 ? '' : 's'} ${isAct ? '\u2022 Active' : ''}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            ${appState.workspaces.length > 1 ? `<button type="button" class="tb-icon-btn" data-ws-del="${escapeHtml(w.id)}" title="Delete workspace">\u2715</button>` : ''}
          </div>
        </div>
      `;
    }).join('');
    listEl.querySelectorAll('[data-ws-id]').forEach((el) => {
      el.onclick = (e) => {
        const del = e.target.closest('[data-ws-del]');
        if (del) {
          e.stopPropagation();
          const delId = del.dataset.wsDel;
          if (appState.workspaces.length <= 1) return;
          appState.workspaces = appState.workspaces.filter((w) => w.id !== delId);
          if (appState.activeWorkspaceId === delId) switchWorkspace(appState.workspaces[0].id);
          else { updateWorkspacePill(); saveUserState(); }
          renderList(card);
          return;
        }
        switchWorkspace(el.dataset.wsId);
        closeModal();
      };
    });
  };
  openModal(`
    <div class="modal-head"><span>Tab Workspaces</span><button type="button" class="tb-icon-btn" id="wsCloseBtn">?</button></div>
    <div style="font-size:12px;color:var(--text-muted);">Group and switch tab sets (e.g. School, Gaming, Music) synced across devices.</div>
    <div class="ws-list" id="wsList"></div>
    <form id="wsAddForm" style="display:flex;gap:8px;margin-top:4px;">
      <input type="text" class="field-input" id="wsNewName" placeholder="New workspace (e.g. Gaming)..." maxlength="24" style="flex:1;" />
      <button type="submit" class="btn btn-accent">+ Create</button>
    </form>
  `, (card) => {
    renderList(card);
    card.querySelector('#wsCloseBtn').onclick = closeModal;
    card.querySelector('#wsAddForm').onsubmit = (e) => {
      e.preventDefault();
      const name = card.querySelector('#wsNewName').value.trim();
      if (!name) return;
      const id = 'ws-' + Date.now().toString(36);
      const tabId = appState.nextTabId++;
      appState.workspaces.push({
        id,
        name: name.slice(0, 24),
        tabs: [{ id: tabId, route: '/h', title: 'Home', url: null, loading: false, engine: null }],
        activeTabId: tabId
      });
      switchWorkspace(id);
      closeModal();
      showToast(`Switched to "${name}"`);
    };
  });
}

let saveStateTimer = null;
let lastSyncedPayload = '';
export function saveUserState() {
  if (!appState.user) return;
  clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => {
    let savedPcs = [];
    try { savedPcs = JSON.parse(localStorage.getItem('astra.pc.saved') || '[]'); } catch {}
    const cleanTabs = Array.isArray(appState.tabs)
      ? appState.tabs.slice(0, 12).map((t) => ({
          id: Number(t.id) || 1,
          route: String(t.route || '/h'),
          title: String(t.title || 'Home').slice(0, 48),
          url: t.url || null,
          engine: t.engine || null
        }))
      : [];
    const payload = JSON.stringify({
      settings: {
        theme: appState.theme,
        wallpaper: appState.wallpaper,
        wallpaperVideo: appState.wallpaperVideo || null,
        clockSize: appState.clockSize || 1,
        customAccent: appState.customAccent || '',
        reduceMotion: !!appState.reduceMotion,
        panicEnabled: appState.panicEnabled !== false,
        panicKey: appState.panicKey || '`',
        panicUrl: appState.panicUrl || 'https://docs.google.com/',
        engine: proxyPrefs.engine,
        transport: proxyPrefs.transport,
        adblock: proxyPrefs.adblock,
        bookmarks: appState.bookmarks
      },
      shortcuts: appState.shortcuts,
      identity: {
        identityMode: proxyPrefs.identityMode,
        devicePreset: proxyPrefs.devicePreset,
        customUa: proxyPrefs.customUa
      },
      cloak: getCloak(),
      guard: guardOn(),
      recentTracks: getRecentTracks(),
      savedPcs: Array.isArray(savedPcs) ? savedPcs.slice(0, 12) : [],
      extensions: getExtensions(),
      tabs: cleanTabs,
      activeTabId: appState.activeTabId,
      workspaces: syncCurrentWorkspaceSnapshot(),
      activeWorkspaceId: appState.activeWorkspaceId
    });
    if (payload === lastSyncedPayload) return;
    lastSyncedPayload = payload;
    try { localStorage.setItem(`astra.state.${appState.user.username}`, payload); } catch {}
    fetch('/api/user/state', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: payload
    }).catch(() => { lastSyncedPayload = ''; });
  }, 900);
}
window.addEventListener('astra:sync-dirty', () => saveUserState());

// Cherri .spot spotlight mouse tracker (minimal overhead)
document.addEventListener('pointermove', (e) => {
  const spot = e.target && e.target.closest ? e.target.closest('.spot') : null;
  if (!spot) return;
  const r = spot.getBoundingClientRect();
  spot.style.setProperty('--sx', `${e.clientX - r.left}px`);
  spot.style.setProperty('--sy', `${e.clientY - r.top}px`);
}, { passive: true });

const routeMount = document.getElementById('routeMount');
const browseStage = document.getElementById('browseStage');
const browserFrame = document.getElementById('browserFrame');
const omniboxInput = document.getElementById('omniboxInput');
const engineBadgeBtn = document.getElementById('engineBadgeBtn');
const tabListEl = document.getElementById('tabList');
const bookmarkBtn = document.getElementById('bookmarkBtn');

let currentViewCleanup = null;

export function getActiveTab() {
  return appState.tabs.find((t) => t.id === appState.activeTabId) || appState.tabs[0];
}

export function renderTabs() {
  if (!tabListEl) return;
  tabListEl.innerHTML = appState.tabs.map((t) => {
    const active = t.id === appState.activeTabId ? 'active' : '';
    let iconHtml = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg>`;
    if (t.loading) {
      iconHtml = `<span class="tab-pill-spinner"></span>`;
    } else if (t.url) {
      try {
        const host = new URL(t.url).hostname;
        iconHtml = `<img src="https://www.google.com/s2/favicons?sz=32&domain=${encodeURIComponent(host)}" alt="" />`;
      } catch {}
    } else if (t.route === '/h') {
      iconHtml = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1V9.5z"/></svg>`;
    }
    return `
      <div class="tab-pill ${active}" data-tab-id="${t.id}">
        <span class="tab-pill-icon">${iconHtml}</span>
        <span class="tab-pill-title">${escapeHtml(t.title || 'Tab')}</span>
        <span class="tab-pill-close" data-close-tab="${t.id}" title="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></span>
      </div>
    `;
  }).join('');

  tabListEl.querySelectorAll('[data-tab-id]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-tab]');
      if (closeBtn) {
        e.stopPropagation();
        closeTab(Number(closeBtn.dataset.closeTab));
        return;
      }
      switchTab(Number(el.dataset.tabId));
    });
  });
}

export function createNewTab(route = '/h') {
  const cleanRoute = ROUTE_TITLES[route] ? route : '/h';
  const t = { id: appState.nextTabId++, route: cleanRoute, title: ROUTE_TITLES[cleanRoute], url: null, loading: false };
  appState.tabs.push(t);
  appState.activeTabId = t.id;
  renderTabs();
  navigateRoute(cleanRoute, { skipPush: false });
  saveUserState();
}

export function switchTab(id) {
  const hit = appState.tabs.find((t) => t.id === id);
  if (!hit) return;
  appState.activeTabId = hit.id;
  renderTabs();
  syncActiveTabView();
  saveUserState();
}

export function closeTab(id) {
  if (appState.tabs.length <= 1) {
    const only = appState.tabs[0];
    only.route = '/h';
    only.url = null;
    only.title = 'Home';
    only.loading = false;
    renderTabs();
    syncActiveTabView();
    saveUserState();
    return;
  }
  const idx = appState.tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  appState.tabs.splice(idx, 1);
  if (appState.activeTabId === id) {
    appState.activeTabId = appState.tabs[Math.max(0, idx - 1)].id;
  }
  renderTabs();
  syncActiveTabView();
  saveUserState();
}

export function updateOmniboxAndRail(tab) {
  document.querySelectorAll('.rail-btn[data-route]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === tab.route);
  });
  if (omniboxInput) {
    if (tab.url) omniboxInput.value = tab.url;
    else omniboxInput.value = `astra://${(tab.route || '/h').replace(/^\//, '') || 'home'}`;
  }
  if (engineBadgeBtn) {
    const eng = tab.url ? resolveEngineForUrl(tab.url, tab.engine) : proxyPrefs.engine;
    engineBadgeBtn.textContent = eng === 'ultraviolet' ? 'ultraviolet' : 'scramjet';
  }
  if (bookmarkBtn) {
    bookmarkBtn.classList.toggle('saved', !!(tab.url && appState.bookmarks.includes(tab.url)));
  }
}

export function navigateRoute(route, opts = {}) {
  let target = route === '/' ? '/h' : route;
  if (!ROUTE_TITLES[target]) target = '/h';

  const tab = getActiveTab();

  tab.route = target;
  if (target !== '/b') tab.url = null;
  tab.title = ROUTE_TITLES[target] || 'Home';
  tab.loading = false;

  if (!opts.skipPush) {
    // The browser path is the route itself. "/" belongs to the Clever page that
    // fronts the site, so the app never claims it, and a reload comes back here.
    const browserPath = target;
    if (location.pathname !== browserPath) {
      try { history.pushState({ route: target }, '', browserPath); } catch {}
    }
  }
  renderTabs();
  syncActiveTabView();
}

export function openExternalUrl(rawInput, opts = {}) {
  let clean = String(rawInput || '').trim();
  if (!clean) return;

  const lower = clean.toLowerCase();
  if (ROUTE_TITLES[lower]) return navigateRoute(lower);
  if (lower === 'home') return navigateRoute('/h');
  if (lower === 'browse') return navigateRoute('/b');
  if (lower === 'settings') return navigateRoute('/s');
  if (lower === 'music') return navigateRoute('/music');
  if (lower === 'chat') return navigateRoute('/chat');
  if (lower === 'games') return navigateRoute('/g');
  if (lower === 'anime') return navigateRoute('/a');
  if (lower === 'byod') return navigateRoute('/byod');

  if (!/^https?:\/\//i.test(clean)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(clean) && !clean.includes(' ')) {
      clean = 'https://' + clean;
    } else {
      clean = `https://www.bing.com/search?q=${encodeURIComponent(clean)}`;
    }
  }

  const tab = getActiveTab();
  tab.route = opts.routeTag || '/b';
  tab.url = clean;
  tab.engine = opts.engineOverride || null;
  tab.title = opts.title || clean.replace(/^https?:\/\/(?:www\.)?/i, '').split('/')[0].slice(0, 20);
  tab.loading = true;
  if (!opts.skipPush) {
    try { history.pushState({ route: tab.route, url: clean }, '', tab.route); } catch {}
  }
  renderTabs();
  syncActiveTabView(!!opts.forceReload);
}

const loadedModules = new Map();
async function loadRouteModule(routeKey) {
  if (!loadedModules.has(routeKey)) {
    loadedModules.set(routeKey, import(`/js/views/${routeKey}.js?v=${ASSET_V}`));
  }
  return await loadedModules.get(routeKey);
}

export async function syncActiveTabView(forceReload = false) {
  const tab = getActiveTab();
  updateOmniboxAndRail(tab);

  if (tab.url) {
    setStageBackgroundActive(false);
    if (currentViewCleanup) { try { currentViewCleanup(); } catch {} currentViewCleanup = null; }
    routeMount.classList.add('hidden');
    routeMount.innerHTML = '';
    browseStage.classList.add('visible');
    const mod = await loadRouteModule('browse');
    currentViewCleanup = mod.mountBrowse({
      frame: browserFrame,
      url: tab.url,
      forceReload,
      engineOverride: tab.engine,
      onTabMeta: (meta) => {
        if (meta.url) tab.url = meta.url;
        if (meta.engine) tab.engine = meta.engine;
        if (meta.title) tab.title = meta.title.slice(0, 24);
        tab.loading = !!meta.loading;
        renderTabs();
        updateOmniboxAndRail(tab);
      }
    });
    return;
  }

  browseStage.classList.remove('visible');
  routeMount.classList.remove('hidden');

  if (currentViewCleanup) { try { currentViewCleanup(); } catch {} currentViewCleanup = null; }

  const routeToModule = {
    '/h': 'home',
    '/b': 'browse',
    '/g': 'games',
    '/a': 'anime',
    '/m': 'movies',
    '/music': 'music',
    '/chat': 'chat',
    '/roblox': 'roblox',
    '/pc': 'pc',
    '/plans': 'plans',
    '/byod': 'byod',
    '/links': 'links',
    '/ai': 'ai',
    '/s': 'settings',
    '/admin': 'admin'
  };
  const modName = routeToModule[tab.route] || 'home';
  if (modName === 'chat') {
    const chatBadge = document.getElementById('railChatBadge');
    if (chatBadge) { chatBadge.textContent = ''; chatBadge.style.display = 'none'; }
  }
  if (modName === 'browse') {
    setStageBackgroundActive(false);
    // Empty /b opens home search or quick starter cleanly
    if (currentViewCleanup) { try { currentViewCleanup(); } catch {} currentViewCleanup = null; }
    routeMount.classList.add('hidden');
    browseStage.classList.add('visible');
    const mod = await loadRouteModule('browse');
    currentViewCleanup = mod.mountBrowse({
      frame: browserFrame,
      url: 'https://www.bing.com/',
      forceReload: false,
      onTabMeta: (meta) => {
        if (meta.url) tab.url = meta.url;
        tab.loading = !!meta.loading;
        renderTabs();
        updateOmniboxAndRail(tab);
      }
    });
    return;
  }

  setStageBackgroundActive(true);

  const mod = await loadRouteModule(modName);
  currentViewCleanup = (await mod.mount(routeMount, ctxApi())) || null;

  // Smooth fade-in on every view switch
  routeMount.classList.remove('view-enter');
  void routeMount.offsetWidth;
  routeMount.classList.add('view-enter');
}

function ctxApi() {
  return {
    appState,
    proxyPrefs,
    navigateRoute,
    openExternalUrl,
    saveUserState,
    applyTheme,
    applyWallpaper,
    showToast,
    openModal,
    closeModal,
    ensureCssLoaded,
    escapeHtml
  };
}

// Toolbar & Global Bindings
document.querySelectorAll('.rail-btn[data-route]').forEach((btn) => {
  btn.addEventListener('click', () => navigateRoute(btn.dataset.route));
});
document.getElementById('newTabBtn')?.addEventListener('click', () => createNewTab('/h'));
document.getElementById('omniboxForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  openExternalUrl(omniboxInput.value, { forceReload: true });
});
document.getElementById('navBackBtn')?.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab.url) {
    try { browserFrame.contentWindow.history.back(); } catch {}
  } else {
    try { history.back(); } catch {}
  }
});
document.getElementById('navFwdBtn')?.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab.url) {
    try { browserFrame.contentWindow.history.forward(); } catch {}
  } else {
    try { history.forward(); } catch {}
  }
});
document.getElementById('navReloadBtn')?.addEventListener('click', () => {
  const tab = getActiveTab();
  if (tab.url) {
    openExternalUrl(tab.url, { routeTag: tab.route, forceReload: true, engineOverride: tab.engine });
  } else {
    syncActiveTabView(true);
  }
});
engineBadgeBtn?.addEventListener('click', () => {
  const tab = getActiveTab();
  const next = (tab.url ? resolveEngineForUrl(tab.url, tab.engine) : proxyPrefs.engine) === 'scramjet' ? 'ultraviolet' : 'scramjet';
  proxyPrefs.engine = next;
  saveUserState();
  if (tab.url) {
    tab.engine = next;
    openExternalUrl(tab.url, { routeTag: tab.route, forceReload: true, engineOverride: next });
  } else {
    updateOmniboxAndRail(tab);
    showToast(next === 'ultraviolet' ? 'Now using Ultraviolet' : 'Now using Scramjet');
  }
});
document.getElementById('toggleRailBtn')?.addEventListener('click', () => {
  document.getElementById('astraShell')?.classList.toggle('rail-hidden');
});
bookmarkBtn?.addEventListener('click', () => {
  const tab = getActiveTab();
  if (!tab.url) return showToast('Open a website to bookmark it');
  const idx = appState.bookmarks.indexOf(tab.url);
  if (idx === -1) {
    appState.bookmarks.unshift(tab.url);
    showToast('Saved bookmark');
  } else {
    appState.bookmarks.splice(idx, 1);
    showToast('Removed bookmark');
  }
  updateOmniboxAndRail(tab);
  saveUserState();
});
document.getElementById('extensionsBtn')?.addEventListener('click', () => {
  openExtensionsModal({ openModal, closeModal, showToast });
});
document.getElementById('workspaceBtn')?.addEventListener('click', openWorkspacesModal);

// Split Screen Side-by-Side View
const stageSplitRow = document.getElementById('stageSplitRow');
const splitPane = document.getElementById('splitPane');
const splitFrame = document.getElementById('splitFrame');
const splitUrlInput = document.getElementById('splitUrlInput');
const splitViewBtn = document.getElementById('splitViewBtn');
const splitResizer = document.getElementById('splitResizer');

async function openSplitTarget(raw) {
  if (!splitFrame || !stageSplitRow) return;
  const target = String(raw || '').trim() || '/chat';
  stageSplitRow.classList.add('split-open');
  splitViewBtn?.classList.add('active');
  if (target.startsWith('/')) {
    if (splitUrlInput) splitUrlInput.value = `astra://${target.slice(1)}`;
    splitFrame.src = target;
    return;
  }
  const cleanUrl = /^https?:\/\//i.test(target)
    ? target
    : (target.includes('.') && !/\s/.test(target) ? `https://${target}` : `https://www.bing.com/search?q=${encodeURIComponent(target)}`);
  if (splitUrlInput) splitUrlInput.value = cleanUrl;
  await ensureProxyRuntimeReady();
  splitFrame.src = buildProxyUrl(cleanUrl);
}

splitFrame?.addEventListener('load', () => {
  applyExtensionsToFrame(splitFrame);
});
splitViewBtn?.addEventListener('click', () => {
  if (!stageSplitRow) return;
  if (stageSplitRow.classList.contains('split-open')) {
    stageSplitRow.classList.remove('split-open');
    splitViewBtn.classList.remove('active');
  } else {
    openSplitTarget(splitFrame?.src && splitFrame.src !== 'about:blank' ? splitUrlInput?.value : '/chat');
  }
});
document.getElementById('splitCloseBtn')?.addEventListener('click', () => {
  stageSplitRow?.classList.remove('split-open');
  splitViewBtn?.classList.remove('active');
});
document.querySelectorAll('.split-qbtn').forEach((b) => {
  b.addEventListener('click', () => openSplitTarget(b.dataset.splitTarget));
});
document.getElementById('splitUrlForm')?.addEventListener('submit', (e) => {
  e.preventDefault();
  if (splitUrlInput) openSplitTarget(splitUrlInput.value);
});
if (splitResizer && splitPane && stageSplitRow) {
  splitResizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    splitResizer.classList.add('dragging');
    const onMove = (ev) => {
      const rect = stageSplitRow.getBoundingClientRect();
      const rightW = rect.right - ev.clientX;
      const pct = Math.min(72, Math.max(22, (rightW / rect.width) * 100));
      splitPane.style.width = `${pct.toFixed(1)}%`;
    };
    const onUp = () => {
      splitResizer.classList.remove('dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}
document.getElementById('popoutBlankBtn')?.addEventListener('click', () => {
  const win = window.open('about:blank', '_blank');
  if (!win) return showToast('Allow popups to open about:blank cloak');
  const d = win.document;
  d.title = 'Dashboard | Coursera';
  const ifr = d.createElement('iframe');
  ifr.src = location.href;
  ifr.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:none;';
  d.body.style.margin = '0';
  d.body.appendChild(ifr);
});
document.getElementById('fullscreenBtn')?.addEventListener('click', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  else document.exitFullscreen().catch(() => {});
});
document.getElementById('railLogoutBtn')?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  location.reload();
});

// Handle proxied frame open-tab & Roblox game/cloud fallback messages safely
window.addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !ev.data || typeof ev.data !== 'object') return;
  if (ev.data.type === 'astra-open-tab' && typeof ev.data.url === 'string' && /^https?:\/\//i.test(ev.data.url)) {
    const clean = ev.data.url;
    createNewTab('/b');
    openExternalUrl(clean, { routeTag: '/b', forceReload: true });
    return;
  }
  if (ev.data.type === 'astra-roblox-launch' && ev.data.placeId) {
    openExternalUrl(`https://www.roblox.com/games/${encodeURIComponent(String(ev.data.placeId))}`, {
      routeTag: '/b',
      title: 'Roblox Game',
      engineOverride: 'scramjet'
    });
    return;
  }
  if (ev.data.type === 'astra-roblox-fallback') {
    const ov = document.querySelector('.rbx-app-overlay');
    if (ov) ov.remove();
    const act = ev.data.action;
    if (act === 'easyfun') {
      window.open('https://www.easyfun.gg/games/roblox.html', '_blank', 'noopener,noreferrer');
    } else {
      openExternalUrl('https://www.roblox.com/home', { routeTag: '/b', title: 'Roblox', engineOverride: 'scramjet' });
    }
  }
});

// Sync Top Mini Music Pill globally
subscribeMusic((st) => {
  const pill = document.getElementById('topMiniMusic');
  const label = document.getElementById('miniMusicLabel');
  const playBtn = document.getElementById('miniPlayBtn');
  if (!pill || !label || !playBtn) return;
  pill.classList.toggle('loaded', !!st.track);
  pill.classList.toggle('playing', !!st.track && !st.paused);
  label.textContent = st.track ? `${st.track.title} \u2022 ${st.track.artist}` : 'Nothing playing';
  playBtn.textContent = (!st.track || st.paused) ? '\u25B6' : '\u23F8';
});
document.getElementById('miniMusicJumpBtn')?.addEventListener('click', () => navigateRoute('/music'));
document.getElementById('miniPrevBtn')?.addEventListener('click', () => prevTrack());
document.getElementById('miniPlayBtn')?.addEventListener('click', () => togglePlayPause());
document.getElementById('miniNextBtn')?.addEventListener('click', () => nextTrack());
document.getElementById('miniExitBtn')?.addEventListener('click', () => stopAndExitMusic());

// Auth & Boot Flow
const authGate = document.getElementById('authGate');
const authForm = document.getElementById('authForm');
const authError = document.getElementById('authError');

document.getElementById('openCloakBtn')?.addEventListener('click', () => {
  location.href = '/';
});

function startTourNow() {
  import('/js/tour.js').then((m) => m.startTour({ appState, navigateRoute, ensureCssLoaded, showToast })).catch(() => {});
}
window.addEventListener('astra:start-tour', startTourNow);

// The ACH background is the new default. The first load after this update puts
// it in place even if an older wallpaper was saved, so nobody is left on the old
// look by accident. From then on their own pick is kept.
function migrateDefaultWallpaper(saved) {
  try {
    if (localStorage.getItem('astra.wallpaper.default') === 'ach') return saved;
    localStorage.setItem('astra.wallpaper.default', 'ach');
  } catch {}
  return 'achromaon-bg';
}

// Scramjet is the engine that actually loads pages here. A saved Ultraviolet
// choice from before is dropped once, so links and games open straight away
// instead of waiting for an engine that cannot fetch. Picking it after this is
// still honoured.
function migrateSavedEngine(saved) {
  try {
    if (localStorage.getItem('astra.engine.default') === 'scramjet') return saved;
    localStorage.setItem('astra.engine.default', 'scramjet');
  } catch {}
  return 'scramjet';
}

async function onAuthenticated(userData, srvCfg) {
  appState.user = userData;
  if (srvCfg) appState.serverConfig = srvCfg;
  authGate?.classList.add('hidden');
  document.getElementById('astraShell')?.classList.remove('hidden');
  const adminBtn = document.getElementById('railAdminBtn');
  if (adminBtn) adminBtn.style.display = userData.role === 'admin' ? 'inline-flex' : 'none';

  if (!window.__astraGlobalPingStarted) {
    window.__astraGlobalPingStarted = true;
    const playPingChime = () => {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ac = new AC();
        const now = ac.currentTime;
        [[660, 0, 0.1], [880, 0.09, 0.16]].forEach(([freq, start, dur]) => {
          const osc = ac.createOscillator();
          const g = ac.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + start);
          g.gain.setValueAtTime(0.08, now + start);
          g.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
          osc.connect(g);
          g.connect(ac.destination);
          osc.start(now + start);
          osc.stop(now + start + dur + 0.02);
        });
        setTimeout(() => { try { ac.close(); } catch {} }, 500);
      } catch {}
    };
    const connectGlobalPingWs = () => {
      try {
        const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
        const ws = new WebSocket(`${proto}${location.host}/chat-ws`);
        ws.onmessage = (ev) => {
          try {
            const d = JSON.parse(ev.data);
            if ((d.type !== 'message' && d.type !== 'chat-message') || !d.message) return;
            const meName = String(appState.user?.username || '').toLowerCase();
            if (!meName) return;
            const sender = String(d.message.username || '').toLowerCase();
            if (sender === meName) return;
            const txt = String(d.message.text || '');
            const isDmToMe = String(d.channel || '').startsWith('dm:') && String(d.channel || '').toLowerCase().split(':').includes(meName);
            const mentionRx = new RegExp(`(?:^|\\s)@(?:${meName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|everyone)\\b`, 'i');
            if (!mentionRx.test(txt) && !isDmToMe) return;
            const activeTab = getActiveTab();
            const onChat = activeTab && activeTab.route === '/chat' && !document.hidden;
            const senderName = String(d.message.displayName || d.message.username || 'Someone').replace(/^admin\s+/i, '').trim();
            const preview = txt.slice(0, 60) + (txt.length > 60 ? '...' : '');
            if (!onChat) {
              const chatBtn = document.querySelector('.rail-btn[data-route="/chat"]');
              if (chatBtn) {
                chatBtn.style.position = 'relative';
                let badge = document.getElementById('railChatBadge');
                if (!badge) {
                  badge = document.createElement('span');
                  badge.id = 'railChatBadge';
                  badge.style.cssText = 'position:absolute;top:2px;right:2px;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:#ef4444;color:#fff;font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;pointer-events:none;box-shadow:0 0 0 2px var(--bg-1-base);';
                  chatBtn.appendChild(badge);
                }
                const nextCount = (Number(badge.textContent) || 0) + 1;
                badge.textContent = String(nextCount > 99 ? '99+' : nextCount);
                badge.style.display = 'inline-flex';
              }
              showToast(`${senderName} pinged you: ${preview}`, 4500);
            }
            playPingChime();
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && (!onChat || document.hidden)) {
              try {
                const n = new Notification(`${senderName} pinged you in Astra`, { body: preview || 'New mention', tag: 'astra-ping-' + (d.channel || 'general') });
                n.onclick = () => { try { window.focus(); navigateRoute('/chat'); n.close(); } catch {} };
              } catch {}
            }
          } catch {}
        };
        ws.onclose = () => setTimeout(connectGlobalPingWs, 3500);
      } catch {}
    };
    connectGlobalPingWs();
  }

  // Load global Social Bar / Push ad script once for non-adFree users only (with EU opt-in & opt-out)
  if (!userData.adFree && srvCfg && srvCfg.adSlots && srvCfg.adSlots.enabled && srvCfg.adSlots.socialBarScript) {
    const loadAdHost = () => {
      if (document.getElementById('astraGlobalAdHost')) return;
      const tmp = document.createElement('div');
      tmp.innerHTML = srvCfg.adSlots.socialBarScript;
      let idx = 0;
      tmp.querySelectorAll('script').forEach((oldS) => {
        const s = document.createElement('script');
        if (idx++ === 0) s.id = 'astraGlobalAdHost';
        Array.from(oldS.attributes).forEach((a) => s.setAttribute(a.name, a.value));
        s.textContent = oldS.textContent;
        document.head.appendChild(s);
      });
      if (!window.__astraDlBound) {
        window.__astraDlBound = true;
        const bootAt = Date.now();
        document.addEventListener('click', (ev) => {
          if (Date.now() - bootAt < 15000) return;
          if (!ev.target || ev.target.closest?.('#astraConsentBar')) return;
          try {
            const last = Number(localStorage.getItem('astra_dl_ts') || 0);
            if (Date.now() - last < 60 * 1000) return;
            localStorage.setItem('astra_dl_ts', String(Date.now()));
            window.open('https://uplcm.com/4/12461164', '_blank', 'noopener,noreferrer');
          } catch {}
        }, true);
      }
    };
    const cKey = 'astra_ad_consent';
    let cVal = null;
    try { cVal = localStorage.getItem(cKey); } catch {}
    if (cVal !== 'declined') {
      let tz = '';
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
      const isEu = /^(Europe\/|Atlantic\/(Reykjavik|Canary|Faroe|Madeira|Azores)$)/.test(tz);
      if (cVal === 'accepted' || !isEu) loadAdHost();
      if (!cVal && !document.getElementById('astraConsentBar')) {
        const bar = document.createElement('div');
        bar.id = 'astraConsentBar';
        bar.style.cssText = 'position:fixed;right:18px;bottom:18px;width:min(380px,calc(100vw - 36px));z-index:99999;background:rgba(16,16,22,.92);backdrop-filter:blur(14px);color:#f2f2f5;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;font:12.5px/1.45 system-ui,sans-serif;box-shadow:0 14px 36px rgba(0,0,0,.5)';
        bar.innerHTML = '<span>We use cookies &amp; advertising partners to keep free access running. <a href="/privacy" target="_blank" style="color:#93c5fd;text-decoration:underline">Privacy Policy</a></span><div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" data-c="declined" style="background:transparent;color:#cbd5e1;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:5px 11px;cursor:pointer;font:inherit">Decline</button><button type="button" data-c="accepted" style="background:#fff;color:#09090b;border:0;border-radius:8px;padding:5px 12px;cursor:pointer;font:600 12.5px system-ui,sans-serif">Accept</button></div>';
        bar.querySelectorAll('button').forEach((b) => {
          b.onclick = () => {
            const v = b.dataset.c;
            try { localStorage.setItem(cKey, v); } catch {}
            bar.remove();
            if (v === 'accepted') loadAdHost();
          };
        });
        document.body.appendChild(bar);
      }
    }
  }

  // Start library + proxy runtime pre-warm in parallel with user state restore
  loadLibraryData();
  const swWarmPromise = ensureProxyRuntimeReady(browserFrame);

  // Re-sync PFP, decoration, status, bio, banner if server restarted on an ephemeral disk
  try {
    const profKey = `astra.profile.${userData.username}`;
    const savedProf = JSON.parse(localStorage.getItem(profKey) || 'null');
    if (savedProf && typeof savedProf === 'object') {
      if (!userData.avatar && savedProf.avatar) {
        userData.avatar = savedProf.avatar;
        fetch('/api/chat/avatar', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ avatar: savedProf.avatar })
        }).catch(() => {});
      }
      if ((!userData.decoration && savedProf.decoration) || (!userData.customStatus && savedProf.customStatus) || (!userData.bio && savedProf.bio) || (!userData.banner && savedProf.banner)) {
        const patch = {
          decoration: userData.decoration || savedProf.decoration || '',
          customStatus: userData.customStatus || savedProf.customStatus || '',
          bio: userData.bio || savedProf.bio || '',
          banner: userData.banner || savedProf.banner || '',
          displayName: userData.displayName || savedProf.displayName || ''
        };
        Object.assign(userData, patch);
        fetch('/api/chat/decoration', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch)
        }).catch(() => {});
      }
    } else if (userData.avatar || userData.decoration || userData.customStatus || userData.bio || userData.banner) {
      localStorage.setItem(profKey, JSON.stringify({
        avatar: userData.avatar || '',
        decoration: userData.decoration || '',
        customStatus: userData.customStatus || '',
        bio: userData.bio || '',
        banner: userData.banner || '',
        displayName: userData.displayName || ''
      }));
    }
  } catch {}

  // Restore user preferences + cookies + library
  try {
    const stRes = await fetch('/api/user/state', { credentials: 'same-origin' });
    if (stRes.ok) {
      let sj = await stRes.json();
      const localStateKey = `astra.state.${userData.username}`;
      const serverEmpty = !sj?.state || (!sj.state.settings && !sj.state.extensions && !sj.state.workspaces);
      if (serverEmpty) {
        try {
          const cached = JSON.parse(localStorage.getItem(localStateKey) || 'null');
          if (cached && typeof cached === 'object') {
            sj = { ok: true, state: cached };
            fetch('/api/user/state', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(cached)
            }).catch(() => {});
          }
        } catch {}
      }
      const s = sj?.state?.settings || {};
      if (sj?.state?.tosAccepted) {
        appState.tosAccepted = sj.state.tosAccepted;
        try { localStorage.setItem('astra.tos.accepted', sj.state.tosAccepted); } catch {}
      }
      if (s.theme) applyTheme(s.theme);
      if (typeof s.customAccent === 'string' && /^#[0-9a-f]{6}$/i.test(s.customAccent)) {
        appState.customAccent = s.customAccent;
        document.documentElement.style.setProperty('--accent', s.customAccent);
      }
      if (typeof s.reduceMotion === 'boolean') {
        appState.reduceMotion = s.reduceMotion;
        document.documentElement.classList.toggle('reduce-motion', s.reduceMotion);
        setSnowPaused(s.reduceMotion);
      }
      if (typeof s.panicEnabled === 'boolean') appState.panicEnabled = s.panicEnabled;
      if (typeof s.panicKey === 'string' && s.panicKey) appState.panicKey = s.panicKey;
      if (typeof s.panicUrl === 'string' && /^https?:\/\//i.test(s.panicUrl)) appState.panicUrl = s.panicUrl;
      if (s.clockSize) {
        appState.clockSize = Math.min(2.2, Math.max(0.55, Number(s.clockSize) || 1));
        document.documentElement.style.setProperty('--clockScale', String(appState.clockSize));
      }
      if (s.wallpaperVideo && typeof s.wallpaperVideo === 'object' && s.wallpaperVideo.id) {
        appState.wallpaperVideo = s.wallpaperVideo;
      }
      if (s.wallpaper) {
        const nextWallpaper = migrateDefaultWallpaper(s.wallpaper);
        applyWallpaper(nextWallpaper);
        // Keep the new default for next time instead of restoring the old one.
        if (nextWallpaper !== s.wallpaper) saveUserState();
      }
      if (s.engine === 'scramjet' || s.engine === 'ultraviolet') {
        const nextEngine = migrateSavedEngine(s.engine);
        proxyPrefs.engine = nextEngine;
        if (nextEngine !== s.engine) saveUserState();
      }
      if (s.transport === 'epoxy' || s.transport === 'libcurl') proxyPrefs.transport = s.transport;
      if (typeof s.adblock === 'boolean') proxyPrefs.adblock = s.adblock;
      if (Array.isArray(s.bookmarks)) appState.bookmarks = s.bookmarks;
      if (Array.isArray(sj?.state?.shortcuts)) appState.shortcuts = sj.state.shortcuts;
      const idn = sj?.state?.identity || {};
      if (idn.identityMode) proxyPrefs.identityMode = idn.identityMode;
      if (idn.devicePreset) proxyPrefs.devicePreset = idn.devicePreset;
      if (idn.customUa) proxyPrefs.customUa = idn.customUa;
      if (sj?.state?.cloak) hydrateCloak(sj.state.cloak);
      if (typeof sj?.state?.guard === 'boolean') setGuard(sj.state.guard, true);
      if (Array.isArray(sj?.state?.recentTracks)) hydrateRecentTracks(sj.state.recentTracks);
      if (Array.isArray(sj?.state?.savedPcs) && sj.state.savedPcs.length) {
        try { localStorage.setItem('astra.pc.saved', JSON.stringify(sj.state.savedPcs.slice(0, 12))); } catch {}
      }
      if (sj?.state?.extensions) hydrateExtensions(sj.state.extensions);
      if (Array.isArray(sj?.state?.workspaces) && sj.state.workspaces.length) {
        appState.workspaces = sj.state.workspaces.slice(0, 8);
        if (sj.state.activeWorkspaceId && appState.workspaces.some((w) => w.id === sj.state.activeWorkspaceId)) {
          appState.activeWorkspaceId = sj.state.activeWorkspaceId;
        }
      }
      if (Array.isArray(sj?.state?.tabs) && sj.state.tabs.length) {
        const restored = sj.state.tabs
          .filter((t) => t && ROUTE_TITLES[t.route])
          .map((t) => ({ id: Number(t.id) || 1, route: t.route, title: t.title || ROUTE_TITLES[t.route], url: t.url || null, loading: false, engine: t.engine || null }));
        if (restored.length) {
          appState.tabs = restored;
          const maxId = Math.max(...restored.map((t) => t.id));
          appState.nextTabId = Math.max(appState.nextTabId, maxId + 1);
          const wantedId = Number(sj.state.activeTabId);
          appState.activeTabId = restored.some((t) => t.id === wantedId) ? wantedId : restored[0].id;
        }
      }
    }
  } catch {}
  updateWorkspacePill();
  applyAllExtensions(browserFrame);
  if (!appState.reduceMotion && (!navigator.hardwareConcurrency || navigator.hardwareConcurrency > 2)) {
    startSnowfall();
  }

  swWarmPromise.then(() => restoreProxyCookiesFromAccount()).then(() => syncRobloxSession()).catch(() => {});

  // Presence heartbeat (paused while tab is hidden)
  const sendBeat = () => {
    if (document.hidden) return;
    fetch('/api/presence/heartbeat', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then((r) => r.json())
      .then((j) => {
        if (j && Number.isFinite(j.count)) {
          appState.onlineCount = j.count;
          const el = document.getElementById('homeOnlineCount');
          if (el) el.textContent = `${j.count} online`;
        }
      }).catch(() => {});
  };
  sendBeat();
  setInterval(sendBeat, 20000);

  // Deep links like /v2b (browse) or /v2a (ai) land on their real app
  const V2_PATH_ALIASES = {
    '/v2': '/h',
    '/v2a': '/ai', '/v2ai': '/ai',
    '/v2b': '/b', '/v2browse': '/b',
    '/v2g': '/g', '/v2games': '/g',
    '/v2c': '/chat', '/v2chat': '/chat',
    '/v2an': '/a', '/v2anime': '/a',
    '/v2r': '/roblox', '/v2roblox': '/roblox',
    '/v2m': '/m', '/v2movies': '/m',
    '/v2mu': '/music', '/v2music': '/music',
    '/v2s': '/s', '/v2settings': '/s'
  };
  const aliasRoute = V2_PATH_ALIASES[location.pathname];
  if (aliasRoute) history.replaceState({}, '', aliasRoute);
  const initPath = ROUTE_TITLES[location.pathname] ? location.pathname : '/h';
  navigateRoute(initPath, { skipPush: true });
  const forceTour = new URLSearchParams(location.search).get('tour') === '1';
  if (forceTour && initPath === '/h') {
    setTimeout(startTourNow, 500);
  }

  const TOS_VERSION = 'v2.1';
  const localTos = (() => { try { return localStorage.getItem('astra.tos.accepted') || ''; } catch { return ''; } })();
  const syncedTos = appState.tosAccepted || localTos;
  if (syncedTos !== TOS_VERSION) {
    const tosGate = document.createElement('div');
    tosGate.id = 'astraTosGate';
    tosGate.className = 'auth-gate';
    tosGate.style.zIndex = '90';
    tosGate.innerHTML = `
      <div class="auth-card" style="max-width:440px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" style="color:var(--accent);flex-shrink:0;"><path d="M12 2 Q12 12 22 12 Q12 12 12 22 Q12 12 2 12 Q12 12 12 2 Z"/></svg>
          <div>
            <div style="font-size:18px;font-weight:800;color:var(--bright-text);">Astra has updated their TOS. Approve?</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">Please review and approve to continue into Astra.</div>
          </div>
        </div>
        <ul style="margin:6px 0 0;padding-left:18px;font-size:13px;line-height:1.58;color:var(--text);display:flex;flex-direction:column;gap:6px;">
          <li><strong>No Leaking:</strong> If you leak this website, share private links publicly, or say anything to expose it, your account can be <strong>removed</strong>.</li>
          <li><strong>Keep It Private:</strong> Do not share your login credentials outside the group.</li>
          <li><strong>No Abuse:</strong> No spamming, DDoS, or trying to break the site.</li>
        </ul>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
          <button type="button" class="btn" id="tosDeclineBtn">Decline</button>
          <button type="button" class="btn btn-accent" id="tosApproveBtn">Approve &amp; Continue</button>
        </div>
      </div>
    `;
    document.body.appendChild(tosGate);
    tosGate.querySelector('#tosDeclineBtn').onclick = async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      location.reload();
    };
    tosGate.querySelector('#tosApproveBtn').onclick = () => {
      appState.tosAccepted = TOS_VERSION;
      try { localStorage.setItem('astra.tos.accepted', TOS_VERSION); } catch {}
      fetch('/api/user/state', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tosAccepted: TOS_VERSION })
      }).catch(() => {});
      tosGate.remove();
    };
  }

  if (!userData.adFree && srvCfg?.adSlots?.enabled) {
    try {
      if (!sessionStorage.getItem('astra.ads.noted')) {
        sessionStorage.setItem('astra.ads.noted', '1');
        setTimeout(() => {
          openModal(`
            <div class="modal-head"><span>A quick note about ads</span><button type="button" class="tb-icon-btn" id="adNoteClose">\u2715</button></div>
            <div style="font-size:13.5px;line-height:1.58;color:var(--text);">
              Ads help keep Astra fast, online, and unblocked \u2014 you can browse, play games, stream music, and do whatever you want here for free.
            </div>
            <div style="margin-top:4px;padding:12px 14px;border-radius:12px;background:color-mix(in srgb,var(--accent) 10%,var(--bg-2-base));border:1px solid color-mix(in srgb,var(--accent) 32%,transparent);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:13px;font-weight:700;color:var(--bright-text);">Be Ad-free with Astra-Plus</div>
                <div style="font-size:11.5px;color:var(--text-muted);">Zero ads + 1,500 AI messages/day &amp; Screen Share</div>
              </div>
              <button type="button" class="btn btn-accent" id="adNotePlusBtn" style="height:30px;padding:0 12px;font-size:12px;">View Astra-Plus</button>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:6px;">
              <button type="button" class="btn" id="adNoteOkBtn">Continue</button>
            </div>
          `, (card) => {
            card.querySelector('#adNoteClose').onclick = closeModal;
            card.querySelector('#adNoteOkBtn').onclick = closeModal;
            card.querySelector('#adNotePlusBtn').onclick = () => { closeModal(); navigateRoute('/plans'); };
          });
        }, 250);
      }
    } catch {}
  }
}

if (authForm) {
  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authError.textContent = '';
    const u = document.getElementById('authUser').value.trim();
    const p = document.getElementById('authPass').value;
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p, remember: true })
      });
      const j = await r.json();
      if (!r.ok || !j.ok) {
        authError.textContent = j.error || 'Login failed';
        return;
      }
      await onAuthenticated(j.user, j.serverConfig);
    } catch {
      authError.textContent = 'Network error';
    }
  });
}

window.addEventListener('keydown', (e) => {
  if (!appState.panicEnabled || !appState.panicKey) return;
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;
  if (e.key === appState.panicKey) {
    e.preventDefault();
    try { location.replace(appState.panicUrl || 'https://docs.google.com/'); } catch { location.href = 'https://docs.google.com/'; }
  }
});

window.addEventListener('popstate', (e) => {
  const pathRoute = ROUTE_TITLES[location.pathname] ? location.pathname : '/h';
  const tab = getActiveTab();
  tab.route = pathRoute;
  tab.url = (e.state && e.state.url) || null;
  tab.title = tab.url ? tab.url.replace(/^https?:\/\//i, '').slice(0, 18) : (ROUTE_TITLES[pathRoute] || 'Home');
  renderTabs();
  syncActiveTabView();
});

(async function boot() {
  applyTheme('void');
  applyRailIcons();
  const hideSplash = () => {
    const sp = document.getElementById('astraBootSplash');
    if (sp) sp.classList.add('done');
  };
  // The splash covers the whole app, so it must never outlive the auth check.
  // Hydration below can take seconds on a cold start; it fills the shell in,
  // it does not gate the paint.
  const splashCap = setTimeout(hideSplash, 4000);
  try {
    const r = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (r.ok) {
      const j = await r.json();
      if (j && j.authenticated && j.user) {
        hideSplash();
        await onAuthenticated(j.user, j.serverConfig);
        return;
      }
    }
  } catch {}
  clearTimeout(splashCap);
  hideSplash();
  location.replace('/');
})();
