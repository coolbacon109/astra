// One service worker for both proxy engines. It only touches proxy URLs;
// everything else (the desktop, the API, chat) goes straight to the network.
// Each engine starts on its own. If one breaks, the other still works, and the page is told why.
const problem = { scram: "", uv: "" };
const say = (e) => String((e && (e.stack || e.message)) || e).split("\n").slice(0, 3).join(" ").slice(0, 300);
let scram = false, uv = null;
try {
  importScripts("/controller/controller.sw.js");
  scram = typeof $scramjetController?.shouldRoute === "function";
  if (!scram) problem.scram = "Scramjet's worker file loaded but didn't start.";
} catch (e) { problem.scram = say(e); }
try {
  importScripts("/uv/uv.bundle.js", "/uv/uv.config.js");
  importScripts(self.__uv$config.sw);
  uv = new UVServiceWorker();
} catch (e) { problem.uv = say(e); }

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  if (e.data === "astra:status") e.source?.postMessage({ astra: "status", ...problem });
  // A page loaded with a hard refresh has no worker attached; this takes it over without a reload.
  else if (e.data === "astra:claim") e.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  if (uv && url.pathname.startsWith(self.__uv$config.prefix)) {
    event.respondWith(uv.fetch(event));
  } else if (scram && $scramjetController.shouldRoute(event)) {
    event.respondWith($scramjetController.route(event));
  }
});
