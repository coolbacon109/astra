// Lazy-loaded Games Hub (/g) - GN Math, GMShelf, CKV, Seraph, Truffled & UGS
let cachedGames = [];
let activeLib = 'all';

const EXTRA_LIBRARIES = [
  { name: 'GMShelf Library', url: 'https://gmshelf.com', lib: 'gmshelf', desc: 'Full GMShelf unblocked games shelf' },
  { name: 'CKV Games Hub', url: 'https://ckv.pages.dev', lib: 'ckv', desc: 'CKV curated HTML5 & web games' },
  { name: 'Seraph Games', url: 'https://a456pur.github.io/seraph/games/', lib: 'seraph', desc: 'Seraph open-source games archive' },
  { name: 'Truffled Games', url: 'https://truffled.lol/g', lib: 'truffled', desc: 'Truffled web ports & arcade' },
  { name: 'UGS (Ultimate Game Stash)', url: 'https://bubbls.github.io/UGS-Assets/', lib: 'ugs', desc: 'Ultimate Game Stash collection' },
  { name: '1v1.LOL', url: 'https://1v1.lol', lib: 'ugs' },
  { name: 'Slope', url: 'https://kdata1.com/2020/05/slope/', lib: 'seraph' },
  { name: 'Retro Bowl', url: 'https://game316009.konggames.com/gamez/0031/6009/live/index.html', lib: 'gmshelf' },
  { name: 'Minecraft (Eaglercraft)', url: 'https://eaglercraft.com/mc/1.8.8/', lib: 'truffled' },
  { name: 'Subway Surfers', url: 'https://dddavit.github.io/subway/', lib: 'ckv' },
  { name: 'Geometry Dash', url: 'https://scratch.mit.edu/projects/105500895/embed', lib: 'seraph' },
  { name: 'BitLife', url: 'https://ubg365.github.io/bitlife-life-simulator/play.html', lib: 'gmshelf' },
  { name: 'Cookie Clicker', url: 'https://ozh.github.io/cookieclicker/', lib: 'ugs' },
  { name: 'Drift Hunters', url: 'https://drift-hunters.pages.dev/', lib: 'ckv' },
  { name: 'Basket Random', url: 'https://basket-random.pages.dev/', lib: 'truffled' },
  { name: 'Moto X3M', url: 'https://moto-x3m.pages.dev/', lib: 'gmshelf' }
];

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');

  container.innerHTML = `
    <div class="page-wrap">
      <div class="page-header">
        <div>
          <h1 class="page-title">Games</h1>
          <div class="page-sub" id="gamesCountSub">Loading catalog...</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input class="field-input" id="gamesSearchInput" style="width:230px;height:36px;" placeholder="Search games..." />
          <button type="button" class="btn btn-accent" id="gamesRandomBtn" style="height:36px;">Random</button>
        </div>
      </div>
      <div id="gamesLibPills" style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px;">
        ${[
          { id: 'all', label: 'All Libraries' },
          { id: 'gnmath', label: 'GN Math' },
          { id: 'gmshelf', label: 'GMShelf' },
          { id: 'ckv', label: 'CKV' },
          { id: 'seraph', label: 'Seraph' },
          { id: 'truffled', label: 'Truffled' },
          { id: 'ugs', label: 'UGS' }
        ].map((l) => `<button type="button" class="btn ${activeLib === l.id ? 'btn-accent' : ''}" data-lib="${l.id}" style="height:30px;padding:0 12px;border-radius:999px;font-size:12px;">${l.label}</button>`).join('')}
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
    const byLib = activeLib === 'all' ? cachedGames : cachedGames.filter((g) => (g.lib || 'gnmath') === activeLib);
    const list = q ? byLib.filter((g) => (g.name || '').toLowerCase().includes(q)) : byLib;
    const shown = list.slice(0, visibleLimit);
    sub.textContent = `${list.length} games ready`;
    grid.innerHTML = shown.map((g, idx) => {
      const thumb = String(g.cover || '').replace(/\{COVER_URL\}/g, GN_COVER_BASE);
      const libTag = String(g.lib || 'gnmath').toUpperCase();
      return `
        <div class="surface-card spot" style="cursor:pointer;" data-game-idx="${idx}">
          ${thumb ? `<img class="game-thumb" src="${ctx.escapeHtml(thumb)}" loading="lazy" alt="" onerror="this.style.display='none'" />` : ''}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <div style="font-size:14px;font-weight:700;color:var(--bright-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${ctx.escapeHtml(g.name || 'Game')}</div>
            <span style="font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:999px;background:rgba(255,255,255,0.08);color:var(--text-muted);flex-shrink:0;">${ctx.escapeHtml(libTag)}</span>
          </div>
          ${g.desc ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${ctx.escapeHtml(g.desc)}</div>` : ''}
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

  container.querySelectorAll('[data-lib]').forEach((btn) => {
    btn.onclick = () => {
      activeLib = btn.dataset.lib || 'all';
      visibleLimit = 120;
      container.querySelectorAll('[data-lib]').forEach((b) => b.classList.toggle('btn-accent', b.dataset.lib === activeLib));
      renderGames();
    };
  });

  searchEl.oninput = () => { visibleLimit = 120; renderGames(); };
  container.querySelector('#gamesRandomBtn').onclick = () => {
    const pool = activeLib === 'all' ? cachedGames : cachedGames.filter((g) => (g.lib || 'gnmath') === activeLib);
    if (!pool.length) return;
    openGame(pool[Math.floor(Math.random() * pool.length)]);
  };

  if (!cachedGames.length) {
    try {
      const r = await fetch('/api/games', { credentials: 'same-origin' });
      const arr = await r.json();
      const gnList = Array.isArray(arr)
        ? arr.filter((x) =>
            x &&
            x.name &&
            x.url &&
            (x.id === undefined || Number(x.id) >= 0) &&
            !/discord\.gg/i.test(String(x.url)) &&
            !/SUGGEST GAMES/i.test(String(x.name))
          ).map((x) => ({ ...x, lib: 'gnmath' }))
        : [];
      cachedGames = [...EXTRA_LIBRARIES, ...gnList];
    } catch {
      cachedGames = [...EXTRA_LIBRARIES];
    }
  }
  renderGames();
}
