// Server side of the Web app's ad blocker. All proxied traffic leaves through the Wisp tunnel,
// so ad and tracker hosts are refused here, two ways: a short built-in list, and a filtering DNS.
import dns from "node:dns";
import net from "node:net";

const DOMAINS = [
  "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com", "googletagservices.com", "googletagmanager.com", "google-analytics.com",
  "amazon-adsystem.com", "adnxs.com", "adsrvr.org", "adform.net", "rubiconproject.com", "pubmatic.com", "openx.net", "criteo.com", "criteo.net", "casalemedia.com",
  "taboola.com", "outbrain.com", "mgid.com", "revcontent.com", "popads.net", "popcash.net", "propellerads.com", "exoclick.com", "juicyads.com", "adsterra.com",
  "scorecardresearch.com", "quantserve.com", "moatads.com", "adsafeprotected.com", "hotjar.com", "smartadserver.com", "sharethrough.com", "3lift.com", "bidswitch.net",
  "media.net", "yieldmo.com", "zedo.com", "serving-sys.com", "applovin.com", "unityads.unity3d.com", "ads-twitter.com", "static.ads-twitter.com", "ads.yahoo.com",
];
// Matches the domain itself and anything under it, but not look-alikes such as "notdoubleclick.net".
export const blockedHosts = DOMAINS.map((d) => new RegExp(`(^|\\.)${d.replaceAll(".", "\\.")}$`, "i"));

// AdGuard's public DNS answers 0.0.0.0 for ad and tracker names.
export const FILTER_DNS = ["94.140.14.14", "94.140.15.15"];

export function filteringLookup(servers = FILTER_DNS, system = async (host) => {
  // IPv4 first: many home networks have no working IPv6, and a dead address costs seconds before anything else is tried.
  try { return await dns.promises.lookup(host, { family: 4 }); } catch { return dns.promises.lookup(host); }
}) {
  const resolver = new dns.promises.Resolver({ timeout: 1200, tries: 1 });
  resolver.setServers(servers);
  // Some networks silently drop DNS sent to outside servers. The filter is tested once in the background at start and every ten
  // minutes after; until a test passes, normal DNS is used so no page waits on it. The built-in host list still blocks common ad names.
  let misses = 0, off = Infinity;
  const probe = async () => {
    try { await resolver.resolve4("example.com"); misses = 0; off = 0; }
    catch { off = Infinity; }
  };
  probe();
  setInterval(probe, 600000).unref();
  return async (host) => {
    if (net.isIP(host)) return host;
    if (off) return (await system(host)).address;
    let found;
    try { found = await resolver.resolve4(host); misses = 0; }
    catch (e) {
      if (e?.code === "ETIMEOUT" || e?.code === "ECONNREFUSED" || e?.code === "ETIMEDOUT" || e?.code === "EAI_AGAIN") { if (++misses >= 2) off = Infinity; }
      // Names that only have IPv6 addresses end up here too, and the normal lookup handles those.
      return (await system(host)).address;
    }
    const address = found.find((a) => a !== "0.0.0.0");
    if (!address) throw new Error("Blocked by the ad filter: " + host);
    return address;
  };
}
