// Lazy-loaded Anime hub (/a) — Crunchyroll shelf, external sites in the corner.
// Movies live in their own view (views/movies.js, route /m); this page is anime only.

import { createPlayer, slugify } from '/js/player.js?v=2';

const ANIME_SITES = [
  { id: 'animetsu', name: 'Animetsu', url: 'https://animetsu.site/', desc: 'Clean, fast HD sub & dub', hue: 255, rec: true },
  { id: 'reanime', name: 'Re:Anime', url: 'https://reanime.cz/home', desc: 'Modern hub, fast streams', hue: 95 },
  { id: 'hianime', name: 'HiAnime', url: 'https://hianime.to', desc: 'Popular HD sub & dub', hue: 270 },
  { id: 'aniwatchtv', name: 'AniWatch', url: 'https://aniwatchtv.to', desc: 'Episode schedules', hue: 42 },
  { id: 'miruro', name: 'Miruro', url: 'https://www.miruro.com', desc: 'Multi-scraper, AniList sync', hue: 220 },
  { id: 'kotoplay', name: 'KotoPlay', url: 'https://kotoplay.to', desc: 'Multi-server playback', hue: 195 },
  { id: 'gotaku', name: 'Gotaku', url: 'https://gotaku.to', desc: 'Fast episode switching', hue: 40, badge: 'NEW' },
  { id: 'anipm', name: 'ani.pm', url: 'https://ani.pm', desc: 'Minimal, instant streams', hue: 210, badge: 'NEW' },
  { id: 'anizone', name: 'AniZone', url: 'https://anizone.to', desc: 'Sub & dub index', hue: 325 },
  { id: 'anikoto', name: 'AniKoto', url: 'https://anikoto.cz', desc: 'Curated, fast servers', hue: 205 },
  { id: 'anix', name: 'Anix', url: 'https://anix.to', desc: 'Clean player, tracking', hue: 295 },
  { id: 'kickassanime', name: 'KickAssAnime', url: 'https://kickassanime.am', desc: 'High-bitrate sub & dub', hue: 345 },
  { id: 'animekai', name: 'AnimeKai', url: 'https://animekai.to', desc: 'Primary domain', hue: 335 },
  { id: '9animetv', name: '9animeTV', url: 'https://9animetv.to', desc: 'Classic 9anime catalog', hue: 265 },
  { id: 'animepahe', name: 'animepahe', url: 'https://animepahe.si', desc: 'Crisp encoded episodes', hue: 350 },
  { id: 'animixplay', name: 'AniMixPlay', url: 'https://animixplay.to', desc: 'Fast aggregator', hue: 190 },
  { id: 'animekisa', name: 'AnimeKisa', url: 'https://animekisa.tv', desc: 'Sub & dub episodes', hue: 25 },
  { id: 'animeonsen', name: 'AnimeOnsen', url: 'https://animeonsen.com', desc: 'HD subtitled player', hue: 160 },
  { id: 'gogoanime', name: 'Gogoanime', url: 'https://gogoanime.tel', desc: 'Large episode archive', hue: 48 },
  { id: 'animefever', name: 'AnimeFever', url: 'https://animefever.nz', desc: 'HD and schedules', hue: 315 },
  { id: 'animeflv', name: 'AnimeFLV', url: 'https://animeflv.net', desc: 'Spanish subtitles', hue: 200 },
  { id: 'animesama', name: 'Anime-Sama', url: 'https://anime-sama.fr', desc: 'French VOSTFR & VF', hue: 230 },
  { id: 'anibd', name: 'AniBD', url: 'https://anibd.app', desc: 'Blu-ray quality', hue: 145 },
  { id: 'crunchyroll', name: 'Crunchyroll', url: 'https://www.crunchyroll.com', desc: 'Official platform', hue: 15 },
  { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com', desc: 'Anime and more', hue: 355 }
];

const ANIME_ROWS = [
  { key: 'trending', title: 'Trending now', sub: 'What everyone is watching', ranked: true },
  { key: 'airing', title: 'Airing right now', sub: 'New episodes weekly' },
  { key: 'popular', title: 'Most popular', sub: 'All time' },
  { key: 'topRated', title: 'Top rated', sub: 'Highest scored' },
  { key: 'upcoming', title: 'Coming soon', sub: 'Not out yet' }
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
      <linearGradient id="anMarkGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#ffab4d" />
        <stop offset="0.5" stop-color="#f47521" />
        <stop offset="1" stop-color="#dc4a0c" />
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="32" height="32" rx="9.5" fill="url(#anMarkGrad)" />
    <path d="M16 5.6c1.05 5.45 4.95 9.35 10.4 10.4-5.45 1.05-9.35 4.95-10.4 10.4-1.05-5.45-4.95-9.35-10.4-10.4 5.45-1.05 9.35-4.95 10.4-10.4Z" fill="#fff" />
    <circle cx="25.6" cy="6.6" r="2.05" fill="#14100c" />
  </svg>
`;

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  ctx.ensureCssLoaded('/css/anime.css');

  const state = {
    query: '',
    results: null,
    data: { trending: [], airing: [], popular: [], topRated: [], upcoming: [], movies: [] }
  };

  container.innerHTML = `
    <div class="an-page">
      <header class="an-top">
        <div class="an-brand">
          ${BRAND_MARK}
          <span>Anime<em>.</em></span>
        </div>

        <form class="an-search" id="animeSearchForm">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="animeSearchInput" placeholder="Search anime..." autocomplete="off" />
          <button type="button" class="an-clear" id="animeClearSearchBtn" hidden>Clear</button>
        </form>

        <div class="an-corner">
          <button type="button" class="an-sites-btn" id="anSitesBtn" aria-expanded="false">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18"/></svg>
            <span>External sites</span>
            <span class="an-sites-count" id="anSitesCount">${ANIME_SITES.length}</span>
            <svg class="an-caret" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>

          <div class="an-pop" id="anSitesPop" hidden>
            <div class="an-pop-head">
              <input id="anPopFilter" placeholder="Filter sites..." autocomplete="off" />
              <span id="anPopCount"></span>
            </div>
            <div class="an-pop-list" id="anPopList"></div>
          </div>
        </div>
      </header>

      <div id="animeHeroMount"></div>
      <div class="an-rows" id="animeRowsMount"><div class="an-empty">Loading the catalogue...</div></div>
    </div>
  `;

  const heroMount = container.querySelector('#animeHeroMount');
  const rowsMount = container.querySelector('#animeRowsMount');
  const sitesBtn = container.querySelector('#anSitesBtn');
  const sitesPop = container.querySelector('#anSitesPop');
  const popList = container.querySelector('#anPopList');
  const popFilter = container.querySelector('#anPopFilter');
  const popCount = container.querySelector('#anPopCount');
  const searchInput = container.querySelector('#animeSearchInput');
  const clearBtn = container.querySelector('#animeClearSearchBtn');

  /* ---------------------------------------------------------------- */
  /* External sites popover (corner)                                   */
  /* ---------------------------------------------------------------- */

  const renderSites = () => {
    const q = (popFilter.value || '').trim().toLowerCase();
    const list = ANIME_SITES.filter((s) => !q || s.name.toLowerCase().includes(q) || s.desc.toLowerCase().includes(q));
    popCount.textContent = `${list.length} site${list.length === 1 ? '' : 's'}`;
    popList.innerHTML = list.length
      ? list.map((s) => `
        <button type="button" class="an-pop-item" data-site-url="${ctx.escapeHtml(s.url)}" data-site-name="${ctx.escapeHtml(s.name)}">
          <span class="an-pop-mark" style="--h:${s.hue};">${ctx.escapeHtml(initialsFor(s.name))}</span>
          <span class="an-pop-copy">
            <span class="an-pop-name">${ctx.escapeHtml(s.name)}${s.rec ? ' <b>top pick</b>' : (s.badge ? ` <i>${ctx.escapeHtml(s.badge)}</i>` : '')}</span>
            <span class="an-pop-desc">${ctx.escapeHtml(s.desc)}</span>
          </span>
        </button>
      `).join('')
      : '<div class="an-pop-empty">Nothing matches that.</div>';

    popList.querySelectorAll('[data-site-url]').forEach((b) => {
      b.onclick = () => {
        closeSites();
        ctx.openExternalUrl(b.dataset.siteUrl, { title: b.dataset.siteName, engineOverride: 'scramjet' });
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
  /* Cards                                                             */
  /* ---------------------------------------------------------------- */

  const card = (it, idx, list, rank) => {
    const score = it.score ? `<b>&#9733; ${Number(it.score).toFixed(1)}</b>` : '';
    const metaText = it.episodes ? `${it.episodes} eps` : (it.format || 'TV');
    return `
      <div class="an-card${rank ? ' ranked' : ''}" data-ani-card data-list="${list}" data-idx="${idx}">
        <div class="an-card-art">
          <img src="${ctx.escapeHtml(it.poster || '')}" alt="" loading="lazy" />
          ${rank ? `<span class="an-rank-num">${rank}</span>` : ''}
          <span class="an-card-play"><span>&#9654;</span></span>
        </div>
        <div class="an-card-title">${ctx.escapeHtml(it.title || 'Untitled')}</div>
        <div class="an-card-sub">${score}<span>${ctx.escapeHtml(metaText)}</span></div>
      </div>
    `;
  };

  const bindCards = () => {
    container.querySelectorAll('[data-ani-card]').forEach((el) => {
      el.onclick = () => {
        const list = el.dataset.list;
        const idx = Number(el.dataset.idx);
        const item = list === 'results' ? (state.results || [])[idx] : (state.data[list] || [])[idx];
        if (item) openWatchSheet(item);
      };
    });
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const render = () => {
    if (state.query && state.results) {
      heroMount.innerHTML = '';
      const list = state.results;
      rowsMount.innerHTML = list.length
        ? `
          <div class="an-row-head">
            <h2 class="an-row-title">Results for "${ctx.escapeHtml(state.query)}"</h2>
            <span class="an-row-sub">${list.length} titles</span>
          </div>
          <div class="an-rail an-rail-wrap">
            ${list.map((it, i) => card(it, i, 'results', 0)).join('')}
          </div>
        `
        : '<div class="an-empty">Nothing matched that. Try a shorter title.</div>';
      bindCards();
      return;
    }

    const hero = (state.data.trending || [])[0];
    if (hero) {
      heroMount.innerHTML = `
        <div class="an-hero">
          <img class="an-hero-art" src="${ctx.escapeHtml(hero.banner || hero.poster || '')}" alt="" />
          <div class="an-hero-scrim"></div>
          <div class="an-hero-body">
            <span class="an-hero-kicker">#1 trending today</span>
            <h1 class="an-hero-title">${ctx.escapeHtml(hero.title || '')}</h1>
            <div class="an-hero-meta">
              ${hero.score ? `<span class="an-score">&#9733; ${Number(hero.score).toFixed(1)}</span>` : ''}
              ${hero.episodes ? `<span>${hero.episodes} episodes</span>` : ''}
              <span>Sub &amp; Dub</span>
            </div>
            <div class="an-hero-desc">${ctx.escapeHtml(hero.desc || '')}</div>
            <div class="an-hero-actions">
              <button type="button" class="an-btn-primary" id="animeHeroWatch">&#9654; Start watching</button>
              <button type="button" class="an-btn-ghost" id="animeHeroSites">Open external site</button>
            </div>
          </div>
        </div>
      `;
      heroMount.querySelector('#animeHeroWatch').onclick = () => openWatchSheet(hero);
      heroMount.querySelector('#animeHeroSites').onclick = openSites;
    } else {
      heroMount.innerHTML = '';
    }

    const rows = ANIME_ROWS.filter((r) => (state.data[r.key] || []).length);
    rowsMount.innerHTML = rows.length
      ? rows.map((row) => `
        <div class="an-row">
          <div class="an-row-head">
            <h2 class="an-row-title">${row.title}</h2>
            <span class="an-row-sub">${row.sub}</span>
          </div>
          <div class="an-rail">
            ${(state.data[row.key] || []).map((it, i) => card(it, i, row.key, row.ranked ? i + 1 : 0)).join('')}
          </div>
        </div>
      `).join('')
      : '<div class="an-empty">Nothing to show right now.</div>';

    bindCards();
  };

  /* ---------------------------------------------------------------- */
  /* Inline player                                                     */
  /* ---------------------------------------------------------------- */

  // Playback happens here, not on the provider site. The player loads the
  // provider page through the proxy into a frame that fills the workspace, and
  // picks a source that answered. "Open in proxy" is the escape hatch.
  let player = null;

  function openWatchSheet(item) {
    if (player) { player.destroy(); player = null; }
    ctx.ensureCssLoaded('/css/player.css');
    player = createPlayer(ctx, {
      kind: 'anime',
      id: item.id,
      title: item.title || 'Anime',
      slug: slugify(item.romaji || item.title),
      episodes: item.episodes,
      ep: 1,
      onClose: () => { player = null; }
    });
  }

  /* ---------------------------------------------------------------- */
  /* Data                                                              */
  /* ---------------------------------------------------------------- */

  const load = async () => {
    heroMount.innerHTML = '';
    rowsMount.innerHTML = '<div class="an-empty">Loading anime...</div>';
    try {
      const r = await fetch('/api/catalog/anime', { credentials: 'same-origin' }).then((x) => x.json());
      if (r && r.ok) {
        state.data = {
          trending: r.trending || [],
          airing: r.airing || [],
          popular: r.popular || [],
          topRated: r.topRated || [],
          upcoming: r.upcoming || [],
          movies: r.movies || []
        };
      }
    } catch {}
    render();
  };

  const runSearch = async () => {
    const q = (searchInput.value || '').trim();
    if (!q) return;
    state.query = q;
    clearBtn.hidden = false;
    rowsMount.innerHTML = '<div class="an-empty">Searching...</div>';
    heroMount.innerHTML = '';
    try {
      const r = await fetch(`/api/catalog/anime?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' }).then((x) => x.json());
      state.results = Array.isArray(r?.results) ? r.results : [];
    } catch {
      state.results = [];
    }
    render();
  };

  container.querySelector('#animeSearchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch();
  });

  clearBtn.onclick = () => {
    searchInput.value = '';
    clearBtn.hidden = true;
    state.query = '';
    state.results = null;
    render();
  };

  await load();

  return () => {
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKey);
    if (player) { player.destroy(); player = null; }
  };
}
