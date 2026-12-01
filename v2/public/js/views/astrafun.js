// Lazy-loaded astraisbetter.fun (Beta) (/fun) - Better, working alternative to nowgg.fun
const CLOUD_CATALOG = [
  {
    id: 'roblox',
    name: 'Roblox',
    cat: 'Roblox',
    desc: 'Play Roblox directly or via working Cloud Play providers (no 10s CONNECT timeout).',
    easyfun: 'https://www.easyfun.gg/games/roblox.html',
    nowggDirect: 'https://now.gg/apps/roblox-corporation/5349/roblox.html',
    astraUrl: 'https://www.roblox.com/home',
    hue: 220
  },
  {
    id: 'stumble',
    name: 'Stumble Guys',
    cat: 'Arcade',
    desc: 'Multiplayer knockout party royale via Cloud Play.',
    easyfun: 'https://www.easyfun.gg/games/stumble-guys.html',
    nowggDirect: 'https://now.gg/apps/scopely/5111/stumble-guys.html',
    hue: 35
  },
  {
    id: 'brawl',
    name: 'Brawl Stars',
    cat: 'Action',
    desc: '3v3 fast-paced multiplayer arena battles.',
    easyfun: 'https://www.easyfun.gg/games/brawl-stars.html',
    nowggDirect: 'https://now.gg/apps/supercell/1737/brawl-stars.html',
    hue: 45
  },
  {
    id: 'codm',
    name: 'Call of Duty: Mobile',
    cat: 'Action',
    desc: 'Multiplayer FPS & Battle Royale via Cloud Play.',
    easyfun: 'https://www.easyfun.gg/games/call-of-duty-mobile.html',
    nowggDirect: 'https://now.gg/apps/activision-publishing-inc/7935/call-of-duty.html',
    hue: 15
  },
  {
    id: 'geometry-dash',
    name: 'Geometry Dash',
    cat: 'Arcade',
    desc: 'Rhythm-based action platformer playable inside Astra or Cloud.',
    astraUrl: 'https://gn-math.github.io/html/44-fix2.html',
    nowggDirect: 'https://now.gg/apps/robtop-games/1500/geometry-dash-lite.html',
    hue: 195
  },
  {
    id: 'subway-surfers',
    name: 'Subway Surfers',
    cat: 'Arcade',
    desc: 'Endless runner playable right inside Astra.',
    astraUrl: 'https://gn-math.github.io/html/43-fix2.html',
    easyfun: 'https://www.easyfun.gg/games/subway-surfers.html',
    hue: 140
  },
  {
    id: 'minecraft',
    name: 'Minecraft 1.8.8',
    cat: 'Sandbox',
    desc: 'Classic sandbox survival & creative right inside Astra.',
    astraUrl: 'https://gn-math.github.io/html/181-fix.html',
    easyfun: 'https://www.easyfun.gg/games/minecraft.html',
    hue: 115
  },
  {
    id: 'cookie-run',
    name: 'Cookie Run: Kingdom',
    cat: 'Action',
    desc: 'Kingdom builder & RPG battles via Cloud Play.',
    nowggDirect: 'https://now.gg/apps/devsisters-corporation/3475/cookie-run-kingdom.html',
    easyfun: 'https://www.easyfun.gg/games/cookie-run-kingdom.html',
    hue: 280
  },
  {
    id: 'rl-sideswipe',
    name: 'Rocket League Sideswipe',
    cat: 'Arcade',
    desc: '2D car soccer arena via Cloud Play.',
    nowggDirect: 'https://now.gg/apps/psyonix-studios/6201/rocket-league-sideswipe.html',
    hue: 205
  },
  {
    id: 'melon-sandbox',
    name: 'Melon Sandbox',
    cat: 'Sandbox',
    desc: 'Physics ragdoll sandbox via Cloud Play.',
    nowggDirect: 'https://now.gg/apps/playducky/5462/melon-sandbox.html',
    hue: 130
  },
  {
    id: 'aptoide',
    name: 'Aptoide App Store',
    cat: 'Sandbox',
    desc: 'Cloud Android launcher via EasyFun / Now.gg.',
    easyfun: 'https://www.easyfun.gg/',
    nowggDirect: 'https://now.gg/apps/aptoide/5874/aptoide.html',
    hue: 18
  },
  {
    id: 'fortnite',
    name: 'Fortnite Cloud',
    cat: 'Action',
    desc: 'Battle Royale via cloud gaming.',
    easyfun: 'https://www.easyfun.gg/games/fortnite.html',
    nowggDirect: 'https://now.gg/apps/epic-games/7308/fortnite.html',
    hue: 265
  }
];

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  let activeCat = 'All';
  let query = '';

  function render() {
    const q = query.trim().toLowerCase();
    const list = CLOUD_CATALOG.filter((g) => {
      if (activeCat !== 'All' && g.cat !== activeCat) return false;
      if (q && !g.name.toLowerCase().includes(q) && !g.desc.toLowerCase().includes(q)) return false;
      return true;
    });

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div style="display:flex;align-items:center;gap:10px;">
              <h1 class="page-title">astraisbetter.fun</h1>
              <span class="badge-pill">Beta</span>
            </div>
            <div class="page-sub">Reliable Cloud &amp; Web Gaming without broken *.ip.nowgg.fun proxy timeouts</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <input class="field-input" id="funSearchInput" style="width:230px;height:36px;" placeholder="Search cloud games..." value="${ctx.escapeHtml(query)}" />
          </div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${['All', 'Roblox', 'Action', 'Arcade', 'Sandbox'].map((c) => `
            <button type="button" class="btn ${activeCat === c ? 'btn-accent' : ''}" data-fun-cat="${c}" style="height:32px;padding:0 12px;font-size:12.5px;">${c}</button>
          `).join('')}
        </div>

        <div class="cards-grid">
          ${list.map((g) => `
            <div class="prov-card spot">
              <div class="prov-banner" style="--h:${g.hue || 210};">
                <span class="prov-banner-glyph">${ctx.escapeHtml(g.name.slice(0, 2).toUpperCase())}</span>
                <span class="badge-pill">${ctx.escapeHtml(g.cat)}</span>
              </div>
              <div class="prov-body">
                <div class="prov-name">${ctx.escapeHtml(g.name)}</div>
                <div class="prov-desc">${ctx.escapeHtml(g.desc)}</div>
                <div class="prov-foot" style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${g.astraUrl ? `<button type="button" class="btn btn-accent" data-fun-astra="${ctx.escapeHtml(g.astraUrl)}" data-fun-title="${ctx.escapeHtml(g.name)}" style="flex:1;min-width:96px;">Play in Astra</button>` : ''}
                  ${g.easyfun ? `<button type="button" class="btn ${!g.astraUrl ? 'btn-accent' : ''}" data-fun-ext="${ctx.escapeHtml(g.easyfun)}" style="flex:1;min-width:96px;">EasyFun ↗</button>` : ''}
                  ${g.nowggDirect ? `<button type="button" class="btn" data-fun-ext="${ctx.escapeHtml(g.nowggDirect)}">Now.gg ↗</button>` : ''}
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const inp = container.querySelector('#funSearchInput');
    inp?.addEventListener('input', () => {
      query = inp.value;
      render();
      const nextInp = container.querySelector('#funSearchInput');
      if (nextInp) {
        nextInp.focus();
        nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
      }
    });
    container.querySelectorAll('[data-fun-cat]').forEach((b) => {
      b.onclick = () => { activeCat = b.dataset.funCat; render(); };
    });
    container.querySelectorAll('[data-fun-astra]').forEach((b) => {
      b.onclick = () => ctx.openExternalUrl(b.dataset.funAstra, { title: b.dataset.funTitle || 'Game', engineOverride: 'scramjet' });
    });
    container.querySelectorAll('[data-fun-ext]').forEach((b) => {
      b.onclick = () => window.open(b.dataset.funExt, '_blank', 'noopener,noreferrer');
    });
  }

  render();
}
