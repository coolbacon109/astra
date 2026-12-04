// Lazy-loaded Games Hub (/g) - six libraries behind one grid
const LIBRARIES = [
  { key: '', label: 'All libraries', hint: 'Everything, every source' },
  { key: 'gn', label: 'GN Math', hint: 'The original zones list' },
  { key: 'seraph', label: 'Seraph', hint: 'Flash and emulators' },
  { key: 'ckv', label: 'CKV', hint: 'Big catalog, real covers' },
  { key: 'truffled', label: 'Truffled', hint: 'Curated shelf' },
  { key: 'ugs', label: 'UGS', hint: 'Largest index' },
  { key: 'gmshelf', label: 'GMShelf', hint: 'Seraph + CKV + Truffled + UGS' }
];

const RECENT_MAX = 12;

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  ctx.ensureCssLoaded('/css/games.css');

  const recentKey = `astra.games.recent.${ctx.appState.user?.username || 'anon'}`;
  const cache = new Map();      // library key -> games[]
  const loading = new Set();
  let active = '';
  let visibleLimit = 120;
  let featured = null;          // the game in the hero card

  const readRecent = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(recentKey) || '[]');
      return Array.isArray(raw) ? raw.filter((g) => g && g.name && g.url).slice(0, RECENT_MAX) : [];
    } catch {
      return [];
    }
  };
  const pushRecent = (g) => {
    const entry = { name: g.name, url: g.url, cover: g.cover || '', source: g.source || '' };
    const next = [entry, ...readRecent().filter((x) => x.url !== entry.url)].slice(0, RECENT_MAX);
    try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch {}
  };

  container.innerHTML = `
    <div class="gm-page">
      <header class="gm-head">
        <div class="gm-head-copy">
          <h1 class="gm-title">Games</h1>
          <p class="gm-sub" id="gmSub">Loading libraries...</p>
        </div>
        <div class="gm-tools">
          <label class="gm-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input id="gamesSearchInput" placeholder="Search every library..." autocomplete="off" />
            <button type="button" class="gm-clear" id="gmClear" hidden>&#10005;</button>
          </label>
          <button type="button" class="gm-random" id="gamesRandomBtn" title="Pick something at random">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>
            <span>Random</span>
          </button>
        </div>
      </header>

      <section class="gm-hero" id="gmHero" hidden>
        <div class="gm-hero-art-wrap">
          <img class="gm-hero-art" id="gmHeroArt" alt="" />
          <span class="gm-hero-glyph" id="gmHeroGlyph"></span>
        </div>
        <div class="gm-hero-meta">
          <span class="gm-hero-kicker">Featured &middot; <b id="gmHeroSrc">library</b></span>
          <h2 class="gm-hero-title" id="gmHeroTitle">Game</h2>
          <p class="gm-hero-sub">Straight off the shelf. Press play, or roll the dice for something else.</p>
          <div class="gm-hero-actions">
            <button type="button" class="btn btn-accent gm-hero-play" id="gmHeroPlay">Play now</button>
            <button type="button" class="btn gm-hero-shuffle" id="gmHeroShuffle">Shuffle</button>
          </div>
        </div>
      </section>

      <section class="gm-shelf" id="gmRecentShelf" hidden>
        <div class="gm-shelf-head">
          <h2 class="gm-shelf-title">Jump back in</h2>
          <button type="button" class="gm-shelf-clear" id="gmRecentClear">Clear</button>
        </div>
        <div class="gm-carousel" id="gmRecentRow"></div>
      </section>

      <nav class="gm-libs" id="gmLibs">
        ${LIBRARIES.map((l) => `
          <button type="button" class="gm-lib${l.key === '' ? ' active' : ''}" data-lib="${l.key}">
            <span class="gm-lib-name">${ctx.escapeHtml(l.label)}</span>
            <span class="gm-lib-hint">${ctx.escapeHtml(l.hint)}</span>
            <span class="gm-lib-count" data-count="${l.key}"></span>
          </button>
        `).join('')}
      </nav>

      <div class="gm-grid-wrap">
        <div class="gm-grid" id="gamesGridMount"></div>
        <div class="gm-empty" id="gmEmpty" hidden></div>
      </div>
    </div>
  `;

  const grid = container.querySelector('#gamesGridMount');
  const sub = container.querySelector('#gmSub');
  const emptyEl = container.querySelector('#gmEmpty');
  const searchEl = container.querySelector('#gamesSearchInput');
  const clearBtn = container.querySelector('#gmClear');
  const heroEl = container.querySelector('#gmHero');
  const recentShelf = container.querySelector('#gmRecentShelf');
  const recentRow = container.querySelector('#gmRecentRow');

  /* ---------------------------------------------------------------- */
  /* Data                                                              */
  /* ---------------------------------------------------------------- */

  const setBadge = (key, games) => {
    const badge = container.querySelector(`[data-count="${key}"]`);
    if (badge) badge.textContent = games.length ? games.length.toLocaleString() : '';
  };

  const fetchOne = async (key) => {
    const r = await fetch(`/api/games?src=${encodeURIComponent(key)}`, { credentials: 'same-origin' });
    const list = await r.json();
    const games = Array.isArray(list) ? list.filter((g) => g && g.name && g.url) : [];
    setBadge(key, games);
    return games;
  };

  const fetchLibrary = async (key) => {
    if (cache.has(key)) return cache.get(key);
    if (loading.has(key)) return [];
    loading.add(key);
    try {
      let games;
      if (key === '') {
        // "All libraries" is GN Math plus the merged gmshelf repos, deduped
        // here because the two indexes overlap heavily by title.
        const [gn, shelf] = await Promise.all([
          fetchOne('gn').catch(() => []),
          fetchOne('gmshelf').catch(() => [])
        ]);
        const seen = new Set();
        games = [...gn, ...shelf].filter((g) => {
          const id = g.name.toLowerCase();
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        games.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      } else {
        games = await fetchOne(key);
      }
      cache.set(key, games);
      setBadge(key, games);
      return games;
    } catch {
      cache.set(key, []);
      return [];
    } finally {
      loading.delete(key);
    }
  };

  const currentList = () => cache.get(active) || [];

  const sourceLabel = (key) => {
    if (!key) return 'all libraries';
    const hit = LIBRARIES.find((l) => l.key === key);
    return hit ? hit.label : key;
  };

  const initials = (name) => {
    const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    const one = String(name || '?').replace(/[^A-Za-z0-9]/g, '');
    return (one.slice(0, 2) || '?').toUpperCase();
  };

  /* ---------------------------------------------------------------- */
  /* Hero                                                              */
  /* ---------------------------------------------------------------- */

  // A blurred copy of the cover sits behind the card, same trick the music
  // hero uses, so the strip picks up the colours of whatever is featured.
  const renderHero = (game) => {
    featured = game || null;
    if (!game) {
      heroEl.hidden = true;
      return;
    }
    heroEl.hidden = false;
    heroEl.style.setProperty('--hero-art', game.cover ? `url("${game.cover.replace(/"/g, '%22')}")` : 'none');
    const art = container.querySelector('#gmHeroArt');
    const glyph = container.querySelector('#gmHeroGlyph');
    if (game.cover) {
      art.src = game.cover;
      art.style.display = '';
      glyph.style.display = 'none';
    } else {
      art.removeAttribute('src');
      art.style.display = 'none';
      glyph.style.display = '';
      glyph.textContent = initials(game.name);
    }
    container.querySelector('#gmHeroSrc').textContent = game.source ? sourceLabel(game.source) : sourceLabel(active);
    container.querySelector('#gmHeroTitle').textContent = game.name;
  };

  const pickFeatured = (list) => {
    if (!list.length) return null;
    const withArt = list.filter((g) => g.cover);
    const pool = withArt.length ? withArt : list;
    return pool[Math.floor(Math.random() * pool.length)];
  };

  /* ---------------------------------------------------------------- */
  /* Recent shelf                                                      */
  /* ---------------------------------------------------------------- */

  const renderRecent = () => {
    const recent = readRecent();
    recentShelf.hidden = !recent.length;
    if (!recent.length) {
      recentRow.innerHTML = '';
      return;
    }
    recentRow.innerHTML = recent.map((g, i) => `
      <button type="button" class="gm-mini" data-recent-idx="${i}" title="${ctx.escapeHtml(g.name)}">
        <span class="gm-mini-art">
          ${g.cover
            ? `<img src="${ctx.escapeHtml(g.cover)}" alt="" loading="lazy" onerror="this.remove()" />`
            : `<span class="gm-cover-fallback">${ctx.escapeHtml(initials(g.name))}</span>`}
        </span>
        <span class="gm-mini-name">${ctx.escapeHtml(g.name)}</span>
      </button>
    `).join('');
    recentRow.querySelectorAll('[data-recent-idx]').forEach((el) => {
      el.onclick = () => openGame(recent[Number(el.dataset.recentIdx)]);
    });
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const skeleton = () => Array.from({ length: 18 }, () => `
    <div class="gm-card gm-skeleton">
      <span class="gm-art gm-skeleton-art"></span>
      <span class="gm-skeleton-line"></span>
    </div>
  `).join('');

  const render = () => {
    const q = (searchEl.value || '').trim().toLowerCase();
    const all = currentList();
    const list = q ? all.filter((g) => g.name.toLowerCase().includes(q)) : all;
    clearBtn.hidden = !q;

    const shown = list.slice(0, visibleLimit);
    grid.innerHTML = shown.map((g, idx) => {
      const cover = g.cover
        ? `<img class="gm-cover" src="${ctx.escapeHtml(g.cover)}" alt="" loading="lazy" onerror="this.remove()" />`
        : `<span class="gm-cover gm-cover-fallback">${ctx.escapeHtml(initials(g.name))}</span>`;
      const tag = (active === '' && g.source) ? `<span class="gm-tag">${ctx.escapeHtml(sourceLabel(g.source))}</span>` : '';
      return `
        <button type="button" class="gm-card" data-game-idx="${idx}" title="${ctx.escapeHtml(g.name)}">
          <span class="gm-art">
            ${cover}
            <span class="gm-scrim" aria-hidden="true"></span>
            <span class="gm-play" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 4 20 12 7 20 7 4"/></svg></span>
            ${tag}
          </span>
          <span class="gm-name">${ctx.escapeHtml(g.name)}</span>
        </button>
      `;
    }).join('');

    if (list.length > shown.length) {
      grid.insertAdjacentHTML('beforeend', `
        <div class="gm-more">
          <button type="button" class="gm-more-btn" id="gamesLoadMoreBtn">Load 120 more <span>${list.length - shown.length} left</span></button>
        </div>
      `);
      grid.querySelector('#gamesLoadMoreBtn').onclick = () => {
        visibleLimit += 120;
        render();
      };
    }

    if (!list.length) {
      emptyEl.hidden = false;
      emptyEl.textContent = q
        ? `No match for "${searchEl.value.trim()}" in ${sourceLabel(active)}.`
        : 'That library returned nothing. Try another one.';
    } else {
      emptyEl.hidden = true;
    }

    grid.querySelectorAll('[data-game-idx]').forEach((el) => {
      el.onclick = () => openGame(list[Number(el.dataset.gameIdx)]);
    });

    sub.textContent = all.length
      ? `${all.length.toLocaleString()} games - ${sourceLabel(active)}`
      : 'Library unavailable right now';
  };

  /* ---------------------------------------------------------------- */
  /* Keyboard                                                          */
  /* ---------------------------------------------------------------- */

  // Arrow keys walk the wall the way it is drawn: the column count is read off
  // the real layout, so it keeps working at every breakpoint without a magic
  // number. Enter is left to the button itself.
  grid.addEventListener('keydown', (e) => {
    const cards = [...grid.querySelectorAll('[data-game-idx]')];
    const i = cards.indexOf(document.activeElement);
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) {
      const next = cards[i + step];
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const top = cards[0].offsetTop;
      const perRow = Math.max(1, cards.filter((c) => c.offsetTop === top).length);
      const next = cards[i + (e.key === 'ArrowDown' ? perRow : -perRow)];
      if (next) next.focus();
    }
  });

  /* ---------------------------------------------------------------- */
  /* Player                                                            */
  /* ---------------------------------------------------------------- */

  function openGame(g) {
    if (!g || !g.url) return;
    pushRecent(g);
    renderRecent();
    const directSrc = `/api/games/play?url=${encodeURIComponent(g.url)}`;
    ctx.openModal(`
      <div class="gm-player-bar">
        <span class="gm-player-name">${ctx.escapeHtml(g.name || 'Game')}</span>
        <span class="gm-player-spacer"></span>
        <button type="button" class="btn gm-player-btn" id="gpProxyBtn">Open in Proxy</button>
        <button type="button" class="btn btn-accent gm-player-btn" id="gpFullBtn">Fullscreen</button>
        <button type="button" class="tb-icon-btn" id="gpCloseBtn">&#10005;</button>
      </div>
      <div class="gm-player-stage">
        <iframe id="gpFrame" src="${directSrc}" allow="autoplay; fullscreen; gamepad; pointer-lock" allowfullscreen style="width:100%;height:100%;border:none;"></iframe>
      </div>
    `, (card) => {
      card.classList.add('gm-player-card');
      // The player covers the workspace only, so the rail and the tab strip stay
      // where they were. Both are measured rather than assumed: the rail can be
      // collapsed, and the chrome height changes with the layout.
      const rail = document.querySelector('.rail');
      const strip = document.querySelector('.tabstrip');
      const bar = document.querySelector('.toolbar');
      card.style.setProperty('--gm-left', `${Math.round(rail ? rail.getBoundingClientRect().width : 52)}px`);
      card.style.setProperty('--gm-top', `${Math.round((strip ? strip.offsetHeight : 46) + (bar ? bar.offsetHeight : 44))}px`);

      const frame = card.querySelector('#gpFrame');
      const close = () => { document.removeEventListener('keydown', onKey); ctx.closeModal(); };
      const onKey = (e) => {
        if (!card.isConnected) { document.removeEventListener('keydown', onKey); return; }
        if (e.key === 'Escape') { e.preventDefault(); close(); }
      };
      document.addEventListener('keydown', onKey);

      card.querySelector('#gpCloseBtn').onclick = close;
      card.querySelector('#gpFullBtn').onclick = () => {
        try { frame.requestFullscreen?.(); } catch {}
      };
      card.querySelector('#gpProxyBtn').onclick = () => {
        close();
        ctx.openExternalUrl(g.url, { title: g.name || 'Game', engineOverride: 'scramjet' });
      };
    });
  }

  /* ---------------------------------------------------------------- */
  /* Events                                                            */
  /* ---------------------------------------------------------------- */

  const selectLibrary = async (key) => {
    if (key === active && currentList().length) return;
    active = key;
    visibleLimit = 120;
    container.querySelectorAll('.gm-lib').forEach((b) => b.classList.toggle('active', b.dataset.lib === key));
    grid.innerHTML = skeleton();
    emptyEl.hidden = true;
    sub.textContent = 'Loading libraries...';
    heroEl.hidden = true;
    await fetchLibrary(key);
    render();
    renderHero(pickFeatured(currentList()));
  };

  container.querySelectorAll('.gm-lib').forEach((btn) => {
    btn.onclick = () => selectLibrary(btn.dataset.lib);
  });

  searchEl.oninput = () => { visibleLimit = 120; render(); };
  clearBtn.onclick = () => { searchEl.value = ''; visibleLimit = 120; render(); searchEl.focus(); };

  container.querySelector('#gamesRandomBtn').onclick = () => {
    const q = (searchEl.value || '').trim().toLowerCase();
    const pool = q ? currentList().filter((g) => g.name.toLowerCase().includes(q)) : currentList();
    if (!pool.length) return;
    openGame(pool[Math.floor(Math.random() * pool.length)]);
  };

  container.querySelector('#gmHeroPlay').onclick = () => { if (featured) openGame(featured); };
  container.querySelector('#gmHeroShuffle').onclick = () => {
    const next = pickFeatured(currentList());
    if (next) renderHero(next);
  };
  container.querySelector('#gmRecentClear').onclick = () => {
    try { localStorage.removeItem(recentKey); } catch {}
    renderRecent();
  };

  renderRecent();
  await selectLibrary('');
}
