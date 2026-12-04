// A card where the admin can paste a free API key without touching any files.
import { h, api } from "./util.js";

const SERVICES = {
  youtube: { title: "Add a backup search", what: "If YouTube Music stops answering, an official YouTube key keeps search working.", where: "In Google Cloud Console: make a project, enable “YouTube Data API v3”, then create an API key under Credentials. It's free, with about 100 searches a day." },
  tmdb: { title: "Add new releases and trailers", what: "Big artwork, today's popular films, ratings and trailers.", where: "Make a free account at themoviedb.org, then copy the API key from Settings → API." },
};

export function setupCard(service, session, done) {
  const info = SERVICES[service];
  const card = h("div", { class: "setup" }, h("h4", {}, info.title), h("p", {}, info.what));
  if (!session.user.admin) { card.append(h("p", { class: "muted" }, "Ask the admin of this AstraOS to switch it on.")); return card; }
  const input = h("input", { class: "field", type: "password", placeholder: "Paste the API key", "aria-label": "API key for " + service, autocomplete: "off" });
  const err = h("p", { class: "err", role: "alert" });
  const go = h("button", { class: "btn" }, "Save key");
  card.append(h("p", { class: "muted" }, info.where), h("form", { onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return (err.textContent = "Paste a key first.");
    go.disabled = true; err.textContent = "Checking the key…";
    try { Object.assign(session.config, await api("settings", { service, key: input.value.trim() })); done(); }
    catch (ex) { err.textContent = ex.message; go.disabled = false; }
  } }, input, go), err);
  return card;
}
