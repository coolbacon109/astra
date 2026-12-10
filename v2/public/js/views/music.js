// Lazy-loaded Rewritten Cherri-Style Music Hub (/music) - YouTube Music First
import {
  subscribeMusic, formatTime, setQueueAndPlay, playAtIndex, togglePlayPause,
  nextTrack, prevTrack, seekPercent, setVolume, toggleShuffle, toggleRepeat,
  stopAndExitMusic, isSongLiked, toggleLikeSong, loadLibraryData, getState,
  getAudioElement, getPlaybackTime, clearRecentTracks, setSleepTimer
} from '/js/music-engine.js';
import { getExtensions, openExtensionsModal } from '/js/extensions.js';

const HOME_CACHE_KEY = 'astra.music.homeCatalog.v1';
let homeCatalog = (() => {
  try {
    const c = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || 'null');
    if (c && (c.quickPicks?.length || c.topHits?.length)) return c;
  } catch {}
  return { quickPicks: [], newReleases: [], topHits: [] };
})();
let searchResults = [];
let searchEmpty = false; // a real search ran and returned nothing
let musicTab = 'search'; // search | library | recent | playlist:<id>
let discoverSubTab = 'for-you'; // for-you | hot-new | editors-picks
let musicSource = 'all'; // all | ytmusic | soundcloud | youtube

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/music.css');

  container.innerHTML = `
    <div class="music-shell">
      <div class="music-island" id="musicIsland">
        <span class="music-island-label">Music</span>
        <button type="button" id="islandNavBtn" title="Toggle library rail">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><line x1="9" y1="4" x2="9" y2="20"/></svg>
        </button>
        <button type="button" id="islandLyricsBtn" title="Lyrics">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h10M4 17h13"/></svg>
        </button>
        <button type="button" class="island-close" id="islandCloseBtn" title="Close music">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
        </button>
      </div>
      <div class="music-workspace">
        <aside class="music-subnav" id="musicSubnav">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div class="music-subnav-title">Music</div>
            <button type="button" class="tb-icon-btn" id="musicCollapseNavBtn" title="Toggle sidebar">‹</button>
          </div>
          <nav class="music-nav-list">
            <button type="button" class="music-nav-link active" data-mtab="search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <span>Discover</span>
            </button>
            <button type="button" class="music-nav-link" data-mtab="library">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
              <span>Your Library</span>
            </button>
            <button type="button" class="music-nav-link" data-mtab="recent">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>
              <span>Recent</span>
            </button>
          </nav>

          <div class="music-playlists-head">Playlists</div>
          <div class="music-playlists-scroll" id="musicPlMount"></div>
          <button type="button" class="btn btn-accent" id="musicNewPlBtn" style="width:100%;height:34px;font-size:12.5px;">+ New Playlist</button>

          <div class="music-subnav-foot">
            <button type="button" class="music-nav-link" id="musicShortcutsBtn" style="width:100%;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h8"/></svg>
              <span>Shortcuts</span>
            </button>
          </div>
        </aside>

        <section class="music-stage" id="musicStageMount"></section>

        <aside class="music-lyrics-pane" id="musicLyricsPane">
                    <div class="music-lyrics-head">
            <span class="lyr-art" id="lyrArt"><img id="lyrArtImg" alt="" /></span>
            <div class="lyr-head-meta">
              <div class="lyr-title" id="lyrTitle">Nothing playing</div>
              <div class="lyr-artist" id="lyrArtist">Play a track to see the words</div>
            </div>
            <div class="lyr-tools">
              <div class="lyr-offset" id="lyrOffset" title="Shift the lyrics against the audio">
                <button type="button" id="lyrOffsetDown" title="Earlier">&minus;.25</button>
                <span id="lyrOffsetVal">0.00s</span>
                <button type="button" id="lyrOffsetUp" title="Later">+.25</button>
              </div>
              <button type="button" class="lyr-x" id="musicCloseLyricsBtn" title="Close">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
              </button>
            </div>
          </div>
          <div class="music-lyrics-body" id="musicLyricsMount"></div>
        </aside>
      </div>

      <footer class="music-bar">
        <div class="music-np-left">
          <img class="music-np-art" id="mpArt" alt="" />
          <div class="music-np-meta">
            <div class="music-np-title" id="mpTitle">Not playing</div>
            <div class="music-np-artist" id="mpArtist">Select a track to play</div>
          </div>
          <button type="button" class="tb-icon-btn" id="mpLikeBtn" title="Like song"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
        </div>

        <div class="music-np-center">
          <div class="music-ctrls">
            <button type="button" class="tb-icon-btn" id="mpShuffleBtn" title="Shuffle (S)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg></button>
            <button type="button" class="tb-icon-btn" id="mpPrevBtn" title="Previous"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="19 20 9 12 19 4 19 20"/><rect x="5" y="4" width="2" height="16" rx="1"/></svg></button>
            <button type="button" class="music-play-btn" id="mpPlayBtn" title="Play / Pause"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg></button>
            <button type="button" class="tb-icon-btn" id="mpNextBtn" title="Next"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 4 15 12 5 20 5 4"/><rect x="17" y="4" width="2" height="16" rx="1"/></svg></button>
            <button type="button" class="tb-icon-btn" id="mpRepeatBtn" title="Repeat"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg></button>
          </div>
          <div class="music-prog-row">
            <span id="mpCurTime">0:00</span>
            <input type="range" class="music-range" id="mpSeekBar" min="0" max="100" value="0" />
            <span id="mpDurTime">0:00</span>
          </div>
        </div>

        <div class="music-np-right" style="gap:6px;">
          <button type="button" class="tb-icon-btn" id="mpDownloadBtn" title="Download track"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>
          <button type="button" class="tb-icon-btn" id="mpSleepBtn" title="Sleep Timer"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg></button>
          <button type="button" class="tb-icon-btn" id="mpQueueBtn" title="Queue"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg></button>
          <button type="button" class="tb-icon-btn" id="mpLyricsBtn" title="Lyrics"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg></button>
          <button type="button" class="tb-icon-btn music-boost-btn" id="mpBoostBtn" title="Audio Boost &amp; FX"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg></button>
          <input type="range" class="music-range" id="mpVolBar" min="0" max="100" value="85" style="max-width:78px;" title="Volume" />
          <button type="button" class="tb-icon-btn" id="mpExitBtn" title="Stop &amp; close track" style="color:#f87171;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
        </div>
      </footer>
    </div>
  `;

  const stage = container.querySelector('#musicStageMount');
  const plMount = container.querySelector('#musicPlMount');
  const lyricsPane = container.querySelector('#musicLyricsPane');
  const lyricsMount = container.querySelector('#musicLyricsMount');
  const lyrArtImg = container.querySelector('#lyrArtImg');
  const lyrOffsetBox = container.querySelector('#lyrOffset');
  const lyrOffsetVal = container.querySelector('#lyrOffsetVal');

  // Floating island: the one piece of chrome that stays on top of the workspace.
  container.querySelector('#islandNavBtn').onclick = () => {
    container.querySelector('#musicCollapseNavBtn')?.click();
  };
  container.querySelector('#islandLyricsBtn').onclick = () => {
    container.querySelector('#mpLyricsBtn')?.click();
  };
  container.querySelector('#islandCloseBtn').onclick = () => {
    lyricsPane.classList.remove('open');
    if (typeof ctx.navigateRoute === 'function') ctx.navigateRoute('/h');
    else window.location.href = '/h';
  };
  const lyrTitle = container.querySelector('#lyrTitle');
  const lyrArtist = container.querySelector('#lyrArtist');
  let drawerMode = 'lyrics'; // lyrics | queue
  let activeLyricTrackId = '';

  let lyricsLines = [];   // {time, endTime, text, words:[{time,endTime,text}]}
  let lyricActiveIdx = -1;
  let lyricWords = [];    // word spans of the active line
  let lyricProg = [];     // last --p written per word, so DOM writes stay rare
  let lyricOffset = 0;    // seconds; + makes the words run later than the audio
  const LYR_OFFSET_KEY = 'astra.lyrics.offset';
  const lyricCache = new Map(); // trackId -> payload, reopening is instant

  try {
    const savedOffset = Number(localStorage.getItem(LYR_OFFSET_KEY));
    if (Number.isFinite(savedOffset)) lyricOffset = Math.max(-5, Math.min(5, savedOffset));
  } catch {}
  setLyricOffset(lyricOffset);

  function setLyricOffset(next) {
    lyricOffset = Math.max(-5, Math.min(5, Math.round(next * 100) / 100));
    try { localStorage.setItem(LYR_OFFSET_KEY, String(lyricOffset)); } catch {}
    if (lyrOffsetVal) lyrOffsetVal.textContent = `${lyricOffset >= 0 ? '' : '−'}${Math.abs(lyricOffset).toFixed(2)}s`;
    if (lyrOffsetBox) lyrOffsetBox.classList.toggle('tweaked', Math.abs(lyricOffset) > 0.001);
    lyricActiveIdx = -1;
    syncLyrics(lyricClock());
  }

  function renderLyricsDom() {
    lyricsMount.innerHTML = lyricsLines.map((l, i) => {
      const hasWords = Array.isArray(l.words) && l.words.length > 0;
      const words = hasWords
        ? l.words.map((w) => `<span class="lyric-word" data-ws="${w.time}" data-we="${w.endTime}">${ctx.escapeHtml(w.text)}</span>`).join(' ')
        : ctx.escapeHtml(l.text || '');
      return `<div class="lyric-line${hasWords ? '' : ' plain'}" data-i="${i}">${words}</div>`;
    }).join('');
    lyricActiveIdx = -1;
    lyricWords = [];
    lyricProg = [];
    // click a line to jump there
    lyricsMount.querySelectorAll('.lyric-line').forEach((el) => {
      el.onclick = () => {
        const st = getState();
        const line = lyricsLines[Number(el.dataset.i)];
        if (line && st.track && st.duration > 0) seekPercent(Math.min(100, (line.time / st.duration) * 100));
      };
    });
  }

  /* The pane highlights the line the audio clock is actually inside, then paints
   * each word left-to-right through its own span of that line. The audio element
   * is sampled every frame (see the ticker below), so the words track the song
   * instead of the ~250ms `timeupdate` cadence. */
  function syncLyrics(rawNow) {
    if (!lyricsLines.length) return;
    const now = rawNow + lyricOffset;
    const kids = lyricsMount.children;

    // before the first line there is nothing to highlight
    if (now < lyricsLines[0].time - 0.05) {
      if (lyricActiveIdx !== -1) {
        for (let i = 0; i < kids.length; i++) kids[i].classList.remove('active', 'past');
        lyricActiveIdx = -1;
        lyricWords = [];
        lyricProg = [];
      }
      return;
    }

    let idx = lyricActiveIdx < 0 ? 0 : lyricActiveIdx;
    if (idx >= lyricsLines.length) idx = lyricsLines.length - 1;
    while (idx + 1 < lyricsLines.length && lyricsLines[idx + 1].time <= now) idx++;
    while (idx > 0 && lyricsLines[idx].time > now) idx--;

    if (idx !== lyricActiveIdx) {
      lyricActiveIdx = idx;
      for (let i = 0; i < kids.length; i++) {
        const isAct = i === idx;
        const isPast = i < idx;
        if (kids[i].classList.contains('active') !== isAct) kids[i].classList.toggle('active', isAct);
        if (kids[i].classList.contains('past') !== isPast) kids[i].classList.toggle('past', isPast);
      }
      const act = kids[idx];
      lyricWords = act ? Array.from(act.querySelectorAll('.lyric-word')) : [];
      lyricProg = new Array(lyricWords.length).fill(-1);
      if (act) {
        const top = act.offsetTop - lyricsMount.clientHeight * 0.38 + act.offsetHeight * 0.5;
        lyricsMount.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    }

    const line = lyricsLines[lyricActiveIdx];
    if (!line || !line.words || !line.words.length || !lyricWords.length) return;
    for (let i = 0; i < lyricWords.length; i++) {
      const w = line.words[i];
      if (!w) break;
      const span = Math.max(0.08, w.endTime - w.time);
      let p = (now - w.time) / span;
      if (p < 0) p = 0; else if (p > 1) p = 1;
      const prev = lyricProg[i];
      if (p !== prev && (p === 0 || p === 1 || Math.abs(p - prev) > 0.01)) {
        lyricProg[i] = p;
        const el = lyricWords[i];
        el.style.setProperty('--p', p.toFixed(3));
        const sung = p >= 1;
        const singing = p > 0 && p < 1;
        if (el.classList.contains('sung') !== sung) el.classList.toggle('sung', sung);
        if (el.classList.contains('singing') !== singing) el.classList.toggle('singing', singing);
      }
    }
  }

  function lyricClock() {
    return getPlaybackTime();
  }

  // One rAF loop while the pane is open. Sampling the media clock per frame is
  // what removes the visible lag on word sweeps.
  let lyricRafId = 0;
  function tickLyricsFrame() {
    if (!lyricsPane.classList.contains('open') || drawerMode !== 'lyrics') {
      lyricRafId = 0;
      return;
    }
    syncLyrics(lyricClock());
    lyricRafId = requestAnimationFrame(tickLyricsFrame);
  }
  function ensureLyricTicker() {
    if (!lyricRafId) lyricRafId = requestAnimationFrame(tickLyricsFrame);
  }

  function lyricMessage(html) {
    lyricWords = [];
    lyricProg = [];
    lyricActiveIdx = -1;
    lyricsMount.innerHTML = `<div class="lyr-empty">${html}</div>`;
  }

  async function loadLyricsFor(track) {
    if (!track) {
      lyricMessage('Play a song to see the words here.');
      return;
    }
    if (activeLyricTrackId === track.id && lyricsLines.length) return;
    activeLyricTrackId = track.id;
    lyricsLines = [];
    lyricActiveIdx = -1;
    lyricWords = [];
    lyricProg = [];

    lyrTitle.textContent = track.title || 'Unknown track';
    lyrArtist.textContent = track.artist || '';
    if (track.thumbnail) lyricsPane.style.setProperty('--lyr-art', `url("${String(track.thumbnail).replace(/["\\]/g, '')}")`);
    if (lyrArtImg) lyrArtImg.src = track.thumbnail || '';

    const cached = lyricCache.get(track.id);
    if (cached) {
      if (cached.lines && cached.lines.length) {
        lyricsLines = cached.lines;
        renderLyricsDom();
        syncLyrics(lyricClock());
      } else {
        lyricMessage(cached.empty || 'No lyrics found for this track.');
      }
      return;
    }

    lyricMessage('Finding the words&hellip;');
    try {
      const st = getState();
      const dur = st.track && st.duration > 20 ? Math.round(st.duration) : '';
      const r = await fetch(`/api/music/lyrics?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}${dur ? `&duration=${dur}` : ''}`, { credentials: 'same-origin' });
      const j = await r.json();
      if (activeLyricTrackId !== track.id) return; // track changed while fetching
      if (j && j.ok && Array.isArray(j.lines) && j.lines.length) {
        lyricsLines = j.lines;
        lyricCache.set(track.id, { lines: j.lines });
        renderLyricsDom();
        syncLyrics(lyricClock());
      } else if (j && j.plainLyrics) {
        lyricCache.set(track.id, { empty: 'No timed lyrics for this track.' });
        lyricMessage('No timed lyrics for this track.');
      } else {
        lyricCache.set(track.id, { empty: 'No lyrics found for this track.' });
        lyricMessage('No lyrics found for this track.');
      }
    } catch {
      if (activeLyricTrackId === track.id) lyricMessage('Could not fetch lyrics. Try again in a moment.');
    }
  }

  let lastPlSig = '';
  function renderPlaylistsSidebar(st) {
    if (!plMount) return;
    const pls = Array.isArray(st.playlists) ? st.playlists : [];
    const sig = `${musicTab}|${pls.map((p) => `${p.id}:${(p.songs || []).length}:${p.name}`).join(',')}`;
    if (sig === lastPlSig) return;
    lastPlSig = sig;
    if (!pls.length) {
      plMount.innerHTML = `<div class="music-pl-empty">Import Spotify or create a playlist below</div>`;
      return;
    }
    plMount.innerHTML = pls.map((p) => `
      <button type="button" class="music-pl-row ${musicTab === 'playlist:' + p.id ? 'active' : ''}" data-open-pl="${ctx.escapeHtml(p.id)}">
        <img class="music-pl-thumb" src="${ctx.escapeHtml(p.coverUrl || '/assets/astra-logo.png')}" alt="" />
        <div style="min-width:0;">
          <div class="music-pl-name">${ctx.escapeHtml(p.name)}</div>
          <div class="music-pl-count">${(p.songs || []).length} tracks</div>
        </div>
      </button>
    `).join('');
    plMount.querySelectorAll('[data-open-pl]').forEach((b) => {
      b.onclick = () => {
        musicTab = 'playlist:' + b.dataset.openPl;
        renderNavHighlight();
        renderMainStage(getState());
      };
    });
  }

  function renderNavHighlight() {
    container.querySelectorAll('[data-mtab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mtab === musicTab);
    });
  }

  function renderCarousel(title, list) {
    if (!list || !list.length) return '';
    return `
      <div class="music-shelf">
        <div class="music-shelf-head">
          <h3 class="music-shelf-title">${ctx.escapeHtml(title)}</h3>
        </div>
        <div class="music-carousel">
          ${list.map((s, idx) => {
            const st = getState();
            const isCur = st.track && st.track.id === s.id;
            return `
              <div class="music-card ${isCur ? 'playing' : ''}" data-play-shelf="${ctx.escapeHtml(title)}" data-idx="${idx}">
                <div class="music-card-art-wrap">
                  <img class="music-card-art" src="${ctx.escapeHtml(s.thumbnail)}" loading="lazy" alt="" />
                  <button type="button" class="music-card-play">${isCur && !st.paused ? '⏸' : '▶'}</button>
                </div>
                <div class="music-card-title">${ctx.escapeHtml(s.title)}</div>
                <div class="music-card-artist">${ctx.escapeHtml(s.artist)}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function openAddToPlaylistModal(song) {
    if (!song || !song.id) return;
    const pls = getState().playlists || [];
    ctx.openModal(`
      <div class="modal-head"><span>Add to Playlist</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="font-size:12.5px;color:var(--text-muted);">${ctx.escapeHtml(song.title)} &mdash; ${ctx.escapeHtml(song.artist || '')}</div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:220px;overflow:auto;">
        ${pls.length ? pls.map((p) => `
          <button type="button" class="btn" style="justify-content:space-between;" data-pick-pl="${ctx.escapeHtml(p.id)}">
            <span>${ctx.escapeHtml(p.name)}</span>
            <span style="font-size:11.5px;color:var(--text-muted);">${(p.songs || []).length} tracks</span>
          </button>
        `).join('') : `<div style="font-size:12.5px;color:var(--text-muted);padding:8px 0;">No playlists yet. Create one first!</div>`}
      </div>
    `, (card) => {
      card.querySelector('#mClose').onclick = ctx.closeModal;
      card.querySelectorAll('[data-pick-pl]').forEach((b) => {
        b.onclick = async () => {
          const r = await fetch('/api/music/playlists', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'add-song', playlistId: b.dataset.pickPl, song })
          });
          if (r.ok) {
            await loadLibraryData();
            ctx.closeModal();
            ctx.showToast('Added to playlist');
          } else {
            ctx.showToast('Could not add song');
          }
        };
      });
    });
  }

  function renderQueuePane(st) {
    if (drawerMode !== 'queue') return;
    const q = Array.isArray(st.queue) ? st.queue : [];
    lyricsPane.classList.add('queue-mode');
    lyrTitle.textContent = 'Up Next';
    lyrArtist.textContent = `${q.length} track${q.length === 1 ? '' : 's'}`;
    if (!q.length) {
      lyricMessage('Nothing queued. Pick a song and it lands here.');
      return;
    }
    lyricsMount.innerHTML = q.map((s, idx) => {
      const isCur = idx === st.queueIndex;
      return `
        <button type="button" class="music-pl-row ${isCur ? 'active' : ''}" data-q-idx="${idx}">
          <img class="music-pl-thumb" src="${ctx.escapeHtml(s.thumbnail || '/assets/astra-logo.png')}" alt="" />
          <div style="min-width:0;flex:1;">
            <div class="music-pl-name">${ctx.escapeHtml(s.title || '')}</div>
            <div class="music-pl-count">${ctx.escapeHtml(s.artist || '')}</div>
          </div>
          ${isCur ? '<span class="music-eq"><i></i><i></i><i></i><i></i></span>' : ''}
        </button>
      `;
    }).join('');
    lyricsMount.querySelectorAll('[data-q-idx]').forEach((b) => {
      b.onclick = () => playAtIndex(Number(b.dataset.qIdx));
    });
  }

  function renderRows(list, emptyMsg, opts = {}) {
    if (!list || !list.length) {
      return `<div style="padding:28px;text-align:center;color:var(--text-muted);font-size:13px;">${ctx.escapeHtml(emptyMsg)}</div>`;
    }
    const st = getState();
    return `<div class="music-rows">` + list.map((s, idx) => {
      const isCur = st.track && st.track.id === s.id;
      const liked = isSongLiked(s.id);
      return `
        <div class="music-row ${isCur ? 'playing' : ''}" data-row-idx="${idx}">
          <img class="music-row-art" src="${ctx.escapeHtml(s.thumbnail)}" loading="lazy" alt="" />
          <div class="music-row-meta">
            <div class="music-row-title">${ctx.escapeHtml(s.title)}</div>
            <div class="music-row-artist">${ctx.escapeHtml(s.artist)}</div>
          </div>
          <span class="music-row-dur">${ctx.escapeHtml(s.duration || '')}</span>
          <button type="button" class="tb-icon-btn" data-addpl-idx="${idx}" title="Add to playlist">+</button>
          <button type="button" class="tb-icon-btn" data-like-idx="${idx}" style="color:${liked ? 'var(--accent)' : 'var(--text-muted)'};"><svg width="14" height="14" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
          ${opts.playlistId ? `<button type="button" class="tb-icon-btn" data-rmpl-idx="${idx}" title="Remove from playlist">✕</button>` : ''}
          <span style="font-size:12px;color:var(--text-muted);">${isCur && !st.paused ? '⏸' : '▶'}</span>
        </div>
      `;
    }).join('') + `</div>`;
  }

  async function runSearch(query) {
    const q = String(query || '').trim();
    if (!q) return;
    stage.querySelector('#msMount')?.replaceChildren();
    const mount = stage.querySelector('#msMount');
    if (mount) mount.innerHTML = `<div style="padding:28px;color:var(--text-muted);font-size:13px;">Searching ${ctx.escapeHtml(musicSource === 'ytmusic' ? 'YouTube Music' : musicSource)} for "${ctx.escapeHtml(q)}"...</div>`;
    try {
      const r = await fetch(`/api/music/search?q=${encodeURIComponent(q)}&source=${encodeURIComponent(musicSource)}`, { credentials: 'same-origin' });
      const j = await r.json();
      searchResults = (r.ok && j && Array.isArray(j.results)) ? j.results : [];
      searchEmpty = searchResults.length === 0;
      if (musicTab === 'search') renderMainStage(getState(), q);
    } catch {
      searchResults = [];
      searchEmpty = true;
      if (musicTab === 'search') renderMainStage(getState(), q);
    }
  }

  function renderMainStage(st, lastSearchQuery = '') {
    if (musicTab === 'search') {
      const hasResults = searchResults.length > 0;
      const shelvesLoaded = homeCatalog.quickPicks.length || homeCatalog.topHits.length;
      const renderGrid = (shelfName, list) => {
        if (!list || !list.length) return '';
        return `
          <div class="music-album-grid">
            ${list.map((s, idx) => {
              const isCur = st.track && st.track.id === s.id;
              return `
                <div class="music-card ${isCur ? 'playing' : ''}" data-play-shelf="${ctx.escapeHtml(shelfName)}" data-idx="${idx}" style="width:auto;">
                  <div class="music-card-art-wrap">
                    <img class="music-card-art" src="${ctx.escapeHtml(s.thumbnail)}" loading="lazy" alt="" />
                    <button type="button" class="music-card-play">${isCur && !st.paused ? '⏸' : '▶'}</button>
                  </div>
                  <div class="music-card-title">${ctx.escapeHtml(s.title)}</div>
                  <div class="music-card-artist">${ctx.escapeHtml(s.artist)}</div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      };
      let shelves = '';
      if (!hasResults && !searchEmpty && shelvesLoaded) {
        if (discoverSubTab === 'hot-new') shelves = renderGrid('New Releases', homeCatalog.newReleases);
        else if (discoverSubTab === 'editors-picks') shelves = renderGrid('Top Hits', homeCatalog.topHits);
        else {
          shelves = renderCarousel('Quick Picks', homeCatalog.quickPicks) +
            renderCarousel('New Releases', homeCatalog.newReleases) +
            renderCarousel('Top Hits', homeCatalog.topHits);
        }
      }
      const heroHtml = (!hasResults && !searchEmpty && st.track) ? `
        <div class="music-hero-card" style="--hero-art:url('${ctx.escapeHtml(String(st.track.thumbnail || '').replace(/["\\']/g, ''))}')">
          <img class="music-hero-art" src="${ctx.escapeHtml(st.track.thumbnail || '/assets/astra-logo.png')}" alt="" />
          <div class="music-hero-meta">
            <div class="music-hero-kicker">
              <span class="music-eq ${st.paused ? 'paused' : ''}"><i></i><i></i><i></i><i></i></span>
              <span>${st.paused ? 'Paused' : 'Now Playing'}</span>
            </div>
            <div class="music-hero-title">${ctx.escapeHtml(st.track.title)}</div>
            <div class="music-hero-artist">${ctx.escapeHtml(st.track.artist || '')}</div>
            <div class="music-hero-actions">
              <button type="button" class="btn btn-accent" id="heroPlayBtn">${st.paused ? '▶ Resume' : '⏸ Pause'}</button>
              <button type="button" class="btn" id="heroLyricsBtn">Lyrics</button>
              <button type="button" class="btn" id="heroBoostBtn">Boost ${getExtensions().volumeBoost}%</button>
            </div>
          </div>
        </div>
      ` : '';
      stage.innerHTML = `
        <div class="music-topbar-nav">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <h1 class="music-stage-title" style="font-size:21px;margin:0;">${(hasResults || searchEmpty) ? 'Search' : 'Music'}</h1>
            <div class="music-pill-tabs">
              <button type="button" class="music-pill-tab ${musicTab === 'search' ? 'active' : ''}" data-top-mtab="search">Discover</button>
              <button type="button" class="music-pill-tab ${musicTab === 'library' ? 'active' : ''}" data-top-mtab="library">Library</button>
              <button type="button" class="music-pill-tab ${musicTab === 'recent' ? 'active' : ''}" data-top-mtab="recent">Recent</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${(hasResults || searchEmpty) ? `<button type="button" class="btn" id="msClearBtn" style="height:30px;padding:0 12px;font-size:12px;border-radius:999px;">Back</button>` : ''}
            <button type="button" class="btn" id="msTopNewPlBtn" style="height:30px;padding:0 12px;font-size:12px;border-radius:999px;">+ Playlist</button>
          </div>
        </div>
        ${heroHtml}
        <form class="music-search-row" id="msForm">
          <div class="music-search-box">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input id="msInput" type="text" placeholder="Search for tracks, artists, albums..." value="${ctx.escapeHtml(lastSearchQuery)}" autocomplete="off" />
          </div>
          <select class="music-source-select" id="msSource">
            <option value="all" ${musicSource === 'all' ? 'selected' : ''}>All Sources</option>
            <option value="ytmusic" ${musicSource === 'ytmusic' ? 'selected' : ''}>YouTube Music</option>
            <option value="soundcloud" ${musicSource === 'soundcloud' ? 'selected' : ''}>SoundCloud</option>
            <option value="youtube" ${musicSource === 'youtube' ? 'selected' : ''}>YouTube</option>
          </select>
          <button type="submit" class="btn btn-accent">Search</button>
        </form>
        <div class="music-chips">
          ${['Top Hits', 'Kendrick Lamar', 'The Weeknd', 'Sabrina Carpenter', 'Playboi Carti', 'Lofi Beats', 'Bad Bunny', 'Phonk'].map((c) => `
            <button type="button" class="music-chip" data-chip-q="${ctx.escapeHtml(c)}">${ctx.escapeHtml(c)}</button>
          `).join('')}
        </div>
        ${(!hasResults && !searchEmpty) ? `
          <div class="music-discover-tabs">
            <button type="button" class="music-dtab ${discoverSubTab === 'for-you' ? 'active' : ''}" data-dtab="for-you">Home</button>
            <button type="button" class="music-dtab ${discoverSubTab === 'hot-new' ? 'active' : ''}" data-dtab="hot-new">Hot &amp; New</button>
            <button type="button" class="music-dtab ${discoverSubTab === 'editors-picks' ? 'active' : ''}" data-dtab="editors-picks">Editor's Picks</button>
          </div>
        ` : ''}
        <div id="msMount">
          ${(hasResults || searchEmpty)
            ? renderRows(searchResults, 'No results found. Try another search.')
            : (shelves || ['Quick Picks', 'New Releases', 'Top Hits'].map((name) => `
              <div class="music-shelf-block">
                <div class="music-shelf-head"><h2 class="music-shelf-title">${name}</h2></div>
                <div class="music-carousel">
                  ${Array.from({ length: 6 }, () => `
                    <div class="music-card music-skel-card">
                      <div class="music-card-art-wrap music-skel-box" style="aspect-ratio:1/1;"></div>
                      <div class="music-skel-line music-skel-box" style="width:78%;margin-top:10px;"></div>
                      <div class="music-skel-line music-skel-box" style="width:52%;margin-top:6px;"></div>
                    </div>
                  `).join('')}
                </div>
              </div>
            `).join(''))}
        </div>
      `;
      stage.querySelector('#heroPlayBtn')?.addEventListener('click', togglePlayPause);
      stage.querySelector('#heroLyricsBtn')?.addEventListener('click', () => container.querySelector('#mpLyricsBtn')?.click());
      stage.querySelector('#heroBoostBtn')?.addEventListener('click', () => openExtensionsModal({ openModal: ctx.openModal, closeModal: ctx.closeModal, showToast: ctx.showToast }));
      stage.querySelectorAll('[data-dtab]').forEach((b) => {
        b.onclick = () => {
          discoverSubTab = b.dataset.dtab;
          renderMainStage(getState(), lastSearchQuery);
        };
      });
      stage.querySelector('#msTopNewPlBtn')?.addEventListener('click', () => container.querySelector('#musicNewPlBtn')?.click());
      stage.querySelectorAll('[data-top-mtab]').forEach((b) => {
        b.onclick = () => {
          musicTab = b.dataset.topMtab;
          renderNavHighlight();
          renderMainStage(getState());
        };
      });
      stage.querySelector('#msClearBtn')?.addEventListener('click', () => {
        searchResults = [];
        searchEmpty = false;
        renderMainStage(getState(), '');
      });
      stage.querySelector('#msForm').onsubmit = (e) => {
        e.preventDefault();
        runSearch(stage.querySelector('#msInput').value);
      };
      stage.querySelector('#msSource').onchange = (e) => {
        musicSource = e.target.value;
        const q = stage.querySelector('#msInput').value.trim();
        if (q) runSearch(q);
      };
      stage.querySelectorAll('[data-chip-q]').forEach((b) => {
        b.onclick = () => {
          stage.querySelector('#msInput').value = b.dataset.chipQ;
          runSearch(b.dataset.chipQ);
        };
      });
      stage.querySelectorAll('[data-row-idx]').forEach((row) => {
        row.onclick = (e) => {
          const addBtn = e.target.closest('[data-addpl-idx]');
          const likeBtn = e.target.closest('[data-like-idx]');
          const idx = Number(row.dataset.rowIdx);
          if (addBtn) { e.stopPropagation(); openAddToPlaylistModal(searchResults[idx]); return; }
          if (likeBtn) { e.stopPropagation(); toggleLikeSong(searchResults[idx]); return; }
          setQueueAndPlay(searchResults, idx);
        };
      });
      stage.querySelectorAll('[data-play-shelf]').forEach((card) => {
        card.onclick = () => {
          const sh = card.dataset.playShelf;
          const arr = sh === 'Quick Picks' ? homeCatalog.quickPicks : (sh === 'New Releases' ? homeCatalog.newReleases : homeCatalog.topHits);
          setQueueAndPlay(arr, Number(card.dataset.idx));
        };
      });
      return;
    }

    if (musicTab === 'library') {
      const list = st.likedSongs || [];
      stage.innerHTML = `
        <div class="music-topbar-nav">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <h1 class="music-stage-title" style="font-size:21px;margin:0;">Your Library</h1>
            <div class="music-pill-tabs">
              <button type="button" class="music-pill-tab" data-top-mtab="search">Discover</button>
              <button type="button" class="music-pill-tab active" data-top-mtab="library">Library</button>
              <button type="button" class="music-pill-tab" data-top-mtab="recent">Recent</button>
            </div>
          </div>
          ${list.length ? `<button type="button" class="btn btn-accent" id="playLibAllBtn" style="height:30px;padding:0 14px;font-size:12px;border-radius:999px;">Play All</button>` : ''}
        </div>
        ${renderRows(list, 'Heart any track to save it to Your Library.')}
      `;
      stage.querySelectorAll('[data-top-mtab]').forEach((b) => {
        b.onclick = () => { musicTab = b.dataset.topMtab; renderMainStage(getState()); };
      });
      stage.querySelector('#playLibAllBtn')?.addEventListener('click', () => setQueueAndPlay(list, 0));
      stage.querySelectorAll('[data-row-idx]').forEach((row) => {
        row.onclick = (e) => {
          const addBtn = e.target.closest('[data-addpl-idx]');
          const likeBtn = e.target.closest('[data-like-idx]');
          const idx = Number(row.dataset.rowIdx);
          if (addBtn) { e.stopPropagation(); openAddToPlaylistModal(list[idx]); return; }
          if (likeBtn) { e.stopPropagation(); toggleLikeSong(list[idx]); return; }
          setQueueAndPlay(list, idx);
        };
      });
      return;
    }

    if (musicTab === 'recent') {
      const list = st.recentTracks || [];
      stage.innerHTML = `
        <div class="music-topbar-nav">
          <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <h1 class="music-stage-title" style="font-size:21px;margin:0;">Recent</h1>
            <div class="music-pill-tabs">
              <button type="button" class="music-pill-tab" data-top-mtab="search">Discover</button>
              <button type="button" class="music-pill-tab" data-top-mtab="library">Library</button>
              <button type="button" class="music-pill-tab active" data-top-mtab="recent">Recent</button>
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            ${list.length ? `<button type="button" class="btn btn-accent" id="playRecentAllBtn">Play All</button>` : ''}
            ${list.length ? `<button type="button" class="btn" id="clearRecentBtn">Clear</button>` : ''}
          </div>
        </div>
        ${renderRows(list, 'Songs you play will show up here.')}
      `;
      stage.querySelectorAll('[data-top-mtab]').forEach((b) => {
        b.onclick = () => { musicTab = b.dataset.topMtab; renderMainStage(getState()); };
      });
      stage.querySelector('#playRecentAllBtn')?.addEventListener('click', () => setQueueAndPlay(list, 0));
      stage.querySelector('#clearRecentBtn')?.addEventListener('click', () => { clearRecentTracks(); renderMainStage(getState()); });
      stage.querySelectorAll('[data-row-idx]').forEach((row) => {
        row.onclick = (e) => {
          const addBtn = e.target.closest('[data-addpl-idx]');
          const likeBtn = e.target.closest('[data-like-idx]');
          const idx = Number(row.dataset.rowIdx);
          if (addBtn) { e.stopPropagation(); openAddToPlaylistModal(list[idx]); return; }
          if (likeBtn) { e.stopPropagation(); toggleLikeSong(list[idx]); return; }
          setQueueAndPlay(list, idx);
        };
      });
      return;
    }

    if (musicTab.startsWith('playlist:')) {
      const pid = musicTab.slice('playlist:'.length);
      const pl = (st.playlists || []).find((x) => x.id === pid);
      const list = (pl && pl.songs) || [];
      stage.innerHTML = `
        <div class="music-stage-head">
          <div>
            <h1 class="music-stage-title">${ctx.escapeHtml(pl ? pl.name : 'Playlist')}</h1>
            <div style="font-size:12.5px;color:var(--text-muted);">${list.length} songs</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            ${list.length ? `<button type="button" class="btn btn-accent" id="playPlAllBtn">Play All</button>` : ''}
            ${pl ? `<button type="button" class="btn" id="delPlBtn" style="color:#fda4af;border-color:rgba(251,113,133,0.35);">Delete</button>` : ''}
          </div>
        </div>
        ${renderRows(list, 'No songs in this playlist. Click + on any song to add it.', { playlistId: pid })}
      `;
      stage.querySelector('#playPlAllBtn')?.addEventListener('click', () => setQueueAndPlay(list, 0));
      stage.querySelector('#delPlBtn')?.addEventListener('click', async () => {
        const r = await fetch('/api/music/playlists', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', playlistId: pid })
        });
        if (r.ok) {
          musicTab = 'search';
          renderNavHighlight();
          await loadLibraryData();
          renderMainStage(getState());
          ctx.showToast('Playlist deleted');
        }
      });
      stage.querySelectorAll('[data-row-idx]').forEach((row) => {
        row.onclick = async (e) => {
          const addBtn = e.target.closest('[data-addpl-idx]');
          const likeBtn = e.target.closest('[data-like-idx]');
          const rmBtn = e.target.closest('[data-rmpl-idx]');
          const idx = Number(row.dataset.rowIdx);
          if (addBtn) { e.stopPropagation(); openAddToPlaylistModal(list[idx]); return; }
          if (likeBtn) { e.stopPropagation(); toggleLikeSong(list[idx]); return; }
          if (rmBtn && list[idx]) {
            e.stopPropagation();
            const r = await fetch('/api/music/playlists', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'remove-song', playlistId: pid, songId: list[idx].id })
            });
            if (r.ok) {
              await loadLibraryData();
              renderMainStage(getState());
            }
            return;
          }
          setQueueAndPlay(list, idx);
        };
      });
    }
  }

  // Subscribe to persistent audio state cleanly
  let lastPlayKey = '';
  let lastLikeKey = '';
  let lastArtSrc = '';
  const unsub = subscribeMusic((st) => {
    const titleEl = container.querySelector('#mpTitle');
    const artEl = container.querySelector('#mpArt');
    const artistEl = container.querySelector('#mpArtist');
    const playBtn = container.querySelector('#mpPlayBtn');
    const curEl = container.querySelector('#mpCurTime');
    const durEl = container.querySelector('#mpDurTime');
    const seekBar = container.querySelector('#mpSeekBar');
    const likeBtn = container.querySelector('#mpLikeBtn');
    const exitBtn = container.querySelector('#mpExitBtn');
    const shufBtn = container.querySelector('#mpShuffleBtn');
    const repBtn = container.querySelector('#mpRepeatBtn');
    const sleepBtn = container.querySelector('#mpSleepBtn');
    const dlBtn = container.querySelector('#mpDownloadBtn');

    if (sleepBtn) {
      if (st.sleepAfterTrack) {
        sleepBtn.title = 'Sleep Timer: After 1 track';
        sleepBtn.style.color = 'var(--accent)';
      } else if (st.sleepEndAt > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((st.sleepEndAt - Date.now()) / 60000));
        sleepBtn.title = `Sleep Timer: ${minsLeft}m left`;
        sleepBtn.style.color = 'var(--accent)';
      } else {
        sleepBtn.title = 'Sleep Timer';
        sleepBtn.style.color = '';
      }
    }
    if (dlBtn) {
      dlBtn.disabled = !st.track;
      dlBtn.style.opacity = st.track ? '1' : '0.4';
    }

    if (titleEl) titleEl.textContent = st.track ? st.track.title : 'Not playing';
    if (artistEl) {
      if (st.track && st.status === 'loading') artistEl.textContent = `${st.track.artist} • Loading audio...`;
      else if (st.track && st.status === 'error') artistEl.textContent = `${st.track.artist} • Stream error (try next)`;
      else artistEl.textContent = st.track ? st.track.artist : 'Select a track from YouTube Music';
    }
    if (artEl) {
      const nextSrc = st.track?.thumbnail || '/assets/astra-logo.png';
      if (lastArtSrc !== nextSrc) {
        lastArtSrc = nextSrc;
        artEl.src = nextSrc;
      }
      artEl.style.opacity = st.track ? '1' : '0.35';
    }
    if (playBtn) {
      const pKey = (!st.track || st.paused) ? 'play' : 'pause';
      if (lastPlayKey !== pKey) {
        lastPlayKey = pKey;
        playBtn.innerHTML = pKey === 'play'
          ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
          : `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
      }
    }
    if (curEl) curEl.textContent = st.track ? formatTime(st.currentTime) : '0:00';
    if (durEl) durEl.textContent = st.track ? formatTime(st.duration) : '0:00';
    if (seekBar) {
      const pct = st.track ? Math.round(st.progressPct) : 0;
      seekBar.value = String(pct);
      seekBar.style.setProperty('--pct', `${pct}%`);
    }
    const volBar = container.querySelector('#mpVolBar');
    if (volBar) {
      volBar.style.setProperty('--pct', `${Math.round(Number(volBar.value || 85))}%`);
    }
    if (likeBtn) {
      const liked = !!(st.track && isSongLiked(st.track.id));
      const lKey = `${st.track?.id || ''}:${liked ? 1 : 0}`;
      if (lastLikeKey !== lKey) {
        lastLikeKey = lKey;
        likeBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
        likeBtn.style.color = liked ? 'var(--sp-green, #1db954)' : 'var(--text-muted)';
      }
    }
    if (exitBtn) exitBtn.style.display = st.track ? 'inline-flex' : 'none';
    if (shufBtn) shufBtn.style.color = st.shuffleOn ? 'var(--accent)' : 'var(--text-muted)';
    if (repBtn) repBtn.style.color = st.repeatOn ? 'var(--accent)' : 'var(--text-muted)';

    renderPlaylistsSidebar(st);
    if (lyricsPane.classList.contains('open')) {
      if (drawerMode === 'queue') {
        renderQueuePane(st);
      } else if (st.track) {
        lyricsPane.classList.remove('queue-mode');
        loadLyricsFor(st.track);
        syncLyrics(st.currentTime || 0);
        ensureLyricTicker();
      }
    }
  });

  // Nav & Controls
  container.querySelectorAll('[data-mtab]').forEach((b) => {
    b.onclick = () => {
      musicTab = b.dataset.mtab;
      renderNavHighlight();
      renderMainStage(getState());
    };
  });
  container.querySelector('#mpPlayBtn').onclick = () => togglePlayPause();
  container.querySelector('#mpNextBtn').onclick = () => nextTrack();
  container.querySelector('#mpPrevBtn').onclick = () => prevTrack();
  container.querySelector('#mpShuffleBtn').onclick = () => toggleShuffle();
  container.querySelector('#mpRepeatBtn').onclick = () => toggleRepeat();
  container.querySelector('#mpExitBtn').onclick = () => stopAndExitMusic();
  container.querySelector('#mpSeekBar').oninput = (e) => seekPercent(e.target.value);
  container.querySelector('#mpVolBar').oninput = (e) => setVolume(Number(e.target.value) / 100);
  container.querySelector('#mpLikeBtn').onclick = () => {
    const tr = getState().track;
    if (tr) toggleLikeSong(tr);
  };
  container.querySelector('#musicCollapseNavBtn')?.addEventListener('click', () => {
    const nav = container.querySelector('#musicSubnav');
    const btn = container.querySelector('#musicCollapseNavBtn');
    if (nav && btn) {
      const collapsed = nav.classList.toggle('collapsed');
      btn.textContent = collapsed ? '›' : '‹';
    }
  });
  container.querySelector('#mpDownloadBtn')?.addEventListener('click', () => {
    const tr = getState().track;
    if (!tr || !tr.id) return ctx.showToast('Play a track first');
    const params = new URLSearchParams({ title: tr.title || 'track', artist: tr.artist || '' });
    const a = document.createElement('a');
    a.href = `/api/music/audio/${encodeURIComponent(tr.id)}?${params.toString()}`;
    a.download = `${(tr.title || 'track').replace(/[^a-z0-9._ -]/gi, '_')}.m4a`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
  container.querySelector('#mpSleepBtn')?.addEventListener('click', () => {
    ctx.openModal(`
      <div class="modal-head"><span>Sleep Timer</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button type="button" class="btn" data-sleep="0">Off</button>
        <button type="button" class="btn" data-sleep="track">End of track</button>
        <button type="button" class="btn" data-sleep="15">15 min</button>
        <button type="button" class="btn" data-sleep="30">30 min</button>
        <button type="button" class="btn" data-sleep="45">45 min</button>
        <button type="button" class="btn" data-sleep="60">60 min</button>
      </div>
    `, (card) => {
      card.querySelector('#mClose').onclick = ctx.closeModal;
      card.querySelectorAll('[data-sleep]').forEach((b) => {
        b.onclick = () => {
          setSleepTimer(b.dataset.sleep);
          ctx.closeModal();
          ctx.showToast(b.dataset.sleep === '0' ? 'Sleep timer off' : `Sleep timer set (${b.textContent})`);
        };
      });
    });
  });
  container.querySelector('#mpQueueBtn').onclick = () => {
    if (lyricsPane.classList.contains('open') && drawerMode === 'queue') {
      lyricsPane.classList.remove('open');
      return;
    }
    drawerMode = 'queue';
    lyricsPane.classList.add('open');
    renderQueuePane(getState());
  };
  container.querySelector('#lyrOffsetDown')?.addEventListener('click', () => setLyricOffset(lyricOffset - 0.25));
  container.querySelector('#lyrOffsetUp')?.addEventListener('click', () => setLyricOffset(lyricOffset + 0.25));
  container.querySelector('#mpLyricsBtn').onclick = () => {
    if (lyricsPane.classList.contains('open') && drawerMode === 'lyrics') {
      lyricsPane.classList.remove('open');
      return;
    }
    drawerMode = 'lyrics';
    lyricsPane.classList.remove('queue-mode');
    lyricsPane.classList.add('open');
    const tr = getState().track;
    if (tr?.thumbnail) lyricsPane.style.setProperty('--lyr-art', `url("${String(tr.thumbnail).replace(/["\\]/g, '')}")`);
    if (lyrArtImg) lyrArtImg.src = tr?.thumbnail || '';
    if (tr) {
      activeLyricTrackId = '';
      loadLyricsFor(tr);
      syncLyrics(lyricClock());
      ensureLyricTicker();
    } else {
      lyricMessage('Play a song to see the words here.');
    }
  };
  container.querySelector('#mpBoostBtn')?.addEventListener('click', () => {
    openExtensionsModal({ openModal: ctx.openModal, closeModal: ctx.closeModal, showToast: ctx.showToast });
  });
  const syncBoostLabels = () => {
    const ext = getExtensions();
    const b1 = container.querySelector('#mpBoostBtn');
    const b2 = container.querySelector('#heroBoostBtn');
    if (b1) {
      b1.title = `Audio Boost: ${ext.volumeBoost}%`;
      b1.style.color = (ext.volumeBoost > 100 || ext.bassBoost) ? 'var(--accent)' : '';
    }
    if (b2) b2.textContent = `Boost ${ext.volumeBoost}%`;
  };
  syncBoostLabels();
  const onExtChanged = () => syncBoostLabels();
  window.addEventListener('astra:extensions-changed', onExtChanged);
  container.querySelector('#musicCloseLyricsBtn').onclick = () => lyricsPane.classList.remove('open');

  // New Playlist / Spotify Import Modal
  container.querySelector('#musicNewPlBtn').onclick = () => {
    ctx.openModal(`
      <div class="modal-head"><span>New Playlist</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <label style="font-size:12px;color:var(--text-muted);">Create Custom Playlist</label>
        <div style="display:flex;gap:8px;">
          <input class="field-input" id="customPlNameInput" placeholder="My Favorites" style="flex:1;" />
          <button type="button" class="btn btn-accent" id="mCreatePl">Create</button>
        </div>
        <div style="border-top:1px solid var(--border-3);margin:4px 0;"></div>
        <label style="font-size:12px;color:var(--text-muted);">Or Import Public Spotify Playlist</label>
        <input class="field-input" id="spUrlInput" placeholder="https://open.spotify.com/playlist/..." />
        <input class="field-input" id="spNameInput" placeholder="Custom Name (optional)" />
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="button" class="btn" id="mCancel">Cancel</button>
        <button type="button" class="btn btn-accent" id="mImport">Import Spotify</button>
      </div>
    `, (card) => {
      card.querySelector('#mClose').onclick = ctx.closeModal;
      card.querySelector('#mCancel').onclick = ctx.closeModal;
      card.querySelector('#mCreatePl').onclick = async () => {
        const name = card.querySelector('#customPlNameInput').value.trim();
        if (!name) return ctx.showToast('Enter a playlist name');
        const r = await fetch('/api/music/playlists', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create', name })
        });
        const j = await r.json();
        if (!r.ok || !j.ok) return ctx.showToast(j.error || 'Could not create playlist');
        await loadLibraryData();
        ctx.closeModal();
        ctx.showToast(`Created "${j.playlist.name}"!`);
      };
      card.querySelector('#mImport').onclick = async () => {
        const url = card.querySelector('#spUrlInput').value.trim();
        const customName = card.querySelector('#spNameInput').value.trim();
        if (!url) return ctx.showToast('Paste a Spotify link first');
        card.querySelector('#mImport').textContent = 'Importing...';
        const r = await fetch('/api/music/import-spotify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, customName })
        });
        const j = await r.json();
        if (!r.ok || !j.ok) return ctx.showToast(j.error || 'Import failed');
        await loadLibraryData();
        ctx.closeModal();
        ctx.showToast(`Imported "${j.playlist.name}"!`);
      };
    });
  };

  container.querySelector('#musicShortcutsBtn').onclick = () => {
    ctx.openModal(`
      <div class="modal-head"><span>Keyboard Shortcuts</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
        <div style="display:flex;justify-content:space-between;"><span>Play / Pause</span><span class="badge-pill">Space</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Next Track</span><span class="badge-pill">Shift + →</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Previous Track</span><span class="badge-pill">Shift + ←</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Toggle Lyrics</span><span class="badge-pill">L</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Stop &amp; Exit Music</span><span class="badge-pill">✕ Exit</span></div>
      </div>
    `, (card) => { card.querySelector('#mClose').onclick = ctx.closeModal; });
  };

  renderMainStage(getState());
  fetch('/api/music/home', { credentials: 'same-origin' })
    .then((r) => r.json())
    .then((j) => {
      if (j && j.ok) {
        homeCatalog = { quickPicks: j.quickPicks || [], newReleases: j.newReleases || [], topHits: j.topHits || [] };
        try { localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(homeCatalog)); } catch {}
        if (musicTab === 'search' && !searchResults.length && !searchEmpty) renderMainStage(getState());
      }
    }).catch(() => {});

  return () => {
    unsub();
    window.removeEventListener('astra:extensions-changed', onExtChanged);
  };
}
