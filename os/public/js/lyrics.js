// Synced lyrics view. Timing comes line by line; the sweep across a line is estimated.
import { h, api, reduce } from "./util.js";

export function parseLrc(text) {
  const out = [];
  for (const row of String(text).split("\n")) {
    const words = row.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) out.push({ at: +m[1] * 60 + +m[2], text: words });
  }
  return out.sort((a, b) => a.at - b.at);
}
export function cleanTrack(title, author = "") {
  let t = String(title).replace(/[([【][^)\]】]*(official|video|audio|lyric|visuali[sz]er|remaster|hd|4k|m\/?v)[^)\]】]*[)\]】]/gi, "")
    .replace(/\s*\|.*$/, "").replace(/\s+(ft\.?|feat\.?)\s.*$/i, "").trim();
  let artist = String(author).replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").replace(/\s*official.*$/i, "").trim();
  const split = t.split(/\s+[-–—]\s+/);
  if (split.length > 1) { artist = split[0]; t = split.slice(1).join(" - "); }
  return { track: t.replace(/^["'“]|["'”]$/g, ""), artist };
}

export function lyricsView({ time, seek }) {
  const art = h("div", { class: "ly-art" });
  const lines = h("div", { class: "ly-lines", "aria-label": "Lyrics" });
  const track = h("input", { placeholder: "Song title", "aria-label": "Song title" });
  const artist = h("input", { placeholder: "Artist", "aria-label": "Artist" });
  const matches = h("select", { "aria-label": "Lyrics version", hidden: true });
  const el = h("div", { class: "lyrics" }, art,
    h("form", { class: "ly-find", onsubmit: (e) => { e.preventDefault(); find(); } }, track, artist, h("button", {}, "Find lyrics"), matches), lines);
  let data = [], rows = [], current = -2, run = 0, results = [], length = 0, userScroll = 0;
  const note = (text) => { data = []; rows = []; lines.replaceChildren(h("p", { class: "ly-note" }, text)); };

  function show(result) {
    current = -2;
    if (result.instrumental) return note("This one is instrumental.");
    data = result.syncedLyrics ? parseLrc(result.syncedLyrics) : [];
    if (!data.length) {
      if (!result.plainLyrics) return note("No lyrics in this version. Try another.");
      rows = [];
      return lines.replaceChildren(h("p", { class: "ly-note" }, "These lyrics aren't timed."), ...result.plainLyrics.split("\n").map((x) => h("p", { class: "plain" }, x || " ")));
    }
    rows = data.map((l) => h("button", { type: "button", class: "ly" + (l.text ? "" : " gap"), onclick: () => { userScroll = 0; seek(l.at); } },
      ...(l.text ? l.text.split(/(\s+)/).map((w) => (w.trim() ? h("span", {}, w) : w)) : [h("i"), h("i"), h("i")])));
    lines.replaceChildren(...rows);
    lines.scrollTop = 0;
  }
  async function find() {
    const mine = ++run;
    if (!track.value.trim()) return note("Type a song title to find lyrics.");
    note("Looking for lyrics…");
    matches.hidden = true;
    try {
      const { results: found } = await api(`lyrics?track=${encodeURIComponent(track.value)}&artist=${encodeURIComponent(artist.value)}`);
      if (mine !== run) return;
      // Prefer timed lyrics whose length is closest to what is playing.
      results = (found || []).sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics || (length ? Math.abs(a.duration - length) - Math.abs(b.duration - length) : 0));
      if (!results.length) return note("No lyrics found. Check the title and artist, then try again.");
      matches.replaceChildren(...results.map((r, i) => h("option", { value: String(i) }, `${r.trackName} · ${r.artistName}${r.syncedLyrics ? "" : " (untimed)"}`)));
      matches.hidden = results.length < 2;
      show(results[0]);
    } catch (e) { if (mine === run) note(e.status ? e.message : "Lyrics didn't load (" + (e.message || "network error") + "). Try Find lyrics again."); }
  }
  matches.onchange = () => show(results[+matches.value]);
  for (const ev of ["wheel", "touchstart"]) lines.addEventListener(ev, () => (userScroll = Date.now()), { passive: true });

  let running = false;
  function tick() {
    if (!el.isConnected || el.hidden) return (running = false);
    requestAnimationFrame(tick);
    if (!rows.length) return;
    const now = time() + .15;
    let i = -1;
    while (i + 1 < data.length && data[i + 1].at <= now) i++;
    if (i !== current) {
      current = i;
      rows.forEach((r, n) => { r.classList.toggle("on", n === i); r.classList.toggle("past", n < i); r.style.setProperty("--far", Math.min(5, Math.abs(n - Math.max(i, 0)))); });
      const r = rows[Math.max(i, 0)];
      if (Date.now() - userScroll > 3500) lines.scrollTo({ top: r.offsetTop - lines.clientHeight * .36, behavior: reduce ? "auto" : "smooth" });
    }
    if (i >= 0) {
      const words = rows[i].querySelectorAll("span");
      const span = Math.min((data[i + 1]?.at ?? data[i].at + 5) - data[i].at, Math.max(1.2, words.length * .55));
      const p = ((now - data[i].at) / span) * words.length;
      words.forEach((w, n) => w.style.setProperty("--p", Math.max(0, Math.min(1, p - n)) * 100 + "%"));
    }
  }
  return {
    el,
    load(info, art_ = "", duration = 0) {
      track.value = info.track; artist.value = info.artist; length = duration;
      art.style.backgroundImage = art_ ? `url("${encodeURI(art_)}")` : "";
      find();
    },
    idle(text) { run++; matches.hidden = true; note(text); },
    start() { if (!running) { running = true; requestAnimationFrame(() => requestAnimationFrame(tick)); } },
  };
}
