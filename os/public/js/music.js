// The Music window: library on the left, search and results in the middle, now playing on the right.
import { h, icon, api } from "./util.js";
import { youtubeId } from "./embed.js";
import { music, keyOf } from "./player.js";
import { songSearch } from "./sources.js";
import { lyricsView, cleanTrack } from "./lyrics.js";
import { setupCard } from "./setup.js";
import { burst } from "./ui.js";
export { music };

const clock = (s) => (s > 0 && Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "–:–");
const SOURCE = { yt: "YouTube Music", audius: "Audius", archive: "Archive", file: "File", sc: "SoundCloud" };
const ARTISTS = [["Taylor Swift", "#ff5ea8", "#7b3cff"], ["The Weeknd", "#ff5252", "#5b0f4d"], ["Drake", "#f2b134", "#8a3b12"], ["Bad Bunny", "#ff9a3c", "#d6249f"],
  ["Billie Eilish", "#43d9b0", "#3554d1"], ["Kendrick Lamar", "#b46cff", "#3b1e7a"], ["SZA", "#ff7ac6", "#2d7bff"], ["Daft Punk", "#31c6ff", "#6a35ff"]];
const cover = (src, cls = "mu-cover") => {
  const box = h("span", { class: cls }, icon("music"));
  if (src) box.append(h("img", { src, alt: "", loading: "lazy", onerror: (e) => e.target.remove() }));
  return box;
};
export function soundcloudURL(text) {
  try {
    const u = new URL(/^https?:/i.test(text.trim()) ? text.trim() : "https://" + text.trim());
    return /^(www\.|m\.)?soundcloud\.com$/.test(u.hostname) && u.pathname.length > 1 ? "https://soundcloud.com" + u.pathname : null;
  } catch { return null; }
}
let files = [];

export function musicApp(body, session) {
  const root = h("div", { class: "mu" });
  const view = h("div", { class: "mu-view" });
  const side = h("nav", { class: "mu-side", "aria-label": "Library" });
  const input = h("input", { type: "search", placeholder: "What do you want to play?", "aria-label": "Search music", autocomplete: "off" });
  const stage = h("div", { class: "mu-stage", hidden: true });
  const art = h("div", { class: "mu-art" });
  const nowInfo = h("div", { class: "mu-now-info" }), upNext = h("div", { class: "mu-next" });
  const lyrics = lyricsView({ time: music.time, seek: music.seek });
  lyrics.el.hidden = true;
  let page = { name: "home" }, run = 0, menu = null, lyricsFor = "";

  /* ---------- track rows and cards ---------- */
  const shut = () => { menu?.remove(); menu = null; };
  function openMenu(button, t, list) {
    shut();
    const item = (label, fn) => h("button", { type: "button", onclick: () => { shut(); fn(); } }, label);
    const name = h("input", { placeholder: "New playlist name", "aria-label": "New playlist name", maxlength: "40" });
    menu = h("div", { class: "mu-menu" }, item("Play next", () => music.addNext(t)),
      t.kind === "file" ? null : [h("small", {}, "Add to playlist"), ...music.library.lists.map((l) => item(l.name, () => music.addTo(l, t))),
        h("form", { onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) { music.addTo(music.newList(name.value.trim()), t); shut(); } } }, name, h("button", { "aria-label": "Create playlist" }, "+"))],
      list ? item("Remove from this playlist", () => music.removeFrom(list, t)) : null);
    root.append(menu);
    const r = button.getBoundingClientRect(), base = root.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.right - base.left - menu.offsetWidth, base.width - menu.offsetWidth - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(r.bottom - base.top + 4, base.height - menu.offsetHeight - 8)) + "px";
  }
  const heart = (t) => h("button", { type: "button", class: "mu-ico heart" + (music.isLiked(t) ? " on" : ""), "data-like": keyOf(t), "aria-label": "Like", "aria-pressed": String(music.isLiked(t)), hidden: t.kind === "file",
    onclick: (e) => {
      e.stopPropagation();
      music.like(t);
      if (music.isLiked(t)) { const r = e.currentTarget.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 8, "♥"); }
    } }, icon("heart"));
  function rows(tracks, list) {
    return h("div", { class: "mu-rows" }, tracks.map((t, i) => h("div", { class: "mu-row", "data-key": keyOf(t), style: `--i:${Math.min(i, 14)}` },
      h("button", { class: "mu-pick", "aria-label": `Play ${t.title}`, onclick: () => music.play(tracks, i) },
        h("em", {}, h("span", {}, String(i + 1)), icon("play"), h("i", { class: "mu-eq" }, h("b"), h("b"), h("b"))),
        cover(t.art), h("span", { class: "mu-title" }, h("b", {}, t.title), h("small", {}, t.artist || SOURCE[t.kind])),
        h("small", { class: "mu-src " + t.kind }, SOURCE[t.kind]), h("small", { class: "mu-len" }, clock(t.duration))),
      heart(t), h("button", { type: "button", class: "mu-ico", "aria-label": "More options", onclick: (e) => { e.stopPropagation(); openMenu(e.currentTarget, t, list); } }, icon("plus")))));
  }
  const card = (title, sub, img, onclick) => h("button", { class: "mu-card", onclick }, h("span", { class: "mu-card-art" }, cover(img), h("i", {}, icon("play"))), h("b", {}, title), h("small", {}, sub));
  const cards = (items) => h("div", { class: "mu-cards" }, items);
  const section = (title, ...content) => h("section", {}, h("h3", {}, title), ...content);
  const note = (text) => h("p", { class: "mu-note" }, text);
  const loading = () => h("div", { class: "mu-loading", "aria-label": "Loading" }, Array.from({ length: 5 }, () => h("i")));
  // A section that fills itself in when its results arrive.
  function lazy(title, work, render, empty) {
    const holder = h("div", {}, loading());
    const el = section(title, holder);
    work.then((items) => holder.replaceChildren(items.length ? render(items) : note(empty || "Nothing matched.")))
      .catch((e) => holder.replaceChildren(note(e.status ? e.message : `Couldn't load ${title}.`)));
    return el;
  }
  const artists = () => section("Popular artists", h("div", { class: "mu-moods" }, ARTISTS.map(([name, a, b]) =>
    h("button", { style: `--a:${a};--b:${b}`, onclick: () => { input.value = name; go({ name: "search", q: name }); } }, h("b", {}, name), icon("music")))));
  function heading(title, tracks, sub, colors = "var(--acc),#3b2d8f", ...extra) {
    return h("header", { class: "mu-head", style: `background:linear-gradient(135deg,${colors})` }, h("h2", {}, title), h("p", {}, sub),
      h("div", {}, tracks.length ? h("button", { class: "mu-bigplay", "aria-label": "Play all", onclick: () => music.play(tracks, 0) }, icon("play")) : null, ...extra));
  }

  /* ---------- pages ---------- */
  const pages = {
    home() {
      const hr = new Date().getHours();
      const hello = hr < 5 || hr >= 22 ? "Late night listening" : hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
      const recent = music.library.recent.slice(0, 6);
      const last = music.library.recent.find((t) => t.kind === "yt" && t.lead);
      return [h("h2", { class: "mu-hello" }, hello),
        recent.length ? h("div", { class: "mu-quick" }, recent.map((t, i) => h("button", { onclick: () => music.play(recent, i) }, cover(t.art), h("b", {}, t.title), h("i", {}, icon("play"))))) : null,
        last ? lazy("More from " + last.lead, songSearch(last.lead, session), (list) => cards(list.slice(0, 12).map((t, i) => card(t.title, t.artist, t.art, () => music.play(list, i))))) : null,
        artists()];
    },
    search({ q }) {
      if (!q) return [artists()];
      const holder = h("div", {}, loading());
      songSearch(q, session).then((list) => {
        if (!list.length) return holder.replaceChildren(note("Nothing matched. Try the song title and artist."));
        const [first] = list;
        holder.replaceChildren(h("button", { class: "mu-top", onclick: () => music.play(list, 0) }, cover(first.art), h("span", {}, h("b", {}, first.title), h("small", {}, first.artist)), h("i", {}, icon("play"))), rows(list));
        mark();
      }).catch((e) => holder.replaceChildren(note(e.status ? e.message : "Couldn't reach the server."),
        h("button", { class: "mu-text", onclick: () => go(page) }, "Search again"),
        // The official search is the backup if YouTube Music stops answering.
        session.config.youtube ? "" : setupCard("youtube", session, () => go(page))));
      return [section("Songs", holder)];
    },
    liked() { const t = music.library.liked; return [heading("Liked songs", t, `${t.length} saved`, "#8f5bff,#2a3bbd"), t.length ? rows(t) : note("Press the heart on any song and it shows up here.")]; },
    recent() { const t = music.library.recent; return [heading("Recently played", t, "Your latest songs", "#ff7a59,#6b1d6e"), t.length ? rows(t) : note("Songs you play show up here.")]; },
    list({ id }) {
      const l = music.library.lists.find((x) => x.id === id);
      if (!l) return [note("That playlist is gone.")];
      let armed;
      const remove = h("button", { class: "mu-text", onclick: () => { if (!armed) { armed = true; remove.textContent = "Click again to delete"; return; } music.deleteList(l); go({ name: "home" }); } }, "Delete playlist");
      return [heading(l.name, l.tracks, `${l.tracks.length} songs`, "#23b58a,#173a63", remove), l.tracks.length ? rows(l.tracks, l) : note("Press + on any song to add it here.")];
    },
    files() {
      const pick = h("input", { type: "file", accept: "audio/*", multiple: true, hidden: true, onchange: () => {
        if (!pick.files.length) return;
        files.forEach((f) => URL.revokeObjectURL(f.url));
        files = [...pick.files].map((f, i) => ({ kind: "file", id: i + f.name, title: f.name.replace(/\.[^.]+$/, ""), artist: "Your file", art: "", url: URL.createObjectURL(f) }));
        music.play(files, 0);
        go({ name: "files" });
      } });
      return [heading("My files", files, "Songs from this computer. They are not uploaded anywhere.", "#d9a441,#5c2a18", h("button", { class: "mu-text", onclick: () => pick.click() }, "Choose audio files"), pick), files.length ? rows(files) : null];
    },
  };
  function go(next) {
    page = next; run++;
    shut();
    showLyrics(false);
    view.replaceChildren(...pages[page.name](page).filter(Boolean));
    view.scrollTop = 0;
    drawSide(); mark();
  }
  const link2 = h("input", { placeholder: "Paste a Spotify playlist link", "aria-label": "Spotify playlist link" });
  const impNote = h("small", {}, "");
  const imp = h("form", { class: "mu-imp", hidden: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!link2.value.trim()) return;
    impNote.textContent = "Reading the playlist";
    try {
      const d = await api("spotify/playlist?url=" + encodeURIComponent(link2.value.trim()));
      const l = music.importList(d.name, d.tracks);
      link2.value = ""; impNote.textContent = ""; imp.hidden = true;
      go({ name: "list", id: l.id });
    } catch (err) { impNote.textContent = err.message; }
  } }, link2, impNote);
  function drawSide() {
    const on = (name, id) => page.name === name && (!id || page.id === id);
    const link = (label, ic, next) => h("button", { class: on(next.name, next.id) ? "on" : "", title: label, onclick: () => { if (next.name === "search") input.focus(); go(next); } }, icon(ic), h("span", {}, label));
    const name = h("input", { placeholder: "Playlist name", "aria-label": "Playlist name", maxlength: "40" });
    const make = h("form", { hidden: true, onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) go({ name: "list", id: music.newList(name.value.trim()).id }); } }, name);
    side.replaceChildren(link("Home", "home", { name: "home" }), link("Search", "search", { name: "search", q: input.value.trim() }),
      h("h4", {}, "Your library"), link("Liked songs", "heart", { name: "liked" }), link("Recently played", "clock", { name: "recent" }), link("My files", "folder", { name: "files" }),
      ...music.library.lists.map((l) => link(l.name, "list", { name: "list", id: l.id })),
      h("button", { title: "New playlist", onclick: () => { make.hidden = false; name.focus(); } }, icon("plus"), h("span", {}, "New playlist")), make,
      h("button", { title: "Import a Spotify playlist", onclick: () => { imp.hidden = !imp.hidden; if (!imp.hidden) link2.focus(); } }, icon("list"), h("span", {}, "Import from Spotify")), imp);
  }

  /* ---------- player bar ---------- */
  const barArt = h("div", { class: "mu-bar-art" }), barText = h("div", { class: "mu-bar-text" }), barHeart = h("div");
  const control = (name, label, fn, cls = "") => h("button", { type: "button", class: "mu-ico " + cls, "aria-label": label, title: label, onclick: fn }, icon(name));
  const playBtn = control("play", "Play", () => music.toggle(), "mu-play");
  const shuffleBtn = control("shuffle", "Shuffle", () => { music.shuffle = !music.shuffle; draw(); });
  const repeatBtn = control("repeat", "Repeat", () => { music.repeat = { off: "all", all: "one", one: "off" }[music.repeat]; draw(); });
  const lyricsBtn = control("lyrics", "Lyrics", () => showLyrics(lyrics.el.hidden), "mu-lyrics-btn");
  const now = h("small"), end = h("small");
  let scrubbing = false;
  const seek = h("input", { type: "range", min: "0", max: "1000", value: "0", "aria-label": "Seek", oninput: () => { scrubbing = true; }, onchange: () => { scrubbing = false; if (music.duration()) music.seek((seek.value / 1000) * music.duration()); } });
  const volume = h("input", { type: "range", min: "0", max: "1", step: "0.02", "aria-label": "Volume", oninput: () => { music.setVolume(+volume.value); volume.style.setProperty("--p", volume.value * 100 + "%"); } });
  const bar = h("footer", { class: "mu-bar" }, h("div", { class: "mu-bar-left" }, barArt, barText, barHeart),
    h("div", { class: "mu-bar-mid" }, h("div", {}, shuffleBtn, control("prev", "Previous", () => music.prev()), playBtn, control("next", "Next", () => music.next()), repeatBtn),
      h("div", { class: "mu-progress" }, now, seek, end)),
    h("div", { class: "mu-bar-right" }, lyricsBtn, icon("volume"), volume));

  function showLyrics(on) {
    lyrics.el.hidden = !on;
    lyricsBtn.classList.toggle("on", on);
    if (!on) return;
    shut();
    loadLyrics();
    lyrics.start();
  }
  function loadLyrics() {
    const t = music.track;
    if (!t) { lyricsFor = ""; return lyrics.idle("Play a song to see its lyrics."); }
    const key = keyOf(t) + t.title;
    if (key === lyricsFor) return;
    lyricsFor = key;
    // YouTube Music already names the song and artist; other sources need tidying first.
    const info = t.lead ? { track: t.title.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+-\s+[^-]*remaster.*$/i, "").trim() || t.title, artist: t.lead } : cleanTrack(t.title, t.artist);
    lyrics.load(info, t.art, t.duration || music.duration());
  }
  function mark() {
    const key = music.track && keyOf(music.track);
    for (const r of view.querySelectorAll(".mu-row")) { r.classList.toggle("on", r.dataset.key === key); r.classList.toggle("playing", r.dataset.key === key && music.playing); }
  }
  function drawNow() {
    const t = music.track, embedded = t && (t.kind === "yt" || t.kind === "sc") && !music.viaBackup && !music.viaStream;
    stage.hidden = !embedded;
    art.hidden = !!embedded;
    art.replaceChildren(cover(t?.art, "mu-big-cover"));
    nowInfo.replaceChildren(t ? h("b", {}, t.title) : h("b", {}, "Nothing playing"), h("small", {}, t ? t.artist || SOURCE[t.kind] : "Search for a song and press play."),
      ...(embedded && !music.stage.firstChild ? [h("button", { class: "mu-text", onclick: () => music.toggle() }, "Load the player")] : []));
    barArt.replaceChildren(cover(t?.art));
    barText.replaceChildren(h("b", {}, t?.title || "Nothing playing"), h("small", {}, music.error || music.note || t?.artist || ""),
      ...(music.fix ? [h("span", { class: "mu-fix" }, music.fix.map((f) => h("button", { type: "button", onclick: f.run }, f.label)))] : []));
    barText.classList.toggle("bad", !!music.error);
    barHeart.replaceChildren(...(t ? [heart(t)] : []));
    // The same song twice in a row, or the one already playing, isn't listed again.
    const seenIds = new Set([music.track && music.track.kind + ":" + music.track.id]);
    const after = [];
    music.queue.forEach((x, n) => { const k = x.kind + ":" + x.id; if (n > music.index && !seenIds.has(k) && after.length < 6) { seenIds.add(k); after.push({ x, n }); } });
    upNext.replaceChildren(...(after.length ? [h("h4", {}, "Up next"), ...after.map(({ x, n }) => h("button", { onclick: () => music.play(music.queue, n) }, cover(x.art), h("span", {}, h("b", {}, x.title), h("small", {}, x.artist))))] : []));
  }
  function draw() {
    playBtn.replaceChildren(icon(music.playing ? "pause" : "play"));
    playBtn.setAttribute("aria-label", music.playing ? "Pause" : "Play");
    shuffleBtn.classList.toggle("on", music.shuffle);
    repeatBtn.classList.toggle("on", music.repeat !== "off");
    repeatBtn.classList.toggle("one", music.repeat === "one");
    root.classList.toggle("playing", music.playing);
    mark();
  }
  function progress() {
    const t = music.time(), d = music.duration();
    now.textContent = d ? clock(t || 0.1) : "–:–";
    end.textContent = clock(d);
    if (!scrubbing) seek.value = d ? Math.min(1000, (t / d) * 1000) : 0;
    seek.style.setProperty("--p", seek.value / 10 + "%");
  }
  const unlisten = music.listen((what) => {
    draw();
    if (what === "track" || what === "queue" || what === "error" || what === "state") drawNow();
    if (what === "track" && !lyrics.el.hidden) loadLyrics();
    if (what === "library") {
      for (const b of root.querySelectorAll("[data-like]")) { const on = music.library.liked.some((x) => keyOf(x) === b.dataset.like); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
      if (page.name === "list" || page.name === "liked") view.replaceChildren(...pages[page.name](page).filter(Boolean)), mark();
      drawSide();
    }
  });

  const form = h("form", { class: "mu-search", onsubmit: (e) => {
    e.preventDefault();
    const q = input.value.trim(), id = youtubeId(q), sc = soundcloudURL(q);
    if (id) { input.value = ""; return music.playYoutube(id); }
    if (sc) { input.value = ""; return music.play([{ kind: "sc", id: sc, title: "SoundCloud", artist: "", art: "" }]); }
    go({ name: "search", q });
  } }, icon("search"), input, h("button", { class: "btn" }, "Search"));

  root.append(side, h("main", { class: "mu-main" }, form, h("div", { class: "mu-center" }, view, lyrics.el)),
    h("aside", { class: "mu-now", "aria-label": "Now playing" }, stage, art, nowInfo, upNext), bar);
  body.append(root);
  root.addEventListener("pointerdown", (e) => menu && !menu.contains(e.target) && shut());
  volume.value = music.volume;
  volume.style.setProperty("--p", music.volume * 100 + "%");
  go({ name: "home" });
  drawNow(); draw(); progress();
  const timer = setInterval(progress, 250);

  // The player itself lives on the page so music keeps playing when this window is closed or minimized.
  const win = body.closest(".win");
  music.setSlot(stage, win);
  return { close: () => { clearInterval(timer); unlisten(); music.detach(); } };
}
