// Your notes as files, with a way to take them with you.
import { h, icon, store } from "./util.js";

export function files(body, session) {
  const key = "notes2:" + session.user.name.toLowerCase();
  const read = () => { try { const l = JSON.parse(store.get(key, "[]")); return Array.isArray(l) ? l.filter((n) => n.text?.trim()) : []; } catch { return []; } };
  const root = h("div", { class: "fl" });
  const title = (n) => (n.text.trim().split("\n")[0] || "empty note").slice(0, 60);
  const draw = () => {
    const list = read();
    const rows = list.length ? list.map((n) => h("button", { class: "fl-row", onclick: async () => (await import("./wm.js")).openApp("notes") },
      h("span", { class: "fl-ic" }, icon("notes")), h("b", {}, title(n) + ".txt"), h("small", { class: "muted" }, `${n.text.trim().split(/\s+/).length} words`)))
      : [h("p", { class: "muted fl-empty" }, "no files yet. write something in notes and it shows up here.")];
    const save = () => {
      const text = list.map((n, i) => `# ${title(n)}\n\n${n.text.trim()}\n`).join("\n---\n\n");
      const a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "text/plain" })), download: "astraos-notes.txt" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    root.replaceChildren(
      h("div", { class: "fl-bar" }, h("span", { class: "fl-ic" }, icon("files")), h("b", {}, "files / notes"), h("small", { class: "muted" }, `${list.length} item${list.length === 1 ? "" : "s"}`),
        h("button", { class: "btn", disabled: !list.length, onclick: save }, "export all")),
      h("div", { class: "fl-list" }, rows));
  };
  draw();
  body.append(root);
  return { open: draw };
}
