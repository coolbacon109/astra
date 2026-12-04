// A toy terminal. It only knows the commands below and never touches your computer.
import { h, store } from "./util.js";

const up = Date.now();
export function terminal(body, _arg, session) {
  const out = h("div", { class: "tm-out", "aria-live": "polite" });
  const input = h("input", { class: "tm-in", spellcheck: "false", autocomplete: "off", autocapitalize: "off", "aria-label": "Command" });
  const root = h("div", { class: "term", onclick: () => getSelection().isCollapsed && input.focus() }, out, h("div", { class: "tm-line" }, h("span", { class: "tm-ps" }, `${session.user.name.toLowerCase()}@astra ~ %`), input));
  const say = (text, cls) => { out.append(h("div", { class: "tm-row " + (cls || "") }, text)); out.scrollTop = out.scrollHeight; };
  const past = [];
  let at = 0;
  const lib = {
    help: () => say("help  clear  date  whoami  echo <text>  neofetch  apps  open <app>  perf <auto|lite|full>  uptime  history  matrix"),
    clear: () => (out.textContent = ""),
    date: () => say(new Date().toString().toLowerCase()),
    whoami: () => say(session.user.name.toLowerCase() + (session.user.admin ? " (admin)" : "")),
    echo: (a) => say(a.join(" ")),
    uptime: () => { const s = Math.round((Date.now() - up) / 1000); say(`up ${Math.floor(s / 60)}m ${s % 60}s`); },
    history: () => past.forEach((c, i) => say(`${i + 1}  ${c}`)),
    neofetch: async () => {
      const { perf } = await import("./perf.js");
      for (const l of ["   astraos", "   -------", "   user: " + session.user.name.toLowerCase(), `          mode: ${perf.lite ? "lite" : "full"} (${perf.mode})`, `          screen: ${innerWidth}×${innerHeight}`, `          cores: ${navigator.hardwareConcurrency || "?"}  memory: ${navigator.deviceMemory ? navigator.deviceMemory + "gb" : "?"}`]) say(l, "dim");
    },
    apps: async () => { const { APPS } = await import("./apps.js"); say(Object.keys(APPS).join("  ")); },
    open: async (a) => {
      const { APPS } = await import("./apps.js"), { openApp } = await import("./wm.js");
      const id = (a[0] || "").toLowerCase();
      if (!APPS[id]) return say(a[0] ? `no app called ${a[0]}. try: apps` : "usage: open <app>", "err");
      openApp(id);
    },
    perf: async (a) => {
      const { setPerf, perf } = await import("./perf.js");
      if (!["auto", "lite", "full"].includes(a[0])) return say(`perf is ${perf.mode}. usage: perf <auto|lite|full>`);
      setPerf(a[0]); say(`perf set to ${a[0]}`);
    },
    matrix: () => { for (let i = 0; i < 6; i++) say(Array.from({ length: 48 }, () => "01"[Math.random() * 2 | 0]).join(" "), "dim"); },
  };
  input.onkeydown = async (e) => {
    if (e.key === "ArrowUp" && past.length) { e.preventDefault(); at = Math.max(0, at - 1); input.value = past[at] ?? ""; }
    else if (e.key === "ArrowDown") { e.preventDefault(); at = Math.min(past.length, at + 1); input.value = past[at] ?? ""; }
    else if (e.key === "Enter") {
      const line = input.value.trim();
      input.value = "";
      if (!line) return;
      past.push(line); at = past.length;
      say(`${session.user.name.toLowerCase()}@astra ~ % ${line}`, "dim");
      const [cmd, ...args] = line.split(/\s+/);
      const run = lib[cmd.toLowerCase()];
      if (!run) return say(`command not found: ${cmd}. type help`, "err");
      try { await run(args); } catch (ex) { say(String(ex.message || ex), "err"); }
    }
  };
  body.append(root);
  say("astraos terminal. type help.", "dim");
  setTimeout(() => input.focus(), 60);
  return {};
}
