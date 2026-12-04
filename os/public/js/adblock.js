// The page side of the ad blocker, in the style of uBlock Origin: hide ad boxes, and on
// YouTube skip video ads. It only reaches pages opened through the proxy, in the Web app.
const HIDE = [
  "ins.adsbygoogle", '[id^="google_ads_"]', '[id^="div-gpt-ad"]', ".ad-slot", ".adsbox", '[id^="taboola-"]', ".OUTBRAIN",
  "ytd-ad-slot-renderer", "ytd-rich-item-renderer:has(ytd-ad-slot-renderer)", "ytd-display-ad-renderer", "ytd-in-feed-ad-layout-renderer",
  "ytd-promoted-sparkles-web-renderer", "ytd-promoted-video-renderer", "#masthead-ad", "#player-ads", ".ytp-ad-overlay-container",
  'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
];
// One rule each, so a selector this browser doesn't know can't cancel the others.
const CSS = HIDE.map((s) => s + "{display:none!important}").join("\n");
const SKIP = ".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button";

function clean(doc, youtube) {
  if (!doc.getElementById("astra-adblock") && doc.documentElement) {
    const style = doc.createElement("style");
    style.id = "astra-adblock";
    style.textContent = CSS;
    doc.documentElement.append(style);
  }
  if (!youtube) return;
  const player = doc.querySelector(".html5-video-player");
  const video = player?.querySelector("video");
  if (!video) return;
  if (player.classList.contains("ad-showing")) {
    if (!video.muted) { video.muted = true; video.dataset.astraMuted = "1"; }
    if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = video.duration;
    doc.querySelector(SKIP)?.click();
  } else if (video.dataset.astraMuted) { video.muted = false; delete video.dataset.astraMuted; }
}

// Watches one proxied frame for as long as it is on the page.
export function guard(frame, address, enabled) {
  let seen = false;
  const timer = setInterval(() => {
    if (!frame.isConnected) { if (seen) clearInterval(timer); return; }
    seen = true;
    try {
      const doc = frame.contentDocument;
      if (!doc) return;
      if (!enabled()) return doc.getElementById("astra-adblock")?.remove();
      clean(doc, /(^|\.)youtube(-nocookie)?\.com$/.test(new URL(address()).hostname));
    } catch {}
  }, 300);
}
