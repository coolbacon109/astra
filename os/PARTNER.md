# Using AstraOS's proxy from another site (Astra v2)

AstraOS can lend its proxy to a site you own, so both use the same one. The site must be reachable from your visitors' browsers,
so this only helps once AstraOS runs at a public address (not `localhost`).

## On the AstraOS server

Add two lines to `.env` and restart:

    PARTNER_ORIGINS=https://dxastxra.rest
    PARTNER_TOKEN=a-long-random-secret-of-at-least-16-characters

Several sites can be listed in `PARTNER_ORIGINS`, separated by commas. With either line missing, nothing changes.

The token is sent from the partner's pages, so anyone who opens that site's code can read it. It keeps other sites out; it does not hide
the proxy from the partner's own visitors. The proxy still refuses private and local addresses, and requests are rate limited.

## On the partner site

1. Serve Scramjet 2's own browser files from the partner site (same pinned versions as AstraOS):
   `@mercuryworkshop/scramjet@2.0.67-alpha.2`, `@mercuryworkshop/scramjet-controller@0.0.14`.
2. Its service worker (`/sw.js`, scope `/`) is the same as AstraOS's `public/astra-sw.js`, minus the Ultraviolet part if you don't use it.
3. Start the controller with the transport pointed at AstraOS:

       const base = "https://YOUR-ASTRAOS-ADDRESS";
       const { default: T } = await import(base + "/astra-transport2.mjs");
       const transport = new T({
         base,
         token: "THE-SAME-SECRET",
         websocket: "wss://YOUR-ASTRAOS-ADDRESS/wisp/?token=THE-SAME-SECRET",
         mode: "server",   // or "libcurl" to use only the browser's own tunnel
       });
       const controller = new $scramjetController.Controller({ serviceworker, transport,
         config: { scramjetPath: "/scram/scramjet.js", wasmPath: "/scram/scramjet.wasm", injectPath: "/controller/controller.inject.js" } });
       await controller.wait();

Saved logins stay in each site's own browser storage; they are not shared between the two sites.
