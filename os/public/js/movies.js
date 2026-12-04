// Movies: trending & new releases from Apple/iTunes RSS (no key needed) or TMDB when TMDB_KEY is set.
import { h, api, icon } from "./util.js";
import { openApp } from "./wm.js";
import { MOVIE_SITES, sitesButton, sitesBlock } from "./extsites.js";
import { plain, bg, picture, shelfStore, listButton, row, banner, grid, streamShell, hoverCard } from "./stream.js";

const TMDB_GENRES = [["28", "Action"], ["35", "Comedy"], ["27", "Horror"], ["878", "Sci-fi"], ["16", "Animation"], ["18", "Drama"], ["53", "Thriller"], ["10749", "Romance"]];
const ITUNES_GENRES = [["4401", "Action"], ["4404", "Comedy"], ["4408", "Horror"], ["4413", "Sci-fi"], ["4402", "Animation"], ["4406", "Drama"]];

const once = new Map();
const memo = (key, make) => {
  if (!once.has(key)) once.set(key, make().catch((e) => { once.delete(key); throw e; }));
  return once.get(key);
};

function hiResArt(url) {
  return String(url || "").replace(/\/\d+x\d+bb\.\w+$/, "/600x900bb.jpg");
}

function fromItunesEntry(e) {
  const imgs = Array.isArray(e["im:image"]) ? e["im:image"] : [];
  const rawImg = (imgs[imgs.length - 1] && imgs[imgs.length - 1].label) || "";
  const img = hiResArt(rawImg);
  const links = Array.isArray(e.link) ? e.link : [];
  const enc = links.find((l) => l && l.attributes && l.attributes.rel === "enclosure");
  const id = String(e.id?.attributes?.["im:id"] || e["im:name"]?.label || Math.random());
  return {
    key: "i:" + id,
    id,
    free: false,
    preview: enc?.attributes?.href || "",
    genre: e.category?.attributes?.label || "",
    title: String(e["im:name"]?.label || "Untitled"),
    year: String(e["im:releaseDate"]?.label || "").slice(0, 4),
    rating: "",
    text: plain(e.summary?.label || "").slice(0, 700),
    img,
    back: img
  };
}

function fromItunesSearch(x) {
  const img = hiResArt(x.artworkUrl100 || x.artworkUrl60 || "");
  return {
    key: "i:" + x.trackId,
    id: String(x.trackId),
    free: false,
    preview: x.previewUrl || "",
    genre: x.primaryGenreName || "",
    title: String(x.trackName || "Untitled"),
    year: String(x.releaseDate || "").slice(0, 4),
    rating: "",
    text: plain(x.longDescription || x.shortDescription || "").slice(0, 700),
    img,
    back: img
  };
}

async function itunesTop(genreId = "", limit = 25) {
  const g = genreId ? `/genre=${encodeURIComponent(genreId)}` : "";
  const r = await fetch(`https://itunes.apple.com/us/rss/topmovies/limit=${limit}${g}/json`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("movies");
  const entries = (await r.json())?.feed?.entry;
  return (Array.isArray(entries) ? entries : entries ? [entries] : []).map(fromItunesEntry);
}

async function itunesSearch(q, limit = 24) {
  const r = await fetch(`https://itunes.apple.com/search?media=movie&country=us&term=${encodeURIComponent(q)}&limit=${limit}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("movies");
  const list = (await r.json())?.results || [];
  return list.filter((x) => x.trackId && x.trackName).map(fromItunesSearch);
}

const image = (size, path) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : "");
const fromTmdb = (m) => ({
  key: "t:" + m.id,
  id: m.id,
  free: false,
  title: m.title,
  year: (m.release_date || "").slice(0, 4),
  rating: m.vote_average ? m.vote_average.toFixed(1) : "",
  text: m.overview || "",
  img: image("w342", m.poster_path),
  back: image("w1280", m.backdrop_path)
});
const tmdb = async (query) => (await api("tmdb?" + query)).results.filter((m) => m.poster_path).map(fromTmdb);

export function movies(body, session) {
  const user = session.user.name.toLowerCase();
  const saved = shelfStore("movies:list:" + user), watched = shelfStore("movies:watched:" + user);
  let shell;

  const meta = (m) => h("p", { class: "st-meta" }, m.rating ? h("b", {}, m.rating + " rating") : null, m.year ? h("span", {}, m.year) : null, m.genre ? h("span", { class: "tag" }, m.genre) : null);
  const card = (m) => hoverCard(h("button", { type: "button", class: "mv-card", title: m.title, onclick: (e) => details(m, e.currentTarget) },
    h("span", { class: "mv-art fit" }, h("i", { style: bg(m.img) }), picture(m.img)),
    h("span", { class: "mv-over" }, h("b", {}, m.title), h("small", {}, [m.year, m.rating ? m.rating + " rating" : m.genre].filter(Boolean).join("  ")))));
  const ranked = (m, i) => h("div", { class: "mv-rank" }, h("b", { "aria-hidden": "true" }, String(i + 1)), card(m));

  async function play(m, from) {
    watched.push(m);
    if (m.preview) {
      return shell.layer(from, "st-watch").append(
        h("h2", {}, m.title + " trailer"),
        h("video", { class: "st-video", src: m.preview, controls: true, autoplay: true, playsinline: true })
      );
    }
    if (!session.config.tmdb || String(m.key).startsWith("i:")) {
      return openApp("web", "https://duckduckgo.com/?q=" + encodeURIComponent(m.title + (m.year ? " " + m.year : "") + " watch movie"), from?.getBoundingClientRect?.());
    }
    try {
      const videos = (await api("tmdb?id=" + m.id)).videos?.results || [];
      const v = videos.find((x) => x.site === "YouTube" && x.type === "Trailer") || videos.find((x) => x.site === "YouTube");
      if (v) return shell.watch(m.title + " trailer", `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.key)}?autoplay=1`, from);
      shell.layer(from, "st-watch").append(h("h2", {}, m.title), h("p", { class: "st-note" }, "There's no trailer for this one yet."));
    } catch (e) { shell.layer(from, "st-watch").append(h("h2", {}, m.title), h("p", { class: "st-note" }, e.message || "Couldn't load the trailer.")); }
  }

  const actions = (m) => h("div", { class: "st-actions" },
    h("button", { type: "button", class: "st-btn", onclick: (e) => play(m, e.currentTarget) }, icon("play"), "Play trailer"),
    h("button", { type: "button", class: "st-btn ghost", onclick: (e) => openApp("web", "https://duckduckgo.com/?q=" + encodeURIComponent(m.title + (m.year ? " " + m.year : "") + " watch movie"), e.currentTarget.getBoundingClientRect()) }, icon("web"), "Search in Web"),
    listButton(saved, m, () => shell.refresh()));

  function details(m, from) {
    const isTmdb = session.config.tmdb && String(m.key).startsWith("t:");
    const more = isTmdb
      ? api("tmdb?id=" + m.id).then((d) => (d.recommendations?.results || []).filter((x) => x.poster_path).map(fromTmdb))
      : memo("it:top", () => itunesTop()).then((list) => list.filter((x) => x.key !== m.key));
    const cast = isTmdb ? api("tmdb?id=" + m.id).then((d) => (d.credits?.cast || []).slice(0, 14)) : null;
    const clips = isTmdb ? api("tmdb?id=" + m.id).then((d) => (d.videos?.results || []).filter((v) => v.site === "YouTube").slice(0, 8)) : null;
    shell.layer(from, "mv-detail").append(
      h("div", { class: "mv-detail-top fit" }, h("i", { style: bg(m.back || m.img) }), picture(m.img),
        h("div", {}, h("h2", {}, m.title), meta(m), actions(m))),
      h("p", { class: "st-text" }, m.text || "No description for this one."),
      cast ? row("Cast", cast, (c) => h("div", { class: "mv-cast" },
        c.profile_path ? h("img", { src: image("w185", c.profile_path), alt: "", loading: "lazy" }) : h("i", {}, c.name[0]),
        h("b", {}, c.name), h("small", {}, c.character || ""))) : null,
      clips ? row("Trailers and clips", clips, (v) => h("button", { type: "button", class: "mv-clip", onclick: (e) => shell.watch(m.title + ": " + v.name, `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.key)}?autoplay=1`, e.currentTarget) },
        h("span", {}, h("img", { src: `https://i.ytimg.com/vi/${encodeURIComponent(v.key)}/mqdefault.jpg`, alt: "", loading: "lazy", onerror: (e) => (e.target.style.visibility = "hidden") }), icon("play")),
        h("b", {}, v.name), h("small", {}, v.type))) : null,
      row("More like this", more, card),
      sitesBlock(MOVIE_SITES));
  }

  const hero = (list) => banner(list, (m) => [
    h("div", { class: "st-backdrop fit", style: bg(m.back || m.img) }),
    h("img", { class: "st-poster", src: m.img, alt: "" }),
    h("div", { class: "st-copy" }, h("h2", {}, m.title), meta(m), h("p", {}, m.text.slice(0, 190) + (m.text.length > 190 ? "…" : "")),
      h("div", { class: "st-actions" }, h("button", { type: "button", class: "st-btn", onclick: (e) => play(m, e.currentTarget) }, icon("play"), "Play trailer"),
        h("button", { type: "button", class: "st-btn ghost", onclick: (e) => details(m, e.currentTarget) }, icon("info"), "More info"))),
  ]);

  const chipList = () => (session.config.tmdb ? TMDB_GENRES : ITUNES_GENRES);
  const chips = (active) => h("div", { class: "mv-chips", role: "group", "aria-label": "Browse by genre" },
    ...chipList().map(([id, name]) => h("button", { type: "button", class: id === active ? "on" : "", "aria-pressed": String(id === active), onclick: () => shell.go(id === active ? "home" : "g:" + id) }, name)),
    h("button", { type: "button", class: "mv-dice", title: "Pick a random film", onclick: (e) => surprise(e.currentTarget) }, icon("shuffle"), "Surprise me"));

  async function surprise(from) {
    try {
      const pool = session.config.tmdb ? await memo("t:popular", () => tmdb("list=popular")) : await memo("it:top", () => itunesTop());
      if (pool.length) details(pool[Math.floor(Math.random() * pool.length)], from);
    } catch {}
  }

  const genrePage = (id) => {
    const name = chipList().find((c) => c[0] === id)?.[1] || "Movies";
    return [chips(id), grid(name, session.config.tmdb ? tmdb("genre=" + id) : memo("it:g:" + id, () => itunesTop(id, 40)), card)];
  };

  function home() {
    const live = session.config.tmdb;
    const list = (name) => memo("t:" + name, () => tmdb("list=" + name));
    const trending = live ? list("trending") : memo("it:top", () => itunesTop());
    return [
      hero(trending),
      chips(""),
      watched.read().length ? row("Watch again", watched.read(), card) : null,
      saved.read().length ? row("My list", saved.read(), card) : null,
      row("Top 10 this week", trending.then((m) => m.slice(0, 10)), ranked, { cls: "ranked" }),
      ...(live
        ? [row("Popular now", list("popular"), card), row("In cinemas", list("now"), card), row("Coming soon", list("soon"), card), row("Critically loved", list("top"), card),
            ...TMDB_GENRES.slice(0, 5).map(([id, name]) => row(name, memo("g:" + id, () => tmdb("genre=" + id)), card))]
        : ITUNES_GENRES.map(([id, name]) => row(name, memo("it:g:" + id, () => itunesTop(id, 20)), card))),
      live ? h("p", { class: "st-credit" }, "This product uses the TMDB API but is not endorsed or certified by TMDB.") : null,
    ];
  }

  shell = streamShell(body, {
    kind: "movies", brand: "Movies", placeholder: "Titles",
    tabs: [["home", "Home"], ["list", "My list"]],
    corner: sitesButton(MOVIE_SITES),
    page: (id) => id === "home" ? home() : id.startsWith("g:") ? genrePage(id.slice(2))
      : [grid("My list", saved.read(), card, "Nothing saved yet. Open a title and press My list.")],
    search: (q) => [
      grid(`Results for “${q}”`, session.config.tmdb ? tmdb("q=" + encodeURIComponent(q)) : itunesSearch(q), card),
    ],
  });
}
