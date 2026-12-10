// Writing tools: an AI-writing detector and a rewriter, both run by Claude on the server.
import { h, api } from "./util.js";

const TONES = ["humanize", "clearer", "simpler", "more formal", "more casual", "shorter"];

export function writing(body, session) {
  let mode = "detect", tone = "clearer", busy = false;
  const area = h("textarea", { class: "wr-in", placeholder: "Paste an essay or a few paragraphs", "aria-label": "Text" });
  const count = h("small", { class: "muted" }, "0 words");
  const bar = h("i", {});
  const out = h("div", { class: "wr-out" });
  const go = h("button", { class: "wr-go" });
  const tabs = h("nav", { class: "wr-tabs" });
  const toneRow = h("div", { class: "wr-tones" }, TONES.map((t) => h("button", { class: t === tone ? "on" : "", onclick: () => { tone = t; paint(); } }, t)));
  const root = h("div", { class: "wr" },
    h("div", { class: "wr-hd" }, h("div", {}, h("h2", {}, "writing tools"), h("p", { class: "muted" }, "Check how likely a piece of writing is to be AI generated, or rewrite it.")), tabs),
    h("div", { class: "wr-box" }, area, h("div", { class: "wr-ft" }, count, h("span", { class: "wr-bar" }, bar))),
    toneRow, go, out);
  body.append(root);

  const words = () => area.value.trim().split(/\s+/).filter(Boolean).length;
  area.oninput = () => { const n = words(); count.textContent = `${n} word${n === 1 ? "" : "s"}`; bar.style.width = Math.min(100, n / 4) + "%"; };

  function paint() {
    tabs.replaceChildren(...[["detect", "detector"], ["rewrite", "rewrite"]].map(([m, l]) =>
      h("button", { class: m === mode ? "on" : "", onclick: () => { mode = m; out.replaceChildren(); paint(); } }, l)));
    toneRow.hidden = mode !== "rewrite";
    [...toneRow.children].forEach((b) => b.classList.toggle("on", b.textContent === tone));
    go.textContent = busy ? "working" : mode === "detect" ? "check this writing" : `make it ${tone}`;
    go.disabled = busy;
  }

  const card = (...k) => h("div", { class: "wr-card" }, ...k);

  go.onclick = async () => {
    if (busy) return;
    busy = true; paint();
    out.replaceChildren(h("p", { class: "muted" }, "reading it carefully"));
    try {
      const r = await api("writing", { mode, text: area.value, tone });
      if (mode === "detect") {
        out.replaceChildren(
          card(h("div", { class: "wr-score" }, h("b", {}, r.score + "%"), h("div", {}, h("b", {}, r.verdict || ""), h("small", {}, "estimated chance this was written by AI"))),
            h("span", { class: "wr-meter" }, h("i", { style: `width:${r.score}%` })), h("p", {}, r.summary || "")),
          ...(r.signals?.length ? [card(h("h4", {}, "what stood out"), h("ul", {}, r.signals.map((s) => h("li", {}, s))))] : []),
          ...(r.flagged?.length ? [card(h("h4", {}, "passages"), ...r.flagged.map((f) => h("blockquote", {}, f.quote, h("small", {}, f.why))))] : []),
          h("p", { class: "wr-note" }, "This is an estimate. No detector is reliable, and clear human writing is often flagged. Do not treat it as proof."));
      } else {
        const copy = h("button", { class: "opt", onclick: () => { navigator.clipboard?.writeText(r.text); copy.textContent = "copied"; } }, "copy");
        const use = h("button", { class: "opt", onclick: () => { area.value = r.text; area.oninput(); } }, "use as input");
        out.replaceChildren(card(h("p", { class: "wr-text" }, r.text), h("div", { class: "opts" }, copy, use)),
          ...(r.changes?.length ? [card(h("h4", {}, "what changed"), h("ul", {}, r.changes.map((s) => h("li", {}, s))))] : []));
      }
    } catch (e) { out.replaceChildren(h("p", { class: "wr-err" }, e.message)); }
    busy = false; paint();
  };
  paint();
}
