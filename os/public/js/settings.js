// One place for the look of the desktop.
import { h, store, api } from "./util.js";
import { setPerf, setShare, fullscreen, perf } from "./perf.js";
import { WALLPAPERS, wallpaperPicker } from "./wallpaper.js";
import { webSettings } from "./settings-web.js";

const ACCENTS = [["white", "#f2f2f5"], ["silver", "#bdbdc6"], ["graphite", "#8b8b95"], ["warm", "#e8e2d8"], ["cool", "#d3dde6"]];
// Lowercase is on by default. Turning it off shows text the way it was written.
document.body.classList.toggle("proper", store.get("proper", "0") === "1");

export function settings(body, session) {
  const root = h("div", { class: "set" });
  const draw = () => {
    const opts = (items, current, pick, swatch) => h("div", { class: "opts" }, items.map(([label, v]) =>
      h("button", { class: (swatch ? "sw" : "opt") + (v === current ? " sel" : ""), "aria-label": label, style: swatch ? `background:${v}` : null, onclick: () => { pick(v); draw(); } }, swatch ? "" : label)));
    root.replaceChildren(
      h("h3", {}, "wallpaper"), ...wallpaperPicker(draw),
      h("h3", {}, "accent"), opts(ACCENTS, store.get("acc", "#f2f2f5"), (v) => { document.documentElement.style.setProperty("--acc", v); store.set("acc", v); }, true),
      h("h3", {}, "performance"), opts([["auto", "auto"], ["lite", "lite"], ["full", "full"]], perf.mode, setPerf),
      h("small", { class: "muted" }, "lite turns off blur, video and extra effects. good for chromebooks."),
      h("h3", {}, "screen share mode"), opts([["off", "0"], ["on", "1"]], perf.share ? "1" : "0", (v) => setShare(v === "1")),
      h("small", { class: "muted" }, "for sharing your screen: lighter effects so the video stays smooth, and chat pop-ups stay hidden."),
      h("h3", {}, "block screen"), opts([["on", "on"], ["off", "off"]], store.get("cloak", "on"), (v) => store.set("cloak", v)),
      h("small", { class: "muted" }, "shows the LineWize block page when you click away from AstraOS."),
      h("div", { class: "opts" }, h("button", { class: "opt", onclick: fullscreen }, "full screen")),
      h("h3", {}, "text"), opts([["lowercase", "0"], ["as written", "1"]], store.get("proper", "0"), (v) => { store.set("proper", v); document.body.classList.toggle("proper", v === "1"); }),
      ...webSettings(draw),
      h("h3", {}, "account"), h("p", { class: "muted" }, session.user.name + (session.user.admin ? " · admin" : "")),
      plans);
    loadPlans();
  };
  // Plan and usage. Free accounts have a daily number of Assistant messages. The admin can give anyone pro, which has no limit.
  const plans = h("div", { class: "plans" });
  async function loadPlans() {
    try {
      const u = await api("usage");
      const rows = [h("p", { class: "muted" }, u.plan === "pro" ? "plan: pro, no message limit" : `plan: free, ${u.used} of ${u.limit} assistant messages used today`)];
      if (session.user.admin) {
        const all = await api("admin/users");
        rows.push(h("h3", {}, "people"), ...all.users.map((x) => h("div", { class: "plan-row" },
          h("span", {}, x.name), h("small", { class: "muted" }, x.plan === "pro" ? "pro" : `${x.used} / ${all.limit} today`),
          x.locked ? h("small", { class: "muted" }, "always pro") : h("button", { class: "opt" + (x.plan === "pro" ? " sel" : ""), onclick: async () => { await api("admin/plan", { username: x.name, plan: x.plan === "pro" ? "free" : "pro" }); loadPlans(); } }, x.plan === "pro" ? "pro" : "make pro"))));
      }
      plans.replaceChildren(...rows);
    } catch {}
  }
  draw();
  body.append(root);
  return {};
}
