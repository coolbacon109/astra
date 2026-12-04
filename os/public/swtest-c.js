importScripts("/uv/uv.bundle.js", "/uv/uv.config.js");
importScripts(self.__uv$config.sw);
new UVServiceWorker();
self.addEventListener("install", () => self.skipWaiting());
