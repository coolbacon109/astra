// Lazy-loaded Netflix-style Movies hub (/m) — same shape as the anime page,
// retinted red. Catalog from Cinemeta, playback through the inline player.

import { createPlayer, slugify } from '/js/player.js?v=2';

const BUILTIN_PROVIDERS = [
  { id: 'cineby', name: 'Cineby', url: 'https://cineby.gd', description: 'Clean, fast HD movies & series streaming.', hue: 255 },
  { id: 'rivestream', name: 'Rive Stream', url: 'https://rive.stream', description: 'Modern multi-source movie & TV player.', hue: 195 },
  { id: 'braflix', name: 'Braflix', url: 'https://braflix.to', description: 'Popular movie & show catalog with subtitles.', hue: 345 },
  { id: 'vidbinge', name: 'VidBinge', url: 'https://vidbinge.com', description: 'Sleek 4K/HD movie & series streaming.', hue: 220 },
  { id: 'flicky', name: 'Flicky', url: 'https://flicky.host', description: 'Fast movies & shows with minimal clutter.', hue: 35 },
  { id: 'filmbaze', name: 'FilmBaze', url: 'https://filmbaze.com', description: 'Curated movies & trending TV releases.', hue: 285 },
  { id: 'autoembed', name: 'AutoEmbed', url: 'https://watch.autoembed.cc', description: 'Direct multi-server movie & show player.', hue: 165 },
  { id: 'hydrahd', name: 'HydraHD', url: 'https://hydrahd.me', description: 'HD movies & series with fast playback.', hue: 12 },
  { id: 'literaryhub', name: 'LiteraryHub', url: 'https://s3.amazonaws.com/angelfern/index.html?route=%2Fsearch%3Fquery%3DaHR0cHM6Ly9tLmZlcm4uYmVzdA%253D%253D%26v%3D%25221%2522', description: 'Opens the fern search with movies ready to browse.', hue: 205 },
  { id: 'youshows', name: 'YouShows', url: 'https://youshows.org', description: 'Movies and shows, found inside the ACH site.', hue: 24 }
];

const initialsFor = (name) => {
  const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const one = String(name || '?').replace(/[^A-Za-z0-9]/g, '');
  return (one.slice(0, 2) || '?').toUpperCase();
};

const BRAND_MARK = `
  <svg class="an-logo" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
    <defs>
      <linearGradient id="mvMarkGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#ff5a63" />
        <stop offset="0.55" stop-color="#e50914" />
        <stop offset="1" stop-color="#a3060d" />
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="32" height="32" rx="9.5" fill="url(#mvMarkGrad)" />
    <path d="M9 9.5h3.4l3.6 6 3.6-6H23v13h-3.2v-7.6L16 20.6l-3.8-5.7v7.6H9z" fill="#fff" />
  </svg>
`;

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  ctx.ensureCssLoaded('/css/anime.css');

  let catalog = { trending: [], action: [], scifi: [] };
  let animeFilms = [];
  let searchResults = null;

  container.innerHTML = `
    <div class="an-page mv-page">
      <header class="an-top">
        <div class="an-brand">
          ${BRAND_MARK}
          <span>Movies<em>.</em></span>
        </div>

        <form class="an-search" id="movieSearchForm">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="movieSearchInput" placeholder="Search movies & shows..." autocomplete="off" />
          <button type="button" class="an-clear" id="movieClearSearchBtn" hidden>Clear</button>
        </form>

        <div class="an-corner">
          <button type="button" class="an-sites-btn" id="mvSitesBtn" aria-expanded="false">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18"/></svg>
            <span>External sites</span>
            <span class="an-sites-count" id="mvSitesCount">${BUILTIN_PROVIDERS.length}</span>
            <svg class="an-caret" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>

          <div class="an-pop" id="mvSitesPop" hidden>
            <div class="an-pop-head">
              <input id="mvPopFilter" placeholder="Filter sites..." autocomplete="off" />
              <span id="mvPopCount"></span>
            </div>
            <div class="an-pop-list" id="mvPopList"></div>
          </div>
        </div>
      </header>

      <div id="movieHeroMount"></div>
      <div class="an-rows" id="movieRowsMount"><div class="an-empty">Loading movies catalog...</div></div>
    </div>
  `;

  const heroMount = container.querySelector('#movieHeroMount');
  const rowsMount = container.querySelector('#movieRowsMount');
  const sitesBtn = container.querySelector('#mvSitesBtn');
  const sitesPop = container.querySelector('#mvSitesPop');
  const popList = container.querySelector('#mvPopList');
  const popFilter = container.querySelector('#mvPopFilter');
  const popCount = container.querySelector('#mvPopCount');
  const searchInput = container.querySelector('#movieSearchInput');
  const clearBtn = container.querySelector('#movieClearSearchBtn');

  /* ---------------------------------------------------------------- */
  /* External sites popover                                            */
  /* ---------------------------------------------------------------- */

  const renderSites = () => {
    const q = (popFilter.value || '').trim().toLowerCase();
    const list = BUILTIN_PROVIDERS.filter((p) => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
    popCount.textContent = `${list.length} site${list.length === 1 ? '' : 's'}`;
    popList.innerHTML = list.length
      ? list.map((p) => `
        <button type="button" class="an-pop-item" data-open-url="${ctx.escapeHtml(p.url)}" data-open-name="${ctx.escapeHtml(p.name)}">
          <span class="an-pop-mark" style="--h:${p.hue};">${ctx.escapeHtml(initialsFor(p.name))}</span>
          <span class="an-pop-copy">
            <span class="an-pop-name">${ctx.escapeHtml(p.name)}</span>
            <span class="an-pop-desc">${ctx.escapeHtml(p.description)}</span>
          </span>
        </button>
      `).join('')
      : '<div class="an-pop-empty">Nothing matches that.</div>';

    popList.querySelectorAll('[data-open-url]').forEach((b) => {
      b.onclick = () => {
        closeSites();
        ctx.openExternalUrl(b.dataset.openUrl, { title: b.dataset.openName, engineOverride: 'scramjet' });
      };
    });
  };

  const openSites = () => {
    sitesPop.hidden = false;
    sitesBtn.setAttribute('aria-expanded', 'true');
    sitesBtn.classList.add('open');
    popFilter.value = '';
    renderSites();
    popFilter.focus();
  };

  const closeSites = () => {
    sitesPop.hidden = true;
    sitesBtn.setAttribute('aria-expanded', 'false');
    sitesBtn.classList.remove('open');
  };

  sitesBtn.onclick = (e) => {
    e.stopPropagation();
    if (sitesPop.hidden) openSites();
    else closeSites();
  };
  sitesPop.onclick = (e) => e.stopPropagation();
  popFilter.oninput = renderSites;

  const onDocClick = () => { if (!sitesPop.hidden) closeSites(); };
  const onKey = (e) => { if (e.key === 'Escape' && !sitesPop.hidden) closeSites(); };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);

  /* ---------------------------------------------------------------- */
  /* Inline player                                                     */
  /* ---------------------------------------------------------------- */

  let player = null;

  const startPlayer = (opts) => {
    if (player) { player.destroy(); player = null; }
    ctx.ensureCssLoaded('/css/player.css');
    player = createPlayer(ctx, { ...opts, onClose: () => { player = null; } });
  };

  // Anime films carry AniList ids, so they resolve against the anime providers.
  function openAnimeFilm(item) {
    startPlayer({
      kind: 'anime',
      id: item.id,
      title: item.title || 'Anime',
      slug: slugify(item.romaji || item.title),
      episodes: item.episodes,
      ep: 1
    });
  }

  function openMoviePlayer(item) {
    const isSeries = item.kind === 'series';
    startPlayer({
      kind: isSeries ? 'tv' : 'movie',
      id: item.imdbId || item.id,
      title: item.title || 'Movie',
      year: item.year,
      ep: 1,
      season: 1
    });
  }

  /* ---------------------------------------------------------------- */
  /* Cards + rows                                                      */
  /* ---------------------------------------------------------------- */

  const card = (it, key, idx) => {
    const meta = [it.year ? String(it.year) : '', it.score ? `\u2605 ${it.score}` : ''].filter(Boolean).join(' \u00b7 ');
    const kind = it.kind === 'series' ? 'Series' : (key === 'animeFilms' ? 'Anime film' : 'Film');
    return `
      <div class="an-card" data-row="${key}" data-idx="${idx}">
        <div class="an-card-art">
          <img src="${ctx.escapeHtml(it.poster || '')}" alt="" loading="lazy" />
          <span class="an-kind">${ctx.escapeHtml(kind)}</span>
          <span class="an-card-play"><span>&#9654;</span></span>
        </div>
        <div class="an-card-title">${ctx.escapeHtml(it.title || 'Untitled')}</div>
        <div class="an-card-sub"><span>${ctx.escapeHtml(meta)}</span></div>
      </div>
    `;
  };

  const bindCards = (root) => {
    root.querySelectorAll('[data-row]').forEach((el) => {
      el.onclick = () => {
        const key = el.dataset.row;
        const list = key === 'animeFilms' ? animeFilms : (key === 'results' ? (searchResults || []) : (catalog[key] || []));
        const item = list[Number(el.dataset.idx)];
        if (!item) return;
        if (key === 'animeFilms') openAnimeFilm(item);
        else openMoviePlayer(item);
      };
    });
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  function renderCatalog() {
    if (searchResults) {
      heroMount.innerHTML = '';
      rowsMount.innerHTML = searchResults.length
        ? `
          <div class="an-row">
            <div class="an-row-head">
              <h2 class="an-row-title">Results for "${ctx.escapeHtml(searchInput.value.trim())}"</h2>
              <span class="an-row-sub">${searchResults.length} titles</span>
            </div>
            <div class="an-rail an-rail-wrap">
              ${searchResults.map((it, i) => card(it, 'results', i)).join('')}
            </div>
          </div>
        `
        : '<div class="an-empty">Nothing matched that. Try a shorter title.</div>';
      bindCards(rowsMount);
      return;
    }

    const hero = catalog.trending[0];
    if (hero) {
      const meta = [
        hero.score ? `<span class="an-score">&#9733; ${ctx.escapeHtml(hero.score)}</span>` : '',
        hero.year ? `<span>${ctx.escapeHtml(hero.year)}</span>` : '',
        (hero.genres || []).length ? `<span>${ctx.escapeHtml((hero.genres || []).join(' \u00b7 '))}</span>` : ''
      ].filter(Boolean).join('');
      heroMount.innerHTML = `
        <div class="an-hero">
          <img class="an-hero-art" src="${ctx.escapeHtml(hero.banner || hero.poster || '')}" alt="" />
          <div class="an-hero-scrim"></div>
          <div class="an-hero-body">
            <span class="an-hero-kicker">Featured movie</span>
            <h1 class="an-hero-title">${ctx.escapeHtml(hero.title || '')}</h1>
            <div class="an-hero-meta">${meta}</div>
            <div class="an-hero-desc">${ctx.escapeHtml(hero.desc || '')}</div>
            <div class="an-hero-actions">
              <button type="button" class="an-btn-primary" id="movieHeroPlay">&#9654; Play</button>
              <button type="button" class="an-btn-ghost" id="movieHeroSites">External sites</button>
            </div>
          </div>
        </div>
      `;
      heroMount.querySelector('#movieHeroPlay').onclick = () => openMoviePlayer(hero);
      heroMount.querySelector('#movieHeroSites').onclick = openSites;
    } else {
      heroMount.innerHTML = '';
    }

    const rows = [
      { key: 'trending', title: 'Trending movies', sub: 'What everyone is watching', items: catalog.trending },
      { key: 'action', title: 'Action & adventure', sub: 'Loud ones', items: catalog.action },
      { key: 'scifi', title: 'Sci-fi & thrillers', sub: 'Quiet ones', items: catalog.scifi },
      { key: 'animeFilms', title: 'Anime films', sub: 'From the anime catalogue', items: animeFilms }
    ].filter((r) => (r.items || []).length);

    rowsMount.innerHTML = rows.length
      ? rows.map((row) => `
        <div class="an-row">
          <div class="an-row-head">
            <h2 class="an-row-title">${row.title}</h2>
            <span class="an-row-sub">${row.sub}</span>
          </div>
          <div class="an-rail">
            ${row.items.map((it, i) => card(it, row.key, i)).join('')}
          </div>
        </div>
      `).join('')
      : '<div class="an-empty">Nothing to show right now.</div>';

    bindCards(rowsMount);
  }

  /* ---------------------------------------------------------------- */
  /* Data                                                              */
  /* ---------------------------------------------------------------- */

  const runSearch = async () => {
    const q = (searchInput.value || '').trim();
    if (!q) return;
    clearBtn.hidden = false;
    rowsMount.innerHTML = '<div class="an-empty">Searching...</div>';
    heroMount.innerHTML = '';
    const r = await fetch(`/api/catalog/movies?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' }).then((x) => x.json()).catch(() => null);
    searchResults = Array.isArray(r?.results) ? r.results : [];
    renderCatalog();
  };

  container.querySelector('#movieSearchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch();
  });

  clearBtn.onclick = () => {
    searchInput.value = '';
    clearBtn.hidden = true;
    searchResults = null;
    renderCatalog();
  };

  try {
    const [r, a] = await Promise.all([
      fetch('/api/catalog/movies', { credentials: 'same-origin' }).then((x) => x.json()).catch(() => null),
      fetch('/api/catalog/anime', { credentials: 'same-origin' }).then((x) => x.json()).catch(() => null)
    ]);
    if (r && r.ok) {
      catalog = { trending: r.trending || [], action: r.action || r.topRated || [], scifi: r.scifi || r.fresh || [] };
    }
    if (a && a.ok && Array.isArray(a.movies)) animeFilms = a.movies;
  } catch {}
  renderCatalog();

  return () => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKey);
    if (player) { player.destroy(); player = null; }
  };
}
