// Left side panel: who you are, the time, what is open, what is playing, and how the system is doing.
import { h, store } from "./util.js";
import { perf, setPerf, setShare, fullscreen } from "./perf.js";
import { appIcon } from "./icons.js";
import { APPS, session, music } from "./apps.js";
import { wins, dockClick, topId } from "./wm.js";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export function sidebar() {
  const out = h("div", { class: "sb-body" });
  const btn = h("button", { class: "sb-btn", "aria-label": "Info panel", "aria-expanded": "false" },
    h("span", {}), h("span", {}), h("span", {}));
  const panel = h("aside", { class: "sb", "aria-label": "Info panel" }, out);
  document.body.append(btn, panel);

  let timer, battery = "";
  navigator.getBattery?.().then((b) => {
    const set = () => (battery = `${Math.round(b.level * 100)}%${b.charging ? " · charging" : ""}`);
    set(); b.addEventListener("levelchange", set); b.addEventListener("chargingchange", set);
  }).catch(() => {});

  const row = (k, v) => h("div", { class: "sb-row" }, h("span", {}, k), h("b", {}, v));
  const sec = (title, ...kids) => h("section", {}, h("h4", {}, title), ...kids);

  function render() {
    const d = new Date(), name = session.user?.name || "you";
    const open = [...wins.keys()], front = topId();
    const kids = [
      h("div", { class: "sb-me" }, h("div", { class: "sb-av" }, name[0]), h("div", {}, h("b", {}, name), h("small", {}, "signed in"))),
      h("div", { class: "sb-time" }, d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
        h("small", {}, `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`)),
      sec("open now", open.length
        ? h("div", { class: "sb-list" }, open.map((id) => h("button", { class: id === front ? "on" : "", onclick: () => dockClick(id, btn.getBoundingClientRect()) },
          appIcon(id, 22), h("span", {}, APPS[id].name.toLowerCase()))))
        : h("p", { class: "sb-none" }, "nothing open")),
      sec("now playing", music.current
        ? h("p", { class: "sb-play" }, music.current, h("small", {}, music.playing ? "playing" : "paused"))
        : h("p", { class: "sb-none" }, "nothing playing")),
      sec("system",
        row("effects", perf.lite ? "lite" : "full"),
        row("screen share", perf.share ? "on" : "off"),
        row("screen", `${innerWidth} × ${innerHeight}`),
        row("network", navigator.onLine ? "online" : "offline"),
        ...(battery ? [row("battery", battery)] : [])),
      sec("quick",
        h("div", { class: "sb-chips" },
          h("button", { onclick: () => { setPerf(perf.lite ? "full" : "lite"); render(); } }, perf.lite ? "full effects" : "lite mode"),
          h("button", { onclick: () => { setShare(!perf.share); render(); } }, "screen share"),
          h("button", { onclick: () => fullscreen() }, "full screen"))),
      sec("keys",
        row("open launcher", "ctrl k"),
        row("commands", ">"),
        row("close window", "esc")),
    ];
    out.replaceChildren(...kids);
  }

  function set(on) {
    panel.classList.toggle("open", on);
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-expanded", on);
    clearInterval(timer);
    if (on) { render(); timer = setInterval(render, 2000); }
  }
  btn.onclick = () => set(!panel.classList.contains("open"));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && panel.classList.contains("open") && !wins.size) set(false); });
  return set;
}
