// Lazy-loaded Crunchyroll-Style Anime Hub (/a) - Built-in Catalog + Multi-Source Player + External Sites
const BUILTIN_PROVIDERS = [
  { id: 'animetsu', name: 'Animetsu', url: 'https://animetsu.site/', description: 'Clean, fast anime streaming with HD sub & dub.', order: 1, recommended: true, enabled: true, hue: 255 },
  { id: 'reanime', name: 'Re:Anime', url: 'https://reanime.cz/home', description: 'Modern anime hub with fast streams & clean UI.', order: 2, enabled: true, hue: 95 },
  { id: 'hianime', name: 'HiAnime', url: 'https://hianime.to', description: 'Popular HD anime streaming with sub & dub.', order: 3, enabled: true, hue: 270 },
  { id: 'aniwatchtv', name: 'AniWatch', url: 'https://aniwatchtv.to', description: 'Fast anime streaming with episode schedules.', order: 4, enabled: true, hue: 42 },
  { id: 'miruro', name: 'Miruro', url: 'https://www.miruro.com', description: 'Multi-scraper anime player with AniList sync.', order: 5, enabled: true, hue: 220 },
  { id: 'kotoplay', name: 'KotoPlay', url: 'https://kotoplay.to', description: 'Smooth anime catalog & multi-server playback.', order: 6, enabled: true, hue: 195 },
  { id: 'gotaku', name: 'Gotaku', url: 'https://gotaku.to', description: 'Sleek anime interface with fast episode switching.', order: 7, badge: 'NEW', enabled: true, hue: 40 },
  { id: 'anipm', name: 'ani.pm', url: 'https://ani.pm', description: 'Minimalist anime catalog & instant streaming.', order: 8, badge: 'NEW', enabled: true, hue: 210 },
  { id: 'anizone', name: 'AniZone', url: 'https://anizone.to', description: 'Subbed & dubbed anime index with clean layout.', order: 9, enabled: true, hue: 325 },
  { id: 'anikoto', name: 'AniKoto', url: 'https://anikoto.cz', description: 'Curated anime catalog with fast servers.', order: 10, enabled: true, hue: 205 },
  { id: 'anix', name: 'Anix', url: 'https://anix.to', description: 'Clean anime streaming & episode tracking.', order: 11, enabled: true, hue: 295 },
  { id: 'kickassanime', name: 'KickAssAnime', url: 'https://kickassanime.am', description: 'High-bitrate subbed & dubbed anime.', order: 12, enabled: true, hue: 345 },
  { id: 'animekai-to', name: 'AnimeKai', url: 'https://animekai.to', description: 'Primary AnimeKai domain.', order: 13, enabled: true, hue: 335 },
  { id: 'animekai-1', name: 'AnimeKai 1', url: 'https://animekai.be', description: 'AnimeKai mirror (.be).', order: 14, enabled: true, hue: 335 },
  { id: 'animekai-2', name: 'AnimeKai 2', url: 'https://animekai.com.ro', description: 'AnimeKai mirror (.com.ro).', order: 15, enabled: true, hue: 285 },
  { id: '9animetv', name: '9animeTV', url: 'https://9animetv.to', description: 'Classic 9anime catalog & multi-server.', order: 16, enabled: true, hue: 265 },
  { id: '9anime', name: '9anime', url: 'https://9anime.to', description: '9anime streaming hub.', order: 17, enabled: true, hue: 260 },
  { id: 'animepahe', name: 'animepahe', url: 'https://animepahe.si', description: 'Lightweight, crisp encoded anime episodes.', order: 18, enabled: true, hue: 350 },
  { id: 'animixplay', name: 'AniMixPlay', url: 'https://animixplay.to', description: 'Fast anime aggregator & player.', order: 19, enabled: true, hue: 190 },
  { id: 'aniwatcher', name: 'AniWatcher', url: 'https://aniwatcher.com', description: 'Anime directory & streaming.', order: 20, enabled: true, hue: 175 },
  { id: 'animekisa', name: 'AnimeKisa', url: 'https://animekisa.tv', description: 'Subbed & dubbed anime episodes.', order: 21, enabled: true, hue: 25 },
  { id: 'animeonsen', name: 'AnimeOnsen', url: 'https://animeonsen.com', description: 'HD subtitled anime player.', order: 22, enabled: true, hue: 160 },
  { id: 'kuroani', name: 'KuroAni', url: 'https://kuroani.com', description: 'Dark-themed anime streaming.', order: 23, enabled: true, hue: 240 },
  { id: 'animedao', name: 'AnimeDao', url: 'https://animedao.to', description: 'Fast anime streaming library.', order: 24, enabled: true, hue: 10 },
  { id: 'gogoanime', name: 'Gogoanime', url: 'https://gogoanime.tel', description: 'Large anime episode archive.', order: 25, enabled: true, hue: 48 },
  { id: 'anitaku', name: 'Anitaku', url: 'https://anitaku.to', description: 'Gogoanime/Anitaku catalog.', order: 26, enabled: true, hue: 52 },
  { id: 'animefever', name: 'AnimeFever', url: 'https://animefever.nz', description: 'HD anime streaming & schedules.', order: 27, enabled: true, hue: 315 },
  { id: 'animeflv', name: 'AnimeFLV', url: 'https://animeflv.net', description: 'Spanish-subtitled anime catalog.', order: 28, enabled: true, hue: 200 },
  { id: 'animesama', name: 'Anime-Sama', url: 'https://anime-sama.fr', description: 'French VOSTFR & VF anime catalog.', order: 29, enabled: true, hue: 230 },
  { id: 'anibd', name: 'AniBD', url: 'https://anibd.app', description: 'Blu-ray quality anime streaming.', order: 30, enabled: true, hue: 145 },
  { id: 'crunchyroll', name: 'Crunchyroll', url: 'https://www.crunchyroll.com', description: 'Official anime streaming platform.', order: 31, enabled: true, hue: 15 },
  { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com', description: 'Anime and other entertainment.', order: 32, enabled: true, hue: 355 }
];

const BRAND_ART = {
  'animetsu': `<img class="prov-art" src="/assets/anime/animetsu-ref.jpg" alt="Animetsu" draggable="false" />`,
  'animekai-1': `<img class="prov-art" src="/assets/anime/animekai-ref.jpg" alt="AnimeKai" draggable="false" />`,
  'animekai-2': `<img class="prov-art" src="/assets/anime/animekai-ref.jpg" alt="AnimeKai" draggable="false" />`,
  'crunchyroll': `<img class="prov-art" src="/assets/anime/crunchyroll-ref.jpg" alt="Crunchyroll" draggable="false" />`,
  'netflix': `<img class="prov-art" src="/assets/anime/netflix-ref.jpg" alt="Netflix" draggable="false" />`
};

const initialsFor = (name) => {
  const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const one = String(name || '?').replace(/[^A-Za-z0-9]/g, '');
  return (one.slice(0, 2) || '?').toUpperCase();
};

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  let catalog = { trending: [], popular: [], topRated: [] };
  let searchResults = null;

  container.innerHTML = `
    <div class="page-wrap" style="gap:20px;">
      <div class="page-header" style="margin-bottom:0;">
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="width:10px;height:28px;border-radius:999px;background:#f47521;display:inline-block;"></span>
          <div>
            <h1 class="page-title" style="display:flex;align-items:center;gap:8px;">Anime <span style="font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(244,117,33,0.16);color:#fb923c;border:1px solid rgba(244,117,33,0.35);">Crunchyroll Mode</span></h1>
            <div class="page-sub">Stream episodes in-app across multiple sources or launch external sites</div>
          </div>
        </div>
        <form id="animeSearchForm" style="display:flex;gap:8px;align-items:center;">
          <input class="field-input" id="animeSearchInput" style="width:230px;height:36px;border-radius:999px;" placeholder="Search anime..." />
          <button type="submit" class="btn btn-accent" style="height:36px;background:#f47521;border-color:#f47521;color:#fff;">Search</button>
          <button type="button" class="btn" id="animeClearSearchBtn" style="display:none;height:36px;">Clear</button>
        </form>
      </div>

      <div id="animeHeroMount"></div>
      <div id="animeRowsMount"><div style="color:var(--text-muted);font-size:13px;">Loading anime catalog...</div></div>

      <div style="margin-top:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <h2 style="margin:0;font-size:16px;font-weight:800;color:var(--bright-text);">External Anime Sites</h2>
          <span style="font-size:12px;color:var(--text-muted);">Opens inside Astra proxy</span>
        </div>
        <div class="cards-grid prov-grid" id="animeProvidersGrid">
          ${BUILTIN_PROVIDERS.map((p) => {
            const hue = Number.isFinite(p.hue) ? p.hue : 265;
            const art = BRAND_ART[String(p.id || '')] || null;
            return `
              <div class="prov-card spot">
                <div class="prov-banner ${art ? 'has-art' : ''}" style="--h:${hue};">
                  ${art || `<span class="prov-banner-glyph">${ctx.escapeHtml(initialsFor(p.name))}</span>`}
                  ${p.recommended ? `<span style="position:absolute;top:10px;left:10px;z-index:2;padding:3px 9px;border-radius:999px;background:#f47521;color:#fff;font-size:10.5px;font-weight:800;">Recommended</span>` : (p.badge ? `<span style="position:absolute;top:10px;left:10px;z-index:2;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,0.16);color:#fbbf24;font-size:10px;font-weight:800;">${ctx.escapeHtml(p.badge)}</span>` : '')}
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

  function openAnimePlayer(item) {
    const eps = Math.max(1, Math.min(24, Number(item.episodes) || 12));
    let curEp = 1;
    let curServerIdx = 0;
    const serversFor = (ep) => [
      { name: 'VidSrc.icu (Sub)', url: `https://vidsrc.icu/embed/anime/${item.id}/${ep}/0` },
      { name: 'VidSrc.icu (Dub)', url: `https://vidsrc.icu/embed/anime/${item.id}/${ep}/1` },
      { name: '2Anime Embed', url: `https://2anime.xyz/embed/${encodeURIComponent(item.title)}-episode-${ep}` },
      { name: 'AutoEmbed', url: `https://player.autoembed.cc/embed/anime/${item.id}/${ep}` }
    ];

    ctx.openModal(`
      <div class="modal-head">
        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(item.title)}</span>
        <button type="button" class="tb-icon-btn" id="apClose">✕</button>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <select id="apServerSel" class="astra-select" style="height:30px;font-size:12px;padding:0 10px;">
          ${serversFor(1).map((s, i) => `<option value="${i}">${ctx.escapeHtml(s.name)}</option>`).join('')}
        </select>
        <select id="apEpSel" class="astra-select" style="height:30px;font-size:12px;padding:0 10px;">
          ${Array.from({ length: eps }, (_, i) => `<option value="${i + 1}">Episode ${i + 1}</option>`).join('')}
        </select>
        <button type="button" class="btn" id="apOpenExt" style="height:30px;font-size:12px;margin-left:auto;">Open on Animetsu &rarr;</button>
      </div>
      <div style="position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:12px;overflow:hidden;border:1px solid var(--border-3);">
        <iframe id="apFrame" src="" allowfullscreen referrerpolicy="no-referrer" style="width:100%;height:100%;border:none;"></iframe>
      </div>
      ${item.desc ? `<div style="font-size:12px;color:var(--text-muted);line-height:1.45;">${ctx.escapeHtml(item.desc)}</div>` : ''}
    `, (card) => {
      card.style.maxWidth = '780px';
      const frame = card.querySelector('#apFrame');
      const srvSel = card.querySelector('#apServerSel');
      const epSel = card.querySelector('#apEpSel');
      const load = () => {
        const list = serversFor(curEp);
        frame.src = (list[curServerIdx] || list[0]).url;
      };
      load();
      srvSel.onchange = () => { curServerIdx = Number(srvSel.value) || 0; load(); };
      epSel.onchange = () => { curEp = Number(epSel.value) || 1; load(); };
      card.querySelector('#apClose').onclick = ctx.closeModal;
      card.querySelector('#apOpenExt').onclick = () => {
        ctx.closeModal();
        ctx.openExternalUrl(`https://animetsu.site/search?q=${encodeURIComponent(item.title)}`, { title: item.title, engineOverride: 'scramjet' });
      };
    });
  }

  function renderCatalog() {
    const heroMount = container.querySelector('#animeHeroMount');
    const rowsMount = container.querySelector('#animeRowsMount');
    const allItems = [];

    if (searchResults) {
      if (heroMount) heroMount.innerHTML = '';
      rowsMount.innerHTML = `
        <h2 style="margin:0 0 10px;font-size:16px;font-weight:800;color:var(--bright-text);">Search Results (${searchResults.length})</h2>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:14px;">
          ${searchResults.map((it, idx) => `
            <div class="surface-card spot" data-ani-pick="s:${idx}" style="padding:8px;cursor:pointer;">
              <img src="${ctx.escapeHtml(it.poster)}" alt="" loading="lazy" style="width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:#111;" />
              <div style="font-size:13px;font-weight:700;color:var(--bright-text);margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(it.title)}</div>
              <div style="font-size:11px;color:#fb923c;">${it.score ? `★ ${it.score}` : ''} ${it.episodes ? `• ${it.episodes} eps` : ''}</div>
            </div>
          `).join('')}
        </div>
      `;
      rowsMount.querySelectorAll('[data-ani-pick]').forEach((el) => {
        el.onclick = () => {
          const [, i] = el.dataset.aniPick.split(':');
          openAnimePlayer(searchResults[Number(i)]);
        };
      });
      return;
    }

    const hero = catalog.trending[0];
    if (hero && heroMount) {
      heroMount.innerHTML = `
        <div style="position:relative;border-radius:18px;overflow:hidden;min-height:230px;display:flex;align-items:flex-end;padding:22px;background:#0e0e14;border:1px solid rgba(244,117,33,0.28);">
          <img src="${ctx.escapeHtml(hero.banner || hero.poster)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.42;" />
          <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(8,8,12,0.95) 20%,rgba(8,8,12,0.55) 65%,rgba(8,8,12,0.25) 100%);"></div>
          <div style="position:relative;z-index:1;max-width:560px;display:flex;flex-direction:column;gap:8px;">
            <span style="font-size:11px;font-weight:800;color:#fb923c;letter-spacing:0.06em;text-transform:uppercase;">#1 Trending Anime</span>
            <h2 style="margin:0;font-size:26px;font-weight:900;color:#fff;letter-spacing:-0.02em;">${ctx.escapeHtml(hero.title)}</h2>
            <div style="font-size:12.5px;color:#cbd5e1;line-height:1.45;">${ctx.escapeHtml(hero.desc || '')}</div>
            <div style="display:flex;gap:8px;margin-top:4px;">
              <button type="button" class="btn btn-accent" id="animeHeroWatch" style="background:#f47521;border-color:#f47521;color:#fff;font-weight:700;">▶ Watch Now</button>
            </div>
          </div>
        </div>
      `;
      heroMount.querySelector('#animeHeroWatch').onclick = () => openAnimePlayer(hero);
    }

    const rows = [
      { key: 'trending', title: 'Trending Now', items: catalog.trending },
      { key: 'popular', title: 'Popular This Season', items: catalog.popular },
      { key: 'topRated', title: 'Top Rated', items: catalog.topRated }
    ];
    rowsMount.innerHTML = rows.filter((r) => r.items?.length).map((row) => `
      <div style="margin-bottom:18px;">
        <h3 style="margin:0 0 10px;font-size:15.5px;font-weight:800;color:var(--bright-text);">${row.title}</h3>
        <div style="display:flex;gap:12px;overflow-x:auto;padding-bottom:6px;">
          ${row.items.map((it, idx) => `
            <div class="surface-card spot" data-row="${row.key}" data-idx="${idx}" style="width:152px;flex-shrink:0;padding:8px;cursor:pointer;">
              <img src="${ctx.escapeHtml(it.poster)}" alt="" loading="lazy" style="width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:10px;background:#111;" />
              <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(it.title)}</div>
              <div style="font-size:11px;color:#fb923c;">${it.score ? `★ ${it.score}` : ''} ${it.episodes ? `• ${it.episodes} eps` : ''}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `).join('');

    rowsMount.querySelectorAll('[data-row]').forEach((el) => {
      el.onclick = () => {
        const list = catalog[el.dataset.row] || [];
        const item = list[Number(el.dataset.idx)];
        if (item) openAnimePlayer(item);
      };
    });
  }

  container.querySelector('#animeSearchForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = container.querySelector('#animeSearchInput')?.value.trim();
    if (!q) return;
    container.querySelector('#animeClearSearchBtn').style.display = 'inline-flex';
    const r = await fetch(`/api/catalog/anime?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' }).then((x) => x.json()).catch(() => null);
    searchResults = Array.isArray(r?.results) ? r.results : [];
    renderCatalog();
  });
  container.querySelector('#animeClearSearchBtn')?.addEventListener('click', () => {
    searchResults = null;
    container.querySelector('#animeSearchInput').value = '';
    container.querySelector('#animeClearSearchBtn').style.display = 'none';
    renderCatalog();
  });

  try {
    const r = await fetch('/api/catalog/anime', { credentials: 'same-origin' }).then((x) => x.json());
    if (r && r.ok) {
      catalog = { trending: r.trending || [], popular: r.popular || [], topRated: r.topRated || [] };
      renderCatalog();
    }
  } catch {
    container.querySelector('#animeRowsMount').innerHTML = '';
  }
}
