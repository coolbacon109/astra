// Song search on YouTube Music. YouTube has no public API for it, so this asks the same
// address the music.youtube.com page uses. It needs no key, but YouTube can change it at any time.
const SONGS = "EgWKAQIIAWoMEA4QChADEAQQCRAF"; // the "Songs" filter: official releases

// Finds every object stored under a key, however deeply the page layout nests it.
function find(node, key, out = []) {
  if (Array.isArray(node)) for (const x of node) find(x, key, out);
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) k === key ? out.push(v) : find(v, key, out);
  return out;
}
const column = (item, i) => item.flexColumns?.[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
const pageType = (run) => find(run.navigationEndpoint, "pageType")[0] || "";

export function parseSongs(data) {
  const songs = new Map();
  for (const item of find(data, "musicResponsiveListItemRenderer")) {
    const id = item.playlistItemData?.videoId || find(item.overlay, "watchEndpoint")[0]?.videoId;
    const title = column(item, 0).map((r) => r.text).join("");
    if (!/^[\w-]{11}$/.test(id || "") || !title || songs.has(id)) continue;
    // The second line reads "Artist & Artist • Album • 3:45".
    const groups = [[]];
    for (const run of column(item, 1)) run.text.trim() === "•" ? groups.push([]) : groups.at(-1).push(run);
    const text = (g) => g.map((r) => r.text).join("").trim();
    if (groups.length > 1 && /^(song|video)$/i.test(text(groups[0]))) groups.shift();
    const runs = groups.flat();
    const named = runs.filter((r) => /ARTIST|USER_CHANNEL/.test(pageType(r))).map((r) => r.text);
    const time = runs.map((r) => r.text.trim()).find((t) => /^(\d+:)?\d{1,2}:\d\d$/.test(t)) || "";
    const picture = find(item.thumbnail, "thumbnails")[0]?.at(-1)?.url || "";
    songs.set(id, {
      id, title,
      artist: text(groups[0] || []),
      lead: named[0] || text(groups[0] || []),
      album: runs.find((r) => pageType(r).includes("ALBUM"))?.text || "",
      duration: time ? time.split(":").reduce((s, n) => s * 60 + Number(n), 0) : 0,
      art: picture.startsWith("https://") ? picture.replace(/=w\d+-h\d+/, "=w400-h400") : "",
    });
  }
  return [...songs.values()];
}

export const VIDEOS = "EgIQAQ=="; // the "Videos" filter: lyric videos and uploads, which usually allow embedding
export async function searchSongs(query, params = SONGS) {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const res = await fetch("https://music.youtube.com/youtubei/v1/search?prettyPrint=false", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://music.youtube.com", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0" },
    body: JSON.stringify({ context: { client: { clientName: "WEB_REMIX", clientVersion: `1.${day}.01.00`, hl: "en", gl: "US" } }, query, params }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error("YouTube Music answered " + res.status);
  return parseSongs(await res.json());
}
