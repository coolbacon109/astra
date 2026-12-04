# AstraOS

A desktop in the browser: accounts, chat, a web proxy (Scramjet and Ultraviolet), movies, anime, music and notes.

## Run it

You need Node.js 20 or newer.

```bash
npm install     # downloads the proxy engines
npm start       # then open http://localhost:6741
```

Opening `index.html` directly won't work. It has to run through the server.

**The first account created becomes the admin**, so make yours before sharing the link. The admin can add channels and delete any message.

## Settings (environment variables)

| Name | What it does |
| --- | --- |
| `PORT` | Port to listen on (default 6741) |
| `INVITE_CODE` | Only people with this code can create an account. Recommended. |
| `TMDB_KEY` | New movies, artwork and trailers in Movies (or paste the key inside the app) |
| `YOUTUBE_API_KEY` | Backup song search in Music (or paste the key inside the app) |
| `TRUST_PROXY=1` | Set when running behind nginx, Caddy or a host that adds HTTPS |
| `SECURE_COOKIE=1` | Send the login cookie over HTTPS only |

Mac/Linux: `INVITE_CODE=stardust npm start`
Windows PowerShell: `$env:INVITE_CODE="stardust"; npm start`

## Putting it online

- Use a host that runs a Node server and allows WebSockets. Static hosts (GitHub Pages, plain Netlify) can't run it.
- It needs HTTPS. Browsers only allow the proxy's service worker on HTTPS or localhost.
- Accounts and messages are saved in `data/db.json`. Keep that folder private and back it up. Hosts with temporary disks will erase it on restart.
- You're responsible for what goes through your proxy. Check your host's rules, and only use it on networks where you're allowed to.
- Proxied pages share AstraOS's web address, so a hostile page could try to act as the signed-in user. Don't reuse an important password here.

## Railway

Railway's [Acceptable Use Policy](https://railway.com/legal/fair-use) bans proxies, so AstraOS turns the web proxy off there. Everything else runs.
Add a volume mounted at `/data`, then set `DATA_DIR=/data`, `TRUST_PROXY=1`, `SECURE_COOKIE=1` and `INVITE_CODE`.

## Search keys (free, optional)

The admin can paste these inside the app, so no setup file or restart is needed. They are saved in `data/db.json` and never sent back to the browser.

- **Music** works without a key: it searches YouTube Music. A YouTube Data API v3 key is only a backup. If YouTube Music stops answering, the app offers a box to paste one.
- **Movies**: make a free account at themoviedb.org and copy the API key from Settings → API. Without it, Movies shows free classic films from Internet Archive.

## The apps

- **Web**: a launchpad with orbiting shortcuts, suggestions from your history and bookmarks, tabs, and a warp jump when a page opens. The settings button picks the search and proxy engines.
- **Ad blocker** (Web app only): the server refuses known ad hosts and uses AdGuard's filtering DNS (`adblock.js`; set `AD_BLOCK=0` to turn that off). The settings switch controls hiding ad boxes and skipping YouTube video ads on proxied pages. It cannot reach inside the YouTube player embedded in Music or Movies.
- **Music**: YouTube Music song search (an unofficial route with no public API, so YouTube can break it and its terms restrict automated access), liked songs, playlists, a queue and timed lyrics (from LRCLIB; the word sweep is estimated). YouTube pauses when you minimize the window and stops when you close it.
- **Movies**: full films are public ones on Internet Archive. New releases are trailers only.
- **Anime**: shows, details and trailers from AniList. Episode buttons open the official site in Web, through the proxy. Some sites block proxies or need a subscription.
- **Wallpapers**: in the clock tab at the top. Several react to the mouse and music, and any YouTube video can be used (muted and looped).

Embedded players, search results and images load straight from their own services. The Web app is the part that uses the proxy.

## Where things are

```
server.js          accounts, chat, files, proxy tunnel
ytmusic.js         YouTube Music song search
public/index.html  the page
public/css/        astra.css (desktop), apps.css (the apps)
public/js/core.js  lock screen, start tab, dock, quick settings
public/js/wm.js    windows
public/js/apps.js  app list (add new apps to APPS)
public/js/         browser.js + space.js (Web), music.js + player.js + sources.js + lyrics.js,
                   movies.js + anime.js + stream.js, chat.js, notes.js, wallpaper.js
public/sw.js       proxy service worker
public/media/      Silk wallpaper
```

## Shortcuts

`Ctrl/Cmd + K` opens Start. Arrow keys and Enter pick an app. Drag the bottom tab up or down. Click the clock tab at the top for wallpaper, accent colour and sign out. Drag a window to a screen edge to snap it. Right-click the desktop for a quick menu.
