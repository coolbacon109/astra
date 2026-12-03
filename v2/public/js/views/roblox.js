// Roblox (/roblox): sign in with your Roblox account, then play.
//
// The sign in happens on Roblox's own login page, opened through the proxy right
// inside this page. Roblox decides what it asks for (password, an emailed code,
// a puzzle), so nothing here can go stale. Astra then lifts the finished session
// out of the proxy's cookie jar and hands it to the player.
import { ICONS } from '/js/icons.js';
import { syncRobloxSession, askSwForRobloxCookie, buildProxyUrl, ensureProxyRuntimeReady } from '/js/proxy-engine.js';

const ROBLOX_LOGIN = 'https://www.roblox.com/login';

const STEP_NAMES = ['Welcome', 'Sign in', 'Play'];

const CLOUD_PLAYERS = {
  easyfun: { label: 'Roblox (EasyFun)', url: 'https://www.easyfun.gg/games/roblox.html' },
  nowgg: { label: 'Roblox (Now.gg)', url: 'https://now.gg/apps/roblox-corporation/5349/roblox.html' },
  cloudmoon: { label: 'Roblox (CloudMoon)', url: 'https://web.cloudmoonapp.com/game/com.roblox.client/' }
};

function isWebRtcAvailable() {
  try {
    if (typeof window.RTCPeerConnection !== 'function') return false;
    const pc = new window.RTCPeerConnection();
    pc.close();
    return true;
  } catch {
    return false;
  }
}

const QUICK_LINKS = [
  { label: 'Games', url: 'https://www.roblox.com/games' },
  { label: 'Discover', url: 'https://www.roblox.com/discover' },
  { label: 'Avatar', url: 'https://www.roblox.com/my/avatar' },
  { label: 'Create', url: 'https://create.roblox.com/' }
];

// Optional self-hosted/S3 WASM mirror path (used only when live).
const ENGINE_PATH = '/3to1s93ve/launcher/index.html';
const VISITED_KEY = 'astra.roblox.visited';

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');

  const state = {
    step: 1,
    returning: false,
    note: '',
    loginEngine: 'scramjet',
    charts: null,
    activeChart: null
  };
  let serverStatus = null;
  let webbloxAvailable = false;

  function isSignedIn() {
    return !!(serverStatus && serverStatus.signedIn);
  }

  function stepsHtml() {
    return `
      <div class="rbx-steps rbx-steps-3">
        ${STEP_NAMES.map((n, i) => {
          const num = i + 1;
          const cls = num === state.step ? 'current' : (num < state.step ? 'done' : '');
          return `<div class="rbx-step-pill ${cls}"><span class="rbx-step-num">${num < state.step ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : num}</span><span>${n}</span></div>`;
        }).join('')}
      </div>
      <div class="rbx-progress"><div class="rbx-progress-fill" style="width:${(state.step / 3) * 100}%"></div></div>
    `;
  }

  function bodyHtml() {
    if (state.step === 1) {
      const name = serverStatus && serverStatus.signedIn && serverStatus.user ? serverStatus.user.displayName || serverStatus.user.name : '';
      if (state.returning) {
        return `
          <div class="rbx-icon-tile ${isSignedIn() ? 'ok' : ''}">${ICONS.roblox}</div>
          <h1 class="rbx-title">Ready to play again?</h1>
          <p class="rbx-body">${isSignedIn()
            ? 'Your Roblox login is synced. Open Roblox directly in Astra, browse trending games, or try Cloud Play.'
            : 'Open Roblox via Scramjet, or sign in to sync your Roblox session across tabs and devices.'}</p>
          <div class="rbx-row">
            <button type="button" class="rbx-cta" id="rbxReturnPlayBtn">Open Roblox</button>
            <button type="button" class="rbx-ghost" id="rbxReturnEasyBtn">EasyFun</button>
            <button type="button" class="rbx-ghost" id="rbxReturnNowBtn">Now.gg</button>
            <button type="button" class="rbx-ghost" id="rbxReturnMoonBtn">CloudMoon</button>
          </div>
          ${!isWebRtcAvailable() ? `
            <div style="width:100%;padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);font-size:12px;color:#fde68a;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <span>WebRTC is disabled on this browser (cloud streams like Now.gg/EasyFun need WebRTC). Use <strong>PC Viewer</strong> (pure WebSocket, zero WebRTC) instead.</span>
              <button type="button" class="btn btn-accent" id="rbxGoPcBtn" style="height:26px;padding:0 10px;font-size:11.5px;">Open PC Viewer</button>
            </div>
          ` : ''}
          <div class="rbx-chips">
            ${QUICK_LINKS.map((q) => `<button type="button" class="rbx-chip link" data-rbx-quick="${ctx.escapeHtml(q.url)}">${ctx.escapeHtml(q.label)}</button>`).join('')}
          </div>
          <div class="rbx-row">
            ${isSignedIn()
              ? `<button type="button" class="rbx-ghost" id="rbxReturnSigninBtn">Use a different account</button>
                 <button type="button" class="rbx-ghost" id="rbxReturnSignOutBtn">Sign out</button>`
              : `<button type="button" class="rbx-ghost" id="rbxReturnSigninBtn">Sign in</button>`}
          </div>
        `;
      }
      return `
        <div class="rbx-icon-tile ${isSignedIn() ? 'ok' : ''}">${ICONS.roblox}</div>
        <h1 class="rbx-title">${name ? `Welcome back, ${ctx.escapeHtml(name)}` : 'Welcome to Roblox'}</h1>
        <p class="rbx-body">Browse &amp; sign in to Roblox inside Astra's Scramjet proxy, even on school Wi-Fi.</p>
        <div class="rbx-row">
          <button type="button" class="rbx-cta" id="rbxStartBtn">${name ? 'Continue to Play' : 'Sign in to Sync'}</button>
          <button type="button" class="rbx-ghost" id="rbxQuickCloudBtn">Open Roblox</button>
          <button type="button" class="rbx-ghost" id="rbxStep1EasyBtn">EasyFun</button>
          <button type="button" class="rbx-ghost" id="rbxStep1NowBtn">Now.gg</button>
          <button type="button" class="rbx-ghost" id="rbxStep1MoonBtn">CloudMoon</button>
        </div>
        ${!isWebRtcAvailable() ? `
          <div style="width:100%;margin-top:8px;padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);font-size:12px;color:#fde68a;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <span>WebRTC is disabled on this browser. Stream Roblox from your home PC with <strong>PC Viewer</strong> (pure WebSocket, no WebRTC needed).</span>
            <button type="button" class="btn btn-accent" id="rbxStep1PcBtn" style="height:26px;padding:0 10px;font-size:11.5px;">Open PC Viewer</button>
          </div>
        ` : ''}
      `;
    }
    if (state.step === 2) {
      return `
        <h1 class="rbx-title">Sign in to Roblox</h1>
        <p class="rbx-body">Use <strong>Quick Sign-in</strong> below to bypass Roblox captcha &amp; verification completely, or sign in via the frame.</p>
        <div class="rbx-quick-box" id="rbxQuickBox" style="width:100%;padding:14px 16px;border-radius:14px;background:color-mix(in srgb, var(--bg-2-base) 88%, transparent);border:1px solid color-mix(in srgb, var(--accent) 32%, var(--border-3));margin-bottom:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div>
              <div style="font-size:13.5px;font-weight:800;color:var(--bright-text);">Quick Sign-in (Recommended • No Verification)</div>
              <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">In the Roblox app on your phone/PC: <strong>More → Quick Sign-in</strong> and enter the code.</div>
            </div>
            <button type="button" class="rbx-cta" id="rbxQuickCodeBtn">Get 6-Digit Code</button>
          </div>
          <div id="rbxQuickCodePanel" style="display:none;margin-top:12px;align-items:center;gap:16px;flex-wrap:wrap;">
            <img id="rbxQuickQrImg" alt="Quick Sign-in QR" style="width:104px;height:104px;border-radius:10px;background:#fff;padding:4px;display:none;" />
            <div style="display:flex;flex-direction:column;gap:4px;">
              <div id="rbxQuickCodeVal" style="font-family:var(--font-mono);font-size:26px;font-weight:800;letter-spacing:0.18em;color:var(--bright-text);">------</div>
              <div id="rbxQuickCodeStatus" style="font-size:12px;color:var(--text-muted);">Waiting for you to confirm in Roblox...</div>
            </div>
          </div>
        </div>
        <div class="rbx-login-frame-wrap">
          <iframe class="rbx-login-frame" id="rbxLoginFrame" data-target="${ctx.escapeHtml(ROBLOX_LOGIN)}" title="Roblox sign in" allow="clipboard-write"></iframe>
        </div>
        <p class="rbx-note" id="rbxLoginHint">Getting the sign in ready.</p>
        <div class="rbx-row">
          <button type="button" class="rbx-cta" id="rbxLoginCheckBtn">I'm signed in</button>
          <button type="button" class="rbx-ghost" id="rbxLoginReloadBtn">Reload login</button>
          <button type="button" class="rbx-ghost" id="rbxLoginSwitchBtn">Use ${state.loginEngine === 'scramjet' ? 'Ultraviolet' : 'Scramjet'}</button>
          <button type="button" class="rbx-ghost" id="rbxHelpBtn">Sign-in help</button>
        </div>
        <details class="rbx-details">
          <summary>Paste a login instead</summary>
          <p class="rbx-note">Only if the page above will not load. Copy your Roblox login from a browser that is already signed in.</p>
          <div class="rbx-fields">
            <input class="field-input" id="rbxCookieInput" type="password" placeholder="Paste your Roblox login" autocomplete="off" />
            <button type="button" class="rbx-ghost" id="rbxVerifyBtn">Use this login</button>
          </div>
        </details>
      `;
    }
    const name = serverStatus && serverStatus.signedIn && serverStatus.user ? serverStatus.user.name : '';
    return `
      <div class="rbx-icon-tile ${isSignedIn() ? 'ok' : ''}">${ICONS.roblox}</div>
      <h1 class="rbx-title">${isSignedIn() ? "You're ready to play" : 'Play Roblox'}</h1>
      <p class="rbx-body">${isSignedIn() && name
        ? `Signed in as <strong>@${ctx.escapeHtml(name)}</strong>. Your login stays on your Astra account.`
        : 'Launch Cloud Play right away, browse live Roblox charts below, or sign in to sync your account.'}</p>
      <div class="rbx-row">
        <button type="button" class="rbx-cta" id="rbxPlayBtn">Open Roblox</button>
        <button type="button" class="rbx-ghost" id="rbxEasyBtn">Cloud Play (EasyFun ↗)</button>
        ${!isSignedIn() ? `<button type="button" class="rbx-ghost" id="rbxGoSigninBtn">Sign in</button>` : ''}
      </div>
      <div class="rbx-charts" id="rbxCharts">
        <div class="rbx-charts-head">
          <div class="rbx-charts-title">Trending on Roblox</div>
          <div class="rbx-charts-sub">Live charts from Roblox, updated all day</div>
        </div>
        <div class="rbx-chart-tabs" id="rbxChartTabs"></div>
        <div class="rbx-chart-grid" id="rbxChartGrid"></div>
      </div>
      <div class="rbx-chips">
        ${QUICK_LINKS.map((q) => `<button type="button" class="rbx-chip link" data-rbx-quick="${ctx.escapeHtml(q.url)}">${ctx.escapeHtml(q.label)}</button>`).join('')}
      </div>
      ${isSignedIn() ? `<div class="rbx-row"><button type="button" class="rbx-ghost" id="rbxSignOutBtn">Sign out</button></div>` : ''}
    `;
  }

  function render() {
    stopLoginWatch();
    container.innerHTML = `
      <div class="page-wrap">
        <div class="rbx-wizard spot">
          ${stepsHtml()}
          <div class="rbx-stage">${bodyHtml()}</div>
          <div class="rbx-nav">
            <button type="button" class="rbx-ghost" id="rbxBackBtn" ${state.step === 1 ? 'disabled' : ''}>&larr; Back</button>
            ${state.step < 3 ? `<button type="button" class="rbx-ghost" id="rbxNextBtn">Next &rarr;</button>` : ''}
          </div>
        </div>
      </div>
    `;
    bind();
  }

  function helpModal() {
    if (document.querySelector('.rbx-help-modal')) return;
    const el = document.createElement('div');
    el.className = 'rbx-help-modal';
    el.innerHTML = `
      <div class="rbx-help-card" role="dialog" aria-modal="true" aria-labelledby="rbxHelpTitle">
        <h2 id="rbxHelpTitle">Before you sign in</h2>
        <ul class="rbx-help-points">
          <li><div><strong>Sign in on Roblox's page</strong><span>The box in the middle is roblox.com's own sign in, opened here. Roblox handles your password and any code it sends.</span></div></li>
          <li><div><strong>It moves on by itself</strong><span>Once Roblox finishes, this page notices and takes you to the play step. Nothing else to click.</span></div></li>
          <li><div><strong>If the box stays blank</strong><span>Reload the page and try again. If it keeps happening, sign in on roblox.com in another tab and paste your login in the box at the bottom.</span></div></li>
          <li><div><strong>Shared computers</strong><span>Sign out when you're done so the next person doesn't land in your account.</span></div></li>
        </ul>
        <button type="button" class="rbx-cta" id="rbxHelpOk">Got it</button>
      </div>
    `;
    const close = () => {
      el.classList.add('closing');
      setTimeout(() => el.remove(), 140);
      document.removeEventListener('keydown', esc);
    };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    el.addEventListener('click', (e) => { if (e.target === el || e.target.id === 'rbxHelpOk') close(); });
    document.addEventListener('keydown', esc);
    document.body.appendChild(el);
    el.querySelector('#rbxHelpOk').focus();
  }

  // Launch Roblox via available backend: self-hosted WASM mirror if reachable,
  // direct new-tab Cloud Play for EasyFun/Now.gg (anti-proxy bypass), or roblox.com via Scramjet.
  async function openEngine(placeId, mode = 'auto') {
    if (document.querySelector('.rbx-app-overlay')) return;
    if (isSignedIn()) {
      try { await syncRobloxSession({ force: true }); } catch {}
    }

    if (mode === 'easyfun' || mode === 'nowgg' || mode === 'cloudmoon') {
      const target = CLOUD_PLAYERS[mode] || CLOUD_PLAYERS.easyfun;
      ctx.openExternalUrl(target.url, { title: target.label, engineOverride: 'scramjet' });
      return;
    }
    if (placeId && (!webbloxAvailable || mode === 'site')) {
      ctx.openExternalUrl(`https://www.roblox.com/games/${encodeURIComponent(String(placeId))}`, {
        title: 'Roblox Game',
        engineOverride: 'scramjet'
      });
      return;
    }
    if (webbloxAvailable && (mode === 'wasm' || mode === 'auto')) {
      const src = ENGINE_PATH + (placeId ? `?placeId=${encodeURIComponent(placeId)}` : '');
      try {
        const probe = await fetch(src, { credentials: 'same-origin' });
        const html = probe.ok ? await probe.text() : '';
        if (!probe.ok || html.includes('Roblox Launcher Offline')) {
          ctx.openExternalUrl(placeId ? `https://www.roblox.com/games/${encodeURIComponent(String(placeId))}` : 'https://www.roblox.com/home', {
            title: 'Roblox',
            engineOverride: 'scramjet'
          });
          return;
        }
      } catch {}
      const ov = document.createElement('div');
      ov.className = 'rbx-app-overlay';
      ov.innerHTML = `
        <div class="rbx-app-bar">
          <span class="rbx-app-title">Roblox</span>
          <button type="button" class="rbx-ghost" id="rbxAppExit">Exit</button>
        </div>
        <iframe class="rbx-app-frame" src="${ctx.escapeHtml(src)}" title="Roblox" allow="fullscreen; clipboard-write"></iframe>
      `;
      ov.querySelector('#rbxAppExit').onclick = () => ov.remove();
      document.body.appendChild(ov);
      return;
    }
    ctx.openExternalUrl(placeId ? `https://www.roblox.com/games/${encodeURIComponent(String(placeId))}` : 'https://www.roblox.com/home', { title: 'Roblox', engineOverride: 'scramjet' });
  }

  function setNote(msg) {
    state.note = msg;
    const el = container.querySelector('#rbxLoginHint');
    if (el) el.textContent = msg || '';
  }

  // Polls the proxy cookie jar while the Roblox page is open. Roblox writes the
  // session cookie itself, so there is nothing to type a code into here.
  let loginWatch = null;
  let quickPoll = null;

  function stopLoginWatch() {
    if (loginWatch) { clearInterval(loginWatch); loginWatch = null; }
    if (quickPoll) { clearInterval(quickPoll); quickPoll = null; }
  }

  async function checkRobloxLogin({ quiet = false } = {}) {
    let cookie = '';
    try { cookie = await askSwForRobloxCookie(); } catch {}
    if (!cookie) {
      if (!quiet) setNote('Roblox has not finished signing you in. Finish it on the page above.');
      return false;
    }
    try {
      const j = await fetch('/api/roblox/verify', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cookie })
      }).then((r) => r.json());
      if (j && j.signedIn) { signedIn(j); return true; }
      if (!quiet) setNote((j && j.error) || 'That login did not work. Sign in again on the page above.');
    } catch {
      if (!quiet) setNote('That did not go through. Check your connection and try again.');
    }
    return false;
  }

  function startLoginWatch() {
    stopLoginWatch();
    loginWatch = setInterval(() => {
      if (state.step !== 2 || !container.querySelector('#rbxLoginFrame')) {
        stopLoginWatch();
        return;
      }
      checkRobloxLogin({ quiet: true });
    }, 2500);
  }

  async function refreshServerStatus() {
    try {
      const [stRes, engRes] = await Promise.all([
        fetch('/api/roblox/status', { credentials: 'same-origin' }).catch(() => null),
        fetch('/api/roblox/engine-status', { credentials: 'same-origin' }).catch(() => null)
      ]);
      if (stRes && stRes.ok) serverStatus = await stRes.json();
      if (engRes && engRes.ok) {
        const ej = await engRes.json();
        webbloxAvailable = !!(ej && ej.webbloxAvailable);
      }
    } catch {}
  }

  function signedIn(j) {
    serverStatus = { signedIn: true, user: (j && j.user) || null };
    syncRobloxSession({ force: true });
    ctx.showToast("You're signed in!");
    state.step = 3;
    render();
    loadCharts();
  }

  // ---- charts ----
  function pct(g) {
    const total = (g.up || 0) + (g.down || 0);
    return total ? Math.round(((g.up || 0) / total) * 100) : 0;
  }
  function fmtCount(n) {
    if (!n) return '0';
    if (n >= 1000000) return (n / 1000000).toFixed(n >= 10000000 ? 0 : 1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'K';
    return String(n);
  }
  function renderChartTabs() {
    const tabs = container.querySelector('#rbxChartTabs');
    if (!tabs || !Array.isArray(state.charts)) return;
    tabs.innerHTML = state.charts.map((c) => {
      const active = (state.activeChart || state.charts[0].id) === c.id;
      return `<button type="button" class="rbx-chart-tab ${active ? 'active' : ''}" data-chart-tab="${ctx.escapeHtml(c.id)}" title="${ctx.escapeHtml(c.info || '')}">${ctx.escapeHtml(c.name)}</button>`;
    }).join('');
    tabs.querySelectorAll('[data-chart-tab]').forEach((b) => {
      b.onclick = () => { state.activeChart = b.dataset.chartTab; renderChartTabs(); renderChartGrid(); };
    });
  }
  function renderChartGrid() {
    const grid = container.querySelector('#rbxChartGrid');
    if (!grid) return;
    const chart = Array.isArray(state.charts)
      ? state.charts.find((c) => c.id === state.activeChart) || state.charts[0]
      : null;
    if (!chart) {
      grid.innerHTML = '<div class="rbx-chart-empty">Charts are resting right now. They come back on their own.</div>';
      return;
    }
    grid.innerHTML = chart.games.map((g) => `
      <button type="button" class="rbx-chart-card" data-chart-place="${g.placeId}" title="${ctx.escapeHtml(g.name)}">
        <div class="rbx-chart-thumb"><img loading="lazy" src="/api/roblox/chart-icon?universeId=${g.universeId}" alt="" onerror="this.parentNode.innerHTML='<span class=&quot;rbx-chart-fallback&quot;>R</span>'"/></div>
        <div class="rbx-chart-meta">
          <div class="rbx-chart-name">${ctx.escapeHtml(g.name)}</div>
          <div class="rbx-chart-stats">
            <span class="rbx-chart-players"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>${fmtCount(g.players)}</span>
            <span class="rbx-chart-like"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>${pct(g)}%</span>
            ${g.genre ? `<span class="rbx-chart-genre">${ctx.escapeHtml(g.genre)}</span>` : ''}
          </div>
        </div>
      </button>
    `).join('');
    grid.querySelectorAll('[data-chart-place]').forEach((b) => {
      b.onclick = () => openEngine(b.dataset.chartPlace);
    });
  }
  async function loadCharts() {
    try {
      const r = await fetch('/api/roblox/charts', { credentials: 'same-origin' });
      const j = await r.json();
      if (j && j.ok && Array.isArray(j.charts) && j.charts.length) {
        state.charts = j.charts;
        state.activeChart = j.charts[0].id;
        renderChartTabs();
        renderChartGrid();
      }
    } catch {}
  }

  async function signOut() {
    try { await fetch('/api/roblox/logout', { method: 'POST', credentials: 'same-origin' }); } catch {}
    // Drop the copy this browser kept for the player too.
    try {
      const arr = JSON.parse(localStorage.getItem('cobalt-cookies') || '[]');
      const left = Array.isArray(arr) ? arr.filter((c) => !(c && (c.n === '.ROBLOSECURITY' || c.name === '.ROBLOSECURITY'))) : [];
      localStorage.setItem('cobalt-cookies', JSON.stringify(left));
    } catch {}
    serverStatus = { signedIn: false, user: null };
    state.returning = false;
    state.step = 1;
    ctx.showToast('Signed out');
    render();
  }

  function bind() {
    const back = container.querySelector('#rbxBackBtn');
    if (back) back.onclick = () => { if (state.step > 1) { state.step--; state.note = ''; render(); } };
    const next = container.querySelector('#rbxNextBtn');
    if (next) next.onclick = () => {
      if (state.step < 3) {
        state.step++;
        state.note = '';
        render();
        if (state.step === 3 && !state.charts) loadCharts();
      }
    };

    const startBtn = container.querySelector('#rbxStartBtn');
    if (startBtn) startBtn.onclick = () => {
      state.step = isSignedIn() ? 3 : 2;
      state.note = '';
      render();
      if (state.step === 3 && !state.charts) loadCharts();
    };
    const quickCloudBtn = container.querySelector('#rbxQuickCloudBtn');
    if (quickCloudBtn) quickCloudBtn.onclick = () => openEngine(null, 'auto');
    const step1EasyBtn = container.querySelector('#rbxStep1EasyBtn');
    if (step1EasyBtn) step1EasyBtn.onclick = () => openEngine(null, 'easyfun');
    const step1NowBtn = container.querySelector('#rbxStep1NowBtn');
    if (step1NowBtn) step1NowBtn.onclick = () => openEngine(null, 'nowgg');
    const step1MoonBtn = container.querySelector('#rbxStep1MoonBtn');
    if (step1MoonBtn) step1MoonBtn.onclick = () => openEngine(null, 'cloudmoon');
    const step1PcBtn = container.querySelector('#rbxStep1PcBtn');
    if (step1PcBtn) step1PcBtn.onclick = () => ctx.navigateRoute('/pc');

    const helpBtn = container.querySelector('#rbxHelpBtn');
    if (helpBtn) helpBtn.onclick = helpModal;

    const openSite = (url, title) => ctx.openExternalUrl(url, { title, engineOverride: 'scramjet' });
    container.querySelectorAll('[data-rbx-quick]').forEach((b) => {
      b.onclick = () => openSite(b.dataset.rbxQuick, `Roblox ${b.textContent.trim()}`);
    });

    // returning-visit card options
    const returnPlayBtn = container.querySelector('#rbxReturnPlayBtn');
    if (returnPlayBtn) returnPlayBtn.onclick = () => openEngine(null, 'auto');
    const returnEasyBtn = container.querySelector('#rbxReturnEasyBtn');
    if (returnEasyBtn) returnEasyBtn.onclick = () => openEngine(null, 'easyfun');
    const returnNowBtn = container.querySelector('#rbxReturnNowBtn');
    if (returnNowBtn) returnNowBtn.onclick = () => openEngine(null, 'nowgg');
    const returnMoonBtn = container.querySelector('#rbxReturnMoonBtn');
    if (returnMoonBtn) returnMoonBtn.onclick = () => openEngine(null, 'cloudmoon');
    const goPcBtn = container.querySelector('#rbxGoPcBtn');
    if (goPcBtn) goPcBtn.onclick = () => ctx.navigateRoute('/pc');
    const returnSigninBtn = container.querySelector('#rbxReturnSigninBtn');
    if (returnSigninBtn) returnSigninBtn.onclick = () => { state.returning = false; state.step = 2; render(); };
    const returnSignOutBtn = container.querySelector('#rbxReturnSignOutBtn');
    if (returnSignOutBtn) returnSignOutBtn.onclick = signOut;

    // Sign in happens on Roblox's own page inside the wizard. Wait until the SW
    // & Scramjet config are ready before computing buildProxyUrl and loading.
    const loginFrame = container.querySelector('#rbxLoginFrame');
    if (loginFrame) {
      const targetUrl = loginFrame.dataset.target || ROBLOX_LOGIN;
      (async () => {
        try { await ensureProxyRuntimeReady(); } catch {}
        if (!navigator.serviceWorker?.controller && navigator.serviceWorker?.getRegistration) {
          try {
            const reg = await navigator.serviceWorker.getRegistration('/');
            reg?.active?.postMessage({ type: 'CLAIM_CLIENTS' });
          } catch {}
          for (let i = 0; i < 12 && !navigator.serviceWorker.controller; i++) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
        if (!document.body.contains(loginFrame) || state.step !== 2) return;
        loginFrame.src = buildProxyUrl(targetUrl, state.loginEngine);
        setNote('Waiting for Roblox to finish signing you in.');
        startLoginWatch();
      })();
    }

    const quickCodeBtn = container.querySelector('#rbxQuickCodeBtn');
    if (quickCodeBtn) {
      quickCodeBtn.onclick = async () => {
        quickCodeBtn.disabled = true;
        quickCodeBtn.textContent = 'Creating...';
        try {
          const r = await fetch('/api/roblox/quick-login/create', { method: 'POST', credentials: 'same-origin' });
          const j = await r.json();
          if (!j || !j.ok || !j.code) {
            quickCodeBtn.disabled = false;
            quickCodeBtn.textContent = 'Get 6-Digit Code';
            return ctx.showToast((j && j.error) || 'Could not create Quick Sign-in code');
          }
          const panel = container.querySelector('#rbxQuickCodePanel');
          const codeEl = container.querySelector('#rbxQuickCodeVal');
          const stEl = container.querySelector('#rbxQuickCodeStatus');
          const qrImg = container.querySelector('#rbxQuickQrImg');
          if (panel) panel.style.display = 'flex';
          if (codeEl) codeEl.textContent = j.code;
          if (stEl) stEl.textContent = 'Enter this code in Roblox → More → Quick Sign-in...';
          if (qrImg && j.qrUrl) { qrImg.src = j.qrUrl; qrImg.style.display = 'block'; }
          quickCodeBtn.disabled = false;
          quickCodeBtn.textContent = 'New Code';

          if (quickPoll) clearInterval(quickPoll);
          quickPoll = setInterval(async () => {
            if (state.step !== 2 || !document.body.contains(quickCodeBtn)) {
              clearInterval(quickPoll); quickPoll = null; return;
            }
            try {
              const sr = await fetch('/api/roblox/quick-login/status', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code: j.code, privateKey: j.privateKey })
              });
              const sj = await sr.json();
              if (sj && sj.signedIn) {
                clearInterval(quickPoll); quickPoll = null;
                signedIn(sj);
              } else if (sj && sj.status === 'UserEnterCode' && stEl) {
                stEl.textContent = `Confirming${sj.accountName ? ` as @${sj.accountName}` : ''}...`;
              }
            } catch {}
          }, 2500);
        } catch {
          quickCodeBtn.disabled = false;
          quickCodeBtn.textContent = 'Get 6-Digit Code';
          ctx.showToast('Network error creating Quick Sign-in code');
        }
      };
    }

    const reloadLoginBtn = container.querySelector('#rbxLoginReloadBtn');
    if (reloadLoginBtn) {
      reloadLoginBtn.onclick = async () => {
        await ensureProxyRuntimeReady().catch(() => {});
        const f = container.querySelector('#rbxLoginFrame');
        if (f) f.src = buildProxyUrl(f.dataset.target || ROBLOX_LOGIN, state.loginEngine);
      };
    }
    const switchLoginBtn = container.querySelector('#rbxLoginSwitchBtn');
    if (switchLoginBtn) {
      switchLoginBtn.onclick = () => {
        state.loginEngine = state.loginEngine === 'scramjet' ? 'ultraviolet' : 'scramjet';
        render();
      };
    }

    const checkBtn = container.querySelector('#rbxLoginCheckBtn');
    if (checkBtn) {
      checkBtn.onclick = async () => {
        checkBtn.disabled = true;
        checkBtn.textContent = 'Checking...';
        const ok = await checkRobloxLogin();
        if (!ok && document.body.contains(checkBtn)) {
          checkBtn.disabled = false;
          checkBtn.textContent = "I'm signed in";
        }
      };
    }

    const verifyBtn = container.querySelector('#rbxVerifyBtn');
    if (verifyBtn) {
      verifyBtn.onclick = async () => {
        const input = container.querySelector('#rbxCookieInput');
        const cookie = input.value.trim();
        if (!cookie) {
          input.focus();
          return ctx.showToast('Paste your Roblox login first');
        }
        verifyBtn.disabled = true;
        verifyBtn.textContent = 'Checking…';
        try {
          const r = await fetch('/api/roblox/verify', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cookie })
          });
          const j = await r.json();
          if (!j.signedIn) {
            verifyBtn.disabled = false;
            verifyBtn.textContent = 'Use this login';
            const msg = "That login didn't work. Copy it again from a signed-in Roblox tab.";
            setNote(msg);
            return ctx.showToast(msg);
          }
          signedIn(j);
        } catch {
          verifyBtn.disabled = false;
          verifyBtn.textContent = 'Use this login';
          ctx.showToast("That didn't go through. Try again.");
        }
      };
    }

    // play step
    const playBtn = container.querySelector('#rbxPlayBtn');
    if (playBtn) playBtn.onclick = () => openEngine(null, 'auto');
    const easyBtn = container.querySelector('#rbxEasyBtn');
    if (easyBtn) easyBtn.onclick = () => openEngine(null, 'easyfun');
    const goSigninBtn = container.querySelector('#rbxGoSigninBtn');
    if (goSigninBtn) goSigninBtn.onclick = () => { state.returning = false; state.step = 2; render(); };
    const signOutBtn = container.querySelector('#rbxSignOutBtn');
    if (signOutBtn) signOutBtn.onclick = signOut;
  }

  // Boot: paint instantly, then sort everything out in the background.
  let returning = false;
  try { returning = localStorage.getItem(VISITED_KEY) === '1'; } catch {}
  render();

  await refreshServerStatus();
  if (serverStatus && serverStatus.signedIn && state.step === 1) {
    if (returning) {
      // Second time around: the "Ready to play again?" card replaces the intro
      // and keeps every option on one screen instead of skipping ahead.
      state.returning = true;
      render();
    } else {
      state.step = 3;
      render();
      loadCharts();
    }
  }
  try { localStorage.setItem(VISITED_KEY, '1'); } catch {}
  if (state.step === 3) loadCharts();
}
