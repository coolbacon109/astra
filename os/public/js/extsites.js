// External streaming sites, carried over from Astra v2.
//
// The same lists the v2 Movies and Anime pages show in their "External sites"
// corner. Every one opens inside AstraOS's Web app through the proxy, so the
// site plays in a window on this desktop and the browser never leaves the app.
import { h, icon } from "./util.js";
import { openApp } from "./wm.js";

export const MOVIE_SITES = [
  { name: "Cineby", url: "https://cineby.gd", description: "Clean, fast HD movies & series streaming.", hue: 255 },
  { name: "Rive Stream", url: "https://rive.stream", description: "Modern multi-source movie & TV player.", hue: 195 },
  { name: "Braflix", url: "https://braflix.to", description: "Popular movie & show catalog with subtitles.", hue: 345 },
  { name: "VidBinge", url: "https://vidbinge.com", description: "Sleek 4K/HD movie & series streaming.", hue: 220 },
  { name: "Flicky", url: "https://flicky.host", description: "Fast movies & shows with minimal clutter.", hue: 35 },
  { name: "FilmBaze", url: "https://filmbaze.com", description: "Curated movies & trending TV releases.", hue: 285 },
  { name: "AutoEmbed", url: "https://watch.autoembed.cc", description: "Direct multi-server movie & show player.", hue: 165 },
  { name: "HydraHD", url: "https://hydrahd.me", description: "HD movies & series with fast playback.", hue: 12 },
  { name: "LiteraryHub", url: "https://s3.amazonaws.com/angelfern/index.html?route=%2Fsearch%3Fquery%3DaHR0cHM6Ly9tLmZlcm4uYmVzdA%253D%253D%26v%3D%25221%2522", description: "Opens the fern search with movies ready to browse.", hue: 205 },
  { name: "YouShows", url: "https://youshows.org", description: "Movies and shows, found inside the ACH site.", hue: 24 },
];

export const ANIME_SITES = [
  { name: "Animetsu", url: "https://animetsu.site/", description: "Clean, fast HD sub & dub", hue: 255, badge: "TOP" },
  { name: "Re:Anime", url: "https://reanime.cz/home", description: "Modern hub, fast streams", hue: 95 },
  { name: "HiAnime", url: "https://hianime.to", description: "Popular HD sub & dub", hue: 270 },
  { name: "AniWatch", url: "https://aniwatchtv.to", description: "Episode schedules", hue: 42 },
  { name: "Miruro", url: "https://www.miruro.com", description: "Multi-scraper, AniList sync", hue: 220 },
  { name: "KotoPlay", url: "https://kotoplay.to", description: "Multi-server playback", hue: 195 },
  { name: "Gotaku", url: "https://gotaku.to", description: "Fast episode switching", hue: 40, badge: "NEW" },
  { name: "ani.pm", url: "https://ani.pm", description: "Minimal, instant streams", hue: 210, badge: "NEW" },
  { name: "AniZone", url: "https://anizone.to", description: "Sub & dub index", hue: 325 },
  { name: "AniKoto", url: "https://anikoto.cz", description: "Curated, fast servers", hue: 205 },
  { name: "Anix", url: "https://anix.to", description: "Clean player, tracking", hue: 295 },
  { name: "KickAssAnime", url: "https://kickassanime.am", description: "High-bitrate sub & dub", hue: 345 },
  { name: "AnimeKai", url: "https://animekai.to", description: "Primary domain", hue: 335 },
  { name: "9animeTV", url: "https://9animetv.to", description: "Classic 9anime catalog", hue: 265 },
  { name: "animepahe", url: "https://animepahe.si", description: "Crisp encoded episodes", hue: 350 },
  { name: "AniMixPlay", url: "https://animixplay.to", description: "Fast aggregator", hue: 190 },
  { name: "AnimeKisa", url: "https://animekisa.tv", description: "Sub & dub episodes", hue: 25 },
  { name: "AnimeOnsen", url: "https://animeonsen.com", description: "HD subtitled player", hue: 160 },
  { name: "Gogoanime", url: "https://gogoanime.tel", description: "Large episode archive", hue: 48 },
  { name: "AnimeFever", url: "https://animefever.nz", description: "HD and schedules", hue: 315 },
  { name: "AnimeFLV", url: "https://animeflv.net", description: "Spanish subtitles", hue: 200 },
  { name: "Anime-Sama", url: "https://anime-sama.fr", description: "French VOSTFR & VF", hue: 230 },
  { name: "AniBD", url: "https://anibd.app", description: "Blu-ray quality", hue: 145 },
  { name: "Crunchyroll", url: "https://www.crunchyroll.com", description: "Official platform", hue: 15 },
  { name: "Netflix", url: "https://www.netflix.com", description: "Anime and more", hue: 355 },
];

const initials = (name) => {
  const words = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (String(name || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2) || "?").toUpperCase();
};

export function openSite(site, from) {
  openApp("web", site.url, from?.getBoundingClientRect?.());
}

// The header button: the whole list behind a filter, same shape as v2.
export function sitesButton(sites, label = "External sites") {
  const filter = h("input", { placeholder: "Filter sites", "aria-label": "Filter sites", autocomplete: "off" });
  const count = h("span", {});
  const list = h("div", { class: "st-sites-list" });
  const pop = h("div", { class: "st-sites-pop", hidden: true },
    h("div", { class: "st-sites-head" }, filter, count), list);
  const btn = h("button", { type: "button", class: "st-sites-btn", "aria-expanded": "false" },
    icon("web"), h("span", {}, label), h("b", {}, String(sites.length)), icon("down"));
  const wrap = h("div", { class: "st-sites" }, btn, pop);

  const draw = () => {
    const q = filter.value.trim().toLowerCase();
    const show = sites.filter((s) => !q || (s.name + " " + (s.description || s.desc || "")).toLowerCase().includes(q));
    count.textContent = `${show.length} site${show.length === 1 ? "" : "s"}`;
    list.replaceChildren(...(show.length ? show.map((s) => h("button", { type: "button", class: "st-site-row", onclick: () => { close(); openSite(s, btn); } },
      h("i", { class: "st-site-mark", style: `--h:${s.hue}` }, initials(s.name)),
      h("span", {}, h("b", {}, s.name), h("small", {}, s.description || s.desc || "")),
      s.badge ? h("em", {}, s.badge) : null))
      : [h("p", { class: "st-note" }, "Nothing matches that.")]));
  };
  const close = () => { pop.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  const toggle = () => {
    btn.setAttribute("aria-expanded", String(pop.hidden));
    if (pop.hidden) { draw(); pop.hidden = false; filter.focus(); }
    else close();
  };
  btn.addEventListener("click", toggle);
  filter.addEventListener("input", draw);
  filter.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); btn.focus(); } });
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  document.addEventListener("pointerdown", outside, true);
  // The window this lives in can be closed while the listener stays on the
  // document; drop it once the corner is gone.
  const watch = setInterval(() => {
    if (wrap.isConnected) return;
    document.removeEventListener("pointerdown", outside, true);
    clearInterval(watch);
  }, 5000);
  return wrap;
}

// The same list as a panel inside a title page, so a film or show carries the
// sites with it instead of sending anyone back to the header.
export function sitesBlock(sites, label = "Watch on external sites") {
  return h("section", { class: "st-page st-sites-block" }, h("h3", {}, label),
    h("p", { class: "st-note" }, "Each one opens in the Web app, through the proxy, without leaving AstraOS."),
    h("div", { class: "st-site-chips" }, sites.map((s) => h("button", { type: "button", class: "st-site-chip", onclick: (e) => openSite(s, e.currentTarget) },
      h("i", { class: "st-site-mark", style: `--h:${s.hue}` }, initials(s.name)), h("span", {}, s.name)))));
}
