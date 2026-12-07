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
let pendingSeekRatio = null;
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
  const d = audioEl.duration;
  return (Number.isFinite(d) && d > 0) ? d : 0;
}

function getSafeCurrentTime() {
  const t = audioEl.currentTime;
  const d = getSafeDuration();
  if (!Number.isFinite(t) || t < 0) return 0;
  return d > 0 ? Math.min(t, d) : t;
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
    paused: audioEl.paused,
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
['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'playing', 'pause', 'seeking', 'seeked'].forEach((ev) => {
  audioEl.addEventListener(ev, () => {
    if ((ev === 'loadedmetadata' || ev === 'durationchange') && pendingSeekRatio !== null && getSafeDuration() > 0) {
      audioEl.currentTime = pendingSeekRatio * getSafeDuration();
      pendingSeekRatio = null;
    }
    if (ev === 'play' || ev === 'playing') playbackStatus = 'playing';
    else if (ev === 'pause' && currentTrack && playbackStatus !== 'stopped') playbackStatus = 'paused';
    emit();
  });
});

audioEl.addEventListener('ended', () => {
  if (sleepAfterTrack) {
    sleepAfterTrack = false;
    playbackStatus = 'paused';
    emit();
    return;
  }
  if (repeatOn && currentTrack) {
    audioEl.currentTime = 0;
    audioEl.play().catch(() => {});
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
});

audioEl.addEventListener('error', async () => {
  if (!currentTrack || playbackStatus === 'stopped') return;
  const track = currentTrack;
  if (!track._retriedSc && (track.title || track.artist)) {
    track._retriedSc = true;
    playbackStatus = 'loading';
    const params = new URLSearchParams({
      title: track.title || '',
      artist: track.artist || '',
      force: '1',
      prefer: 'sc'
    });
    audioEl.src = `/api/music/audio/${encodeURIComponent(track.id)}?${params.toString()}`;
    audioEl.play().catch(() => {});
    emit();
    return;
  }
  if (!track._retriedBackup && (track.title || track.artist)) {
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
          return;
        }
      }
    } catch {}
  }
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
  currentTrack = track;
  recordRecent(track);
  pendingSeekRatio = null;
  playbackStatus = 'loading';
  const params = new URLSearchParams({
    title: track.title || '',
    artist: track.artist || ''
  });
  audioEl.src = `/api/music/audio/${encodeURIComponent(track.id)}?${params.toString()}`;
  audioEl.currentTime = 0;
  audioEl.play().catch(() => {});
  emit();
  clearTimeout(window.__astraAudioWatchdog);
  window.__astraAudioWatchdog = setTimeout(() => {
    if (currentTrack && currentTrack.id === track.id && playbackStatus === 'loading' && !track._retriedSc && (track.title || track.artist)) {
      track._retriedSc = true;
      const fp = new URLSearchParams({ title: track.title || '', artist: track.artist || '', force: '1', prefer: 'sc' });
      audioEl.src = `/api/music/audio/${encodeURIComponent(track.id)}?${fp.toString()}`;
      audioEl.play().catch(() => {});
    }
  }, 5500);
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
    audioEl.currentTime = 0;
    return;
  }
  playAtIndex(queueIndex - 1);
}

export function seekPercent(pct) {
  const ratio = Math.min(1, Math.max(0, Number(pct) / 100));
  const dur = getSafeDuration();
  if (dur > 0) {
    audioEl.currentTime = ratio * dur;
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
  emit();
}

export function toggleMute() {
  audioEl.muted = !audioEl.muted;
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
