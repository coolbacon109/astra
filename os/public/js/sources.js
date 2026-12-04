// Where songs come from: YouTube Music, with the official YouTube search as a backup if a key is saved.
import { api } from "./util.js";

const thumb = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
const track = (x) => ({ kind: "yt", id: x.id, title: x.title, artist: x.artist, lead: x.lead, duration: x.duration, art: x.art || thumb(x.id) });

export async function songSearch(q, session) {
  try { return (await api("music/search?q=" + encodeURIComponent(q))).items.map(track); }
  catch (e) {
    if (!session.config.youtube) throw e;
    const { items } = await api("yt/search?q=" + encodeURIComponent(q));
    return items.map((x) => track({ ...x, artist: x.author.replace(/ - Topic$/, "") }));
  }
}
