// Plays YouTube songs without YouTube's embedded player.
// The embedded player is what shows "Sign in to confirm you're not a bot" and "video unavailable". Here the server asks
// YouTube for the song's plain audio address (the way phone and TV apps do), and streams it to the page's <audio> tag.
// Several app identities are tried in turn, because YouTube blocks them one at a time. The answer is remembered for a while.
import { Readable } from "node:stream";

const CLIENTS = [
  { name: "android_vr", ua: "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip", id: 28,
    ctx: { clientName: "ANDROID_VR", clientVersion: "1.62.27", deviceMake: "Oculus", deviceModel: "Quest 3", osName: "Android", osVersion: "12L", androidSdkVersion: 32 } },
  { name: "ios", ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)", id: 5,
    ctx: { clientName: "IOS", clientVersion: "20.10.4", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.2.22D82" } },
  { name: "tv_embedded", ua: "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version", id: 85,
    ctx: { clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER", clientVersion: "2.0" }, embed: true },
  { name: "android", ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip", id: 3,
    ctx: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 34, osName: "Android", osVersion: "14" } },
];

const BASE = () => process.env.YT_PLAYER_URL || "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const found = new Map(); // id -> { at, url, mime, length, ua, client }
const lastWorked = { name: "" };
const TTL = 25 * 60 * 1000;

async function ask(client, id, signal) {
  const body = { videoId: id, contentCheckOk: true, racyCheckOk: true, context: { client: { hl: "en", gl: "US", ...client.ctx } } };
  if (client.embed) body.context.thirdParty = { embedUrl: "https://www.youtube.com/" };
  const r = await fetch(BASE(), {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", "User-Agent": client.ua, "X-YouTube-Client-Name": String(client.id), "X-YouTube-Client-Version": client.ctx.clientVersion, Origin: "https://www.youtube.com" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const j = await r.json();
  const st = j.playabilityStatus?.status;
  if (st && st !== "OK") throw new Error((st || "?") + (j.playabilityStatus?.reason ? ": " + String(j.playabilityStatus.reason).slice(0, 80) : ""));
  const list = (j.streamingData?.adaptiveFormats || []).filter((f) => f.url && /^audio\//.test(f.mimeType || ""));
  if (!list.length) throw new Error("no direct audio address");
  // Prefer AAC in an mp4 container (plays everywhere), then Opus. A middle bitrate keeps starts quick.
  const rank = (f) => (/mp4/.test(f.mimeType) ? 0 : 1000) + Math.abs((f.bitrate || 0) - 130000) / 1000;
  const best = list.sort((a, b) => rank(a) - rank(b))[0];
  return { url: best.url, mime: best.mimeType.split(";")[0], length: Number(best.contentLength) || 0, ua: client.ua, client: client.name, duration: Number(j.videoDetails?.lengthSeconds) || 0 };
}

// Returns { url, mime, length, ua, client } or throws an Error whose message lists why each app identity failed.
export async function resolveAudio(id, { fresh = false } = {}) {
  const hit = found.get(id);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit;
  const why = [];
  const order = CLIENTS.slice().sort((a, b) => (b.name === lastWorked.name) - (a.name === lastWorked.name));
  for (const c of order) {
    try {
      const got = await ask(c, id, AbortSignal.timeout(4500));
      lastWorked.name = c.name;
      const val = { ...got, at: Date.now() };
      found.set(id, val);
      if (found.size > 300) found.delete(found.keys().next().value);
      return val;
    } catch (e) { why.push(c.name + ": " + (e.message || "failed")); }
  }
  throw new Error(why.join(" | "));
}

// Sends the audio to the browser, passing Range requests through so seeking works.
export async function pipeAudio(req, res, id) {
  for (const fresh of [false, true]) {
    const a = await resolveAudio(id, { fresh });
    const range = req.headers.range;
    const headers = { "User-Agent": a.ua, Origin: "https://www.youtube.com", Referer: "https://www.youtube.com/" };
    headers.Range = range || "bytes=0-";
    const ac = new AbortController();
    res.on("close", () => ac.abort());
    const r = await fetch(a.url, { headers, signal: ac.signal }).catch(() => null);
    if (!r || ![200, 206].includes(r.status)) { found.delete(id); if (!fresh) continue; throw new Error("The audio server answered " + (r ? r.status : "nothing")); }
    const out = { "Content-Type": a.mime, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" };
    for (const k of ["content-length", "content-range"]) if (r.headers.get(k)) out[k] = r.headers.get(k);
    res.writeHead(r.status === 200 && range ? 200 : r.status, out);
    if (!r.body) return res.end();
    Readable.fromWeb(r.body).on("error", () => res.destroy()).pipe(res);
    return;
  }
}

// A check the person can run: which app identities work right now from this computer.
export async function diagnose(id) {
  const out = [];
  for (const c of CLIENTS) {
    const t = Date.now();
    try { const g = await ask(c, id, AbortSignal.timeout(4500)); out.push({ client: c.name, ok: true, mime: g.mime, ms: Date.now() - t }); }
    catch (e) { out.push({ client: c.name, ok: false, error: e.message, ms: Date.now() - t }); }
  }
  return out;
}
