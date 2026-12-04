// The game catalog, and a check of which games actually answer. A game is kept only if its page loads, is a real web page
// with scripts or a canvas, and isn't an error or a "not found" page. Results are saved so the check isn't repeated each start.
import fs from "node:fs";
import path from "node:path";

export function gameDb({ root, dataDir, get }) {
  const catalogFile = path.join(root, "games-catalog.json");
  const healthFile = path.join(dataDir, "games-health.json");
  let catalog = { games: [] }, health = { checkedAt: 0, games: {} };
  try { catalog = JSON.parse(fs.readFileSync(catalogFile, "utf8")); } catch {}
  try { health = JSON.parse(fs.readFileSync(healthFile, "utf8")); } catch {}
  const byId = new Map(catalog.games.map((g) => [g.id + "|" + g.source, g]));
  const iconHosts = new Set(catalog.games.map((g) => { try { return new URL(g.icon).hostname; } catch { return ""; } }).filter(Boolean));
  const state = { running: false, done: 0, total: 0 };

  const compact = () => catalog.games.map((g) => ({ k: g.id + "|" + g.source, n: g.name, s: g.source, e: g.entry, i: g.icon ? 1 : 0, c: g.categories || [], a: g.ads ? 1 : 0 }));
  const iconOf = (k) => byId.get(k)?.icon || "";

  async function judge(g) {
    const t = Date.now();
    try {
      const r = await get(g.entry, 60000);
      const text = r.buf.toString("utf8", 0, 60000);
      const html = r.type.includes("html");
      const alive = html && r.buf.length > 250 && /<(script|canvas|iframe|embed|object)\b/i.test(text) && !/<title>[^<]*(404|not found|error)[^<]*<\/title>/i.test(text);
      return { ok: r.status >= 200 && r.status < 300 && alive, status: r.status, bytes: r.buf.length, ms: Date.now() - t };
    } catch (e) { return { ok: null, status: 0, error: String(e.code || e.message).slice(0, 60), ms: Date.now() - t }; }
  }

  async function check({ concurrency = 8, only } = {}) {
    if (state.running) return state;
    const list = catalog.games.filter((g) => !only || only(g));
    Object.assign(state, { running: true, done: 0, total: list.length });
    let i = 0;
    const worker = async () => {
      while (i < list.length) {
        const g = list[i++];
        health.games[g.id + "|" + g.source] = await judge(g);
        state.done++;
        if (state.done % 100 === 0) fs.writeFileSync(healthFile, JSON.stringify(health));
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    health.checkedAt = Date.now();
    fs.writeFileSync(healthFile, JSON.stringify(health));
    state.running = false;
    return state;
  }

  return { compact, iconOf, iconHosts, health: () => health, state, check, count: () => catalog.games.length };
}
