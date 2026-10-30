# Union

*Universal Streaming Platform*

A Mac app that puts all your streaming services in one interface inspired by the Apple TV app. Search any show, see which of your services (and which countries) have it, see whether you'd need a VPN, browse seasons and episodes, and press **Play**: it opens on the real service and starts by itself. Press **Esc** and you're back in the app.

Built for *Reverse Engineering: Beyond the Original* (ACE, Dept. of CSE, Ramaiah Institute of Technology, 30 Oct 2026). See [CREDITS.md](CREDITS.md) for every project we learned from.

## Features
- Real posters, descriptions, cast, **seasons and episodes** (TMDB)
- **Where to watch** per service and per country: just the service logos when you can watch now, 🌍 needs VPN (with countries), ✕ not on your services, ₹ rent/buy
- **Ratings & reviews:** IMDb, Rotten Tomatoes and Letterboxd scores, plus popular Letterboxd reviews
- **My List:** ＋ on any card or details page; a tab that groups it by genre, platform, region, type or date added
- **Continue Watching** with the exact episode and minutes left, tracked from the player; a finished show leaves the row
- **Coming Soon:** new seasons, shows and movies with dates (IST) and a countdown
- **Search** with instant results, and **filters** (type, genre, service, only my services, with/without VPN) from the ☰ in the search box
- **Play** with no clicks on the service's site: picks your profile, opens the episode, skips intros. Follows your own service order, and skips services you're signed out of.
- **VPN, your choice:** use any VPN app (setup walks you through the free Proton VPN step by step; Union notices your country by itself), or NordVPN built in (about 150 countries, player only, Manual or Automatic: Play picks the country, connects, plays, and turns it off when you leave).
- **Home banner** changes daily: new releases on your services and what's trending today. **Coming Soon** lists only launches on your services.
- **Live:** Formula 1 sessions live now and up next (IST), Play opens FanCode.
- **Light / Dark / System** themes (Settings → Appearance)

## Run it (development)
You need Node.js and Python 3 (both already on this Mac).

```bash
npm install
```
```bash
npm start
```

The TMDB token is read from a private `.env` file the first time the app runs. Copy `.env.example` to `.env` and fill it in. `.env` is never committed.

> **Note:** castLabs' installer needs Node 22.12 or newer. With Node 20, `npm install` won't download the Electron app. Either install Node 22 LTS from nodejs.org, or download `electron-v44.9.3+wvcus-darwin-arm64.zip` from the [castLabs release](https://github.com/castlabs/electron-releases/releases/tag/v44.9.3%2Bwvcus), unzip it into `node_modules/electron/dist`, and put the text `Electron.app/Contents/MacOS/Electron` into `node_modules/electron/path.txt`.

In development mode, **Netflix and Prime Video won't play**, because they require a VMP-signed app. JioHotstar, Apple TV and FanCode may work. Everything else (browsing, search, filters, region badges, Live) works fully.

## Build the signed app (for Netflix and Prime)
1. Make a free castLabs EVS account (one time; it emails you a code):
   ```bash
   python3 -m castlabs_evs.account signup
   ```
2. Build. This VMP-signs the app, then ad-hoc code-signs it:
   ```bash
   npm run dist
   ```
3. Check the signature:
   ```bash
   npm run evs:verify
   ```
4. Open `dist/mac-arm64/Union.app`. The first time, macOS may block it: right-click → **Open**, or System Settings → Privacy & Security → **Open Anyway**.

## How it works
```
main.js                     app start, waits for Widevine (castLabs components.whenReady), IPC
preload.js                  safe bridge for the UI (no Node, no tokens in the UI)
src/services/tmdb.js        TMDB: search, details, seasons, providers (queued + cached on disk)
src/services/justwatch.js   JustWatch GraphQL: direct title/episode links and scores (ported from simple-justwatch-python-api)
src/services/region.js      watch now / needs VPN / not yours decision + country detection through the player's session
src/services/catalog.js     home rows, browse, filters
src/services/play.js        picks the service + exact URL for Play, in your service order
src/services/ratings.js     IMDb / Rotten Tomatoes (JustWatch) + Letterboxd rating and reviews
src/services/watchlist.js   My List (watchlist.json)
src/services/history.js     Continue Watching; progress.js tracks episode + position from the player
src/services/upcoming.js    Coming Soon dates
src/services/live.js        F1 schedule (Jolpica)
src/services/vpn.js         NordVPN servers, Manual/Automatic modes; proxyBridge.js is the local TLS proxy bridge
src/player/playerWindow.js  fullscreen player window, Esc/✕ to close, persistent logins
src/player/automation/*     per-service "recipes" (Netflix, Prime, JioHotstar, Apple TV, FanCode)
src/renderer/*              the interface (plain HTML/CSS/JS, no build step)
scripts/evs-sign.js         afterPack hook: EVS VMP signing, then ad-hoc codesign
```

## Ground rules
No DRM circumvention, no VPN-detection evasion, and no pirate sources. Streaming passwords are never handled: you log in on each service's own page. Your NordVPN service login is stored encrypted in the macOS Keychain.

This product uses the TMDB API but is not endorsed or certified by TMDB.
