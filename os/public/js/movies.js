// Movies: free full films from the Internet Archive, plus new releases and trailers when a TMDB key is set.
import { h, api, icon } from "./util.js";
import { openApp } from "./wm.js";
import { setupCard } from "./setup.js";
import { plain, bg, picture, shelfStore, listButton, row, banner, grid, streamShell, hoverCard } from "./stream.js";

const SHELVES = [["feature_films", "Free to watch in full"], ["SciFi_Horror", "Sci-fi and horror"], ["Comedy_Films", "Comedy classics"], ["Film_Noir", "Film noir"], ["silent_films", "Silent era"]];
const GENRES = [["28", "Action"], ["35", "Comedy"], ["27", "Horror"], ["878", "Science fiction"], ["16", "Animation"]];
// The filter chips under the banner. With TMDB they are genres; without it, the free collections.
const CHIPS = [["28", "Action"], ["35", "Comedy"], ["27", "Horror"], ["878", "Sci-fi"], ["16", "Animation"], ["18", "Drama"], ["53", "Thriller"], ["10749", "Romance"]];
const FREE_CHIPS = [["feature_films", "Feature films"], ["SciFi_Horror", "Sci-fi and horror"], ["Comedy_Films", "Comedy"], ["Film_Noir", "Film noir"], ["silent_films", "Silent era"]];
const clock = (min) => (min ? `${Math.floor(min / 60) ? Math.floor(min / 60) + "h " : ""}${min % 60}m` : "");

const once = new Map();
const memo = (key, make) => {
  if (!once.has(key)) once.set(key, make().catch((e) => { once.delete(key); throw e; }));
  return once.get(key);
};
const ADULT_BLOCK_RX = /\b(sex|sexual|sexy|porn|porno|pornography|erotic|erotica|xxx|nude|naked|nudity|nudist|strip|striptease|stag film|adult film|adult movie|hentai|fetish|bdsm|playboy|penthouse)\b/i;

async function archive(collection, words = "", rows = 24) {
  const w = words.replace(/[^\p{L}\p{N} ]/gu, " ").trim();
  const safe = "AND -subject:(erotica OR adult OR porn OR sex OR xxx OR nudity OR nudist OR stag) AND -collection:(adult OR erotica OR sexploitation)";
  const query = `${collection ? `collection:(${collection}) AND ` : "collection:(feature_films) AND "}mediatype:movies ${safe}${w ? ` AND title:(${w})` : ""}`;
  const fields = ["identifier", "title", "year", "description"].map((f) => "&fl[]=" + f).join("");
  const r = await fetch(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}${fields}&sort[]=downloads+desc&rows=${rows}&output=json`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("archive");
  return (await r.json()).response.docs
    .filter((m) => !ADULT_BLOCK_RX.test(`${m.title || ""} ${m.description || ""}`))
    .map((m) => {
      const img = "https://archive.org/services/img/" + encodeURIComponent(m.identifier);
      return { key: "a:" + m.identifier, id: m.identifier, free: true, shelf: collection || "feature_films", title: String(m.title), year: String(m.year || ""), text: plain(m.description).slice(0, 700), img, back: img };
    });
}
const image = (size, path) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : "");
const fromTmdb = (m) => ({ key: "t:" + m.id, id: m.id, free: false, title: m.title, year: (m.release_date || "").slice(0, 4), rating: m.vote_average ? m.vote_average.toFixed(1) : "",
  text: m.overview || "", img: image("w342", m.poster_path), back: image("w1280", m.backdrop_path) });
const tmdb = async (query) => (await api("tmdb?" + query)).results.filter((m) => m.poster_path).map(fromTmdb);

export function movies(body, session) {
  const user = session.user.name.toLowerCase();
  const saved = shelfStore("movies:list:" + user), watched = shelfStore("movies:watched:" + user);
  let shell;

  const meta = (m) => h("p", { class: "st-meta" }, m.rating ? h("b", {}, m.rating + " rating") : null, m.year ? h("span", {}, m.year) : null, h("span", { class: "tag" }, m.free ? "Full film" : "Trailer"));
  const card = (m) => hoverCard(h("button", { type: "button", class: "mv-card", title: m.title, onclick: (e) => details(m, e.currentTarget) },
    h("span", { class: "mv-art" + (m.free ? " fit" : "") }, h("i", { style: bg(m.img) }), picture(m.img)),
    h("span", { class: "mv-over" }, h("b", {}, m.title), h("small", {}, [m.year, m.rating && m.rating + " rating"].filter(Boolean).join("  "))),
    m.free ? h("em", {}, "Free") : null));
  const ranked = (m, i) => h("div", { class: "mv-rank" }, h("b", { "aria-hidden": "true" }, String(i + 1)), card(m));

  async function play(m, from) {
    watched.push(m);
    if (m.free) return shell.watch(m.title, "https://archive.org/embed/" + encodeURIComponent(m.id), from);
    try {
      const videos = (await api("tmdb?id=" + m.id)).videos?.results || [];
      const v = videos.find((x) => x.site === "YouTube" && x.type === "Trailer") || videos.find((x) => x.site === "YouTube");
      if (v) return shell.watch(m.title + " trailer", `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.key)}?autoplay=1`, from);
      shell.layer(from, "st-watch").append(h("h2", {}, m.title), h("p", { class: "st-note" }, "There's no trailer for this one yet."));
    } catch (e) { shell.layer(from, "st-watch").append(h("h2", {}, m.title), h("p", { class: "st-note" }, e.message || "Couldn't load the trailer.")); }
  }
  const actions = (m) => h("div", { class: "st-actions" }, h("button", { type: "button", class: "st-btn", onclick: (e) => play(m, e.currentTarget) }, icon("play"), m.free ? "Play" : "Play trailer"),
    h("button", { type: "button", class: "st-btn ghost", onclick: (e) => openApp("web", "https://duckduckgo.com/?q=" + encodeURIComponent(m.title + (m.year ? " " + m.year : "") + " watch movie"), e.currentTarget.getBoundingClientRect()) }, icon("web"), "Search in Web"),
    listButton(saved, m, () => shell.refresh()));
  function details(m, from) {
    const more = m.free ? archive(m.shelf).then((list) => list.filter((x) => x.key !== m.key))
      : api("tmdb?id=" + m.id).then((d) => (d.recommendations?.results || []).filter((x) => x.poster_path).map(fromTmdb));
    const full = m.free ? null : api("tmdb?id=" + m.id);
    const facts = h("div", { class: "mv-facts" }), tagline = h("p", { class: "mv-tag" });
    // Runtime, genres, tagline, cast and clips arrive a moment after the page opens.
    full?.then((d) => {
      facts.replaceChildren(...[clock(d.runtime), ...(d.genres || []).slice(0, 3).map((g) => g.name)].filter(Boolean).map((t) => h("span", {}, t)));
      tagline.textContent = d.tagline || "";
    }).catch(() => {});
    const cast = full ? full.then((d) => (d.credits?.cast || []).filter((c) => c.name).slice(0, 18)) : null;
    const clips = full ? full.then((d) => (d.videos?.results || []).filter((v) => v.site === "YouTube").slice(0, 10)) : null;
    shell.layer(from, "mv-detail").append(
      h("div", { class: "mv-detail-top" + (m.free ? " fit" : "") }, h("i", { style: bg(m.back || m.img) }), m.free ? picture(m.img) : null,
        h("div", {}, h("h2", {}, m.title), meta(m), facts, tagline, actions(m))),
      h("p", { class: "st-text" }, m.text || "No description for this one."),
      cast ? row("Cast", cast, (c) => h("div", { class: "mv-cast" },
        c.profile_path ? h("img", { src: image("w185", c.profile_path), alt: "", loading: "lazy" }) : h("i", {}, c.name[0]),
        h("b", {}, c.name), h("small", {}, c.character || ""))) : null,
      clips ? row("Trailers and clips", clips, (v) => h("button", { type: "button", class: "mv-clip", onclick: (e) => shell.watch(m.title + ": " + v.name, `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.key)}?autoplay=1`, e.currentTarget) },
        h("span", {}, h("img", { src: `https://i.ytimg.com/vi/${encodeURIComponent(v.key)}/mqdefault.jpg`, alt: "", loading: "lazy", onerror: (e) => (e.target.style.visibility = "hidden") }), icon("play")),
        h("b", {}, v.name), h("small", {}, v.type))) : null,
      row("More like this", more, card));
  }
  const hero = (list) => banner(list, (m) => [
    h("div", { class: "st-backdrop" + (m.free ? " fit" : ""), style: bg(m.back || m.img) }),
    m.free ? h("img", { class: "st-poster", src: m.img, alt: "" }) : null,
    h("div", { class: "st-copy" }, h("h2", {}, m.title), meta(m), h("p", {}, m.text.slice(0, 190) + (m.text.length > 190 ? "…" : "")),
      h("div", { class: "st-actions" }, h("button", { type: "button", class: "st-btn", onclick: (e) => play(m, e.currentTarget) }, icon("play"), m.free ? "Play" : "Play trailer"),
        h("button", { type: "button", class: "st-btn ghost", onclick: (e) => details(m, e.currentTarget) }, icon("info"), "More info"))),
  ]);
  const shelfRow = ([id, name]) => row(name, memo(id, () => archive(id)), card);

  // Filter chips: each opens a page for that genre (or free collection).
  const chips = (active) => h("div", { class: "mv-chips", role: "group", "aria-label": "Browse by genre" },
    ...(session.config.tmdb ? CHIPS : FREE_CHIPS).map(([id, name]) => h("button", { type: "button", class: id === active ? "on" : "", "aria-pressed": String(id === active), onclick: () => shell.go(id === active ? "home" : "g:" + id) }, name)),
    h("button", { type: "button", class: "mv-dice", title: "Pick a random film", onclick: (e) => surprise(e.currentTarget) }, icon("shuffle"), "Surprise me"));
  async function surprise(from) {
    try {
      const pool = session.config.tmdb ? await memo("t:popular", () => tmdb("list=popular")) : await memo("feature_films", () => archive("feature_films"));
      if (pool.length) details(pool[Math.floor(Math.random() * pool.length)], from);
    } catch {}
  }
  const genrePage = (id) => {
    const name = [...CHIPS, ...FREE_CHIPS].find((c) => c[0] === id)?.[1] || "Films";
    return [chips(id), grid(name, session.config.tmdb ? tmdb("genre=" + id) : archive(id, "", 60), card)];
  };

  function home() {
    const live = session.config.tmdb;
    const list = (name) => memo("t:" + name, () => tmdb("list=" + name));
    const popular = memo("feature_films", () => archive("feature_films"));
    return [
      hero(live ? list("trending") : popular.then((p) => p.filter((m) => m.text.length > 60))),
      chips(""),
      live ? null : setupCard("tmdb", session, () => shell.go("home")),
      watched.read().length ? row("Watch again", watched.read(), card) : null,
      saved.read().length ? row("My list", saved.read(), card) : null,
      row("Top 10 this week", live ? list("trending").then((m) => m.slice(0, 10)) : popular.then((m) => m.slice(0, 10)), ranked, { cls: "ranked" }),
      ...(live ? [row("Popular now", list("popular"), card), row("In cinemas", list("now"), card), row("Coming soon", list("soon"), card), row("Critically loved", list("top"), card),
        ...GENRES.map(([id, name]) => row(name, memo("g:" + id, () => tmdb("genre=" + id)), card))] : []),
      ...SHELVES.map(shelfRow),
      live ? h("p", { class: "st-credit" }, "This product uses the TMDB API but is not endorsed or certified by TMDB.") : null,
    ];
  }
  shell = streamShell(body, {
    kind: "movies", brand: "Movies", placeholder: "Titles",
    tabs: [["home", "Home"], ["free", "Free films"], ["list", "My list"]],
    page: (id) => id === "home" ? home() : id.startsWith("g:") ? genrePage(id.slice(2)) : id === "free" ? SHELVES.map(shelfRow)
      : [grid("My list", saved.read(), card, "Nothing saved yet. Open a title and press My list.")],
    search: (q) => [
      session.config.tmdb ? grid(`Results for “${q}”`, tmdb("q=" + encodeURIComponent(q)), card) : null,
      grid(session.config.tmdb ? "Free full films" : `Free films matching “${q}”`, archive("", q, 40), card),
    ],
  });
}
