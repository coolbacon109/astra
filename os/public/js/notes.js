import { h, store } from "./util.js";
import { burst } from "./ui.js";

const HUES = [255, 200, 160, 40, 335];
// Lets other apps add a note. While the Notes window has been opened, it holds the notes, so it takes them.
export const noteHook = { user: "", add: null };
export function saveNote(user, text) {
  user = String(user).toLowerCase();
  if (noteHook.add && noteHook.user === user) return noteHook.add(text);
  const key = "notes2:" + user;
  let list = []; try { list = JSON.parse(store.get(key, "[]")) || []; } catch {}
  store.set(key, JSON.stringify([{ id: Date.now(), text, hue: HUES[0] }, ...list]));
}
export function notes(body, session) {
  const user = session.user.name.toLowerCase(), key = "notes2:" + user;
  let list;
  try { list = JSON.parse(store.get(key, "null")); } catch {}
  if (!Array.isArray(list) || !list.length) list = [{ id: Date.now(), text: store.get("notes:" + user, ""), hue: HUES[0] }];
  // Notes saved by the plain version have no colour yet.
  list.forEach((n, i) => { if (!Number.isFinite(n.hue)) n.hue = HUES[i % HUES.length]; });
  let cur = list[0];
  const save = () => store.set(key, JSON.stringify(list));
  const stack = h("div", { class: "stack" });
  const area = h("textarea", { class: "notes", placeholder: "Start typing. Notes are saved in this browser.", "aria-label": "Note" });
  const count = h("small", { class: "muted" });
  const sheet = h("div", { class: "sheet" });
  const name = (n) => n.text.trim().split("\n")[0] || "Empty note";
  const words = () => { const n = cur.text.trim().split(/\s+/).filter(Boolean).length; count.textContent = `${n} word${n === 1 ? "" : "s"}`; };
  function draw() {
    stack.replaceChildren(h("button", { class: "btn", onclick: (e) => {
      cur = { id: Date.now(), text: "", hue: HUES[list.length % HUES.length] };
      list.unshift(cur);
      save(); draw(); area.focus();
      const r = e.target.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2);
    } }, "+ New note"), ...list.map((n) => h("button", { class: "sticky" + (n === cur ? " on" : ""), style: `--h:${Number(n.hue)}`, onclick: () => { cur = n; draw(); } }, name(n))));
    area.value = cur.text;
    sheet.style.setProperty("--h", Number(cur.hue));
    words();
  }
  area.oninput = () => {
    cur.text = area.value;
    const chip = stack.querySelector(".sticky.on");
    if (chip) chip.textContent = name(cur);
    words(); save();
  };
  let armed;
  const remove = h("button", { class: "opt", onclick: () => {
    // Two taps, so one slip doesn't lose a note.
    if (!armed) { remove.textContent = "Tap again to delete"; armed = setTimeout(() => { armed = null; remove.textContent = "Delete"; }, 2500); return; }
    clearTimeout(armed); armed = null; remove.textContent = "Delete";
    list.splice(list.indexOf(cur), 1);
    if (!list.length) list.push({ id: Date.now(), text: "", hue: HUES[0] });
    cur = list[0];
    save(); draw();
  } }, "Delete");
  sheet.append(area, h("footer", {}, count, h("div", { class: "opts" }, HUES.map((v) => h("button", { class: "sw", style: `--h:${v};background:hsl(${v} 85% 76%)`, "aria-label": "Note color " + v,
    onclick: () => { cur.hue = v; save(); draw(); } })), remove)));
  body.append(h("div", { class: "notebook" }, stack, sheet));
  draw();
  noteHook.user = user;
  noteHook.add = (text) => { cur = { id: Date.now(), text, hue: HUES[0] }; list.unshift(cur); save(); draw(); };
}
