// Lazy-loaded Games Hub (/g)
let cachedGames = [];

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');

  container.innerHTML = `
    <div class="page-wrap">
      <div class="page-header">
        <div>
          <h1 class="page-title">Games</h1>
          <div class="page-sub" id="gamesCountSub">Loading catalog...</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <input class="field-input" id="gamesSearchInput" style="width:230px;height:36px;" placeholder="Search games..." />
          <button type="button" class="btn btn-accent" id="gamesRandomBtn" style="height:36px;">Random</button>
        </div>
      </div>
      <div class="cards-grid" id="gamesGridMount"></div>
    </div>
  `;

  const grid = container.querySelector('#gamesGridMount');
  const sub = container.querySelector('#gamesCountSub');
  const searchEl = container.querySelector('#gamesSearchInput');

  // Game files come from the repo's own GitHub Pages site, because raw
  // GitHub serves HTML as plain text and the proxy then shows an error page
  // instead of the game. Covers are images, so they stay on raw.
  const GN_HTML_BASE = 'https://gn-math.github.io/html';
  const GN_COVER_BASE = 'https://raw.githubusercontent.com/gn-math/covers/main';

  function gameUrl(g) {
    let u = String(g.url || '');
    if (!/^https?:\/\//i.test(u)) {
      u = `${GN_HTML_BASE}/${String(u).replace(/^\{HTML_URL\}\/?/, '').replace(/^\/+/, '')}`;
    } else {
      u = u.replace(/\{HTML_URL\}/g, GN_HTML_BASE);
    }
    return u;
  }

  function openGame(g) {
    if (!g || !g.url) return;
    ctx.openExternalUrl(gameUrl(g), { title: g.name || 'Game' });
  }

  let visibleLimit = 120;

  function renderGames() {
    const q = (searchEl.value || '').trim().toLowerCase();
    const list = q ? cachedGames.filter((g) => (g.name || '').toLowerCase().includes(q)) : cachedGames;
    const shown = list.slice(0, visibleLimit);
    sub.textContent = `${list.length} games ready`;
    grid.innerHTML = shown.map((g, idx) => {
      const thumb = String(g.cover || '').replace(/\{COVER_URL\}/g, GN_COVER_BASE);
      return `
        <div class="surface-card spot" style="cursor:pointer;" data-game-idx="${idx}">
          ${thumb ? `<img class="game-thumb" src="${ctx.escapeHtml(thumb)}" loading="lazy" alt="" onerror="this.style.display='none'" />` : ''}
          <div style="font-size:14px;font-weight:700;color:var(--bright-text);">${ctx.escapeHtml(g.name || 'Game')}</div>
        </div>
      `;
    }).join('') + (list.length > shown.length ? `
      <div style="grid-column:1 / -1;display:flex;justify-content:center;padding:12px 0;">
        <button type="button" class="btn btn-accent" id="gamesLoadMoreBtn">Load More (${list.length - shown.length} left)</button>
      </div>
    ` : '');

    grid.querySelectorAll('[data-game-idx]').forEach((card) => {
      card.onclick = () => openGame(list[Number(card.dataset.gameIdx)]);
    });
    grid.querySelector('#gamesLoadMoreBtn')?.addEventListener('click', () => {
      visibleLimit += 120;
      renderGames();
    });
  }

  searchEl.oninput = () => { visibleLimit = 120; renderGames(); };
  container.querySelector('#gamesRandomBtn').onclick = () => {
    if (!cachedGames.length) return;
    openGame(cachedGames[Math.floor(Math.random() * cachedGames.length)]);
  };

  if (!cachedGames.length) {
    try {
      const r = await fetch('/api/games', { credentials: 'same-origin' });
      const arr = await r.json();
      if (Array.isArray(arr)) {
        cachedGames = arr.filter((x) =>
          x &&
          x.name &&
          x.url &&
          (x.id === undefined || Number(x.id) >= 0) &&
          !/discord\.gg/i.test(String(x.url)) &&
          !/SUGGEST GAMES/i.test(String(x.name))
        );
      }
    } catch {}
  }
  // Our own additions go first in the catalog. Added once: the list is cached
  // between visits to this view.
  const fluid = { name: 'WebGL Fluid', url: 'https://paveldogreat.github.io/WebGL-Fluid-Simulation/' };
  if (!cachedGames.some((g) => g.url === fluid.url)) cachedGames.unshift(fluid);
  renderGames();
}
