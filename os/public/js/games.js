// A library of free browser games. Every game opens in the Web app, so it loads through the proxy.
// Anything can be added with a link, and what you add stays in this browser.
import { h, icon, store, api } from "./util.js";

const GAMES = [
  ["2048", "Slide tiles and merge them", "puzzle", "https://play2048.co/"],
  ["Hextris", "Fast, spinning puzzle", "arcade", "https://hextris.io/"],
  ["Tetris", "The classic", "arcade", "https://tetris.com/play-tetris"],
  ["Chess", "Play people or the computer", "strategy", "https://lichess.org/"],
  ["Wordle", "One word a day", "word", "https://www.nytimes.com/games/wordle/index.html"],
  ["Connections", "Group the words", "word", "https://www.nytimes.com/games/connections"],
  ["The Mini", "A small crossword", "word", "https://www.nytimes.com/crosswords/game/mini"],
  ["Wordle Unlimited", "As many words as you want", "word", "https://www.wordleunlimited.com/"],
  ["TypeRacer", "Race by typing", "word", "https://play.typeracer.com/"],
  ["Sudoku", "Numbers in every row", "puzzle", "https://sudoku.com/"],
  ["Minesweeper", "Find the mines", "puzzle", "https://minesweeperonline.com/"],
  ["Little Alchemy 2", "Combine things to make new ones", "puzzle", "https://littlealchemy2.com/"],
  ["Cookie Clicker", "Click, upgrade, repeat", "idle", "https://orteil.dashnet.org/cookieclicker/"],
  ["Universal Paperclips", "Make paperclips. Then more.", "idle", "https://www.decisionproblem.com/paperclips/"],
  ["A Dark Room", "A text adventure that grows", "idle", "https://adarkroom.doublespeakgames.com/"],
  ["Kittens Game", "Build a kitten civilization", "idle", "https://kittensgame.com/web/"],
  ["Trimps", "Idle, with a lot of depth", "idle", "https://trimps.github.io/"],
  ["Evolve", "Evolve a species to the stars", "idle", "https://pmotschmann.github.io/Evolve/"],
  ["Antimatter Dimensions", "Numbers that go up", "idle", "https://ivark.github.io/"],
  ["Agar.io", "Eat and grow", "io", "https://agar.io/"],
  ["Slither.io", "Grow the longest snake", "io", "https://slither.io/"],
  ["Skribbl.io", "Draw and guess with friends", "io", "https://skribbl.io/"],
  ["Chrome Dino", "Jump the cacti", "arcade", "https://chromedino.com/"],
  ["Pac-Man", "Eat the dots", "arcade", "https://www.google.com/logos/2010/pacman10-i.html"],
  ["Clumsy Bird", "Flap through the pipes", "arcade", "https://ellisonleao.github.io/clumsy-bird/"],
  ["HexGL", "Futuristic racing", "arcade", "https://hexgl.bkcore.com/play/"],
];
const GENRES = ["all", "puzzle", "arcade", "word", "idle", "io", "strategy", "mine"];
const PAGE = 48;

const mine = () => { try { const v = JSON.parse(store.get("games", "[]")); return Array.isArray(v) ? v.filter((g) => g && typeof g.url === "string") : []; } catch { return []; } };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const clean = (t) => { try { const u = new URL(/^https?:/i.test(t.trim()) ? t.trim() : "https://" + t.trim()); return u.hostname.includes(".") ? u.href : null; } catch { return null; } };

export function games(body, session) {
  let genre = "all", q = "", shown = PAGE, library = [], ok = {}, info = { running: false };
  const own = mine();
  const search = h("input", { type: "search", placeholder: "Search games", "aria-label": "Search games" });
  const chips = h("div", { class: "gm-chips" });
  const grid = h("div", { class: "gm-grid" });
  const more = h("div", { class: "gm-more", "aria-hidden": "true" });
  const url = h("input", { placeholder: "Add a game: paste its link", "aria-label": "Game link" });
  const err = h("small", { class: "muted" }, "");
  const status = h("small", { class: "muted" }, "");
  const note = session.config?.proxy ? "Opens in the Web app, through the proxy." : "The proxy is off, so games cannot load yet. Run npm install, then restart.";

  const open = async (u) => (await import("./wm.js")).openApp("web", u);
  // A round tile with the game's first letter, used until the picture arrives and whenever it can't.
  const tile = (name) => h("span", { class: "gm-badge letter" }, (name.match(/[A-Za-z0-9]/)?.[0] || "?").toUpperCase());
  function pic(key, name) {
    const box = tile(name);
    const img = new Image(); img.alt = ""; img.loading = "lazy"; img.decoding = "async";
    img.onload = () => { if (img.naturalWidth > 1) { box.classList.remove("letter"); box.classList.add("art"); box.replaceChildren(img); } };
    img.src = "/api/gameicon?k=" + encodeURIComponent(key);
    return box;
  }
  function card([name, blurb, kind, u, custom, key], i) {
    let box = h("span", { class: "gm-badge" }, icon("games"));
    if (key) box = pic(key, name);
    else {
      const host = hostOf(u);
      if (host) { const img = new Image(); img.alt = ""; img.onload = () => img.naturalWidth > 1 && (box.classList.add("ico"), box.replaceChildren(img)); img.src = "/api/favicon?host=" + encodeURIComponent(host); }
    }
    return h("div", { class: "gm-wrap" },
      h("button", { class: "gm-card", style: `--i:${Math.min(i % PAGE, 12)}`, onclick: () => open(u) }, box, h("b", {}, name), h("small", { class: "muted" }, blurb), h("i", { class: "gm-go" }, icon("right"))),
      custom ? h("button", { class: "gm-x", "aria-label": "Remove " + name, onclick: () => { const k = own.findIndex((g) => g.url === u); if (k >= 0) own.splice(k, 1); store.set("games", JSON.stringify(own)); paint(); } }, icon("close")) : null);
  }
  const cats = () => {
    const n = {};
    for (const g of library) for (const c of g[2].split("|")) if (c) n[c] = (n[c] || 0) + 1;
    return Object.entries(n).filter(([, v]) => v >= 8).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  };
  const everything = () => [
    ...own.map((g) => [g.name, hostOf(g.url), "mine", g.url, true]),
    ...GAMES,
    // Games that failed the last check are left out. Ones not checked yet are shown.
    ...library.filter((g) => ok[g[5]] !== 0).map((g) => [g[0], g[2].replaceAll("|", ", "), g[2].toLowerCase(), g[3], false, g[5]]),
  ];
  let list = [];
  function paint(keepPage) {
    if (!keepPage) shown = PAGE;
    const catNames = cats();
    chips.replaceChildren(...[...GENRES.filter((g) => g !== "mine"), ...catNames.map((c) => c.toLowerCase()).filter((c) => !GENRES.includes(c)), "mine"].map((g) =>
      h("button", { class: g === genre ? "on" : "", onclick: () => { genre = g; paint(); } }, g === "mine" ? "Mine" : g[0].toUpperCase() + g.slice(1))));
    list = everything().filter(([n, b, k]) => (genre === "all" || k.split("|").includes(genre) || k.includes(genre)) && (!q || `${n} ${b} ${k}`.toLowerCase().includes(q)));
    grid.replaceChildren(...(list.length ? list.slice(0, shown).map(card) : [h("p", { class: "muted" }, genre === "mine" ? "Nothing here yet. Paste a game link above." : "No games match.")]));
    grid.append(more);
    const working = library.filter((g) => ok[g[5]] === 1).length, dead = library.filter((g) => ok[g[5]] === 0).length;
    status.textContent = info.running ? `Checking which games load: ${info.done} of ${info.total}…` : info.checkedAt ? `${list.length} games shown${dead ? `, ${dead} that didn't load were left out` : ""}.` : `${list.length} games. They haven't been checked yet.`;
    void working;
  }
  // More games appear as the list is scrolled, so a thousand cards never sit on the page at once.
  const watcher = new IntersectionObserver((e) => { if (e[0].isIntersecting && shown < list.length) { shown += PAGE; paint(true); } }, { root: grid, rootMargin: "400px" });
  watcher.observe(more);
  async function load() {
    try {
      const r = await api("games");
      library = r.games.map((g) => [g.n, g.s, g.c.join("|"), g.e, g.i, g.k]);
      ok = r.ok; info = r;
      paint(true);
      if (r.running) setTimeout(() => body.isConnected && load(), 4000);
    } catch { status.textContent = ""; }
  }
  search.oninput = () => { q = search.value.trim().toLowerCase(); paint(); };
  const recheck = session.user?.admin ? h("button", { type: "button", class: "opt", onclick: async () => { await api("admin/games/check", {}); info = { running: true, done: 0, total: 1 }; paint(true); setTimeout(load, 2000); } }, "Check games now") : null;
  body.append(h("div", { class: "gm" },
    h("div", { class: "gm-top" }, h("b", {}, "Games"), h("small", { class: "muted" }, note)),
    h("div", { class: "gm-tools" }, search,
      h("form", { class: "gm-add", onsubmit: (e) => {
        e.preventDefault();
        const u = clean(url.value);
        if (!u) { err.textContent = "That does not look like a link."; return; }
        err.textContent = ""; own.unshift({ name: hostOf(u).split(".")[0].replace(/^./, (c) => c.toUpperCase()), url: u }); store.set("games", JSON.stringify(own.slice(0, 60)));
        url.value = ""; genre = "mine"; paint();
      } }, url, h("button", { type: "submit" }, "Add")), err),
    h("div", { class: "gm-line" }, status, recheck),
    chips, grid));
  paint();
  load();
  return {};
}
