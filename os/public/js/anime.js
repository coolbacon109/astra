// Anime: charts and details from AniList, trailers in the app, episodes on official sites through the proxy.
import { h, icon } from "./util.js";
import { openApp } from "./wm.js";
import { ANIME_SITES, sitesButton, sitesBlock } from "./extsites.js";
import { plain, bg, picture, shelfStore, listButton, row, banner, grid, streamShell } from "./stream.js";

const CARD = "id title{english romaji} coverImage{extraLarge large} bannerImage episodes seasonYear format averageScore genres description(asHtml:false) trailer{id site}";
const GENRES = ["Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mystery", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural"];
const PUBLIC = "type:ANIME,isAdult:false";

async function gql(query, variables = {}) {
  const r = await fetch("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status === 429 ? "busy" : "anilist");
  return (await r.json()).data;
}
const shape = (a) => ({ key: "n:" + a.id, id: a.id, title: a.title.english || a.title.romaji, img: a.coverImage.extraLarge || a.coverImage.large, back: a.bannerImage || "",
  episodes: a.episodes, year: a.seasonYear, format: a.format === "TV" ? "Series" : a.format === "MOVIE" ? "Movie" : a.format || "", score: a.averageScore ? (a.averageScore / 20).toFixed(1) : "",
  genres: a.genres || [], text: plain(a.description).slice(0, 1200), trailer: a.trailer?.site === "youtube" ? a.trailer.id : "" });
const season = (d = new Date()) => ({ season: ["WINTER", "SPRING", "SUMMER", "FALL"][Math.floor(d.getMonth() / 3)], year: d.getFullYear() });

let homeData = null, homeAt = 0;
function home() {
  if (!homeData || Date.now() - homeAt > 600000) {
    const page = (name, args) => `${name}:Page(perPage:20){media(${PUBLIC},${args}){${CARD}}}`;
    homeAt = Date.now();
    homeData = gql(`query($season:MediaSeason,$year:Int){${page("trending", "sort:TRENDING_DESC")}${page("season", "season:$season,seasonYear:$year,sort:POPULARITY_DESC")}
      ${page("popular", "sort:POPULARITY_DESC")}${page("top", "sort:SCORE_DESC")}${page("films", "format:MOVIE,sort:POPULARITY_DESC")}}`, season())
      .then((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.media.map(shape)])))
      .catch((e) => { homeData = null; throw e; });
  }
  return homeData;
}
const find = (args, variables) => gql(`query($q:String,$genre:String,$season:MediaSeason,$year:Int){Page(perPage:40){media(${PUBLIC},${args}){${CARD}}}}`, variables).then((d) => d.Page.media.map(shape));

export function anime(body, session) {
  const saved = shelfStore("anime:list:" + session.user.name.toLowerCase());
  let shell;
  const stars = (a) => (a.score ? h("b", { class: "an-star" }, a.score + " score") : null);
  const trailer = (a, from) => shell.watch(a.title + " trailer", `https://www.youtube-nocookie.com/embed/${encodeURIComponent(a.trailer)}?autoplay=1`, from);
  const card = (a) => h("button", { type: "button", class: "an-card", onclick: (e) => details(a, e.currentTarget) },
    h("span", { class: "an-art" }, picture(a.img),
      h("span", { class: "an-over", "aria-hidden": "true" }, h("b", {}, a.title), stars(a), h("small", {}, [a.format, a.episodes && a.episodes + " episodes"].filter(Boolean).join(", ")),
        h("span", {}, a.text.slice(0, 220)), h("i", {}, icon("play")))),
    h("b", {}, a.title), h("small", {}, a.genres.slice(0, 2).join(", ")));

  function details(a, from) {
    const extra = h("div", {}, h("p", { class: "st-note" }, "Loading episodes…"));
    const webSearch = (e) => openApp("web", "https://duckduckgo.com/?q=" + encodeURIComponent(a.title + " watch anime"), e.currentTarget.getBoundingClientRect());
    const play = h("div", { class: "st-actions" }, a.trailer ? h("button", { type: "button", class: "st-btn", onclick: (e) => trailer(a, e.currentTarget) }, icon("play"), "Watch trailer") : null,
      h("button", { type: "button", class: "st-btn ghost", onclick: webSearch }, icon("web"), "Search in Web"),
      listButton(saved, a, () => shell.refresh()));
    shell.layer(from, "an-detail").append(
      h("div", { class: "an-banner", style: bg(a.back || a.img) }),
      h("div", { class: "an-head" }, h("img", { src: a.img, alt: "" }), h("div", {}, h("h2", {}, a.title),
        h("p", { class: "st-meta" }, stars(a), a.year ? h("span", {}, String(a.year)) : null, a.format ? h("span", {}, a.format) : null, a.episodes ? h("span", {}, a.episodes + " episodes") : null),
        h("div", { class: "an-genres" }, a.genres.map((g) => h("button", { type: "button", onclick: () => shell.go("genre:" + g) }, g))), play)),
      h("p", { class: "st-text" }, a.text || "No description yet."), extra);
    gql(`query($id:Int){Media(id:$id,type:ANIME){studios(isMain:true){nodes{name}} externalLinks{site url type} streamingEpisodes{title thumbnail url site}
      recommendations(perPage:16,sort:RATING_DESC){nodes{mediaRecommendation{isAdult ${CARD}}}}}}`, { id: a.id }).then(({ Media: m }) => {
      const web = (url) => /^https?:\/\//.test(url || "");
      // Official sites open in the Web app, so they load through the proxy.
      const visit = (url) => (e) => openApp("web", url, e.currentTarget.getBoundingClientRect());
      const episodes = (m.streamingEpisodes || []).filter((x) => web(x.url));
      const links = (m.externalLinks || []).filter((l) => l.type === "STREAMING" && web(l.url));
      const more = (m.recommendations?.nodes || []).map((n) => n.mediaRecommendation).filter((x) => x && !x.isAdult).map(shape);
      extra.replaceChildren(...[
        m.studios?.nodes?.length ? h("p", { class: "st-text muted" }, "Studio: " + m.studios.nodes.map((s) => s.name).join(", ")) : null,
        episodes.length || links.length ? h("section", { class: "st-page" }, h("h3", {}, episodes.length ? "Episodes" : "Where to watch"),
          h("p", { class: "st-note" }, "These open the official site in Web, through the proxy. Some services block proxies or need a subscription."),
          links.length ? h("div", { class: "an-sites" }, links.map((l) => h("button", { type: "button", class: "st-btn ghost", onclick: visit(l.url) }, l.site))) : null,
          h("div", { class: "an-episodes" }, episodes.slice(0, 60).map((x) => h("button", { type: "button", onclick: visit(x.url) },
            h("span", {}, picture(x.thumbnail), h("i", {}, icon("play"))), h("b", {}, x.title || "Episode"), h("small", {}, x.site || ""))))) : h("p", { class: "st-note" }, "No official streaming links are listed for this title."),
        more.length ? row("You might also like", more, card) : null,
        sitesBlock(ANIME_SITES)].filter(Boolean));
    }).catch(() => extra.replaceChildren(h("p", { class: "st-note" }, "Couldn't load episodes right now. Go back and open it again in a moment.")));
  }
  const slide = (a) => [
    h("div", { class: "st-backdrop" + (a.back ? "" : " fit"), style: bg(a.back || a.img) }),
    h("img", { class: "st-poster", src: a.img, alt: "" }),
    h("div", { class: "st-copy" }, h("h2", {}, a.title), h("p", { class: "st-meta" }, stars(a), h("span", {}, a.genres.slice(0, 3).join(", "))),
      h("p", {}, a.text.slice(0, 180) + (a.text.length > 180 ? "…" : "")),
      h("div", { class: "st-actions" }, a.trailer ? h("button", { type: "button", class: "st-btn", onclick: (e) => trailer(a, e.currentTarget) }, icon("play"), "Watch trailer") : null,
        h("button", { type: "button", class: "st-btn ghost", onclick: (e) => details(a, e.currentTarget) }, icon("info"), "Episodes and info"))),
  ];
  const genreBar = (active) => h("div", { class: "an-genres bar" }, GENRES.map((g) => h("button", { type: "button", class: g === active ? "on" : "", onclick: () => shell.go("genre:" + g) }, g)));

  function page(id) {
    if (id === "home") {
      const d = home(), part = (k) => d.then((x) => x[k]);
      return [banner(d.then((x) => x.trending.filter((a) => a.back)), slide),
        saved.read().length ? row("My list", saved.read(), card) : null,
        row("Trending now", part("trending"), card), row("Popular this season", part("season"), card), row("All-time favourites", part("popular"), card),
        row("Highest rated", part("top"), card), row("Anime films", part("films"), card)];
    }
    if (id === "popular") return [grid("Most popular", find("sort:POPULARITY_DESC"), card)];
    if (id === "season") return [grid("This season", find("season:$season,seasonYear:$year,sort:POPULARITY_DESC", season()), card)];
    if (id === "genres") return [genreBar(), grid("Trending", find("sort:TRENDING_DESC"), card)];
    if (id.startsWith("genre:")) { const genre = id.slice(6); return [genreBar(genre), grid(genre, find("genre:$genre,sort:POPULARITY_DESC", { genre }), card)]; }
    return [grid("My list", saved.read(), card, "Nothing saved yet. Open a show and press My list.")];
  }
  shell = streamShell(body, {
    kind: "anime", brand: "Anime", placeholder: "Search anime",
    tabs: [["home", "Home"], ["popular", "Popular"], ["season", "This season"], ["genres", "Genres"], ["list", "My list"]],
    corner: sitesButton(ANIME_SITES),
    page, search: (q) => [grid(`Results for “${q}”`, find("search:$q,sort:SEARCH_MATCH", { q }), card)],
  });
}
