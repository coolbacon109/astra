// Shared pieces of the Movies and Anime apps: banner, rows, title pages and the video screen.
import { h, icon, store, morph, reduce } from "./util.js";
import { embed } from "./embed.js";
import { tilt } from "./ui.js";

export const plain = (html) => new DOMParser().parseFromString(String(Array.isArray(html) ? html[0] : html || "").replace(/<br\s*\/?>/gi, "\n"), "text/html").body.textContent.trim();
export const bg = (src) => (src ? `background-image:url("${encodeURI(src).replace(/"/g, "%22")}")` : null);
export const picture = (src) => h("img", { src: src || "", alt: "", loading: "lazy", onerror: (e) => (e.target.style.visibility = "hidden") });

// Saved titles, kept per user in this browser.
export function shelfStore(name) {
  const read = () => { try { const v = JSON.parse(store.get(name, "[]")); return Array.isArray(v) ? v : []; } catch { return []; } };
  const has = (it) => read().some((x) => x.key === it.key);
  return {
    read, has,
    toggle(it) { store.set(name, JSON.stringify(has(it) ? read().filter((x) => x.key !== it.key) : [it, ...read()].slice(0, 60))); },
    push(it) { store.set(name, JSON.stringify([it, ...read().filter((x) => x.key !== it.key)].slice(0, 20))); },
  };
}

export function listButton(shelf, item, onChange) {
  const b = h("button", { type: "button", class: "st-btn ghost" });
  const draw = () => b.replaceChildren(icon(shelf.has(item) ? "check" : "plus"), shelf.has(item) ? "In my list" : "My list");
  b.onclick = (e) => { e.stopPropagation(); shelf.toggle(item); draw(); onChange?.(); };
  draw();
  return b;
}

// A row that scrolls sideways, with arrows.
export function row(title, work, render, opts = {}) {
  const track = h("div", { class: "st-track" }, Array.from({ length: 8 }, () => h("i", { class: "st-skel" })));
  const move = (d) => track.scrollBy({ left: d * track.clientWidth * .85, behavior: reduce ? "auto" : "smooth" });
  const el = h("section", { class: "st-row " + (opts.cls || "") }, h("h3", {}, title), h("div", { class: "st-rail" },
    h("button", { type: "button", class: "st-arrow l", "aria-label": "Scroll left", onclick: () => move(-1) }, icon("back")), track,
    h("button", { type: "button", class: "st-arrow r", "aria-label": "Scroll right", onclick: () => move(1) }, icon("fwd"))));
  Promise.resolve(work).then((items) => {
    if (!items.length) return el.remove();
    track.replaceChildren(...items.map(render));
  }).catch(() => track.replaceChildren(h("p", { class: "st-note" }, "Couldn't load this row. Check your connection and reopen the app.")));
  return el;
}

// The big rotating banner at the top.
export function banner(slides, render) {
  const el = h("div", { class: "st-hero loading" }), dots = h("div", { class: "st-dots" });
  let items = [], i = 0, held = false, timer;
  function show(n) {
    i = (n + items.length) % items.length;
    el.querySelector(".st-slide")?.classList.add("out");
    const slide = h("div", { class: "st-slide" }, render(items[i]));
    el.insertBefore(slide, dots);
    for (const old of el.querySelectorAll(".st-slide.out")) setTimeout(() => old.remove(), reduce ? 0 : 700);
    [...dots.children].forEach((d, k) => d.classList.toggle("on", k === i));
  }
  el.append(dots);
  el.onpointerenter = () => (held = true);
  el.onpointerleave = () => (held = false);
  el.onfocusin = () => (held = true);
  Promise.resolve(slides).then((list) => {
    if (!list.length) return el.remove();
    items = list.slice(0, 6);
    el.classList.remove("loading");
    dots.append(...items.map((_, k) => h("button", { type: "button", "aria-label": "Show title " + (k + 1), onclick: () => show(k) })));
    show(0);
    if (!reduce) timer = setInterval(() => (el.isConnected ? !held && el.offsetParent && show(i + 1) : clearInterval(timer)), 7000);
  }).catch(() => el.remove());
  return el;
}

export const hoverCard = (el) => tilt(el);

// Top navigation, a scrolling page, and layers that open above it.
export function streamShell(body, { kind, brand, tabs, placeholder, page, search, corner }) {
  const main = h("div", { class: "st-main" });
  const nav = h("div", { class: "st-tabs" });
  const input = h("input", { type: "search", placeholder, "aria-label": placeholder });
  const root = h("div", { class: "st st-" + kind });
  const layers = [];
  let current = tabs[0][0];
  const closeTop = async (all) => {
    do {
      const l = layers.pop();
      if (!l) return;
      if (!all && l.from?.isConnected) await morph(l.el, l.from.getBoundingClientRect(), true);
      l.el.remove();
    } while (all);
    if (layers.length) layers.at(-1).el.hidden = false;
  };
  function layer(from, cls) {
    const content = h("div", {});
    const el = h("div", { class: "st-layer " + (cls || "") }, h("button", { type: "button", class: "st-back", onclick: () => closeTop() }, icon("back"), "Back"), content);
    if (layers.length) layers.at(-1).el.hidden = true; // also stops any video underneath from showing
    root.append(el);
    layers.push({ el, from });
    if (from) morph(el, from.getBoundingClientRect());
    return content;
  }
  function go(id) {
    closeTop(true);
    current = id;
    input.value = "";
    for (const b of nav.children) b.classList.toggle("on", b.dataset.id === id);
    main.replaceChildren(...page(id).filter(Boolean));
    main.scrollTop = 0;
  }
  nav.append(...tabs.map(([id, label]) => h("button", { type: "button", "data-id": id, onclick: () => go(id) }, label)));
  main.addEventListener("scroll", () => root.classList.toggle("scrolled", main.scrollTop > 30));
  root.append(h("header", { class: "st-top" }, h("button", { type: "button", class: "st-brand", onclick: () => go(tabs[0][0]) }, brand), nav,
    corner || null,
    h("form", { class: "st-search", onsubmit: (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return go(current);
      closeTop(true);
      for (const b of nav.children) b.classList.remove("on");
      main.replaceChildren(...search(q).filter(Boolean));
      main.scrollTop = 0;
    } }, icon("search"), input)), main);
  body.append(root);
  go(current);
  return {
    go, layer, refresh: () => current === "list" && !layers.length && go(current),
    // The video screen: a trailer or a free film, with nothing that can leave AstraOS.
    watch(title, src, from) { layer(from, "st-watch").append(h("h2", {}, title), embed(src, title, "st-video")); },
  };
}

// A grid that fills itself in.
export function grid(title, work, render, empty = "Nothing matched. Try another title.") {
  const box = h("div", { class: "st-grid" }, Array.from({ length: 12 }, () => h("i", { class: "st-skel" })));
  const el = h("section", { class: "st-page" }, title ? h("h3", {}, title) : null, box);
  Promise.resolve(work).then((items) => box.replaceChildren(...(items.length ? items.map(render) : [h("p", { class: "st-note" }, empty)])))
    .catch((e) => box.replaceChildren(h("p", { class: "st-note" }, e.status ? e.message : "Couldn't load that. Check your connection and try again.")));
  return el;
}
