# Credits: what Union is built on

Union is a reverse-engineering project. We studied how these open-source projects work, then rebuilt and combined their ideas, going "beyond the original" with one unified interface, region and VPN awareness, and Play with no clicks on the streaming site.

Licenses were checked on 29 Oct 2026 using the GitHub API (`gh api repos/<owner>/<repo>`).

| Project | License | What we took | Copied code or re-implemented? |
|---|---|---|---|
| [castlabs/electron-releases](https://github.com/castlabs/electron-releases) | MIT | **The engine.** Electron with Google's Widevine CDM (v44.9.3+wvcus). Startup pattern `components.whenReady()` before opening DRM windows. | Used as a dependency (unmodified) |
| [castLabs EVS](https://github.com/castlabs/electron-releases/wiki/EVS) | Free service | VMP signing (`castlabs_evs.vmp sign-pkg`), with the macOS rule "VMP-sign before code-signing" | Called from `scripts/evs-sign.js` |
| [hmmhmmhm/aka-browser](https://github.com/hmmhmmhm/aka-browser) | MIT | electron-builder setup (`electronDist` pointing at the castLabs binary), and an `afterPack` EVS hook that checks Python, castlabs-evs and the EVS account, then signs. Note from its code: don't bundle the CDM by hand; castLabs' component updater installs it. | Approach adapted; `scripts/evs-sign.js` written fresh in plain JS |
| [Alex313031/StreamDock](https://github.com/Alex313031/StreamDock) | MIT | Idea of a castLabs-based streaming viewer that automates the services' web players (auto-skip, binge mode across Apple TV, Netflix, Prime…) | Re-implemented (`src/player/automation/*`) |
| [Dreamlinerm/Netflix-Prime-Auto-Skip](https://github.com/Dreamlinerm/Netflix-Prime-Auto-Skip) | **GPL-3.0** | Knowledge of Netflix's `data-uia` button names (`player-skip-intro`, `player-skip-recap`, `player-skip-preplay`) and Prime's skip element | **No code copied** (GPL); facts re-implemented from scratch |
| [vijayalakshmik8/auto-skip-for-netflix-and-prime](https://github.com/vijayalakshmik8/auto-skip-for-netflix-and-prime) | No clear license | Reference for Hotstar intro/recap skipping | **No code copied**; idea only |
| [ferdium/ferdium-app](https://github.com/ferdium/ferdium-app) | Apache-2.0 | Per-service "recipes", one persistent session so logins are kept, and user-agent cleanup (strip `Electron/x`) | Re-implemented (`src/player`, `main.js`) |
| [efenow/watcharoo](https://github.com/efenow/watcharoo) | No license | Using TMDB `/{movie,tv}/{id}/watch/providers` for per-country availability | **No code copied**; approach only |
| [AlfreMK/watchwhere](https://github.com/AlfreMK/watchwhere) | MIT | Simple "change country → see platform" idea | Approach only |
| [Electronic-Mango/simple-justwatch-python-api](https://github.com/Electronic-Mango/simple-justwatch-python-api) | MIT | **Reverse-engineered JustWatch GraphQL API** (`https://apis.justwatch.com/graphql`): the `GetSearchTitles` / `GetTitleNode` queries, `externalIds.tmdbId`, and `offers[].standardWebURL` deep links | Queries ported to JavaScript and trimmed (`src/services/justwatch.js`); MIT notice in `THIRD_PARTY_LICENSES/` |
| [u61d/netflix-linux](https://github.com/u61d/netflix-linux) | MIT | Extra reference: castLabs Netflix app with profiles and auto-skip | Reference only |
| [jolpica/jolpica-f1](https://github.com/jolpica/jolpica-f1) | Apache-2.0 | Formula 1 schedule API (`https://api.jolpi.ca/ergast/f1/current.json`), the successor to Ergast | Used as a web API |
| [apify/proxy-chain](https://github.com/apify/proxy-chain) | Apache-2.0 | The idea of a local proxy bridge: Union's player talks to 127.0.0.1, and the bridge logs in to NordVPN's encrypted HTTPS proxies (`<server>.proxy.nordvpn.com:89`, ~150 countries) | Idea only; `src/services/proxyBridge.js` written from scratch |
| [NordVPN public server API](https://api.nordvpn.com/v1/servers/countries) | Public API | Country list and least-busy "proxy_ssl" server per country | Used as a web API |

## Data sources
- **TMDB** for images, descriptions, seasons, episodes and watch providers. *This product uses the TMDB API but is not endorsed or certified by TMDB.* TMDB's where-to-watch data is provided by JustWatch.
- **JustWatch** (unofficial GraphQL API) for direct links to each service's title or episode page. Requests are cached and kept low.
- **Jolpica-F1** for the F1 calendar.
- **F1 live timing** (`livetiming.formula1.com`, F1's own public timing feed, unofficial use, no login) for the Live banner: positions, gaps, tyres, laps, flags, weather.
- **OpenF1** ([openf1.org](https://openf1.org), CC BY-NC-SA 4.0, free historical data) for the F1 track outlines: one lap of car-location points from the last race at each circuit, cached. Non-commercial use.
- **MotoGP** (`api.motogp.pulselive.com`, the public feed behind motogp.com, unofficial use) for the MotoGP calendar, live timing and track outlines.
- **Open-Meteo** ([open-meteo.com](https://open-meteo.com), CC BY 4.0) for the weather at MotoGP circuits.
- **UFC live banner**: ESPN fight center (fighters, results, photos) and the official rankings from ufc.com, read live, not stored.
- **Event pictures** on the Live tiles: Formula 1 race-hub photos (media.formula1.com), MotoGP race-weekend photos (photos.motogp.com) and ESPN fighter photos (a.espncdn.com), loaded straight from those sites, not stored in Union.
- **Country flags on Windows**: the “Twemoji Country Flags” font from [talkjs/country-flag-emoji-polyfill](https://github.com/talkjs/country-flag-emoji-polyfill) (MIT); the flag artwork is Twemoji (CC BY 4.0). Used only by the Windows app, which has no flag emoji of its own.
- **Sport logos** (`src/renderer/assets/sports/`): the Formula 1, MotoGP and UFC logos are trademarks of their owners, taken from Wikimedia Commons (`F1.svg`, `MotoGP logo (2024).svg`, `UFC Logo.svg`) and cut down to a single colour. They're only used to label each sport's events.
- **ipapi.co / ipinfo.io / country.is** for "which country am I in?" detection.

## Explicitly NOT used
`Mikky1997/EZstream` and `LTMCEO/streaming` (Streambert). They pull video from unofficial or pirate sources.

## What we did NOT do
- No DRM circumvention: video only plays through castLabs' official Widevine CDM, on each service's own website, with your own subscription.
- No VPN-detection evasion: the VPN switch only turns on your own VPN or proxy. If a service blocks it, the app says so.
- No password handling: you type your logins into each service's official page.
- No Apple branding: the interface is inspired by the Apple TV app's style, and the name and logo are our own.
