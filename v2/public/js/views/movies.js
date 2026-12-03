// Lazy-loaded Netflix-Style Movies Hub (/m) - Built-in Catalog + Multi-Source Player + External Sites
const BUILTIN_PROVIDERS = [
  { id: 'cineby', name: 'Cineby', url: 'https://cineby.gd', description: 'Clean, fast HD movies & series streaming.', order: 1, enabled: true, hue: 255 },
  { id: 'rivestream', name: 'Rive Stream', url: 'https://rive.stream', description: 'Modern multi-source movie & TV player.', order: 2, enabled: true, hue: 195 },
  { id: 'braflix', name: 'Braflix', url: 'https://braflix.to', description: 'Popular movie & show catalog with subtitles.', order: 3, enabled: true, hue: 345 },
  { id: 'vidbinge', name: 'VidBinge', url: 'https://vidbinge.com', description: 'Sleek 4K/HD movie & series streaming.', order: 4, enabled: true, hue: 220 },
  { id: 'flicky', name: 'Flicky', url: 'https://flicky.host', description: 'Fast movies & shows with minimal clutter.', order: 5, enabled: true, hue: 35 },
  { id: 'filmbaze', name: 'FilmBaze', url: 'https://filmbaze.com', description: 'Curated movies & trending TV releases.', order: 6, enabled: true, hue: 285 },
  { id: 'autoembed', name: 'AutoEmbed', url: 'https://watch.autoembed.cc', description: 'Direct multi-server movie & show player.', order: 7, enabled: true, hue: 165 },
  { id: 'hydrahd', name: 'HydraHD', url: 'https://hydrahd.me', description: 'HD movies & series with fast playback.', order: 8, enabled: true, hue: 12 },
  { id: 'literaryhub', name: 'LiteraryHub', url: 'https://s3.amazonaws.com/angelfern/index.html?route=%2Fsearch%3Fquery%3DaHR0cHM6Ly9tLmZlcm4uYmVzdA%253D%253D%26v%3D%25221%2522', description: 'Opens the fern search with movies ready to browse.', order: 9, enabled: true, hue: 205 },
  { id: 'youshows', name: 'YouShows', url: 'https://youshows.org', description: 'Movies and shows, found inside the ACH site.', order: 10, enabled: true, hue: 24 }
];

const BRAND_ART = {
  'literaryhub': `<img class="prov-art" src="/assets/movies/literaryhub-ref.jpg" alt="LiteraryHub" draggable="false" />`,
  'youshows': `<img class="prov-art" src="/assets/movies/youshows-ref.jpg" alt="YouShows" draggable="false" />`
};

const initialsFor = (name) => {
  const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const one = String(name || '?').replace(/[^A-Za-z0-9]/g, '');
  return (one.slice(0, 2) || '?').toUpperCase();
};

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  let catalog = { trending: [], action: [], scifi: [] };
  let searchResults = null;

  container.innerHTML = `
    <div class="page-wrap" style="gap:20px;">
      <div class="page-header" style="margin-bottom:0;">
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="width:10px;height:28px;border-radius:999px;background:#e50914;display:inline-block;"></span>
          <div>
            <h1 class="page-title" style="display:flex;align-items:center;gap:8px;">Movies <span style="font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(229,9,20,0.16);color:#f87171;border:1px solid rgba(229,9,20,0.35);">Netflix Mode</span></h1>
            <div class="page-sub">Watch movies right inside Astra across multiple servers or open external sites</div>
          </div>
        </div>
        <form id="movieSearchForm" style="display:flex;gap:8px;align-items:center;">
          <input class="field-input" id="movieSearchInput" style="width:230px;height:36px;border-radius:999px;" placeholder="Search movies & shows..." />
          <button type="submit" class="btn btn-accent" style="height:36px;background:#e50914;border-color:#e50914;color:#fff;">Search</button>
          <button type="button" class="btn" id="movieClearSearchBtn" style="display:none;height:36px;">Clear</button>
        </form>
      </div>

      <div id="movieHeroMount"></div>
      <div id="movieRowsMount"><div style="color:var(--text-muted);font-size:13px;">Loading movies catalog...</div></div>

      <div style="margin-top:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <h2 style="margin:0;font-size:16px;font-weight:800;color:var(--bright-text);">External Movie Sites</h2>
          <span style="font-size:12px;color:var(--text-muted);">Opens inside Astra proxy</span>
        </div>
        <div class="cards-grid prov-grid" id="movieProvidersGrid">
          ${BUILTIN_PROVIDERS.map((p) => {
            const hue = Number.isFinite(p.hue) ? p.hue : 350;
            const art = BRAND_ART[String(p.id || '')] || null;
            return `
              <div class="prov-card spot">
                <div class="prov-banner ${art ? 'has-art' : ''}" style="--h:${hue};">
                  ${art || `<span class="prov-banner-glyph">${ctx.escapeHtml(initialsFor(p.name))}</span>`}
                </div>
                <div class="prov-body">
                  <div class="prov-name">${ctx.escapeHtml(p.name)}</div>
                  <div class="prov-desc">${ctx.escapeHtml(p.description || '')}</div>
                  <div class="prov-actions">
                    <button type="button" class="btn btn-accent prov-open" data-open-url="${ctx.escapeHtml(p.url)}" data-open-name="${ctx.escapeHtml(p.name)}" style="flex:1;">Open &rarr;</button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-open-url]').forEach((b) => {
    b.onclick = () => ctx.openExternalUrl(b.dataset.openUrl, { title: b.dataset.openName, engineOverride: 'scramjet' });
  });

  function openMoviePlayer(item) {
    let curServerIdx = 0;
    const servers = [
      { name: 'VidSrc.icu', url: `https://vidsrc.icu/embed/movie/${item.imdbId}` },
      { name: 'VidSrc.cc', url: `https://vidsrc.cc/v2/embed/movie/${item.imdbId}` },
      { name: 'AutoEmbed', url: `https://player.autoembed.cc/embed/movie/${item.imdbId}` },
      { name: '2Embed', url: `https://www.2embed.cc/embed/${item.imdbId}` }
    ];
    ctx.openModal(`
      <div class="modal-head">
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(item.title)} ${item.year ? `(${ctx.escapeHtml(item.year)})` : ''}</span>
        <button type="button" class="tb-icon-btn" id="mpClose">✕</button>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select id="mpServerSel" class="astra-select" style="height:30px;font-size:12px;padding:0 10px;">
          ${servers.map((s, i) => `<option value="${i}">${ctx.escapeHtml(s.name)}</option>`).join('')}
        </select>
        <button type="button" class="btn" id="mpOpenExt" style="height:30px;font-size:12px;margin-left:auto;">Open on Cineby &rarr;</button>
      </div>
      <div style="position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:12px;overflow:hidden;border:1px solid var(--border-3);">
        <iframe id="mpFrame" src="${servers[0].url}" allowfullscreen referrerpolicy="no-referrer" style="width:100%;height:100%;border:none;"></iframe>
      </div>
      ${item.actors ? `<div style="font-size:12px;color:var(--text-muted);">Cast: ${ctx.escapeHtml(item.actors)}</div>` : ''}
    `, (card) => {
      card.style.maxWidth = '780px';
      const frame = card.querySelector('#mpFrame');
      card.querySelector('#mpServerSel').onchange = (e) => {
        curServerIdx = Number(e.target.value) || 0;
        frame.src = (servers[curServerIdx] || servers[0]).url;
      };
      card.querySelector('#mpClose').onclick = ctx.closeModal;
      card.querySelector('#mpOpenExt').onclick = () => {
        ctx.closeModal();
        ctx.openExternalUrl(`https://cineby.gd/search?q=${encodeURIComponent(item.title)}`, { title: item.title, engineOverride: 'scramjet' });
      };
    });
  }

  function renderCatalog() {
    const heroMount = container.querySelector('#movieHeroMount');
    const rowsMount = container.querySelector('#movieRowsMount');

    if (searchResults) {
      if (heroMount) heroMount.innerHTML = '';
      rowsMount.innerHTML = `
        <h2 style="margin:0 0 10px;font-size:16px;font-weight:800;color:var(--bright-text);">Search Results (${searchResults.length})</h2>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:14px;">
          ${searchResults.map((it, idx) => `
            <div class="surface-card spot" data-mov-pick="s:${idx}" style="padding:8px;cursor:pointer;">
              <img src="${ctx.escapeHtml(it.poster)}" alt="" loading="lazy" style="width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:#111;" />
              <div style="font-size:13px;font-weight:700;color:var(--bright-text);margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(it.title)}</div>
              <div style="font-size:11px;color:#f87171;">${it.year || ''}</div>
            </div>
          `).join('')}
        </div>
      `;
      rowsMount.querySelectorAll('[data-mov-pick]').forEach((el) => {
        el.onclick = () => {
          const [, i] = el.dataset.movPick.split(':');
          openMoviePlayer(searchResults[Number(i)]);
        };
      });
      return;
    }

    const hero = catalog.trending[0];
    if (hero && heroMount) {
      heroMount.innerHTML = `
        <div style="position:relative;border-radius:18px;overflow:hidden;min-height:220px;display:flex;align-items:flex-end;padding:22px;background:#0e0e14;border:1px solid rgba(229,9,20,0.3);">
          <img src="${ctx.escapeHtml(hero.poster)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.35;filter:blur(2px);" />
          <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,8,12,0.96) 25%,rgba(8,8,12,0.6) 70%,rgba(8,8,12,0.25) 100%);"></div>
          <div style="position:relative;z-index:1;max-width:540px;display:flex;flex-direction:column;gap:8px;">
            <span style="font-size:11px;font-weight:800;color:#f87171;letter-spacing:0.06em;text-transform:uppercase;">Featured Movie</span>
            <h2 style="margin:0;font-size:26px;font-weight:900;color:#fff;letter-spacing:-0.02em;">${ctx.escapeHtml(hero.title)}</h2>
            <div style="font-size:12.5px;color:#cbd5e1;">${hero.year ? `${hero.year} • ` : ''}${ctx.escapeHtml(hero.actors || '')}</div>
            <div style="display:flex;gap:8px;margin-top:4px;">
              <button type="button" class="btn btn-accent" id="movieHeroPlay" style="background:#e50914;border-color:#e50914;color:#fff;font-weight:700;">▶ Play</button>
            </div>
          </div>
        </div>
      `;
      heroMount.querySelector('#movieHeroPlay').onclick = () => openMoviePlayer(hero);
    }

    const rows = [
      { key: 'trending', title: 'Trending Movies', items: catalog.trending },
      { key: 'action', title: 'Action & Adventure', items: catalog.action },
      { key: 'scifi', title: 'Sci-Fi & Thrillers', items: catalog.scifi }
    ];
    rowsMount.innerHTML = rows.filter((r) => r.items?.length).map((row) => `
      <div style="margin-bottom:18px;">
        <h3 style="margin:0 0 10px;font-size:15.5px;font-weight:800;color:var(--bright-text);">${row.title}</h3>
        <div style="display:flex;gap:12px;overflow-x:auto;padding-bottom:6px;">
          ${row.items.map((it, idx) => `
            <div class="surface-card spot" data-row="${row.key}" data-idx="${idx}" style="width:152px;flex-shrink:0;padding:8px;cursor:pointer;">
              <img src="${ctx.escapeHtml(it.poster)}" alt="" loading="lazy" style="width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:#111;" />
              <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(it.title)}</div>
              <div style="font-size:11px;color:#f87171;">${it.year || ''}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `).join('');

    rowsMount.querySelectorAll('[data-row]').forEach((el) => {
      el.onclick = () => {
        const list = catalog[el.dataset.row] || [];
        const item = list[Number(el.dataset.idx)];
        if (item) openMoviePlayer(item);
      };
    });
  }

  container.querySelector('#movieSearchForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = container.querySelector('#movieSearchInput')?.value.trim();
    if (!q) return;
    container.querySelector('#movieClearSearchBtn').style.display = 'inline-flex';
    const r = await fetch(`/api/catalog/movies?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' }).then((x) => x.json()).catch(() => null);
    searchResults = Array.isArray(r?.results) ? r.results : [];
    renderCatalog();
  });
  container.querySelector('#movieClearSearchBtn')?.addEventListener('click', () => {
    searchResults = null;
    container.querySelector('#movieSearchInput').value = '';
    container.querySelector('#movieClearSearchBtn').style.display = 'none';
    renderCatalog();
  });

  try {
    const r = await fetch('/api/catalog/movies', { credentials: 'same-origin' }).then((x) => x.json());
    if (r && r.ok) {
      catalog = { trending: r.trending || [], action: r.action || [], scifi: r.scifi || [] };
      renderCatalog();
    }
  } catch {
    container.querySelector('#movieRowsMount').innerHTML = '';
  }
}
