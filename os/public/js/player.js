// The music player. It lives outside any window, and handles four kinds of track:
// audius, archive and file play in an <audio> element; yt and sc need their official player on screen.
import { h, api, store } from "./util.js";
import { embed } from "./embed.js";

const audio = new Audio();
const listeners = new Set();
let engine = null, user = "", fails = 0;

export const music = {
  audio, current: "", playing: false, queue: [], index: -1, shuffle: false, repeat: "off", volume: 1, error: "", note: "", fix: null, viaBackup: false, viaStream: false, streamDown: 0, blocked: 0,
  stage: null, // where YouTube and SoundCloud players live: a holder on the page, so they keep playing when the Music window is closed
  library: { liked: [], recent: [], lists: [] },
  onChange() {},
  listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  get track() { return this.queue[this.index] || null; },
  time: () => engine?.time() || 0,
  duration: () => engine?.duration() || music.track?.duration || 0,
};
// The players live in one holder that is part of the page, never inside a window. Moving an iframe reloads it,
// so instead of moving it, the holder is laid over the Music window's player box while that window is open.
const holder = h("div", { class: "mu-holder" });
document.body.append(holder);
music.stage = holder;
let slot = null, slotWin = null;
let placing = false;
function place() {
  if (!slot || !slotWin?.isConnected) { holder.className = "mu-holder"; holder.removeAttribute("style"); placing = false; return; }
  const r = !slotWin.classList.contains("min") && !slot.hidden ? slot.getBoundingClientRect() : null;
  if (!r || !r.width) { if (holder.className !== "mu-holder") { holder.className = "mu-holder"; holder.removeAttribute("style"); } }
  else {
    holder.className = "mu-holder on";
    holder.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:${(+getComputedStyle(slotWin).zIndex || 10) + 1}`;
  }
  requestAnimationFrame(place);
}
// The loop only runs while the Music window shows the player. Otherwise nothing is measured.
const startPlace = () => { if (!placing) { placing = true; requestAnimationFrame(place); } };
music.setSlot = (el, win) => { slot = el; slotWin = win; startPlace(); };
const needsStage = (t) => t.kind === "yt" || t.kind === "sc";
export const keyOf = (t) => t.kind + ":" + t.id;
function changed(what) { music.onChange(); for (const fn of listeners) fn(what); }
function setPlaying(on) { if (music.playing !== on) { music.playing = on; if (on) fails = 0; changed("state"); } }
function drop() { engine?.destroy(); engine = null; music.playing = false; }
function failed(text) {
  music.error = text;
  changed("error");
  setPlaying(false);
  // Skip a broken track, but never loop through a whole broken queue.
  if (++fails < 3 && music.queue.length > 1) setTimeout(() => music.next(true), 1500);
}

/* ---------- when YouTube asks "Sign in to confirm you're not a bot" ---------- */
// That page appears inside YouTube's own player and doesn't tell us. So a song that hasn't started after a few seconds
// counts as blocked. Then a backup source (Audius, a plain audio stream) is tried, and if the song isn't there either,
// there are buttons: try YouTube again, or play it through the web proxy.
const norm = (x) => String(x || "").toLowerCase().replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const blockedNow = () => music.blocked && Date.now() - music.blocked < 600000;
async function backupFor(t) {
  try {
    const { items } = await api("music/backup?q=" + encodeURIComponent(`${t.title} ${t.lead || t.artist || ""}`.trim()));
    const a = norm(t.title);
    return (items || []).find((x) => { const b = norm(x.title); return a && b && (a.includes(b) || b.includes(a)) && (!t.duration || !x.duration || Math.abs(x.duration - t.duration) < 15); }) || null;
  } catch { return null; }
}
// Plays the backup version of the current song. Resolves true if it did (or the user moved on), false if there is none.
async function rescue(t, note) {
  music.error = ""; music.fix = null; music.note = note; changed("track");
  const hit = await backupFor(t);
  if (music.track !== t) return true;
  if (!hit) { music.note = ""; return false; }
  drop();
  engine = audioEngine();
  music.viaBackup = true; music.viaStream = false; clearTimeout(streamTimer);
  music.note = hit.preview ? "Only a 30 second preview of this song was found" : "Playing from a backup source";
  engine.load({ ...hit, kind: "audius" });
  changed("track");
  return true;
}
function blockedFail(t) {
  music.blocked = Date.now();
  music.note = ""; music.error = "YouTube is asking to confirm you're not a bot, and no backup version of this song was found.";
  music.fix = [
    { label: "Play through the proxy", run: async () => { music.fix = null; music.error = ""; changed("error"); (await import("./wm.js")).openApp("web", "https://www.youtube.com/watch?v=" + t.id); } },
    { label: "Try YouTube again", run: () => { music.blocked = 0; music.fix = null; music.error = ""; start(); } },
  ];
  setPlaying(false);
  changed("error");
}
const stalled = (t) => rescue(t, "YouTube asked to confirm you're not a bot. Trying a backup source...").then((ok) => { if (!ok && music.track === t) blockedFail(t); });

/* ---------- engines ---------- */
for (const [ev, on] of [["playing", true], ["pause", false]]) audio.addEventListener(ev, () => engine?.kind === "audio" && setPlaying(on));
audio.addEventListener("ended", () => engine?.kind === "audio" && music.next(true));
audio.addEventListener("error", () => {
  if (engine?.kind !== "audio" || !audio.getAttribute("src")) return;
  if (music.viaStream && music.track) return fromStream(music.track, true);
  failed("Couldn't play that track.");
});
function audioEngine() {
  const toProxy = (u) => (/^https?:\/\//i.test(String(u || "")) ? "/api/music/proxy?url=" + encodeURIComponent(u) : u);
  const self = {
    kind: "audio",
    load(t) { audio.src = toProxy(t.url); audio.volume = music.volume; audio.play().catch(() => {}); },
    play: () => audio.play().catch(() => {}), pause: () => audio.pause(),
    seek: (s) => (audio.currentTime = s), time: () => audio.currentTime,
    duration: () => (Number.isFinite(audio.duration) ? audio.duration : 0),
    volume: (v) => (audio.volume = v),
    destroy() { audio.pause(); audio.removeAttribute("src"); },
  };
  return self;
}

const scripts = new Map();
function loadScript(src, ready) {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, no) => {
    if (ready()) return ok();
    const fail = () => { scripts.delete(src); no(new Error()); };
    if (src.includes("youtube")) window.onYouTubeIframeAPIReady = ok;
    document.head.append(h("script", { src, onload: () => !src.includes("youtube") && ok(), onerror: fail }));
    setTimeout(() => !ready() && fail(), 12000);
  }));
  return scripts.get(src);
}

function youtubeEngine() {
  let player = null, ready = false, wanted = "", dead = false, cur = null, tried = new Set(), timer = 0;
  // If nothing plays after a few seconds, the song is nudged, then another upload of it is tried, then the backup source.
  const state = () => (ready ? player.getPlayerState?.() : -2);
  const going = () => { const st = state(); return st === 1 || st === 2 || st === 3; };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (dead || !cur || going()) return;
      if (ready) try { player.playVideo(); } catch {}
      timer = setTimeout(async () => {
        if (dead || !cur || going()) return;
        if (tried.size < 3 && await tryAlt()) { music.note = "Trying another version..."; changed("state"); return; }
        stalled(cur);
      }, 5000);
    }, 3500);
  };
  // Some songs block embedding. Then a lyric video or upload of the same song is tried instead.
  const tryAlt = async () => {
    if (!cur || !ready) return false;
    if (!cur.alts) {
      try { cur.alts = (await api("music/search?alt=1&q=" + encodeURIComponent(`${cur.title} ${cur.lead || cur.artist || ""}`.trim()))).items || []; }
      catch { cur.alts = []; }
    }
    const next = cur.alts.find((a) => !tried.has(a.id));
    if (!next || dead) return false;
    tried.add(next.id); wanted = next.id; player.loadVideoById(next.id); arm();
    return true;
  };
  const call = (name, ...args) => (ready ? player[name]?.(...args) : undefined);
  return {
    kind: "yt",
    load(t) {
      wanted = t.id; cur = t; tried = new Set([t.id]); arm();
      if (ready) return player.loadVideoById(t.id);
      if (player !== null) return; // still starting; it picks up `wanted` when ready
      player = false;
      const q = new URLSearchParams({ enablejsapi: "1", autoplay: "1", playsinline: "1", rel: "0", origin: location.origin });
      const frame = embed(`https://www.youtube-nocookie.com/embed/${t.id}?${q}`, "YouTube player", "mu-frame");
      music.stage.replaceChildren(frame);
      loadScript("https://www.youtube.com/iframe_api", () => !!window.YT?.Player).then(() => {
        if (dead) return;
        const first = t.id;
        player = new window.YT.Player(frame, { events: {
          onReady: () => { ready = true; player.setVolume?.(music.volume * 100); if (wanted !== first) player.loadVideoById(wanted); },
          onStateChange: (e) => { if (e.data === 1 || e.data === 3) clearTimeout(timer); if (e.data === 1) { music.note = ""; setPlaying(true); } else if (e.data === 2) setPlaying(false); else if (e.data === 0) music.next(true); },
          onError: () => (tried.size < 4 ? tryAlt() : Promise.resolve(false)).then((ok) => { if (ok) music.note = "Trying another version..."; if (ok) changed("state"); else stalled(cur); }),
        } });
      }).catch(() => { music.error = "YouTube's player controls didn't load. Use the controls inside the video."; changed("error"); });
    },
    play: () => call("playVideo"), pause: () => call("pauseVideo"),
    seek: (s) => call("seekTo", s, true), time: () => call("getCurrentTime") || 0, duration: () => call("getDuration") || 0,
    volume: (v) => call("setVolume", v * 100),
    destroy() { dead = true; clearTimeout(timer); if (ready) player.destroy?.(); ready = false; music.stage?.replaceChildren(); },
  };
}

function soundcloudEngine() {
  let widget = null, at = 0, length = 0, dead = false;
  return {
    kind: "sc",
    load(t) {
      const q = new URLSearchParams({ url: t.id, auto_play: "true", visual: "true", show_comments: "false", show_teaser: "false" });
      const frame = embed("https://w.soundcloud.com/player/?" + q, "SoundCloud player", "mu-frame");
      widget = null; at = 0; length = 0;
      music.stage.replaceChildren(frame);
      loadScript("https://w.soundcloud.com/player/api.js", () => !!window.SC?.Widget).then(() => {
        if (dead || !frame.isConnected) return;
        const w = window.SC.Widget(frame), E = window.SC.Widget.Events;
        widget = w;
        w.bind(E.PLAY, () => {
          setPlaying(true);
          w.setVolume?.(music.volume * 100);
          w.getCurrentSound((s) => {
            if (widget !== w || !s || t.sound === s.id) return;
            Object.assign(t, { sound: s.id, title: s.title || t.title, artist: s.user?.username || "", art: s.artwork_url?.replace("-large", "-t500x500") || "", duration: (s.duration || 0) / 1000 });
            length = t.duration;
            music.current = t.title;
            remember(t);
            changed("track");
          });
        });
        w.bind(E.PAUSE, () => setPlaying(false));
        w.bind(E.FINISH, () => music.next(true));
        w.bind(E.PLAY_PROGRESS, (e) => (at = e.currentPosition / 1000));
      }).catch(() => { music.error = "SoundCloud's player controls didn't load."; changed("error"); });
    },
    play: () => widget?.play(), pause: () => widget?.pause(),
    seek: (s) => widget?.seekTo(s * 1000), time: () => at, duration: () => length,
    volume: (v) => widget?.setVolume?.(v * 100),
    destroy() { dead = true; widget = null; music.stage?.replaceChildren(); },
  };
}

/* ---------- controls ---------- */
// Songs from an imported playlist only have a name. The first time they play, the matching song is looked up.
const pending = (t) => t.kind === "yt" && !/^[\w-]{11}$/.test(t.id || "") && t.q;
async function resolve(t) {
  const { items } = await api("music/search?q=" + encodeURIComponent(t.q));
  const hit = items.find((x) => Math.abs((x.duration || 0) - (t.duration || 0)) < 8) || items[0];
  if (!hit) throw new Error("none");
  Object.assign(t, { id: hit.id, art: t.art || hit.art || `https://i.ytimg.com/vi/${hit.id}/mqdefault.jpg`, duration: t.duration || hit.duration, lead: hit.lead || t.lead });
  delete t.q; save();
}
function start() {
  const t = music.track;
  if (!t) return false;
  if (pending(t)) {
    music.current = t.title; music.error = ""; changed("track");
    const mine = t;
    resolve(t).then(() => { if (music.track === mine) start(); }, () => { if (music.track === mine) failed("Couldn't find " + t.title + " on YouTube Music."); });
    return true;
  }
  if (t.kind === "yt" && blockedNow()) {
    music.current = t.title;
    rescue(t, "YouTube is blocking playback, checking a backup source...").then((ok) => { if (!ok && music.track === t) { music.blocked = 0; begin(t); } });
    return true;
  }
  begin(t);
  return true;
}
// YouTube songs are first played as plain audio fetched by the server, which skips YouTube's player and its bot check.
// If that doesn't start within a few seconds, the official player is used, then the backup sources.
let streamTimer = 0;
const noStream = new Set();
const streamOk = (t) => t.kind === "yt" && /^[\w-]{11}$/.test(t.id || "") && !noStream.has(t.id) && !(music.streamDown && Date.now() - music.streamDown < 300000);
async function fromStream(t, broke) {
  clearTimeout(streamTimer);
  if (music.track !== t) return;
  if (broke) {
    noStream.add(t.id);
    if (music.streamDownCount = (music.streamDownCount || 0) + 1, music.streamDownCount >= 3) music.streamDown = Date.now();
  }
  music.viaStream = false; music.note = "";
  if (await rescue(t, "Playing from backup source...")) return;
  begin(t);
}
function beginStream(t) {
  drop();
  engine = audioEngine();
  music.viaStream = true; music.viaBackup = false; music.fix = null; music.error = ""; music.note = ""; music.playing = false;
  music.current = t.title;
  const sp = new URLSearchParams({ id: t.id, title: t.title || "", artist: t.lead || t.artist || "" });
  engine.load({ ...t, url: "/api/music/stream?" + sp.toString() });
  remember(t);
  changed("track");
  clearTimeout(streamTimer);
  streamTimer = setTimeout(() => { if (music.viaStream && music.track === t && !music.playing) fromStream(t, true); }, 12000);
}
audio.addEventListener("playing", () => { if (music.viaStream) { clearTimeout(streamTimer); music.streamDownCount = 0; } });
function begin(t) {
  if (streamOk(t)) return beginStream(t);
  music.viaStream = false; music.note = ""; music.fix = null; music.viaBackup = false;
  const kind = t.kind === "yt" || t.kind === "sc" ? t.kind : "audio";
  if (engine?.kind !== kind || kind === "sc") {
    drop();
    engine = kind === "yt" ? youtubeEngine() : kind === "sc" ? soundcloudEngine() : audioEngine();
  }
  music.current = t.title;
  music.error = "";
  music.playing = false;
  engine.load(t);
  remember(t);
  changed("track");
}
music.play = (list, i = 0) => { music.queue = list.slice(); music.index = i; return start(); };
// Returns false when the track needs the Music window and it isn't open.
music.toggle = () => {
  if (!music.track) return false;
  if (!engine) return start();
  if (music.playing) engine.pause(); else engine.play();
  return true;
};
music.next = (auto) => {
  const n = music.queue.length;
  if (!n) return;
  if (auto && music.repeat === "one") { engine?.seek(0); return engine?.play(); }
  let i = music.index + 1;
  if (music.shuffle && n > 1) i = (music.index + 1 + Math.floor(Math.random() * (n - 1))) % n;
  else if (i >= n) { if (auto && music.repeat !== "all") return setPlaying(false); i = 0; }
  music.index = i;
  start();
};
music.prev = () => {
  if (!music.queue.length) return;
  if (music.time() > 3) return engine?.seek(0);
  music.index = (music.index - 1 + music.queue.length) % music.queue.length;
  start();
};
music.seek = (s) => { engine?.seek(s); engine?.play(); };
music.setVolume = (v) => { music.volume = v; engine?.volume(v); save(); };
music.addNext = (t) => { if (!music.track) return music.play([t]); music.queue.splice(music.index + 1, 0, t); changed("queue"); };
music.pauseStage = () => engine?.kind === "yt" && engine.pause();
music.detach = () => { slot = null; slotWin = null; };
music.stop = () => { drop(); music.queue = []; music.index = -1; music.current = ""; changed("track"); };

/* ---------- library, saved per user in this browser ---------- */
const save = () => store.set("music:" + user, JSON.stringify({ ...music.library, volume: music.volume }));
music.load = (name) => {
  user = name.toLowerCase();
  let d = {};
  try { d = JSON.parse(store.get("music:" + user, "{}")) || {}; } catch {}
  music.library = { liked: d.liked || [], recent: d.recent || [], lists: d.lists || [] };
  music.volume = typeof d.volume === "number" ? d.volume : 1;
};
const keepable = (t) => t.kind !== "file";
const copy = ({ kind, id, title, artist, lead, art, url, duration, q }) => ({ kind, id, title, artist, lead, art, url, duration, q });
function remember(t) {
  if (!keepable(t) || !user) return;
  music.library.recent = [copy(t), ...music.library.recent.filter((x) => keyOf(x) !== keyOf(t))].slice(0, 40);
  save();
}
music.isLiked = (t) => music.library.liked.some((x) => keyOf(x) === keyOf(t));
music.like = (t) => {
  if (!keepable(t)) return;
  music.library.liked = music.isLiked(t) ? music.library.liked.filter((x) => keyOf(x) !== keyOf(t)) : [copy(t), ...music.library.liked];
  save(); changed("library");
};
music.newList = (name) => { const list = { id: Date.now().toString(36), name: name.slice(0, 40), tracks: [] }; music.library.lists.push(list); save(); changed("library"); return list; };
music.addTo = (list, t) => { if (keepable(t) && !list.tracks.some((x) => keyOf(x) === keyOf(t))) list.tracks.push(copy(t)); save(); changed("library"); };
music.removeFrom = (list, t) => { list.tracks = list.tracks.filter((x) => keyOf(x) !== keyOf(t)); save(); changed("library"); };
music.deleteList = (list) => { music.library.lists = music.library.lists.filter((x) => x !== list); save(); changed("library"); };

music.importList = (name, tracks) => {
  const list = music.newList(name);
  list.tracks = tracks.map((t, i) => ({ kind: "yt", id: "q" + Date.now().toString(36) + i, title: t.title, artist: t.artist, lead: t.artist.split(",")[0], art: "", duration: t.duration, q: `${t.title} ${t.artist.split(",")[0]}`.trim() }));
  save(); changed("library");
  return list;
};

/* Pasted links: the title is looked up so lyrics can be found. */
music.playYoutube = async (id) => {
  const t = { kind: "yt", id, title: "YouTube video", artist: "", art: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
  try { const info = await api("yt/info?id=" + id); t.title = info.title; t.artist = info.author; } catch {}
  music.play([t]);
};
