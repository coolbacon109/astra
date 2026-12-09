// Assistant: a Claude/Gemini style chat on OpenRouter models.
// Auto mode lets a small model pick the right model per message. The writing tools (AI detector, rewrite)
// live in the composer's tools menu. Screen sharing attaches a screenshot to every message you send.
import { h, api, icon, store } from "./util.js";

const TONES = ["Clearer", "Simpler", "More formal", "More casual", "Shorter"];
const SUGGEST = [
  ["Explain something", "Explain how DNS works in simple terms"],
  ["Help me write", "Help me write a short, friendly email asking for a deadline extension"],
  ["Debug code", "Why does my JavaScript fetch return a Promise instead of the data?"],
  ["Plan my day", "Plan a focused 3 hour study session with breaks"],
];

const load = () => { try { return JSON.parse(store.get("ai", "[]")); } catch { return []; } };
const save = (c) => store.set("ai", JSON.stringify(c.slice(0, 40)));
const uid = () => Math.random().toString(36).slice(2, 9);

// A small, safe Markdown renderer (no HTML, no links). Returns DOM nodes.
function inline(t) {
  const out = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let last = 0, m;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index));
    const s = m[0];
    out.push(s[0] === "`" ? h("code", {}, s.slice(1, -1)) : s.startsWith("**") ? h("strong", {}, s.slice(2, -2)) : h("em", {}, s.slice(1, -1)));
    last = m.index + s.length;
  }
  if (last < t.length) out.push(t.slice(last));
  return out;
}
function md(text) {
  const nodes = [];
  const parts = text.split(/```/);
  parts.forEach((part, i) => {
    if (i % 2) {
      const nl = part.indexOf("\n");
      const lang = nl >= 0 ? part.slice(0, nl).trim() : "";
      const code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, "");
      const copy = h("button", { class: "ai-cp", onclick: () => { navigator.clipboard?.writeText(code); copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1200); } }, "Copy");
      nodes.push(h("div", { class: "ai-code" }, h("div", { class: "ai-code-hd" }, h("span", {}, lang || "Code"), copy), h("pre", {}, h("code", {}, code))));
      return;
    }
    let list = null;
    const flush = () => { list = null; };
    for (const raw of part.split("\n")) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { flush(); continue; }
      if ((m = line.match(/^(#{1,4})\s+(.*)/))) { flush(); nodes.push(h("h" + Math.min(4, m[1].length + 2), {}, inline(m[2]))); continue; }
      if ((m = line.match(/^\s*([-*]|\d+[.)])\s+(.*)/))) {
        const tag = /\d/.test(m[1]) ? "ol" : "ul";
        if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag, {}); nodes.push(list); }
        list.append(h("li", {}, inline(m[2])));
        continue;
      }
      flush();
      nodes.push(h("p", {}, inline(line)));
    }
  });
  return nodes;
}

export function ai(body, session, arg) {
  let convos = load();
  let cur = store.get("ai-cur", "");
  let tool = null, tone = "Clearer";
  let model = store.get("ai-model", "auto");
  let models = [];
  api("ai/models").then((r) => { models = r.models || []; if (!models.some((m) => m.id === model) && model !== "auto") model = "auto"; paintTools(); }).catch(() => {});
  let busy = false, ctl = null, live = null;
  let stream = null; // { video, track }
  // How many messages are left today. Free accounts have a daily limit; pro accounts don't.
  const useEl = h("span", { class: "ai-use" });
  // The usage card in the bottom left of the sidebar: how many messages are used, how many are left, and when they come back.
  let usage = null;
  const useCard = h("div", { class: "ai-meter", "aria-live": "polite" });
  const left = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
  function paintMeter() {
    if (!usage) { useCard.replaceChildren(); return; }
    const pro = usage.plan === "pro";
    const unlimited = usage.limit === null || usage.limit === undefined;
    const pct = unlimited ? 100 : Math.min(100, Math.round((usage.used / usage.limit) * 100));
    const bar = h("div", { class: "ai-bar" + (!unlimited && pct >= 90 ? " hot" : "") + (pro ? " pro" : ""), role: "progressbar", "aria-valuemin": 0, "aria-valuemax": unlimited ? 0 : usage.limit, "aria-valuenow": usage.used, "aria-label": "Messages used today" }, h("i", { style: `width:${unlimited ? 100 : Math.max(2, pct)}%` }));
    useCard.replaceChildren(...[
      h("div", { class: "ai-meter-top" }, h("b", {}, pro ? "Pro" : "Free plan"), h("small", {}, unlimited ? "No limit" : `${usage.remaining} left`)),
      bar,
      h("small", { class: "muted" }, unlimited ? `${usage.used} messages today` : `${usage.used} of ${usage.limit} used today`),
      unlimited ? null : h("small", { class: "muted" }, `Resets in ${left(usage.resetsAt - (Date.now() - usage.skew))}`),
      pro ? null : h("button", { type: "button", class: "ai-upgrade", onclick: async () => (await import("./wm.js")).openApp("pro") }, icon("pro"), "Get Pro")].filter(Boolean));
  }
  const showUse = (u) => {
    if (u && typeof u === "object") usage = { ...u, skew: Date.now() - (u.now || Date.now()) };
    else if (u === "pro" && usage) usage.plan = "pro";
    else if (typeof u === "string" && usage) { const [n, l] = u.split("/").map(Number); usage.used = n; usage.limit = l; usage.remaining = Math.max(0, l - n); }
    useEl.textContent = usage ? (usage.plan === "pro" ? "Pro: no limit" : `${usage.used} of ${usage.limit} messages used today`) : "";
    paintMeter();
  };
  api("usage").then(showUse).catch(() => {});
  setInterval(() => { if (!useCard.isConnected) return; paintMeter(); }, 60000);
  let pip = null;

  const find = () => convos.find((c) => c.id === cur);
  const ready = () => session.config.ai !== false;

  // Pictures the person attaches: from the paperclip, a paste, or a drop. They are shrunk first so they send quickly.
  const MAXPICS = 3;
  let pics = [];                 // full size, kept only in memory, sent with the next message
  const fullPics = new WeakMap(); // message -> its pictures, so Retry can send them again
  const fileIn = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, "aria-label": "Attach pictures" });
  const picRow = h("div", { class: "ai-pics", hidden: true });
  async function shrink(file, max = 1280, q = 0.82) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    let out = c.toDataURL("image/jpeg", q);
    if (out.length > 1200000) out = c.toDataURL("image/jpeg", 0.55);
    return out;
  }
  async function addPics(files) {
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    for (const f of list) {
      if (pics.length >= MAXPICS) { toast("Up to " + MAXPICS + " pictures per message."); break; }
      try { pics.push({ full: await shrink(f), thumb: await shrink(f, 120, 0.7) }); } catch { toast("That picture couldn't be read."); }
    }
    paintPics();
  }
  const imageFiles = (e) => [...(e.clipboardData?.files || e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
  function paintPics() {
    const row = (r) => { r.hidden = !pics.length; r.replaceChildren(...pics.map((p, i) => h("span", { class: "ai-pic" }, h("img", { src: p.thumb, alt: "Attached picture " + (i + 1) }),
      h("button", { type: "button", "aria-label": "Remove picture", onclick: () => { pics.splice(i, 1); paintPics(); } }, icon("close"))))); };
    row(picRow);
    if (pipPics) row(pipPics);
    if (pipSend) pipSend.disabled = !busy && !pipIn?.value.trim() && !pics.length;
    send.disabled = false;
  }
  fileIn.onchange = () => { addPics(fileIn.files); fileIn.value = ""; };

  const side = h("aside", { class: "ai-side" });
  const log = h("div", { class: "ai-log" });
  const area = h("textarea", { class: "ai-in", rows: 1, "aria-label": "Message" });
  const chips = h("div", { class: "ai-chips" });
  const send = h("button", { class: "ai-send", "aria-label": "Send" }, icon("send"));
  const menu = h("div", { class: "ai-menu", hidden: true });
  const modelMenu = h("div", { class: "ai-menu ai-models", hidden: true });
  const modelBtn = h("button", { class: "ai-pill", type: "button" });
  const shareBtn = h("button", { class: "ai-pill", type: "button", title: "Send a screenshot with every message" }, icon("desktop"), h("span", {}, "Share screen"));
  const attachBtn = h("button", { class: "ai-tool", type: "button", "aria-label": "Attach pictures", title: "Attach pictures", onclick: () => fileIn.click() }, icon("attach"));
  const plus = h("button", { class: "ai-tool", type: "button", "aria-label": "Tools" }, icon("add"));
  const toneRow = h("div", { class: "ai-tones", hidden: true }, TONES.map((t) => h("button", { type: "button", class: t === tone ? "on" : "", onclick: () => { tone = t; paintTools(); } }, t)));
  const preview = h("div", { class: "ai-share", hidden: true });
  const title = h("b", {}, "New chat");
  const root = h("div", { class: "ai" }, side,
    h("section", { class: "ai-main" },
      h("header", { class: "ai-top" },
        h("button", { class: "ai-ic", "aria-label": "Chats", onclick: () => root.classList.toggle("noside") }, icon("sidebar")),
        title, h("span", { class: "grow" }), modelBtn),
      h("div", { class: "ai-scroll" }, log),
      h("div", { class: "ai-dock" },
        preview,
        h("form", { class: "ai-box", onsubmit: (e) => { e.preventDefault(); submit(); } },
          chips, picRow, area, fileIn,
          h("div", { class: "ai-row" }, plus, attachBtn, shareBtn, toneRow, h("span", { class: "grow" }), send),
          menu),
        h("small", { class: "ai-fine" }, "Astra can be wrong. Check anything important. ", useEl)),
      modelMenu));
  body.append(root);
  area.addEventListener("paste", (e) => { const f = imageFiles(e); if (f.length) { e.preventDefault(); addPics(f); } });
  root.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === "file")) { e.preventDefault(); root.classList.add("drop"); } });
  root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("drop"); });
  root.addEventListener("drop", (e) => { root.classList.remove("drop"); const f = imageFiles(e); if (f.length) { e.preventDefault(); addPics(f); } });

  // Conversations -------------------------------------------------
  function newChat() {
    const c = { id: uid(), title: "New chat", msgs: [] };
    convos.unshift(c); cur = c.id; store.set("ai-cur", cur); save(convos); paintAll(); area.focus();
  }
  function paintSide() {
    side.replaceChildren(
      h("button", { class: "ai-new", onclick: newChat }, icon("add"), "New chat"),
      h("small", { class: "ai-cap" }, "Recent"),
      h("div", { class: "ai-list" }, convos.filter((c) => c.msgs.length).map((c) =>
        h("div", { class: "ai-item" + (c.id === cur ? " on" : "") },
          h("button", { onclick: () => { if (busy) return; cur = c.id; store.set("ai-cur", cur); paintAll(); } }, c.title),
          h("button", { class: "ai-del", "aria-label": "Delete chat", onclick: () => { convos = convos.filter((x) => x !== c); if (cur === c.id) cur = ""; save(convos); if (!cur) newChat(); else paintAll(); } }, icon("trash"))))), useCard);
  }

  // Messages -------------------------------------------------------
  const greet = () => { const hr = new Date().getHours(); return hr < 5 ? "Up late" : hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening"; };
  function hero() {
    return h("div", { class: "ai-hero" },
      h("span", { class: "ai-mark" }, icon("logo")),
      h("h1", {}, `${greet()}, ${session.user?.name || "there"}`),
      h("p", {}, ready() ? "What can I help with?" : "The assistant needs an OpenRouter key on the server. Add OPENROUTER_API_KEY to a .env file next to server.js, then restart."),
      ready() ? h("div", { class: "ai-sug" }, SUGGEST.map(([a, q]) => h("button", { onclick: () => { area.value = q; grow(); submit(); } }, a))) : null);
  }
  function card(...k) { return h("div", { class: "ai-card" }, ...k); }
  function toolCard(m) {
    const r = m.data;
    if (m.kind === "slides") {
      const dl = h("button", { type: "button", class: "ai-act", onclick: async () => {
        try {
          if (!window.PptxGenJS) {
            toast("Loading PowerPoint exporter...");
            await new Promise((ok, no) => {
              const sc = h("script", { src: "/vendor/pptxgen/pptxgen.bundle.js", onload: ok, onerror: no });
              document.head.append(sc);
            });
          }
          const pptx = new window.PptxGenJS();
          pptx.layout = "LAYOUT_16x9";
          const cover = pptx.addSlide();
          cover.background = { color: "0b0f1a" };
          cover.addText(r.title || "Presentation", { x: 0.8, y: 2.2, w: 8.4, h: 1.2, fontSize: 34, bold: true, color: "f8fafc", align: "center" });
          if (r.subtitle) cover.addText(r.subtitle, { x: 1.2, y: 3.4, w: 7.6, h: 0.8, fontSize: 16, color: "94a3b8", align: "center" });
          for (const sl of (r.slides || [])) {
            const slide = pptx.addSlide();
            slide.background = { color: "0b0f1a" };
            slide.addText(sl.title || "", { x: 0.7, y: 0.75, w: 8.6, h: 0.7, fontSize: 24, bold: true, color: "f8fafc" });
            const bullets = (Array.isArray(sl.bullets) ? sl.bullets : []).map((b) => ({ text: String(b), options: { bullet: true, color: "cbd5e1", fontSize: 16, breakLine: true } }));
            if (bullets.length) slide.addText(bullets, { x: 0.7, y: 1.65, w: 8.6, h: 3.4, valign: "top" });
            if (sl.notes) slide.addNotes(String(sl.notes));
          }
          const fn = (r.title || "presentation").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "presentation";
          await pptx.writeFile({ fileName: fn + ".pptx" });
          toast("Downloaded .pptx!");
        } catch { toast("Failed to export .pptx"); }
      } }, icon("copy"), h("span", {}, "Download .pptx"));
      return h("div", { class: "ai-tool-out" },
        card(h("h4", {}, r.title || "Presentation"), r.subtitle ? h("p", {}, r.subtitle) : null, h("div", { class: "ai-acts" }, dl)),
        ...(r.slides || []).map((sl, i) => card(h("h4", {}, `${i + 1}. ${sl.title}`), h("ul", {}, (sl.bullets || []).map((b) => h("li", {}, b))))));
    }
    if (m.kind === "detect") return h("div", { class: "ai-tool-out" },
      card(h("div", { class: "ai-score" }, h("b", {}, r.score + "%"), h("div", {}, h("strong", {}, (r.verdict || "").replace(/^./, (c) => c.toUpperCase())), h("small", {}, "Estimated chance this was written by AI"))),
        h("span", { class: "ai-meter" }, h("i", { style: `width:${r.score}%` })), h("p", {}, r.summary || "")),
      ...(r.signals?.length ? [card(h("h4", {}, "What stood out"), h("ul", {}, r.signals.map((s) => h("li", {}, s))))] : []),
      ...(r.flagged?.length ? [card(h("h4", {}, "Passages"), ...r.flagged.map((f) => h("blockquote", {}, f.quote, h("small", {}, f.why))))] : []),
      h("p", { class: "ai-note" }, "This is an estimate. No detector is reliable, and clear human writing is often flagged. Do not treat it as proof."));
    return h("div", { class: "ai-tool-out" },
      card(h("div", { class: "ai-rw" }, r.text), h("div", { class: "ai-acts" }, copyBtn(r.text))),
      ...(r.changes?.length ? [card(h("h4", {}, "What changed"), h("ul", {}, r.changes.map((s) => h("li", {}, s))))] : []));
  }
  function copyBtn(text) {
    const b = h("button", { class: "ai-act", title: "Copy" }, icon("copy"), h("span", {}, "Copy"));
    b.onclick = () => { navigator.clipboard?.writeText(text); b.lastChild.textContent = "Copied"; setTimeout(() => (b.lastChild.textContent = "Copy"), 1200); };
    return b;
  }
  function noteBtn(text) {
    const b = h("button", { class: "ai-act", title: "Save to Notes" }, icon("notes"), h("span", {}, "Save to Notes"));
    b.onclick = async () => { (await import("./notes.js")).saveNote(session.user.name, text); b.lastChild.textContent = "Saved"; setTimeout(() => (b.lastChild.textContent = "Save to Notes"), 1400); };
    return b;
  }
  function msgNode(m, last) {
    if (m.role === "user") return h("div", { class: "ai-m user" }, h("div", { class: "ai-bub" }, m.pics?.length ? h("div", { class: "ai-pics sent" }, m.pics.map((t) => h("span", { class: "ai-pic" }, h("img", { src: t, alt: "Attached picture" })))) : null, m.shot ? h("small", { class: "ai-shot" }, icon("desktop"), "Screenshot attached") : null, m.tool ? h("small", { class: "ai-shot" }, m.tool) : null, m.content));
    const el = h("div", { class: "ai-m bot" }, h("span", { class: "ai-av" }, icon("logo")),
      h("div", { class: "ai-body" }, m.kind ? toolCard(m) : md(m.content),
        m.err ? null : h("div", { class: "ai-acts" }, copyBtn(m.kind ? (m.data.text || m.content) : m.content), noteBtn(m.kind ? (m.data.text || m.content) : m.content),
          last && !m.kind ? h("button", { class: "ai-act", onclick: regen }, icon("retry"), h("span", {}, "Retry")) : null,
          m.model ? h("small", { class: "ai-model" }, m.model) : null)));
    if (m.err) el.classList.add("err");
    return el;
  }
  function paintLog() {
    const c = find();
    title.textContent = c && c.msgs.length ? c.title : "New chat";
    if (!c || !c.msgs.length) { log.replaceChildren(hero()); log.parentElement.classList.add("empty"); return; }
    log.parentElement.classList.remove("empty");
    log.replaceChildren(...c.msgs.map((m, i) => msgNode(m, i === c.msgs.length - 1)));
    log.parentElement.scrollTop = log.parentElement.scrollHeight;
  }
  function paintAll() { paintSide(); paintLog(); paintTools(); }

  // Composer --------------------------------------------------------
  function grow() { area.style.height = "auto"; area.style.height = Math.min(180, area.scrollHeight) + "px"; send.disabled = !busy && !area.value.trim(); }
  area.oninput = grow;
  area.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } };

  function paintTools() {
    const tLabel = tool === "detect" ? "AI detector" : tool === "rewrite" ? "Rewrite" : tool === "slides" ? "Slides / PPT" : "";
    const tIcon = tool === "detect" ? "scan" : tool === "slides" ? "ai" : "rewrite";
    chips.replaceChildren(...(tool ? [h("span", { class: "ai-chip" }, icon(tIcon), tLabel,
      h("button", { type: "button", "aria-label": "Remove tool", onclick: () => { tool = null; paintTools(); } }, icon("close")))] : []));
    toneRow.hidden = tool !== "rewrite";
    [...toneRow.children].forEach((b) => b.classList.toggle("on", b.textContent === tone));
    area.placeholder = tool === "detect" ? "Paste the writing to check (40 words or more)" : tool === "rewrite" ? "Paste the writing to rewrite" : tool === "slides" ? "Enter a topic for your PowerPoint deck..." : stream ? "Ask about your screen" : "Message Astra";
    const label = model === "auto" ? "Auto" : (models.find((m) => m.id === model)?.name || model).replace(/^.*\//, "");
    modelBtn.replaceChildren(h("span", {}, label), icon("right"));
    modelBtn.querySelector("svg").style.transform = "rotate(90deg)";
    shareBtn.classList.toggle("on", !!stream);
    shareBtn.lastChild.textContent = stream ? "Sharing" : "Share screen";
    send.replaceChildren(icon(busy ? "stop" : "send"));
    send.classList.toggle("stop", busy);
    grow();
  }
  plus.onclick = (e) => {
    e.stopPropagation();
    modelMenu.hidden = true;
    menu.hidden = !menu.hidden;
    if (menu.hidden) return;
    const row = (ic, t, d, fn) => h("button", { type: "button", onclick: () => { tool = fn; menu.hidden = true; paintTools(); area.focus(); } }, icon(ic), h("span", {}, h("b", {}, t), h("small", {}, d)));
    menu.replaceChildren(h("small", { class: "ai-cap" }, "Tools"),
      row("ai", "Slides / PPT", "Generate a PowerPoint (.pptx) deck", "slides"),
      row("scan", "AI detector", "Estimate if writing was AI generated", "detect"),
      row("rewrite", "Rewrite", "Make it clearer, simpler, shorter and more", "rewrite"));
  };
  modelBtn.onclick = async (e) => {
    e.stopPropagation();
    menu.hidden = true;
    modelMenu.hidden = !modelMenu.hidden;
    if (modelMenu.hidden) return;
    const paint = () => modelMenu.replaceChildren(
      h("small", { class: "ai-cap" }, "Model"),
      ...[{ id: "auto", name: "Auto (Best AI)", note: "Picks the fastest, best AI per task" }, ...models.slice(0, 14).map((m) => ({ id: m.id, name: m.name, note: m.note || (m.vision ? "Understands images" : "") }))].map((m) =>
        h("button", { type: "button", class: m.id === model ? "on" : "", onclick: () => { model = m.id; store.set("ai-model", model); modelMenu.hidden = true; paintTools(); } },
          h("span", {}, h("b", {}, m.name), m.note ? h("small", {}, m.note) : null), m.id === model ? icon("check") : null)));
    paint();
    if (!models.length) { try { models = (await api("ai/models")).models || []; paint(); paintTools(); } catch {} }
  };
  root.addEventListener("click", () => { menu.hidden = true; modelMenu.hidden = true; });

  // Screen sharing --------------------------------------------------
  // The screen itself is never shown (you already see it). Sharing is a small status chip, and the pop out is a tiny
  // prompt box that stays on top of other windows, so you can ask about whatever you are looking at.
  let pipOut = null, pipIn = null;
  const closePip = () => { try { pip?.close(); } catch {} pip = null; pipOut = null; pipIn = null; pipSend = null; pipPics = null; };
  function paintShare() {
    preview.hidden = !stream;
    if (!stream) { preview.replaceChildren(); return; }
    const pop = window.documentPictureInPicture ? h("button", { type: "button", class: "ai-act", onclick: pip ? closePip : popOut }, pip ? "Bring back" : "Pop out prompt") : null;
    preview.replaceChildren(h("span", { class: "ai-live" }, "Sharing your screen"), h("small", {}, "A screenshot goes with every message"), h("span", { class: "grow" }), pop, h("button", { type: "button", class: "ai-act", onclick: stopShare }, "Stop"));
  }
  // The pop out is a small chat: your last question and the answer, a message box, and quick questions.
  const QUICK = ["What is on my screen?", "Explain this", "Summarize this", "Help me fix this"];
  function pipSync() {
    if (!pipOut) return;
    const c = find(), list = c ? c.msgs.filter((x) => !x.err || x.role === "assistant").slice(-2) : [];
    const last = list.at(-1);
    const nodes = [];
    for (const m of list) {
      if (m.role === "user") nodes.push(h("div", { class: "pu" }, m.content));
      else nodes.push(h("div", { class: "pa" + (m.err ? " err" : "") }, m.kind ? m.content : md(m.content), m.model ? h("small", {}, m.model) : null));
    }
    if (busy && live && (!last || last.role === "user" || live.content)) nodes.push(h("div", { class: "pa" }, live.content ? md(live.content) : h("span", { class: "think" }, "Thinking")));
    pipOut.classList.toggle("empty", !nodes.length);
    pipOut.replaceChildren(...(nodes.length ? nodes : [h("div", { class: "pe" }, h("b", {}, "Ask about your screen"), h("small", {}, "Each question sends a fresh screenshot."),
      h("div", { class: "pq" }, QUICK.map((q) => h("button", { type: "button", onclick: () => pipAsk(q) }, q))))]));
    pipOut.scrollTop = pipOut.scrollHeight;
    if (pipSend) { pipSend.replaceChildren(icon(busy ? "stop" : "send")); pipSend.disabled = !busy && !pipIn?.value.trim() && !pics.length; }
  }
  function pipAsk(t) { if (busy || (!t.trim() && !pics.length)) return; if (pipIn) { pipIn.value = ""; pipIn.style.height = "auto"; } area.value = t.trim(); grow(); submit(); }
  let pipSend = null, pipPics = null;
  async function popOut() {
    try {
      pip = await window.documentPictureInPicture.requestWindow({ width: 420, height: 520 });
      const d = pip.document;
      d.head.append(h("meta", { charset: "utf-8" }), h("title", {}, "Astra"), h("link", { rel: "stylesheet", href: "/css/fonts.css" }));
      const st = d.createElement("style");
      st.textContent = `*{box-sizing:border-box}html,body{height:100%}body{margin:0;background:#0f0f11;color:#f2f2f4;font:14px/1.5 "DM Sans",system-ui,sans-serif;display:grid;grid-template-rows:auto 1fr auto;gap:0}
        header{display:flex;align-items:center;gap:8px;padding:12px 14px 8px}header .mk{width:18px;height:18px;color:#fff;fill:#fff}header b{font:700 14px "Poppins","DM Sans",sans-serif}
        header .live{display:inline-flex;align-items:center;gap:6px;margin-left:4px;color:#9a9aa2;font-size:12px}header .live::before{content:"";width:7px;height:7px;border-radius:50%;background:#fff;animation:p 1.4s infinite}@keyframes p{50%{opacity:.3}}
        header .sp{flex:1}header button{border:0;border-radius:999px;background:#2a2a2d;color:#e8e8ec;font:600 12px inherit;padding:6px 12px;cursor:pointer}header button:hover{background:#3a3a3e}
        .o{overflow:auto;padding:4px 14px 10px;display:flex;flex-direction:column;gap:12px}.o.empty{justify-content:center}
        .pu{align-self:flex-end;max-width:88%;padding:8px 14px;border-radius:18px 18px 4px 18px;background:#2a2a2d;white-space:pre-wrap;word-break:break-word}
        .pa{color:#ececf0;word-break:break-word}.pa.err{color:#ff9b9b}.pa small{display:block;margin-top:4px;color:#6f6f78;font-size:11.5px}
        .pa p{margin:0 0 10px}.pa ul,.pa ol{margin:0 0 10px;padding-left:20px}.pa h3,.pa h4,.pa h5{margin:12px 0 4px}
        .pa code{padding:1px 5px;border-radius:5px;background:#2a2a2d;font:12.5px ui-monospace,Consolas,monospace}
        .ai-code{margin:0 0 10px;border-radius:10px;background:#050506;overflow:hidden}.ai-code-hd{display:flex;justify-content:space-between;align-items:center;padding:4px 6px 4px 12px;background:#1d1d20;font-size:11.5px;color:#a2a2aa}
        .ai-cp{border:0;background:none;color:inherit;font:inherit;padding:3px 8px;border-radius:999px;cursor:pointer}.ai-cp:hover{background:#333}
        .ai-code pre{margin:0;padding:10px 12px;overflow:auto}.ai-code code{background:none;padding:0;font-size:12.5px}
        .think{color:#8e8e96;animation:p 1.2s infinite}
        .pe{display:grid;justify-items:center;gap:6px;text-align:center}.pe b{font:700 18px "Poppins","DM Sans",sans-serif}.pe small{color:#8e8e96}
        .pq{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:10px}.pq button{border:0;border-radius:999px;background:#242427;color:#e8e8ec;font:500 12.5px inherit;padding:7px 12px;cursor:pointer}.pq button:hover{background:#333}
        .pz{display:grid;gap:6px}.ai-pics{display:flex;gap:6px;margin:0 12px;flex-wrap:wrap}.ai-pics[hidden]{display:none}.ai-pic{position:relative;display:inline-block}.ai-pic img{width:54px;height:54px;object-fit:cover;border-radius:10px;display:block;background:#242427}.ai-pic button{position:absolute;top:-6px;right:-6px;width:20px;height:20px;border:0;border-radius:50%;background:#fff;color:#0a0a0a;display:grid;place-items:center;padding:0;cursor:pointer}.ai-pic button svg{width:12px;height:12px}form button.at{background:#2e2e32;color:#e8e8ec}form{display:flex;gap:6px;align-items:flex-end;margin:0 12px 12px;background:#242427;border-radius:24px;padding:6px 6px 6px 16px}form:focus-within{box-shadow:0 0 0 1px #fff3}
        textarea{flex:1;resize:none;border:0;outline:0;background:none;color:#fff;font:inherit;max-height:110px;padding:6px 0}textarea::placeholder{color:#7d7d86}
        form button{flex:none;width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:50%;background:#fff;color:#0a0a0a;cursor:pointer}form button:disabled{background:#3a3a3e;color:#777;cursor:default}form button svg{width:19px;height:19px;fill:currentColor}`;
      d.head.append(st);
      const mark = icon("logo"); mark.classList.add("mk");
      const stopBtn = h("button", { type: "button", onclick: stopShare }, "Stop sharing");
      const back = h("button", { type: "button", onclick: closePip }, "Bring back");
      pipOut = h("div", { class: "o" });
      pipIn = h("textarea", { rows: 1, placeholder: "Message Astra" });
      pipSend = h("button", { type: "submit", "aria-label": "Send" }, icon("send"));
      pipPics = h("div", { class: "ai-pics", hidden: true });
      const pipFile = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
      pipFile.onchange = () => { addPics(pipFile.files); pipFile.value = ""; };
      const pipAttach = h("button", { type: "button", class: "at", "aria-label": "Attach pictures", title: "Attach pictures", onclick: () => pipFile.click() }, icon("attach"));
      const form = h("form", {}, pipAttach, pipIn, pipSend, pipFile);
      d.body.append(h("header", {}, mark, h("b", {}, "Astra"), h("span", { class: "live" }, "Sharing"), h("span", { class: "sp" }), back, stopBtn), pipOut, h("div", { class: "pz" }, pipPics, form));
      pipIn.addEventListener("paste", (e) => { const f = imageFiles(e); if (f.length) { e.preventDefault(); addPics(f); } });
      d.body.addEventListener("dragover", (e) => e.preventDefault());
      d.body.addEventListener("drop", (e) => { const f = imageFiles(e); if (f.length) { e.preventDefault(); addPics(f); } });
      form.onsubmit = (e) => { e.preventDefault(); if (busy) return ctl?.abort(); pipAsk(pipIn.value); };
      pipIn.oninput = () => { pipIn.style.height = "auto"; pipIn.style.height = Math.min(110, pipIn.scrollHeight) + "px"; pipSync(); };
      pipIn.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
      pip.addEventListener("pagehide", () => { pip = null; pipOut = null; pipIn = null; pipSend = null; pipPics = null; paintShare(); });
      pipIn.focus(); pipSync(); paintShare(); paintPics();
    } catch { pip = null; }
  }
  function stopShare() {
    closePip();
    stream?.track.stop(); stream?.video.remove(); stream = null;
    paintShare(); paintTools();
  }
  shareBtn.onclick = async () => {
    if (stream) return stopShare();
    if (!navigator.mediaDevices?.getDisplayMedia) { toast("This browser cannot share the screen."); return; }
    try {
      const ms = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      const video = h("video", { muted: true, playsinline: true, autoplay: true, style: "position:absolute;width:2px;height:2px;opacity:0;pointer-events:none" });
      root.append(video);
      video.srcObject = ms; video.muted = true; await video.play().catch(() => {});
      const track = ms.getVideoTracks()[0];
      track.addEventListener("ended", stopShare);
      stream = { video, track };
      paintShare(); paintTools();
    } catch { /* cancelled */ }
  };
  function snap() {
    if (!stream || !stream.video.videoWidth) return null;
    const v = stream.video, k = Math.min(1, 1280 / v.videoWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.6);
  }
  function toast(t) { const el = h("div", { class: "ai-toast" }, t); root.append(el); setTimeout(() => el.remove(), 2600); }

  // Sending ---------------------------------------------------------
  const history = (c) => c.msgs.filter((m) => !m.err).map((m) => ({ role: m.role, content: m.content }));
  async function submit() {
    if (busy) { ctl?.abort(); return; }
    const sent = pics.slice();
    const text = area.value.trim() || (sent.length ? (sent.length > 1 ? "What do these pictures show?" : "What is in this picture?") : "");
    if (!text) return;
    if (!ready()) { toast("Add an OpenRouter key on the server first."); return; }
    let c = find();
    if (!c) { newChat(); c = find(); }
    area.value = ""; grow();
    const t = tool; tool = null;
    if (t) {
      const label = t === "detect" ? "AI detector" : t === "slides" ? "Slides / PPT" : "Rewrite: " + tone;
      c.msgs.push({ role: "user", content: text, tool: label });
      if (c.msgs.length === 1) c.title = (t === "detect" ? "AI check: " : t === "slides" ? "Slides: " : "Rewrite: ") + text.slice(0, 36);
      busy = true; paintAll();
      const wait = h("div", { class: "ai-m bot" }, h("span", { class: "ai-av" }, icon("logo")), h("div", { class: "ai-body" }, h("p", { class: "ai-think" }, t === "slides" ? "Building slides" : "Reading it carefully")));
      log.append(wait); log.parentElement.scrollTop = 1e9;
      try {
        if (t === "slides") {
          const r = await api("ai/slides", { topic: text, count: 8 });
          if (r.usage) { usage = { ...r.usage, skew: Date.now() - (r.usage.now || Date.now()) }; paintMeter(); }
          c.msgs.push({ role: "assistant", kind: "slides", data: r.deck, content: `Generated ${r.deck?.slides?.length || 0} slides for "${r.deck?.title || text}".` });
        } else {
          const r = await api("writing", { mode: t, text, tone: tone.toLowerCase() });
          c.msgs.push({ role: "assistant", kind: t, data: r, content: t === "detect" ? `AI detector: ${r.score}% likely AI. ${r.summary || ""}` : r.text });
        }
      } catch (e) { c.msgs.push({ role: "assistant", content: e.message, err: true }); }
      busy = false; save(convos); paintAll();
      return;
    }
    const shot = snap();
    const msg = { role: "user", content: text, shot: !!shot };
    if (sent.length) { msg.pics = sent.map((p) => p.thumb); fullPics.set(msg, sent.map((p) => p.full)); pics = []; paintPics(); }
    c.msgs.push(msg);
    if (c.msgs.length === 1) c.title = text.slice(0, 40);
    await run(c, shot);
  }
  async function run(c, shot) {
    busy = true; paintAll();
    const bot = { role: "assistant", content: "" };
    live = bot;
    const body = h("div", { class: "ai-body" }, h("p", { class: "ai-think" }, "Thinking"));
    const wrap = h("div", { class: "ai-m bot" }, h("span", { class: "ai-av" }, icon("logo")), body);
    log.append(wrap); log.parentElement.scrollTop = 1e9;
    ctl = new AbortController();
    let raf = 0;
    const draw = () => { raf = 0; body.replaceChildren(...md(bot.content)); const s = log.parentElement; if (s.scrollHeight - s.scrollTop - s.clientHeight < 140) s.scrollTop = s.scrollHeight; };
    try {
      const lastUser = [...c.msgs].reverse().find((m) => m.role === "user");
      const images = (lastUser && fullPics.get(lastUser)) || [];
      // A model that can't see pictures is swapped for Auto, which picks one that can.
      const sendModel = images.length && model !== "auto" && !models.find((m) => m.id === model)?.vision ? "auto" : model;
      const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({ messages: history(c), model: sendModel, image: shot || undefined, images: images.length ? images : undefined }) });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Request failed."); }
      const mid = res.headers.get("x-model"), kind = res.headers.get("x-kind");
      if (res.headers.get("x-usage")) showUse(res.headers.get("x-usage"));
      if (mid) bot.model = (kind && kind !== "chosen" ? "Auto: " : "") + (models.find((m) => m.id === mid)?.name || mid.replace(/:free$/, "").replace(/^.*\//, ""));
      const rd = res.body.getReader(), dec = new TextDecoder();
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        bot.content += dec.decode(value, { stream: true });
        if (!raf) raf = requestAnimationFrame(draw);
        pipSync();
      }
    } catch (e) {
      if (e.name === "AbortError") { if (!bot.content) bot.content = "Stopped."; }
      else { bot.content = e.message || "Something went wrong."; bot.err = true; }
    }
    if (raf) cancelAnimationFrame(raf);
    if (bot.content.trim()) c.msgs.push(bot);
    busy = false; ctl = null; live = null; save(convos); paintAll(); pipSync();
  }
  async function regen() {
    const c = find();
    if (!c || busy) return;
    while (c.msgs.length && c.msgs[c.msgs.length - 1].role === "assistant") c.msgs.pop();
    if (!c.msgs.length) return;
    await run(c, snap());
  }

  // Start ----------------------------------------------------------
  if (!find()) { if (convos.length && convos[0].msgs.length === 0) cur = convos[0].id; else { convos.unshift({ id: uid(), title: "New chat", msgs: [] }); cur = convos[0].id; } store.set("ai-cur", cur); }
  paintAll();
  if (innerWidth < 760) root.classList.add("noside");
  new MutationObserver(() => { if (!root.isConnected) { stopShare(); ctl?.abort(); } }).observe(document.body, { childList: true, subtree: true });
  // Other apps can start a chat with a question, e.g. the browser's "ask Astra" button.
  const entry = { open(a) { if (a?.prompt) { newChat(); area.value = String(a.prompt).slice(0, 4000); grow(); submit(); } } };
  if (arg?.prompt) entry.open(arg);
  return entry;
}
