// Persistent Audio Playback Engine for Astra Music (stays alive across route switches)
const audioEl = new Audio();
audioEl.preload = 'auto';

const listeners = new Set();
let queue = [];
let queueIndex = -1;
let currentTrack = null;
let likedSongs = [];
let playlists = [];
let shuffleOn = true;
let repeatOn = false;
let playbackStatus = 'idle'; // idle | loading | playing | paused | stopped | error
let activeBackend = 'audio'; // 'audio' | 'yt'
let ytPlayer = null;
let ytApiPromise = null;
let ytPollTimer = null;
let ytFallbackTimer = null;
let ytPausedState = true;
let ytCurTime = 0;
let ytDurTime = 0;
let pendingSeekRatio = null;

function isYouTubeId(id) {
  return /^[A-Za-z0-9_-]{11}$/.test(String(id || '').trim());
}

function stopYtPlayback() {
  clearInterval(ytPollTimer);
  ytPollTimer = null;
  clearTimeout(ytFallbackTimer);
  ytFallbackTimer = null;
  ytPausedState = true;
  ytCurTime = 0;
  ytDurTime = 0;
  try { ytPlayer?.stopVideo?.(); } catch {}
}

function ensureYtApi() {
  if (window.YT && typeof window.YT.Player === 'function') return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => reject(new Error('yt api timeout')), 5000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      try { if (typeof prev === 'function') prev(); } catch {}
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { clearTimeout(timeout); reject(new Error('yt api blocked')); };
    document.head.appendChild(s);
  }).catch((e) => {
    ytApiPromise = null;
    throw e;
  });
  return ytApiPromise;
}

function handleTrackEnded() {
  if (sleepAfterTrack) {
    sleepAfterTrack = false;
    playbackStatus = 'paused';
    emit();
    return;
  }
  if (repeatOn && currentTrack) {
    if (activeBackend === 'yt' && ytPlayer) {
      try { ytPlayer.seekTo(0, true); ytPlayer.playVideo(); } catch {}
    } else {
      audioEl.currentTime = 0;
      audioEl.play().catch(() => {});
    }
    return;
  }
  if (queue.length > 0 && queueIndex + 1 < queue.length) {
    playAtIndex(queueIndex + 1);
  } else if (queue.length > 1 && shuffleOn) {
    const nextIdx = Math.floor(Math.random() * queue.length);
    playAtIndex(nextIdx);
  } else {
    playbackStatus = 'paused';
    emit();
  }
}

async function startYouTubeTrack(track) {
  activeBackend = 'yt';
  ytPausedState = false;
  ytCurTime = 0;
  ytDurTime = 0;
  clearTimeout(ytFallbackTimer);
  ytFallbackTimer = setTimeout(async () => {
    if (currentTrack && currentTrack.id === track.id && activeBackend === 'yt' && playbackStatus === 'loading') {
      activeBackend = 'audio';
      stopYtPlayback();
      if (!(await tryBackupTrack(track))) {
        playbackStatus = 'error';
        emit();
      }
    }
  }, 6000);

  try {
    const YT = await ensureYtApi();
    if (!currentTrack || currentTrack.id !== track.id || playbackStatus === 'stopped') return;
    let host = document.getElementById('astraYtPlayerHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'astraYtPlayerHost';
      host.style.cssText = 'position:fixed;bottom:0;right:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;overflow:hidden;';
      const inner = document.createElement('div');
      inner.id = 'astraYtPlayerInner';
      host.appendChild(inner);
      document.body.appendChild(host);
    }
    if (!ytPlayer) {
      await new Promise((resolve) => {
        ytPlayer = new YT.Player('astraYtPlayerInner', {
          width: '200',
          height: '200',
          videoId: track.id,
          playerVars: { autoplay: 1, controls: 0, playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: (e) => {
              try { e.target.setVolume(Math.round(audioEl.volume * 100)); } catch {}
              try { e.target.playVideo(); } catch {}
              resolve();
            },
            onStateChange: (e) => {
              if (!currentTrack || activeBackend !== 'yt') return;
              if (e.data === YT.PlayerState.PLAYING) {
                clearTimeout(ytFallbackTimer);
                ytPausedState = false;
                playbackStatus = 'playing';
                try { ytDurTime = Number(ytPlayer.getDuration()) || 0; } catch {}
                if (pendingSeekRatio !== null && ytDurTime > 0) {
                  try { ytPlayer.seekTo(pendingSeekRatio * ytDurTime, true); } catch {}
                  pendingSeekRatio = null;
                }
                emit();
              } else if (e.data === YT.PlayerState.PAUSED) {
                ytPausedState = true;
                if (playbackStatus !== 'stopped') playbackStatus = 'paused';
                emit();
              } else if (e.data === YT.PlayerState.ENDED) {
                ytPausedState = true;
                handleTrackEnded();
              }
            },
            onError: async () => {
              if (!currentTrack || activeBackend !== 'yt' || playbackStatus === 'stopped') return;
              const t = currentTrack;
              activeBackend = 'audio';
              stopYtPlayback();
              if (!(await tryBackupTrack(t)) && currentTrack === t) {
                playbackStatus = 'error';
                emit();
              }
            }
          }
        });
      });
    } else {
      ytPlayer.setVolume(Math.round(audioEl.volume * 100));
      ytPlayer.loadVideoById(track.id);
    }
    clearInterval(ytPollTimer);
    ytPollTimer = setInterval(() => {
      if (activeBackend !== 'yt' || !ytPlayer || playbackStatus !== 'playing') return;
      try {
        ytCurTime = Number(ytPlayer.getCurrentTime()) || 0;
        const d = Number(ytPlayer.getDuration()) || 0;
        if (d > 0) ytDurTime = d;
        emit();
      } catch {}
    }, 500);
  } catch {
    if (currentTrack && currentTrack.id === track.id && activeBackend === 'yt') {
      activeBackend = 'audio';
      stopYtPlayback();
      if (!(await tryBackupTrack(track)) && currentTrack === track) {
        playbackStatus = 'error';
        emit();
      }
    }
  }
}
const RECENT_KEY = 'astra.music.recent';
let recentTracks = (() => {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(arr) ? arr.slice(0, 60) : [];
  } catch { return []; }
})();
let musicBoostPct = 100;
let musicBassBoost = false;
let audioCtx = null;
let audioGain = null;
let audioBass = null;
let audioSourceBound = false;

function ensureAudioGraph() {
  if (audioSourceBound) return true;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  try {
    audioCtx = new Ctx();
    const src = audioCtx.createMediaElementSource(audioEl);
    audioBass = audioCtx.createBiquadFilter();
    audioBass.type = 'lowshelf';
    audioBass.frequency.value = 140;
    audioBass.gain.value = 0;
    audioGain = audioCtx.createGain();
    audioGain.gain.value = 1;
    src.connect(audioBass);
    audioBass.connect(audioGain);
    audioGain.connect(audioCtx.destination);
    audioSourceBound = true;
    return true;
  } catch {
    return false;
  }
}

export function setMusicBooster(pct, bass = musicBassBoost) {
  musicBoostPct = Math.min(400, Math.max(0, Number(pct) || 100));
  musicBassBoost = !!bass;
  if (musicBoostPct !== 100 || musicBassBoost || audioSourceBound) {
    if (ensureAudioGraph()) {
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      if (audioGain) audioGain.gain.value = musicBoostPct / 100;
      if (audioBass) audioBass.gain.value = musicBassBoost ? 6.5 : 0;
    }
  }
  emit();
}

export function getMusicBooster() {
  return { volumeBoost: musicBoostPct, bassBoost: musicBassBoost };
}

export function getRecentTracks() {
  return recentTracks.slice(0, 60);
}

export function hydrateRecentTracks(arr) {
  if (!Array.isArray(arr)) return;
  const merged = [...arr, ...recentTracks].filter((x, i, self) => x && x.id && self.findIndex((y) => y && y.id === x.id) === i).slice(0, 60);
  recentTracks = merged;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentTracks)); } catch {}
  emit();
}
let sleepEndAt = 0;
let sleepAfterTrack = false;
let sleepTimerId = null;

function recordRecent(track) {
  if (!track || !track.id) return;
  recentTracks = [
    { id: track.id, title: track.title || '', artist: track.artist || '', duration: track.duration || '', thumbnail: track.thumbnail || '', playedAt: Date.now() },
    ...recentTracks.filter((x) => x && x.id !== track.id)
  ].slice(0, 60);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentTracks)); } catch {}
  try { window.dispatchEvent(new CustomEvent('astra:sync-dirty')); } catch {}
}

export function clearRecentTracks() {
  recentTracks = [];
  try { localStorage.removeItem(RECENT_KEY); } catch {}
  try { window.dispatchEvent(new CustomEvent('astra:sync-dirty')); } catch {}
  emit();
}

export function setSleepTimer(mode) {
  clearTimeout(sleepTimerId);
  sleepTimerId = null;
  sleepEndAt = 0;
  sleepAfterTrack = false;
  if (mode === 'track') {
    sleepAfterTrack = true;
  } else {
    const mins = Number(mode);
    if (Number.isFinite(mins) && mins > 0) {
      sleepEndAt = Date.now() + mins * 60 * 1000;
      sleepTimerId = setTimeout(() => {
        sleepEndAt = 0;
        sleepTimerId = null;
        try { audioEl.pause(); } catch {}
        emit();
      }, mins * 60 * 1000);
    }
  }
  emit();
}

function emit() {
  const snap = getState();
  for (const fn of listeners) {
    try { fn(snap); } catch {}
  }
}

export function subscribeMusic(fn) {
  listeners.add(fn);
  fn(getState());
  return () => listeners.delete(fn);
}

export function formatTime(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const total = Math.floor(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function getSafeDuration() {
  if (activeBackend === 'yt') return (Number.isFinite(ytDurTime) && ytDurTime > 0) ? ytDurTime : 0;
  const d = audioEl.duration;
  return (Number.isFinite(d) && d > 0) ? d : 0;
}

function getSafeCurrentTime() {
  if (activeBackend === 'yt') {
    const d = getSafeDuration();
    return d > 0 ? Math.min(ytCurTime, d) : Math.max(0, ytCurTime);
  }
  const t = audioEl.currentTime;
  const d = getSafeDuration();
  if (!Number.isFinite(t) || t < 0) return 0;
  return d > 0 ? Math.min(t, d) : t;
}

export function getPlaybackTime() {
  if (activeBackend === 'yt' && ytPlayer && typeof ytPlayer.getCurrentTime === 'function') {
    try { return Number(ytPlayer.getCurrentTime()) || ytCurTime || 0; } catch {}
  }
  return getSafeCurrentTime();
}

export function getState() {
  const dur = getSafeDuration();
  const cur = getSafeCurrentTime();
  return {
    track: currentTrack,
    queue,
    queueIndex,
    likedSongs,
    playlists,
    shuffleOn,
    repeatOn,
    status: playbackStatus,
    paused: activeBackend === 'yt' ? ytPausedState : audioEl.paused,
    currentTime: cur,
    duration: dur,
    progressPct: dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0,
    volume: audioEl.volume,
    muted: audioEl.muted,
    recentTracks,
    sleepEndAt,
    sleepAfterTrack
  };
}

// Bind authentic HTMLAudioElement events
['loadedmetadata', 'loadeddata', 'canplay', 'durationchange', 'timeupdate', 'play', 'playing', 'pause', 'seeking', 'seeked'].forEach((ev) => {
  audioEl.addEventListener(ev, () => {
    if (ev === 'loadeddata' || ev === 'canplay' || ev === 'playing') clearTimeout(window.__astraAudioWatchdog);
    if ((ev === 'loadedmetadata' || ev === 'durationchange') && pendingSeekRatio !== null && getSafeDuration() > 0) {
      audioEl.currentTime = pendingSeekRatio * getSafeDuration();
      pendingSeekRatio = null;
    }
    if (ev === 'play' || ev === 'playing') playbackStatus = 'playing';
    else if (ev === 'pause' && currentTrack && playbackStatus !== 'stopped') playbackStatus = 'paused';
    emit();
  });
});

audioEl.addEventListener('ended', handleTrackEnded);

async function tryBackupTrack(track) {
  if (!track || track._retriedBackup || (!track.title && !track.artist)) return false;
  track._retriedBackup = true;
  playbackStatus = 'loading';
  emit();
  try {
    const q = `${track.title || ''} ${track.artist || ''}`.trim();
    const r = await fetch(`/api/music/backup?q=${encodeURIComponent(q)}`, { credentials: 'same-origin' });
    if (r.ok && currentTrack === track && playbackStatus !== 'stopped') {
      const j = await r.json();
      const hit = (j.items || []).find((x) => x && x.url);
      if (hit) {
        audioEl.src = `/api/music/proxy?url=${encodeURIComponent(hit.url)}`;
        audioEl.play().catch(() => {});
        emit();
        return true;
      }
    }
  } catch {}
  return false;
}

audioEl.addEventListener('error', async () => {
  if (!currentTrack || playbackStatus === 'stopped') return;
  const track = currentTrack;
  if (await tryBackupTrack(track)) return;
  if (currentTrack === track) {
    playbackStatus = 'error';
    emit();
  }
});

export function getAudioElement() {
  return audioEl;
}

export async function loadLibraryData() {
  try {
    const [likesRes, plRes] = await Promise.all([
      fetch('/api/music/liked', { credentials: 'same-origin' }),
      fetch('/api/music/playlists', { credentials: 'same-origin' })
    ]);
    if (likesRes.ok) {
      const lj = await likesRes.json();
      if (Array.isArray(lj.songs)) likedSongs = lj.songs;
    }
    if (plRes.ok) {
      const pj = await plRes.json();
      if (Array.isArray(pj.playlists)) playlists = pj.playlists;
    }
    emit();
  } catch {}
}

export function setQueueAndPlay(list, idx = 0) {
  queue = Array.isArray(list) ? list.slice() : [];
  playAtIndex(idx);
}

export function playAtIndex(idx) {
  if (!queue.length) return;
  const safeIdx = ((idx % queue.length) + queue.length) % queue.length;
  queueIndex = safeIdx;
  playTrack(queue[safeIdx], false);
}

export function playTrack(track, pushToQueue = true) {
  if (!track || !track.id) return;
  if (pushToQueue) {
    const hit = queue.findIndex((t) => t.id === track.id);
    if (hit === -1) {
      queue = [track, ...queue];
      queueIndex = 0;
    } else {
      queueIndex = hit;
    }
  }
  try { audioEl.pause(); } catch {}
  stopYtPlayback();
  clearTimeout(window.__astraAudioWatchdog);
  track._retriedBackup = false;
  currentTrack = track;
  recordRecent(track);
  pendingSeekRatio = null;
  playbackStatus = 'loading';
  if (isYouTubeId(track.id)) {
    startYouTubeTrack(track);
    emit();
    return;
  }
  activeBackend = 'audio';
  const params = new URLSearchParams({
    title: track.title || '',
    artist: track.artist || ''
  });
  audioEl.src = `/api/music/audio/${encodeURIComponent(track.id)}?${params.toString()}`;
  audioEl.currentTime = 0;
  audioEl.play().catch(() => {});
  emit();
  window.__astraAudioWatchdog = setTimeout(async () => {
    if (currentTrack && currentTrack.id === track.id && playbackStatus === 'loading' && audioEl.readyState < 2 && !track._retriedBackup) {
      await tryBackupTrack(track);
    }
  }, 11500);
  // Pre-warm the next track in queue so Next / auto-advance starts instantly
  const nextItem = queue.length > 1 ? queue[(queueIndex + 1) % queue.length] : null;
  if (nextItem && nextItem.id && nextItem.id !== track.id) {
    const np = new URLSearchParams({ prepare: '1', title: nextItem.title || '', artist: nextItem.artist || '' });
    fetch(`/api/music/audio/${encodeURIComponent(nextItem.id)}?${np.toString()}`, { credentials: 'same-origin' }).catch(() => {});
  }
}

export function togglePlayPause() {
  if (!currentTrack) {
    if (queue.length) playAtIndex(0);
    return;
  }
  if (activeBackend === 'yt' && ytPlayer) {
    try {
      if (ytPausedState) ytPlayer.playVideo();
      else ytPlayer.pauseVideo();
    } catch {}
    return;
  }
  if (audioEl.paused) {
    audioEl.play().catch(() => {});
  } else {
    audioEl.pause();
  }
}

export function nextTrack() {
  if (!queue.length) return;
  if (shuffleOn && queue.length > 1) {
    let pick = queueIndex;
    while (pick === queueIndex) pick = Math.floor(Math.random() * queue.length);
    playAtIndex(pick);
  } else {
    playAtIndex(queueIndex + 1);
  }
}

export function prevTrack() {
  if (!queue.length) return;
  if (getSafeCurrentTime() > 3) {
    if (activeBackend === 'yt' && ytPlayer) {
      try { ytPlayer.seekTo(0, true); ytCurTime = 0; emit(); } catch {}
    } else {
      audioEl.currentTime = 0;
    }
    return;
  }
  playAtIndex(queueIndex - 1);
}

export function seekPercent(pct) {
  const ratio = Math.min(1, Math.max(0, Number(pct) / 100));
  const dur = getSafeDuration();
  if (dur > 0) {
    if (activeBackend === 'yt' && ytPlayer) {
      try { ytPlayer.seekTo(ratio * dur, true); ytCurTime = ratio * dur; } catch {}
    } else {
      audioEl.currentTime = ratio * dur;
    }
    pendingSeekRatio = null;
  } else {
    pendingSeekRatio = ratio;
  }
  emit();
}

export function setVolume(val) {
  const v = Math.min(1, Math.max(0, Number(val)));
  audioEl.volume = v;
  if (v > 0 && audioEl.muted) audioEl.muted = false;
  if (ytPlayer) {
    try { ytPlayer.unMute(); ytPlayer.setVolume(Math.round(v * 100)); } catch {}
  }
  emit();
}

export function toggleMute() {
  audioEl.muted = !audioEl.muted;
  if (ytPlayer) {
    try { if (audioEl.muted) ytPlayer.mute(); else ytPlayer.unMute(); } catch {}
  }
  emit();
}

export function toggleShuffle() {
  shuffleOn = !shuffleOn;
  emit();
}

export function toggleRepeat() {
  repeatOn = !repeatOn;
  emit();
}

export function stopAndExitMusic() {
  playbackStatus = 'stopped';
  pendingSeekRatio = null;
  stopYtPlayback();
  activeBackend = 'audio';
  try {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
  } catch {}
  currentTrack = null;
  playbackStatus = 'idle';
  emit();
}

export function isSongLiked(id) {
  return likedSongs.some((s) => s && s.id === id);
}

export async function toggleLikeSong(song) {
  if (!song || !song.id) return;
  const liked = isSongLiked(song.id);
  const res = await fetch('/api/music/liked', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: liked ? 'remove' : 'add', song })
  });
  if (res.ok) {
    const j = await res.json();
    if (Array.isArray(j.songs)) likedSongs = j.songs;
    emit();
  }
}
