// Keeps the proxy's website logins in step with the server, so a login made on one computer works on the next.
// Scramjet 2 and Ultraviolet each keep their cookies in this browser's database; this copies them up and down.
import { api, store } from "./util.js";

const idb = (name, upgrade) => new Promise((ok, no) => {
  const r = indexedDB.open(name, 1);
  r.onupgradeneeded = () => upgrade(r.result);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

// Scramjet 2's controller saves one record: { updatedAt, cookies } where cookies is the jar as text. It reloads when told on this channel.
const scramDb = () => idb("__scramjet_controller", (d) => { if (!d.objectStoreNames.contains("state")) d.createObjectStore("state"); });
const goodScram = (v) => v && typeof v === "object" && typeof v.updatedAt === "number" && typeof v.cookies === "string";
const uvDb = () => idb("__op", (d) => { if (!d.objectStoreNames.contains("cookies")) { const s = d.createObjectStore("cookies", { keyPath: "id" }); s.createIndex("path", "path"); } });

async function readLocal() {
  const out = { scram: null, uv: null };
  try { const d = await scramDb(); const v = await req(d.transaction("state").objectStore("state").get("cookies")); d.close(); if (goodScram(v) && v.cookies) out.scram = JSON.stringify(v); } catch {}
  try {
    const d = await uvDb(); const all = await req(d.transaction("cookies").objectStore("cookies").getAll()); d.close();
    if (all.length) out.uv = all.map((c) => ({ ...c, set: c.set instanceof Date ? c.set.toISOString() : c.set }));
  } catch {}
  return out;
}

async function writeLocal(data) {
  let saved = null;
  try { saved = JSON.parse(data.scram || "null"); } catch {}
  // Logins saved by the old Scramjet have a different shape and can't be used, so they are skipped.
  if (goodScram(saved)) {
    const d = await scramDb(); const tx = d.transaction("state", "readwrite");
    const updatedAt = Math.max(Date.now(), saved.updatedAt);
    tx.objectStore("state").put({ updatedAt, cookies: saved.cookies }, "cookies");
    await new Promise((ok) => { tx.oncomplete = ok; tx.onerror = ok; }); d.close();
    // Tells the running proxy to load the new logins.
    try { const ch = new BroadcastChannel("__scramjet_controller_channel"); ch.postMessage({ updatedAt }); ch.close(); } catch {}
  }
  if (data.uv) {
    const d = await uvDb(); const tx = d.transaction("cookies", "readwrite"); const st = tx.objectStore("cookies");
    for (const c of data.uv) st.put({ ...c, set: c.set ? new Date(c.set) : new Date() });
    await new Promise((ok) => { tx.oncomplete = ok; tx.onerror = ok; }); d.close();
  }
}

let timer, last = "", started = false;
const stamp = () => Number(store.get("cookies:t", "0"));

export async function pull() {
  try {
    const remote = await api("proxy/cookies");
    if (remote.t > stamp() && (remote.scram || remote.uv)) { await writeLocal(remote); store.set("cookies:t", String(remote.t)); last = JSON.stringify(await readLocal()); return true; }
  } catch {}
  return false;
}

export async function push(force) {
  try {
    const local = await readLocal(), text = JSON.stringify(local);
    if (!force && text === last) return;
    const r = await api("proxy/cookies", local, "PUT");
    last = text; store.set("cookies:t", String(r.t || Date.now()));
  } catch {}
}

export async function forget() {
  last = ""; store.set("cookies:t", "0");
  // The running proxy keeps its copy until the page is reloaded; the saved copy is removed now.
  try { const d = await scramDb(); d.transaction("state", "readwrite").objectStore("state").delete("cookies"); d.close(); } catch {}
  try { const d = await uvDb(); d.transaction("cookies", "readwrite").objectStore("cookies").clear(); d.close(); } catch {}
  await api("proxy/cookies", {}, "PUT").catch(() => {});
}

// Called once the proxy has started. Pulls first, then saves changes every half minute and when the page is left.
export async function startSync() {
  if (started) return; started = true;
  if (store.get("cookiesync", "on") !== "on") return;
  await pull();
  last = JSON.stringify(await readLocal());
  timer = setInterval(() => store.get("cookiesync", "on") === "on" && push(), 30000);
  document.addEventListener("visibilitychange", () => { if (document.hidden && store.get("cookiesync", "on") === "on") push(); });
  addEventListener("pagehide", () => store.get("cookiesync", "on") === "on" && push());
}
