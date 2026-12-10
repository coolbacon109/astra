import { $, h, icon, api, store, avatar, morph, reduce } from "./util.js";
import { perf, setPerf, setShare, fullscreen } from "./perf.js";
import { appIcon } from "./icons.js";
import { APPS, session, music } from "./apps.js";
import { openApp, dockClick, wins, topId, onWindows, toggleMax } from "./wm.js";
import { chat } from "./chat.js";
import { desktopFx } from "./desktop.js";
import { rail } from "./rail.js";
import { dash } from "./dash.js";
import { setWallpaper, wallpaperPicker, WALLPAPERS } from "./wallpaper.js";
import { initCloak } from "./cloak.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const isle = $("isle"), top = $("top"), sq = $("sq");

/* ---------- clock + greeting ---------- */
function greeting(d = new Date()) {
  const hr = d.getHours(), day = d.getDay();
  if (hr < 5 || hr >= 22) return "Hello, night owl";
  if (hr < 12) return day === 0 || day === 6 ? "Slow morning, huh" : day === 1 ? "Monday, we got this" : "Morning, early bird";
  if (hr < 17) return day === 3 ? "Happy halfway day" : day === 0 || day === 6 ? "Happy weekend" : "Good afternoon";
  return day === 5 ? "Happy Friday" : day === 0 ? "Sunday wind-down" : "Good evening";
}
let fmt = store.get("fmt", "12");
function tick() {
  const d = new Date(), H = d.getHours();
  const hh = fmt === "24" ? String(H).padStart(2, "0") : String(H % 12 || 12);
  const mm = String(d.getMinutes()).padStart(2, "0");
  const date = `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  // One element per letter, so the time can dance when music plays.
  const txt = `${hh}:${mm}${fmt === "24" ? "" : H < 12 ? " AM" : " PM"}`;
  if ($("clk").dataset.t !== txt) { $("clk").dataset.t = txt; $("clk").replaceChildren(...[...txt].map((c, i) => h("i", { style: `--i:${i}` }, c))); }
  for (const id of ["big", "lockBig"]) $(id).replaceChildren(hh, h("em", {}, ":"), mm);
  $("dt").textContent = $("lockDate").textContent = date;
}
setInterval(tick, 5000);
tick();
$("lockHi").textContent = greeting();

/* ---------- bottom island: tab -> dock -> start ---------- */
let startOpen = false, hover = false, leaveTimer;
const startHeight = () => Math.min(innerWidth > 700 ? 500 : 590, innerHeight - 70);
function layout() {
  const state = startOpen ? "start" : "tab";
  isle.dataset.state = state;
  const size = state === "start" ? [Math.min(500, innerWidth - 40), startHeight()]
    : state === "dock" ? [Math.min(innerWidth - 20, isle.querySelector(".dockface").offsetWidth + 8), 78] : [170, 30];
  isle.style.width = size[0] + "px";
  isle.style.height = size[1] + "px";
}
function setStart(open) {
  if (open === startOpen || document.body.classList.contains("locked")) return;
  startOpen = open;
  if (open) {
    setTop("tab");
    $("hi").replaceChildren(...greeting().split(" ").map((w, i) => h("span", { style: `--i:${i}` }, w)));
    const d = new Date();
    $("sub").textContent = `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()} · what are we up to, ${session.user.name}?`;
    sq.value = "";
    filter();
    setTimeout(() => startOpen && innerWidth > 700 && sq.focus(), reduce ? 0 : 280);
  } else if (isle.contains(document.activeElement)) document.activeElement.blur();
  layout();
}
$("star").onclick = () => setStart(true);
$("hint").onclick = () => setStart(true);

// The tab can be clicked, or pulled up and pushed down.
const grab = $("grab");
let dragged = false;
grab.addEventListener("pointerdown", (e) => {
  const y = e.clientY, base = isle.offsetHeight, max = startHeight();
  let delta = 0;
  dragged = false;
  grab.setPointerCapture(e.pointerId);
  const move = (ev) => {
    delta = y - ev.clientY;
    if (Math.abs(delta) < 6) return;
    dragged = true;
    isle.classList.add("dragging");
    isle.style.height = Math.max(30, Math.min(max, base + delta)) + "px";
    if (!startOpen && delta > 30) isle.style.width = Math.min(500, innerWidth - 40, 170 + delta * 2.4) + "px";
  };
  const up = () => {
    grab.removeEventListener("pointermove", move);
    grab.removeEventListener("pointerup", up);
    grab.removeEventListener("pointercancel", up);
    isle.classList.remove("dragging");
    if (!dragged) return;
    if (!startOpen && delta > 70) setStart(true);
    else if (startOpen && delta < -70) { hover = false; setStart(false); }
    else layout();
  };
  grab.addEventListener("pointermove", move);
  grab.addEventListener("pointerup", up);
  grab.addEventListener("pointercancel", up);
});
grab.onclick = () => { if (!dragged) setStart(!startOpen); dragged = false; };
// A plain click anywhere on the closed tab opens the list.
isle.addEventListener("click", (e) => { if (isle.dataset.state === "tab" && !dragged && e.target !== grab && !e.target.closest(".dockface, .startface")) setStart(true); });

function bounce(btn) {
  btn.classList.remove("bounce");
  void btn.offsetWidth;
  btn.classList.add("bounce");
  setTimeout(() => btn.classList.remove("bounce"), 700);
}
for (const [i, [id, app]] of Object.entries(APPS).entries()) {
  $("dockApps").append(h("button", { id: "dock-" + id, "aria-label": app.name, onclick: (e) => { bounce(e.currentTarget); dockClick(id, e.currentTarget.getBoundingClientRect()); } },
    appIcon(id, 36)));
  $("dock-" + id).dataset.label = app.name.toLowerCase();
  $("tiles").append(h("button", { class: "tile", id: "tile-" + id, style: `--i:${i}`, onclick: (e) => launch(id, e.currentTarget) },
    h("i", {}, appIcon(id, 44)), h("span", {}, h("b", {}, app.name), h("small", {}, app.blurb))));
}
function launch(id, source, arg) {
  const from = source.getBoundingClientRect();
  hover = false;
  setStart(false);
  openApp(id, arg, from);
}

let sel = 0;
// Typing ">" in the search box lists actions instead of apps.
const COMMANDS = [
  ["lite mode", "Faster, for slower computers", () => setPerf(perf.lite ? "full" : "lite")],
  ["screen share mode", "Lighter effects, no pop-ups", () => setShare(!perf.share)],
  ["full screen", "Fill the whole screen", () => fullscreen()],
  ["next wallpaper", "Cycle the background", () => { const all = WALLPAPERS.map((w) => w[0]); setWallpaper(all[(all.indexOf(store.get("wp", "meteors")) + 1) % all.length]); }],
  ["next accent", "Change the highlight color", () => { const all = ACCENTS.map((a) => a[1]); accent(all[(all.indexOf(store.get("acc", all[0])) + 1) % all.length]); }],
  ["block screen", "LineWize cover when you click away", () => store.set("cloak", store.get("cloak", "on") === "off" ? "on" : "off")],
  ["sign out", "Lock AstraOS", () => signOut()],
];
const cmdList = h("div", { class: "tiles cmds", hidden: true }, COMMANDS.map(([name, blurb, fn]) =>
  h("button", { class: "tile", "data-name": name, onclick: () => { setStart(false); fn(); } },
    h("i", {}, h("span", { class: "cmd-dot" }, ">")), h("span", {}, h("b", {}, name), h("small", {}, blurb)))));
$("tiles").after(cmdList);
const cmdMode = () => sq.value.startsWith(">");
const shown = () => [...(cmdMode() ? cmdList : $("tiles")).children].filter((t) => !t.hidden);
function mark() { for (const t of [...$("tiles").children, ...cmdList.children]) t.classList.remove("sel"); if (sq.value) shown()[sel]?.classList.add("sel"); }
function filter() {
  if (cmdMode()) {
    const q = sq.value.slice(1).trim().toLowerCase();
    $("tiles").hidden = true;
    cmdList.hidden = false;
    for (const t of cmdList.children) t.hidden = !t.dataset.name.includes(q);
    $("webSearch").hidden = true;
    sel = 0;
    return mark();
  }
  $("tiles").hidden = false;
  cmdList.hidden = true;
  const q = sq.value.trim().toLowerCase();
  for (const [id, a] of Object.entries(APPS)) $("tile-" + id).hidden = !`${a.name} ${a.blurb}`.toLowerCase().includes(q);
  sel = 0;
  mark();
  $("webSearch").hidden = !q;
  $("webSearch").textContent = `Search the web for “${sq.value.trim()}”`;
}
sq.oninput = filter;
$("webSearch").onclick = (e) => launch("web", e.currentTarget, sq.value.trim());
sq.onkeydown = (e) => {
  const list = shown();
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && list.length) {
    e.preventDefault();
    sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
    for (const t of list) t.classList.remove("sel");
    list[sel].classList.add("sel");
    list[sel].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter" && sq.value.trim()) {
    if (list[sel]) list[sel].click(); else $("webSearch").click();
  }
};

const railApi = rail({ launcher: () => setStart(!startOpen), signOut: () => signOut() });
onWindows(() => {
  railApi.update();
  const front = topId();
  for (const id in APPS) {
    $("dock-" + id).classList.toggle("run", wins.has(id));
    $("dock-" + id).classList.toggle("on", id === front);
  }
  const on = front && $("dock-" + front), strip = $("dockApps");
  if (on && strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  chat.seen();
  layout();
});

/* now playing, shown in the dock */
music.onChange = () => {
  top.classList.toggle("vibe", !!music.playing);
  $("mini").hidden = !music.current;
  $("miniName").textContent = music.current || "";
  $("miniBtn").textContent = music.playing ? "||" : ">";
  layout();
};
// YouTube and SoundCloud need their player on screen, so the button opens Music for those.
$("miniBtn").onclick = (e) => { if (!music.toggle()) openApp("music", undefined, e.currentTarget.getBoundingClientRect()); };

/* ---------- top island: clock, quick settings, notifications ---------- */
let toastTimer, quickH = 400;
function setTop(state) {
  clearTimeout(toastTimer);
  top.dataset.state = state;
  const size = { tab: [150, 34], toast: [Math.min(330, innerWidth - 60), 98], quick: [Math.min(720, innerWidth - 24), quickH] }[state];
  top.style.width = size[0] + "px";
  top.style.height = size[1] + "px";
}
$("topTab").onclick = () => {
  if (top.dataset.state === "quick") return setTop("tab");
  setStart(false);
  quick();
  setTop("quick");
};
chat.onBadge = (n) => (n ? $("dock-chat").setAttribute("data-badge", n > 99 ? "99+" : n) : $("dock-chat").removeAttribute("data-badge"));
chat.onNotify = (msg, channel) => {
  if (perf.share || top.dataset.state === "quick" || startOpen) return;
  $("toast").replaceChildren(avatar(msg.user), h("span", {}, h("b", {}, `${msg.user} in #${channel.name}`), h("small", {}, msg.text)));
  $("toast").onclick = (e) => { openApp("chat", msg.channel, e.currentTarget.getBoundingClientRect()); setTop("tab"); };
  setTop("toast");
  toastTimer = setTimeout(() => setTop("tab"), 4500);
};

const ACCENTS = [["white", "#f2f2f5"], ["silver", "#bdbdc6"], ["graphite", "#8b8b95"], ["warm", "#e8e2d8"], ["cool", "#d3dde6"]];
const accent = (v) => { document.documentElement.style.setProperty("--acc", v); store.set("acc", v); };
function quick() {
  const row = (title, items, current, pick, swatch) => [h("h3", {}, title), h("div", { class: "opts" }, items.map(([label, v]) =>
    h("button", { class: (swatch ? "sw" : "opt") + (v === current ? " sel" : ""), "aria-label": label, style: swatch ? `background:${v}` : null,
      onclick: (e) => { e.stopPropagation(); pick(v); quick(); } }, swatch ? "" : label)))];
  $("quick").replaceChildren(...dash({
    session, music, perf, setPerf, setShare, fullscreen, signOut, rerender: quick, fmt,
    time: () => { const dd = new Date(), H = dd.getHours(); return fmt === "24" ? [String(H).padStart(2, "0"), 0, String(dd.getMinutes()).padStart(2, "0")] : [String(H % 12 || 12), 0, String(dd.getMinutes()).padStart(2, "0"), H < 12 ? "AM" : "PM"]; },
    extra: () => [
      h("h3", {}, "wallpaper"), ...wallpaperPicker(quick),
      ...row("accent", ACCENTS, store.get("acc", "#f2f2f5"), accent, true),
      ...row("clock", [["12h", "12"], ["24h", "24"]], fmt, (v) => { fmt = v; store.set("fmt", v); tick(); }),
      ...row("performance", [["auto", "auto"], ["lite", "lite"], ["full", "full"]], perf.mode, setPerf),
      ...row("screen share mode", [["off", "0"], ["on", "1"]], perf.share ? "1" : "0", (v) => setShare(v === "1")),
      h("div", { class: "opts" }, h("button", { class: "opt", onclick: (e) => { e.stopPropagation(); fullscreen(); } }, "full screen")),
    ],
  }));
  quickH = Math.min(innerHeight - 80, ($("quick").querySelector(".dh")?.offsetHeight || 400) + 52);
  if (top.dataset.state === "quick") setTop("quick");
}
async function signOut() {
  chat.stop();
  music.stop();
  try { await api("logout", {}); } catch {}
  setTop("tab");
  document.body.classList.add("locked");
  setTimeout(() => location.reload(), reduce ? 0 : 700);
}

document.addEventListener("pointerdown", (e) => {
  if (startOpen && !isle.contains(e.target)) setStart(false);
  if (top.dataset.state === "quick" && !top.contains(e.target)) setTop("tab");
});
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setStart(!startOpen); }
  if (e.key === "Escape") { setStart(false); setTop("tab"); }
});
addEventListener("resize", () => { layout(); setTop(top.dataset.state); });

/* ---------- sign in ---------- */
let mode = "login";
const form = $("authForm");
$("seg").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  mode = b.dataset.mode;
  $("seg").classList.toggle("right", mode === "register");
  for (const x of $("seg").querySelectorAll("button")) x.classList.toggle("on", x === b);
  $("extra").classList.toggle("open", mode === "register");
  form.password.autocomplete = mode === "register" ? "new-password" : "current-password";
  $("authGo").firstChild.textContent = mode === "register" ? "Create account" : "Sign in";
  $("err").textContent = "";
};
function fail(msg) {
  $("err").textContent = msg;
  form.classList.remove("shake");
  void form.offsetWidth;
  form.style.animation = "";
  form.classList.add("shake");
}
form.addEventListener("animationend", (e) => { if (e.target === form) { form.style.animation = "none"; form.classList.remove("shake"); } });
form.onsubmit = async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(form));
  if (!f.username || !f.password) return fail("Enter a username and password.");
  if (mode === "register" && f.password !== f.confirm) return fail("Those passwords don't match.");
  const go = $("authGo");
  go.classList.add("busy");
  go.disabled = true;
  $("err").textContent = "";
  try {
    const { user } = await api(mode, { username: f.username, password: f.password, invite: f.invite });
    form.reset();
    await enter(user, true);
  } catch (ex) {
    fail(ex.status ? ex.message : "Can't reach the server.");
  }
  go.classList.remove("busy");
  go.disabled = false;
};
function initAdConsent(loadFn) {
  const key = "astra_ad_consent";
  let choice = null;
  try { choice = localStorage.getItem(key); } catch {}
  if (choice === "declined") return;
  let tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
  const isEu = /^(Europe\/|Atlantic\/(Reykjavik|Canary|Faroe|Madeira|Azores)$)/.test(tz);
  if (choice === "accepted" || !isEu) loadFn();
  if (choice || document.getElementById("astraConsentBar")) return;
  const bar = document.createElement("div");
  bar.id = "astraConsentBar";
  bar.style.cssText = "position:fixed;right:18px;bottom:18px;width:min(380px,calc(100vw - 36px));z-index:99999;background:rgba(16,16,22,.92);backdrop-filter:blur(14px);color:#f2f2f5;border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;font:12.5px/1.45 system-ui,sans-serif;box-shadow:0 14px 36px rgba(0,0,0,.5)";
  bar.innerHTML = '<span>We use cookies &amp; advertising partners to keep free access running. <a href="/privacy" target="_blank" style="color:#93c5fd;text-decoration:underline">Privacy Policy</a></span>' +
    '<div style="display:flex;justify-content:flex-end;gap:8px">' +
    '<button type="button" data-c="declined" style="background:transparent;color:#cbd5e1;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:5px 11px;cursor:pointer;font:inherit">Decline</button>' +
    '<button type="button" data-c="accepted" style="background:#fff;color:#09090b;border:0;border-radius:8px;padding:5px 12px;cursor:pointer;font:600 12.5px system-ui,sans-serif">Accept</button></div>';
  bar.querySelectorAll("button").forEach((b) => {
    b.onclick = () => {
      const v = b.dataset.c;
      try { localStorage.setItem(key, v); } catch {}
      bar.remove();
      if (v === "accepted") loadFn();
    };
  });
  document.body.appendChild(bar);
}

async function enter(user, animate) {
  session.user = user;
  if (!user?.adFree) {
    initAdConsent(() => {
      if (document.getElementById("astraMonetag")) return;
      const s = document.createElement("script");
      s.id = "astraMonetag";
      s.src = "https://quge5.com/88/tag.min.js";
      s.dataset.zone = "322344";
      s.async = true;
      s.dataset.cfasync = "false";
      document.head.appendChild(s);
    });
    if (!document.getElementById("astraSponsorPill")) {
      const sp = document.createElement("a");
      sp.id = "astraSponsorPill";
      sp.href = "https://uplcm.com/4/12461164";
      sp.target = "_blank";
      sp.rel = "noopener noreferrer";
      sp.textContent = "Sponsored \u2022 Keep Astra Free";
      sp.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:900;background:rgba(16,16,22,.82);backdrop-filter:blur(10px);color:rgba(255,255,255,.78);border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:6px 12px;font:500 11.5px/1 system-ui,sans-serif;text-decoration:none;";
      document.body.appendChild(sp);
    }
  }
  if (animate) await morph(form, { left: innerWidth / 2 - 85, top: innerHeight - 30, width: 170, height: 30 }, true);
  if (animate) form.style.visibility = "hidden";
  document.body.classList.remove("locked", "booting");
  chat.start();
  music.load(user.name);
  layout();
  startAstra();
}

/* ---------- boot ---------- */
desktopFx({ openApp, nextWallpaper: () => { const all = WALLPAPERS.map((w) => w[0]); setWallpaper(all[(all.indexOf(store.get("wp", "meteors")) + 1) % all.length]); },
  nextAccent: () => { const all = ACCENTS.map((a) => a[1]); accent(all[(all.indexOf(store.get("acc", all[0])) + 1) % all.length]); } });
setWallpaper(store.get("wp", "meteors"));
accent(store.get("acc", "#f2f2f5"));
setTop("tab");
document.body.classList.add("booting");
initCloak();
(async () => {
  try { session.config = await api("config"); } catch {}
  $("inviteRow").hidden = !session.config.invite;
  try { await enter((await api("me")).user, false); }
  catch { document.body.classList.remove("booting"); }
})();

/* ---------- launch choice: the whole desktop, or just the assistant ---------- */
let choice = "";
function startAstra() {
  if (choice !== "astra" || !session.user) return;
  choice = "";
  openApp("ai");
  setTimeout(() => { const w = wins.get("ai"); if (w && !w.el.classList.contains("full")) toggleMax("ai"); }, 450);
}
const pick = $("splash");
if (pick) {
  pick.querySelectorAll("[data-launch]").forEach((b) => (b.onclick = () => {
    choice = b.dataset.launch;
    try { sessionStorage.setItem("astra:launched", "1"); } catch {}
    pick.classList.add("gone");
    setTimeout(() => pick.remove(), 900);
    startAstra();
  }));
  $("launchOs").focus();
}


