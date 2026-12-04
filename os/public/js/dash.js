// Top panel: tabbed dashboard (dashboard, media, system, weather).
import { h, store, avatar, icon } from "./util.js";
import { lyricsView, cleanTrack } from "./lyrics.js";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WX = [[0, "clear"], [2, "partly cloudy"], [3, "cloudy"], [48, "fog"], [57, "drizzle"], [67, "rain"], [77, "snow"], [82, "showers"], [86, "snow showers"], [99, "thunderstorm"]];
const wxText = (c) => (WX.find(([max]) => c <= max) || [0, "clear"])[1];
const started = Date.now();
let tab = "dashboard", off = 0, weather = null, wxBusy = false, battery = null;
navigator.getBattery?.().then((b) => (battery = b)).catch(() => {});

// The cover for the current song. YouTube songs always have a thumbnail.
const artOf = (t) => t?.art || (t?.kind === "yt" && /^[\w-]{11}$/.test(t.id || "") ? `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg` : "");
const viz = () => h("i", { class: "viz", "aria-hidden": "true" }, h("s"), h("s"), h("s"), h("s"), h("s"));
function cover(t, playing, size) {
  const src = artOf(t);
  return h("div", { class: "dh-art " + size + (playing ? " on" : "") },
    src ? h("img", { src, alt: "", onerror: (e) => e.target.replaceWith(h("div", { class: "dh-disc" + (playing ? " spin" : "") })) }) : h("div", { class: "dh-disc" + (playing ? " spin" : "") }), viz());
}
function ring(pct, label, glyph) {
  const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct ?? 0));
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.innerHTML = `<circle cx="32" cy="32" r="${r}" class="rg-bg"/><circle cx="32" cy="32" r="${r}" class="rg-fg" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 32 32)"/>`;
  return h("div", { class: "rg", title: `${label} ${pct == null ? "unavailable" : Math.round(p * 100) + "%"}` }, svg, h("span", { class: "rg-ic" }, icon(glyph)),
    h("small", {}, pct == null ? "--" : Math.round(p * 100) + "%"));
}

function uptime() {
  const m = Math.floor((Date.now() - started) / 60000);
  return m < 60 ? `up ${m}m` : `up ${Math.floor(m / 60)}h ${m % 60}m`;
}

function loadWx(rerender) {
  const loc = store.get("wxloc", null);
  const go = (lat, lon) => {
    wxBusy = true; rerender();
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph`)
      .then((r) => r.json()).then((j) => { weather = j.current; }).catch(() => { weather = { error: true }; })
      .finally(() => { wxBusy = false; rerender(); });
  };
  return { loc, go, ask: () => navigator.geolocation?.getCurrentPosition((p) => {
    const l = [p.coords.latitude.toFixed(2), p.coords.longitude.toFixed(2)];
    store.set("wxloc", JSON.stringify(l)); weather = null; go(...l);
  }, () => { weather = { error: true }; rerender(); }) };
}

const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };


// The media tab keeps one panel alive, so the lyrics and the dots do not restart every time the panel redraws.
let panel = null, lyKey = "";
function mediaPanel(music, rerender) {
  const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };
  if (!panel) {
    const ly = lyricsView({ time: music.time, seek: music.seek });
    const title = h("b", {}), sub = h("small", {});
    const ctl = h("div", { class: "dh-ctl" });
    const art = h("div", { class: "dh-mp-art" });
    panel = { el: h("div", { class: "dh-mp" }, h("div", { class: "dh-mp-row" }, art, h("div", { class: "dh-mp-t" }, title, sub), ctl), h("div", { class: "dh-ly" }, ly.el)), ly, title, sub, ctl, art };
  }
  const p = panel, t = music.track;
  p.art.replaceChildren(cover(t, music.playing, "sm"));
  p.title.textContent = music.current || "No media";
  p.sub.textContent = music.current ? (music.playing ? "Playing" : "Paused") : "Nothing playing";
  p.ctl.replaceChildren(
    h("button", { "aria-label": "Previous", onclick: stop(() => { music.prev(); setTimeout(rerender, 250); }) }, icon("prev")),
    h("button", { class: "big", "aria-label": "Play or pause", onclick: stop(() => { if (!music.toggle()) return; setTimeout(rerender, 250); }) }, icon(music.playing ? "pause" : "play")),
    h("button", { "aria-label": "Next", onclick: stop(() => { music.next(); setTimeout(rerender, 250); }) }, icon("next")));
  const key = t ? t.kind + ":" + t.id + t.title : "";
  if (key !== lyKey) {
    lyKey = key;
    if (!t) p.ly.idle("Play a song to see its lyrics.");
    else p.ly.load(t.lead ? { track: t.title.replace(/\s*[([][^)\]]*[)\]]/g, "").trim() || t.title, artist: t.lead } : cleanTrack(t.title, t.artist), t.art, t.duration || music.duration());
  }
  p.ly.start();
  return p.el;
}

export function dash(o) {
  const { session, music, perf, signOut, rerender, extra, time } = o;
  const tabs = h("nav", { class: "dh-tabs" }, ["dashboard", "media", "system", "weather"].map((t) =>
    h("button", { class: t === tab ? "on" : "", onclick: stop(() => { tab = t; rerender(); }) }, icon({ dashboard: "dash2", media: "music2", system: "speed2", weather: "cloud2" }[t]), h("span", {}, t))));
  const d = new Date();
  const wx = loadWx(rerender);
  let saved = wx.loc; if (typeof saved === "string") { try { saved = JSON.parse(saved); } catch { saved = null; } }
  if (saved && !weather && !wxBusy) wx.go(saved[0], saved[1]);
  const playing = () => h("div", { class: "dh-media" },
    cover(music.track, music.playing, "lg"),
    h("b", {}, music.current || "No media"),
    h("small", {}, music.current ? (music.playing ? "Playing" : "Paused") : "Nothing playing"),
    h("div", { class: "dh-ctl" },
      h("button", { "aria-label": "Previous", onclick: stop(() => { music.prev(); setTimeout(rerender, 250); }) }, icon("prev")),
      h("button", { class: "big", "aria-label": "Play or pause", onclick: stop(() => { if (!music.toggle()) return; setTimeout(rerender, 250); }) }, icon(music.playing ? "pause" : "play")),
      h("button", { "aria-label": "Next", onclick: stop(() => { music.next(); setTimeout(rerender, 250); }) }, icon("next"))));
  const wxIcon = (c) => icon(c >= 71 && c <= 77 ? "snow" : c >= 51 ? "rain" : c >= 2 ? "cloud" : "sun");
  const wxView = (big) => weather && !weather.error
    ? [h("span", { class: "dh-wxi" }, wxIcon(weather.weather_code)), h("div", { class: big ? "dh-temp" : "dh-temp sm" }, Math.round(weather.temperature_2m) + "\u00b0"), h("b", {}, wxText(weather.weather_code)), h("small", {}, `wind ${Math.round(weather.wind_speed_10m)} mph`)]
    : [h("span", { class: "dh-wxi" }, icon("pin")), h("b", {}, wxBusy ? "Loading" : weather?.error ? "Could not load the weather" : "No location set"),
       h("small", {}, "Stays in this browser"), h("button", { class: "opt", onclick: stop(wx.ask) }, saved ? "Update" : "Use my location")];

  let body;
  if (tab === "dashboard") {
    const first = new Date(d.getFullYear(), d.getMonth() + off, 1);
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const mem = performance.memory ? performance.memory.usedJSHeapSize / performance.memory.jsHeapSizeLimit : null;
    const rings = h("div", { class: "dh-card dh-rings", style: "grid-area:rings" },
      ring(mem, "Memory", "memory"), ring(battery ? battery.level : null, "Battery", "battery2"), ring(null, "Storage", "harddisk"));
    navigator.storage?.estimate?.().then((s) => { if (s.quota && rings.isConnected) rings.lastChild.replaceWith(ring(s.usage / s.quota, "Storage", "harddisk")); }).catch(() => {});
    const t = time();
    body = h("div", { class: "dh-grid" },
      h("div", { class: "dh-card dh-wx", style: "grid-area:wx" }, ...wxView(false)),
      h("div", { class: "dh-card dh-user", style: "grid-area:user" }, avatar(session.user.name),
        h("div", {}, h("b", {}, session.user.name), h("small", {}, (session.user.admin ? "Admin, " : "") + uptime())),
        h("button", { class: "opt", onclick: stop(signOut) }, icon("signout"), "Sign out")),
      h("div", { class: "dh-card dh-clock" + (music.playing ? " dance" : ""), style: "grid-area:clock" }, ...t.map((x, i) => i === 1 ? h("i", {}, h("s"), h("s"), h("s")) : h("b", {}, x))),
      h("div", { class: "dh-card dh-cal", style: "grid-area:cal" },
        h("div", { class: "dh-cal-hd" },
          h("button", { "aria-label": "Previous month", onclick: stop(() => { off--; rerender(); }) }, icon("left")),
          h("b", {}, `${MONTHS[first.getMonth()]} ${first.getFullYear()}`),
          h("button", { "aria-label": "Next month", onclick: stop(() => { off++; rerender(); }) }, icon("right"))),
        h("div", { class: "cal" }, [..."SMTWTFS"].map((x) => h("span", { class: "dow" }, x)),
          Array.from({ length: first.getDay() }, () => h("span")),
          Array.from({ length: days }, (_, i) => h("span", { class: off === 0 && i + 1 === d.getDate() ? "today" : "" }, String(i + 1))))),
      rings,
      h("div", { class: "dh-card", style: "grid-area:media" }, playing()));
  } else if (tab === "media") body = h("div", { class: "dh-solo dh-mediatab" }, mediaPanel(music, rerender));
  else if (tab === "system") body = h("div", { class: "dh-sys" }, ...extra());
  else body = h("div", { class: "dh-solo dh-wx" }, ...wxView(true));
  return [h("div", { class: "dh" }, tabs, body)];
}

// The three little dots in the clock dance while music plays, like they are trying to get out.
music_hook();
function music_hook() {
  import("./player.js").then(({ music }) => music.listen(() => document.querySelectorAll(".dh-clock").forEach((c) => c.classList.toggle("dance", music.playing))));
}
