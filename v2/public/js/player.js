// Inline player for anime and movies.
//
// Everything plays inside the app. The provider page is loaded through the
// proxy into a frame that fills the workspace, so the rail and the tabs stay
// exactly where they were and the view never navigates away. Sources come from
// /api/play/sources, which returns the provider list plus whether each one
// answered a probe a moment ago.

import { ensureProxyRuntimeReady, buildProxyUrl, loadProxiedFrame } from '/js/proxy-engine.js';

const EP_CHIP_LIMIT = 1500;
const LOAD_TIMEOUT = 14000;
const RUNTIME_WAIT = 12000;

export const slugify = (s) => String(s || '')
  .toLowerCase()
  .replace(/['\u2019]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80);

const ICON_BACK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>';
const ICON_EXT = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
const ICON_FULL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 9 4 4 9 4"/><polyline points="20 9 20 4 15 4"/><polyline points="4 15 4 20 9 20"/><polyline points="20 15 20 20 15 20"/></svg>';

/**
 * Builds the player and takes over the workspace.
 *
 * opts: {
 *   kind: 'anime' | 'movie' | 'tv',
 *   id, title, slug, poster,
 *   ep, season, dub, episodes,
 *   onClose()
 * }
 * Returns { el, destroy, setEpisode }.
 */
export function createPlayer(ctx, opts = {}) {
  const kind = opts.kind === 'movie' || opts.kind === 'tv' ? opts.kind : 'anime';
  const state = {
    kind,
    id: String(opts.id || '').trim(),
    title: opts.title || 'Untitled',
    slug: opts.slug || slugify(opts.title),
    ep: Math.max(1, Number(opts.ep) || 1),
    season: Math.max(1, Number(opts.season) || 1),
    dub: !!opts.dub,
    totalEps: Math.max(0, Number(opts.episodes) || 0),
    sources: [],
    activeIdx: -1,
    token: 0,
    closed: false
  };

  const isAnime = state.kind === 'anime';
  const isSeries = state.kind === 'tv';

  const el = document.createElement('div');
  el.className = 'pl-pane';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `${state.title} player`);

  const subLine = () => {
    if (isAnime) return `${state.dub ? 'Dub' : 'Sub'} \u00b7 Episode ${state.ep}`;
    if (isSeries) return `Season ${state.season} \u00b7 Episode ${state.ep}`;
    return opts.year ? String(opts.year) : 'Movie';
  };

  el.innerHTML = `
    <div class="pl-top">
      <button type="button" class="pl-back" id="plBack">${ICON_BACK}<span>Back</span></button>
      <div class="pl-titles">
        <div class="pl-title">${ctx.escapeHtml(state.title)}</div>
        <div class="pl-sub" id="plSub">${ctx.escapeHtml(subLine())}</div>
      </div>
      <div class="pl-actions">
        ${isAnime ? `
          <div class="pl-audio" id="plAudio" role="group" aria-label="Audio track">
            <button type="button" class="pl-audio-btn${state.dub ? '' : ' is-on'}" data-dub="0">Sub</button>
            <button type="button" class="pl-audio-btn${state.dub ? ' is-on' : ''}" data-dub="1">Dub</button>
          </div>
        ` : ''}
        <button type="button" class="pl-icon" id="plProxy" title="Open in proxy">${ICON_EXT}</button>
        <button type="button" class="pl-icon" id="plFull" title="Fullscreen">${ICON_FULL}</button>
      </div>
    </div>

    <div class="pl-stage">
      <iframe class="pl-frame" id="plFrame" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation allow-downloads" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="no-referrer"></iframe>
      <!-- No allow-top-navigation in the sandbox: an embed that tries to take the
           whole tab over (or bail to about:blank) stays inside this frame. -->
      <div class="pl-veil" id="plVeil">
        <div class="pl-spinner" aria-hidden="true"></div>
        <div class="pl-veil-text" id="plVeilText">Finding a source\u2026</div>
        <div class="pl-veil-actions" id="plVeilActions" hidden>
          <button type="button" class="pl-veil-btn" id="plRetry">Try again</button>
          <button type="button" class="pl-veil-btn pl-veil-btn-accent" id="plProxyAlt">Open in proxy</button>
        </div>
      </div>
    </div>

    <div class="pl-bottom">
      <div class="pl-bar">
        <span class="pl-bar-label">Servers</span>
        <div class="pl-chips" id="plServers"><span class="pl-hint">Looking for sources\u2026</span></div>
      </div>
      <div class="pl-bar pl-bar-eps" id="plEpRow" ${isAnime || isSeries ? '' : 'hidden'}>
        <button type="button" class="pl-step" id="plPrev" title="Previous episode">\u2039</button>
        <span class="pl-bar-label">Episodes</span>
        <div class="pl-chips" id="plEps"></div>
        <button type="button" class="pl-step" id="plNext" title="Next episode">\u203a</button>
      </div>
    </div>
  `;

  document.body.appendChild(el);

  // The pane covers the workspace, not the window: rail on the left, tab strip
  // and toolbar on top. Both measured, because the rail can be collapsed.
  const rail = document.querySelector('.rail');
  const strip = document.querySelector('.tabstrip');
  const toolbar = document.querySelector('.toolbar');
  el.style.setProperty('--pl-left', `${Math.round(rail ? rail.getBoundingClientRect().width : 52)}px`);
  el.style.setProperty('--pl-top', `${Math.round((strip ? strip.offsetHeight : 46) + (toolbar ? toolbar.offsetHeight : 44))}px`);

  const frame = el.querySelector('#plFrame');
  const veil = el.querySelector('#plVeil');
  const veilText = el.querySelector('#plVeilText');
  const veilActions = el.querySelector('#plVeilActions');
  const serverBox = el.querySelector('#plServers');
  const epBox = el.querySelector('#plEps');
  const epRow = el.querySelector('#plEpRow');
  const subEl = el.querySelector('#plSub');

  let loadTimer = null;

  const showVeil = (text, withActions = false) => {
    veilText.textContent = text;
    veilActions.hidden = !withActions;
    veil.classList.remove('is-hidden');
  };

  const hideVeil = () => {
    veil.classList.add('is-hidden');
    veilActions.hidden = true;
  };

  const proxyUrlFor = (url) => buildProxyUrl(url);

  const activeSource = () => state.sources[state.activeIdx] || null;

  const openExternal = () => {
    const src = activeSource();
    const url = src ? src.url : (opts.fallbackUrl || '');
    if (!url) return;
    destroy();
    ctx.openExternalUrl(url, { title: state.title, engineOverride: 'scramjet' });
  };

  const load = async () => {
    const src = activeSource();
    if (!src) return;
    const myToken = ++state.token;
    showVeil(`Loading ${src.name}\u2026`);

    // Armed before the runtime wait: a stalled proxy must not leave the veil up
    // forever with no way out.
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {
      if (state.closed || myToken !== state.token) return;
      showVeil(`${src.name} is taking too long. Try another server.`, true);
    }, LOAD_TIMEOUT);

    // The proxy only answers once its service worker and transport are live.
    // Awaiting the shared runtime promise is what stops the frame landing on
    // "Not found"; the cap is there because that promise can stall on a cold
    // start and a player with no exit is worse than one that admits defeat.
    let ready = false;
    try {
      ready = await Promise.race([
        ensureProxyRuntimeReady(),
        new Promise((resolve) => setTimeout(() => resolve(false), RUNTIME_WAIT))
      ]);
    } catch { ready = false; }
    if (state.closed || myToken !== state.token) return;
    if (!ready) {
      clearTimeout(loadTimer);
      showVeil('The proxy is still starting. Try again in a moment, or open the source directly.', true);
      return;
    }

    await loadProxiedFrame(frame, src.url);
  };
  frame.addEventListener('load', () => {
    if (!frame.src || frame.src === 'about:blank') return;
    clearTimeout(loadTimer);
    hideVeil();
  });

  const renderServers = () => {
    if (!state.sources.length) {
      serverBox.innerHTML = '<span class="pl-hint">No source answered. Try again in a moment.</span>';
      return;
    }
    serverBox.innerHTML = state.sources.map((s, i) => `
      <button type="button" class="pl-chip${i === state.activeIdx ? ' is-on' : ''}${s.reachable ? '' : ' is-dead'}" data-src="${i}"${s.reachable ? '' : ' title="Not answering right now"'}>
        ${ctx.escapeHtml(s.name || `Server ${i + 1}`)}
      </button>
    `).join('');
    serverBox.querySelectorAll('[data-src]').forEach((b) => {
      b.onclick = () => {
        const idx = Number(b.dataset.src);
        if (!Number.isInteger(idx) || idx === state.activeIdx) return;
        state.activeIdx = idx;
        renderServers();
        load();
      };
    });
  };

  const renderEpisodes = () => {
    if (!epRow || epRow.hidden) return;
    const total = state.totalEps;
    if (!total) {
      epBox.innerHTML = `<span class="pl-hint">Episode ${state.ep}</span>`;
    } else {
      const last = Math.min(total, EP_CHIP_LIMIT);
      const chips = [];
      for (let n = 1; n <= last; n++) {
        chips.push(`<button type="button" class="pl-chip pl-chip-ep${n === state.ep ? ' is-on' : ''}" data-ep="${n}">${n}</button>`);
      }
      epBox.innerHTML = chips.join('');
      epBox.querySelectorAll('[data-ep]').forEach((b) => {
        b.onclick = () => setEpisode(Number(b.dataset.ep));
      });
      const onChip = epBox.querySelector('.pl-chip-ep.is-on');
      if (onChip && onChip.scrollIntoView) onChip.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    const prev = el.querySelector('#plPrev');
    const next = el.querySelector('#plNext');
    if (prev) prev.disabled = state.ep <= 1;
    if (next) next.disabled = total > 0 && state.ep >= total;
  };

  const loadSources = async () => {
    const myToken = ++state.token;
    serverBox.innerHTML = '<span class="pl-hint">Looking for sources\u2026</span>';
    showVeil('Finding a source\u2026');

    const params = new URLSearchParams({ kind: state.kind, id: state.id, ep: String(state.ep) });
    if (isAnime) {
      params.set('dub', state.dub ? '1' : '0');
      if (state.slug) params.set('slug', state.slug);
    }
    if (isSeries) params.set('season', String(state.season));

    let payload = null;
    try {
      const r = await fetch(`/api/play/sources?${params.toString()}`, { credentials: 'same-origin' });
      payload = await r.json();
    } catch {
      payload = null;
    }
    if (state.closed || myToken !== state.token) return;

    if (!payload || !payload.ok || !Array.isArray(payload.sources)) {
      state.sources = [];
      state.activeIdx = -1;
      renderServers();
      showVeil('Could not reach the source list. Try again.', true);
      return;
    }

    state.sources = payload.sources;
    const firstGood = state.sources.findIndex((s) => s.reachable);
    state.activeIdx = firstGood >= 0 ? firstGood : (state.sources.length ? 0 : -1);
    renderServers();
    if (state.activeIdx < 0) {
      showVeil('No source answered. Try again in a moment.', true);
      return;
    }
    load();
  };

  function setEpisode(n) {
    const ep = Math.max(1, Number(n) || 1);
    if (ep === state.ep) return;
    state.ep = ep;
    if (subEl) subEl.textContent = subLine();
    renderEpisodes();
    loadSources();
  }

  const close = () => {
    destroy();
    if (typeof opts.onClose === 'function') opts.onClose();
  };

  function destroy() {
    if (state.closed) return;
    state.closed = true;
    clearTimeout(loadTimer);
    document.removeEventListener('keydown', onKey);
    try { frame.src = 'about:blank'; } catch {}
    el.remove();
  }

  const onKey = (e) => {
    if (e.key === 'Escape' && !document.querySelector('.modal-backdrop.open')) {
      e.preventDefault();
      close();
    }
  };

  el.querySelector('#plBack').onclick = close;
  el.querySelector('#plFull').onclick = () => {
    try { frame.requestFullscreen?.(); } catch {}
  };
  el.querySelector('#plProxy').onclick = openExternal;
  el.querySelector('#plProxyAlt').onclick = openExternal;
  el.querySelector('#plRetry').onclick = () => loadSources();

  const prevBtn = el.querySelector('#plPrev');
  const nextBtn = el.querySelector('#plNext');
  if (prevBtn) prevBtn.onclick = () => setEpisode(state.ep - 1);
  if (nextBtn) nextBtn.onclick = () => setEpisode(state.ep + 1);

  const audio = el.querySelector('#plAudio');
  if (audio) {
    audio.querySelectorAll('[data-dub]').forEach((b) => {
      b.onclick = () => {
        const dub = b.dataset.dub === '1';
        if (dub === state.dub) return;
        state.dub = dub;
        audio.querySelectorAll('[data-dub]').forEach((x) => x.classList.toggle('is-on', x === b));
        if (subEl) subEl.textContent = subLine();
        loadSources();
      };
    });
  }

  document.addEventListener('keydown', onKey);

  renderEpisodes();
  if (!state.id) {
    renderServers();
    showVeil('This title has no id to look a source up with.', true);
  } else {
    loadSources();
  }

  return { el, destroy, setEpisode, get state() { return state; } };
}

export default createPlayer;
