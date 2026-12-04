import { chat } from "./chat.js";
import { music } from "./player.js";
export { music };

export const session = { user: null, config: { proxy: false, invite: false, tmdb: false, youtube: false } };

export const APPS = {
  web: { name: "Web", blurb: "Browse the web through the proxy", w: 940, h: 620, mount: async (body, arg) => (await import("./browser.js")).browser(body, arg, session) },
  chat: { name: "Chat", blurb: "Channels with everyone here", w: 860, h: 560, mount: (body, arg) => chat.mount(body, arg) },
  ai: { name: "Assistant", blurb: "Ask anything, check or rewrite writing", w: 980, h: 680, mount: async (body, arg) => (await import("./ai.js")).ai(body, session, arg) },
  movies: { name: "Movies", blurb: "Free films and trailers", w: 1100, h: 700, mount: async (body) => (await import("./movies.js")).movies(body, session) },
  anime: { name: "Anime", blurb: "Shows, episodes and trailers", w: 1100, h: 700, mount: async (body) => (await import("./anime.js")).anime(body, session) },
  music: { name: "Music", blurb: "Search songs, with lyrics and Spotify import", w: 1120, h: 700, mount: async (body) => (await import("./music.js")).musicApp(body, session) },
  notes: { name: "Notes", blurb: "Sticky thoughts", w: 640, h: 460, mount: async (body) => (await import("./notes.js")).notes(body, session) },
  games: { name: "Games", blurb: "Free games, through the proxy", w: 760, h: 520, mount: async (body) => (await import("./games.js")).games(body, session) },
  files: { name: "Files", blurb: "Your notes as files", w: 620, h: 440, mount: async (body) => (await import("./files.js")).files(body, session) },
  terminal: { name: "Terminal", blurb: "Type commands, safely", w: 700, h: 440, mount: async (body, arg) => (await import("./terminal.js")).terminal(body, arg, session) },
  calculator: { name: "Calculator", blurb: "Quick sums", w: 330, h: 560, mount: async (body) => (await import("./calculator.js")).calculator(body) },
  pro: { name: "Pro", blurb: "Unlimited Assistant, no ads, early access", w: 780, h: 640, mount: async (body) => (await import("./pro.js")).pro(body, session) },
  extensions: { name: "Extensions", blurb: "Volume booster, dark pages and more for the Web app", w: 620, h: 600, mount: async (body) => (await import("./extensions.js")).extensionsApp(body) },
  settings: { name: "Settings", blurb: "Wallpaper, accent, speed", w: 640, h: 560, mount: async (body) => (await import("./settings.js")).settings(body, session) },
};
