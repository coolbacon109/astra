// Left rail: logo, what is open, where you are, the time, status, and power.
import { h, icon } from "./util.js";
import { APPS } from "./apps.js";
import { wins, topId, dockClick, openApp } from "./wm.js";

export function rail({ launcher, signOut }) {
  const ind = h("i", { class: "rail-ind" });
  const list = h("div", { class: "rail-list" });
  const pill = h("div", { class: "rail-ws" }, ind, list);
  const label = h("div", { class: "rail-label" });
  const clock = h("div", { class: "rail-clock" });
  const net = h("span", { class: "rail-st" }, icon("wifi"));
  const bat = h("span", { class: "rail-st" }, icon("battery2"));
  const el = h("aside", { class: "rail", "aria-label": "Apps" },
    h("button", { class: "rail-logo", "aria-label": "Open launcher", onclick: launcher }, icon("logo")),
    pill, label,
    h("div", { class: "rail-quick" },
      h("button", { "aria-label": "Chat", onclick: (e) => openApp("chat", undefined, e.currentTarget.getBoundingClientRect()) }, icon("chat2")),
      h("button", { "aria-label": "Music", onclick: (e) => openApp("music", undefined, e.currentTarget.getBoundingClientRect()) }, icon("music2"))),
    clock, h("div", { class: "rail-status" }, net, bat),
    h("button", { class: "rail-power", "aria-label": "Sign out", onclick: signOut }, icon("power")));
  document.body.append(el);

  function time() {
    const d = new Date(), H = d.getHours();
    clock.replaceChildren(h("span", {}, String(H % 12 || 12).padStart(2, "0")), h("span", {}, String(d.getMinutes()).padStart(2, "0")), h("span", {}, H < 12 ? "am" : "pm"));
    net.style.opacity = navigator.onLine ? 1 : .35;
  }
  function update() {
    const open = [...wins.keys()], front = topId();
    list.replaceChildren(...open.map((id) => h("button", { id: "rail-" + id, class: id === front ? "on" : "", "aria-label": APPS[id].name,
      onclick: (e) => dockClick(id, e.currentTarget.getBoundingClientRect()) }, icon(id))));
        const at = open.indexOf(front);
    ind.style.opacity = at < 0 ? 0 : 1;
    ind.style.transform = `translateY(${Math.max(at, 0) * 36}px)`;
    pill.classList.toggle("empty", !open.length);
    label.replaceChildren(h("span", {}, front ? APPS[front].name.toLowerCase() : "desktop"));
    label.classList.toggle("app", !!front);
    time();
  }
  navigator.getBattery?.().then((b) => { const f = () => { bat.style.opacity = b.level < .15 && !b.charging ? .35 : 1; }; f(); b.addEventListener("levelchange", f); }).catch(() => {});
  setInterval(time, 15000);
  update();
  return { update };
}
