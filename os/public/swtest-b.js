importScripts("/scram/scramjet.all.js");
const { ScramjetServiceWorker } = $scramjetLoadWorker();
new ScramjetServiceWorker();
self.addEventListener("install", () => self.skipWaiting());
