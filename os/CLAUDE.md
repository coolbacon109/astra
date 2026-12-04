# AstraOS

A solo project: a browser desktop with accounts, Discord-like chat, a web proxy (Scramjet and Ultraviolet), movies, anime, music and notes. Work only inside this folder.

## Run
`npm install`, then `npm start`, open http://localhost:6741. No build step, plain ES modules. Node 20+.
`astra-preview.html` is a generated one-file demo with a mocked server. Its build script is not in this folder, so it goes stale after edits. Test against the real server.

## Layout
- `server.js`: auth (scrypt, HttpOnly cookie), chat (SSE), static files, proxy wiring, lyrics, YouTube search, TMDB, admin-only API key saving. Data in `data/db.json`.
- `adblock.js` (server): ad host list and filtering DNS for Wisp. `public/js/adblock.js`: ad hiding and YouTube ad skipping in proxied frames.
- `ytmusic.js`: song search through the unofficial YouTube Music endpoint (songs filter). Parser is written to tolerate layout changes.
- `public/js/core.js` lock screen, start tab, dock, top tab. `wm.js` windows. `desktop.js` right-click menu. `ui.js` shared effects.
- `apps.js` app registry. Web: `browser.js` (vertical-tab browser: shortcuts, history, find, zoom), `space.js` (new tab starfield). Music: `music.js`, `player.js`, `sources.js`, `lyrics.js`. Movies and Anime: `movies.js`, `anime.js`, `stream.js`. Also `chat.js`, `notes.js`, `wallpaper.js`, `setup.js`, `embed.js`, `util.js`.
- `public/css/astra.css` desktop styles, `apps.css` app styles.

## State
- Tested in a headless browser with outside services simulated: accounts, two-user chat, windows, Web launchpad and tabs, Music search, queue, playlists and lyrics, Movies, Anime, wallpapers, phone width.
- Never tested live: the proxy (packages were never installed), YouTube Music search, YouTube, SoundCloud, LRCLIB, AniList, TMDB, Internet Archive, Railway.

## Keep
- The fun look the owner likes: space theme, glows, springy morphing motion, the big clock, the ✦ logo, Unbounded and Manrope. The owner rejected a plain, flat redesign. "Better" means cooler and more playful, while staying consistent.
- Music works like a streaming app, Movies looks like a film streaming service, Anime like an anime streaming service. Use AstraOS names and no other company's logos.
- Silk video wallpaper, screen frame, bottom tab that morphs into Start, time-based greeting, windows morphing from icons.
- Inspired by meteorshower.space, but not a copy. No pages or tab disguises that imitate Google or other real sites.
- Nothing opens another website: links go to the Web app (proxy), embeds use `embed()` (sandboxed, no popups).
- Only official or freely licensed video sources.
- Music search shows real releases from YouTube Music. The owner rejected remix-heavy free sources (Audius, Internet Archive).
- Build user and outside data with `h()` (no innerHTML). Keep reduced-motion support.
- Proxy stays off on Railway (its Acceptable Use Policy bans proxies).

## Ideas for later
- Word-level lyric timing (LRCLIB is line-level; the sweep is estimated).
- SoundCloud search (check current API access rules).
