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
    const targetUrl = gameUrl(g);
    const directSrc = `/api/games/play?url=${encodeURIComponent(targetUrl)}`;
    ctx.openModal(`
      <div class="modal-head">
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(g.name || 'Game')}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn" id="gpProxyBtn" style="height:28px;padding:0 10px;font-size:11.5px;">Open in Proxy</button>
          <button type="button" class="btn btn-accent" id="gpFullBtn" style="height:28px;padding:0 10px;font-size:11.5px;">Fullscreen</button>
          <button type="button" class="tb-icon-btn" id="gpCloseBtn">✕</button>
        </div>
      </div>
      <div style="width:100%;height:72vh;background:#000;border-radius:12px;overflow:hidden;border:1px solid var(--border-3);">
        <iframe id="gpFrame" src="${directSrc}" allow="autoplay; fullscreen; gamepad; pointer-lock" allowfullscreen style="width:100%;height:100%;border:none;"></iframe>
      </div>
    `, (card) => {
      card.style.maxWidth = '960px';
      card.style.width = '94vw';
      const frame = card.querySelector('#gpFrame');
      card.querySelector('#gpCloseBtn').onclick = ctx.closeModal;
      card.querySelector('#gpFullBtn').onclick = () => {
        try { frame.requestFullscreen?.(); } catch {}
      };
      card.querySelector('#gpProxyBtn').onclick = () => {
        ctx.closeModal();
        ctx.openExternalUrl(targetUrl, { title: g.name || 'Game', engineOverride: 'scramjet' });
      };
    });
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
  renderGames();
}
