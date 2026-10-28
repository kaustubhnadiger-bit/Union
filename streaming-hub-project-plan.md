# Streaming Hub: Complete Project Plan & Handoff Document

> **Purpose of this file:** a complete, self-contained handoff for building a prototype in **Claude Code**. It contains:
> 1. Project summary & context (the competition, the deadline, the owner)
> 2. Hard boundaries (what we will and will NOT build)
> 3. Full feature requirements (every niche feature the owner asked for)
> 4. Reverse-engineering sources (which GitHub repos, what we take from each)
> 5. Technical architecture & detailed build spec (file structure, APIs, code approach)
> 6. Step-by-step build phases with acceptance criteria
> 7. What the owner must provide (checklist)
> 8. Testing, demo plan, risks & fallbacks
> 9. **The full chat history between the owner and Claude, verbatim**
>
> **Note for Claude Code:** the owner is a **beginner**. Explain things simply, step by step, and avoid jargon (or explain it the first time it's used). Items marked **⚠️ VERIFY** are things that were not confirmed during planning. Check them against the live source (repo, docs, or website) before relying on them.

---

## 0. Quick status (as of Wed 28 Oct 2026, 17:34 IST)

- **Nothing has been built yet.** Planning is done. (Updated 17:41 IST with the owner's services, VPN and the new "Live" feature. See §3.4, §3.5, §6.7, §6.11.)
- **Platform decided:** macOS desktop app (Electron). **Not a website.**
- **Owner's Mac:** **MacBook with Apple M2 Max (Apple Silicon → build for `arm64`)**. Use castLabs ECS arm64 builds; electron-builder `--arm64`; output folder will be `dist/mac-arm64`. **macOS 27.0.1** (build 26A434), confirmed 28 Oct 23:55 IST.
- **Tools already installed (checked 23:55 IST):** Node.js v20.17.0, npm, git 2.54.0, Python 3.11.3 (python.org build), GitHub CLI `gh` (logged in as `SAMURAI-75`).
  - ⚠️ Python's SSL certificates are **not installed** (HTTPS calls from Python fail with `CERTIFICATE_VERIFY_FAILED`). Fix before the EVS steps: run `/Applications/Python\ 3.11/Install\ Certificates.command`.
- **GitHub repo:** https://github.com/SAMURAI-75/Universal-Streaming-Platform (secrets stay in `.env`, which is git-ignored)
- **Demo titles:** ✅ chosen and checked against TMDB. See [DEMO-TITLES.md](DEMO-TITLES.md).
- **Netflix profile to auto-select:** **fouzan**
- **Owner's services:** **Netflix, JioHotstar ("hotstar"), Apple TV (formerly Apple TV+), FanCode**, plus **Prime Video borrowed from a friend** (friend's login).
- **Owner's VPN:** **NordVPN.**
- **New feature added:** **Live Now** section (FanCode live sports, e.g. F1 races): what's live right now + upcoming, with Play.
- **App name (from the TMDB application form):** **The Union**
- **TMDB credentials:** ✅ provided 23:45 IST (see §0.1)

### 0.1 🔒 Credentials & accounts (PRIVATE: never commit to git)

> **✅ Done 28 Oct 23:58 IST:** the real key and token now live **only** in the project's `.env` file (git-ignored, readable only by the owner). This plan file has them redacted so it can be pushed to GitHub. `.env.example` shows the format. **Never** commit them, put them in screenshots, or hard-code them in source. If they ever leak, regenerate them at themoviedb.org → Settings → API.

**TMDB (The Movie Database), app "The Union", Developer plan (free), type: Desktop Application**
```env
TMDB_API_KEY=<REDACTED: see .env>
TMDB_READ_ACCESS_TOKEN=<REDACTED: see .env>
```
- Use the **Read Access Token** as `Authorization: Bearer <token>` (v3 endpoints accept it). The **API key** (`?api_key=`) is the backup option.
- First thing to do in Claude Code: test it with `curl -H "Authorization: Bearer $TMDB_READ_ACCESS_TOKEN" https://api.themoviedb.org/3/authentication`. It should return `"success": true`.

**Owner's streaming services ("My services" defaults)**
| Service | Status | Login notes |
|---|---|---|
| Netflix | ✅ Owner has access | Owner logs in inside the app once. **Profile to auto-select: `fouzan`** (pre-fill this in Settings) |
| JioHotstar (owner calls it "hotstar") | ✅ Owner has access | Likely phone + OTP login |
| Apple TV (formerly Apple TV+) | ✅ Owner has access | Apple ID login; may ask for 2FA code |
| FanCode | ✅ Owner has access | Live sports (F1 etc.); likely phone + OTP; F1 needs an active F1 pass |
| Prime Video | ✅ Borrowed from a friend | First login will likely need the **friend's OTP/approval**, so the friend must be reachable |

**VPN:** NordVPN (owner's subscription). Manual mode works with no extra details. The in-app switch needs the **NordVPN service credentials** (Nord Account → NordVPN → "Set up NordVPN manually"). **Not yet provided.**

**Home country:** India (`IN`), ✅ confirmed by the owner 28 Oct 23:55 IST.

**Streaming passwords are NOT stored here or anywhere in the app.** The owner types them into each service's official login page inside the app.
- **Deadline:** competition is **Thu 30 Oct 2026, 1:45 PM IST**, LHC Seminar hall, Ramaiah Institute of Technology (Dept. of CSE, ACE club event "Reverse Engineering: Beyond the Original", teams of 3–4, CSE students only).
- **Target plan:** build tonight (28th) → sign/test/fix on the owner's Mac (29th) → dry run only on the morning of the 30th.
- **Open question the owner should resolve:** confirm with the event coordinators whether a pre-built prototype is allowed, or whether it's an on-the-spot challenge. The poster suggests it may be on-the-spot (single afternoon slot, Enigma/cipher imagery).

---

## 1. Project summary

**One-line pitch:** a Mac app that combines all your streaming services (Netflix, Prime Video, JioHotstar, Apple TV+, etc.) in one Apple-TV-style interface. You can search any show, see which services and countries have it, see whether you need a VPN, browse seasons and episodes, and press Play to watch inside the app, without touching the streaming service's website. Closing the player returns you to the app.

**Competition framing ("reverse engineering"):** we studied how existing open-source projects work and rebuilt and combined them, then went "beyond the original":
- How **aka-browser / StreamDock** play DRM-protected streaming inside an Electron app (castLabs Widevine + EVS signing)
- How **Watcharoo** finds per-country availability from TMDB
- How **JustWatch's** private GraphQL API exposes deep links (via the **simple-justwatch-python-api** project, which reverse-engineered it)
- How **Netflix-Prime-Auto-Skip** finds on-screen player buttons to automate playback
- How **Ferdium** keeps multiple web services and logins in one app

**"Beyond the original" additions:** a unified Apple-TV-like UI, region and VPN awareness with filters, "only my services" filtering, episode-level play with zero interaction on the streaming site, and an optional VPN switch.

**Suggested pitch line:** *"We reverse-engineered how aka-browser plays DRM video and how Watcharoo and JustWatch find regional availability, then merged them, going beyond the original with one unified interface, region-aware filters and a VPN switch."*

---

## 2. Hard boundaries (must follow)

These were agreed in the conversation and are **non-negotiable**:

1. **No DRM circumvention.** We do not break, strip, extract, or bypass Widevine or any DRM. Playback only happens through the official castLabs Widevine CDM in an EVS-signed app, against the services' own official websites, with the user's own logged-in subscription.
2. **No evading VPN/proxy detection.** The VPN feature only turns on the user's *own* VPN or proxy. If a service blocks the VPN (e.g., Netflix "proxy error"), the app shows a friendly message. We do **not** build anything to sneak past detection.
3. **No pirate sources.** Do NOT use or borrow from repos that pull video from unofficial sources (e.g., **EZstream** / vidsrc-style sources, **Streambert**). Judges will penalize this and it's illegal.
4. **The user logs in themselves.** The app never asks for, stores, or handles streaming passwords directly. The user types credentials into the official login page inside the app's player window. Cookies are kept in a persistent Electron session (like a normal browser).
5. **Respect licenses.** Copy code only from repos whose license allows it, and keep the license notices. For repos with no license or incompatible licenses (e.g., GPL if we don't want the whole project GPL), **re-implement the approach** rather than copying code. Credit everyone in `CREDITS.md`.
6. **No Apple branding.** The UI is *inspired by* the Apple TV app's style (layout, motion, glass effects). Do not use Apple logos, the "Apple TV" name, or Apple's artwork. Use our own app name.
7. **Positioning:** pitch the VPN as "region detection + optional VPN switch", not "unblock Netflix". Streaming services' terms don't allow VPN use. This is a personal prototype for a college demo.
8. **TMDB attribution** must be shown in the app (e.g., in Settings/About: "This product uses the TMDB API but is not endorsed or certified by TMDB", plus the TMDB logo per their guidelines).

---

## 3. Full feature requirements (from the owner)

The owner said: *"This is a prototype. I need you to make it work even if it's a bit choppy but it should prove the concept."*

### 3.1 Core
| # | Requirement | Notes |
|---|---|---|
| R1 | Log into streaming services (Netflix, Prime Video, Hotstar/JioHotstar, Apple TV+, etc.) inside the one app | One-time login per service, inside the in-app player window; remembered after |
| R2 | Access all desired shows in one app instead of going to different websites | Unified catalog via TMDB + JustWatch data |
| R3 | Show **which regions** a show can be viewed in | From TMDB watch providers (per country) |
| R4 | Show **whether a VPN is required** | "Needs VPN" if not available in home region on the user's services but available elsewhere |
| R5 | No separate Netflix/Prime app needed | Plays inside our app via their official web players |
| R6 | It must actually play something (prototype must prove playback) | castLabs ECS + EVS signing; test on the owner's Mac |

### 3.2 Niche features (owner's exact list)
| # | Requirement |
|---|---|
| N1 | UI should **resemble Apple TV+** (style-inspired, no Apple branding) |
| N2 | **Actual images and descriptions** of TV shows and movies |
| N3 | A **working search bar** |
| N4 | A proper list of **selectable seasons and episodes, with their descriptions** |
| N5 | Filter: **with VPN / without VPN** |
| N6 | Filter: **by streaming service** |
| N7 | Filter: **include only the services I have** |
| N8 | Separate filter for **genre** and for **type**: Movies / TV Shows / Documentary / Kids & Cartoons (and similar) |
| N9 | **Light and dark mode** choice |
| N10 | When you hit **Play** on a show or a specific episode, there should be **no interaction from the user on the streaming service's site**. It should just play the episode. |
| N11 | When you **close** the player, it goes **back to the app**, not to the streaming service's page |
| N12 | **VPN switch**: link a VPN and turn it on from inside the app ("it should be able to turn it on for you") |
| N13 | Must say **who it is based on**, which elements were taken, and give their GitHub repos, and **actually implement from their work** (it's reverse engineering) |

### 3.4 Live features (added 17:41 IST)
Owner's words: *"also include live stuff like fancode, it should show whats live now like a f1 race."*

| # | Requirement | Notes |
|---|---|---|
| L1 | A **"Live Now"** row/page showing events **live right now** (e.g., an F1 session) | Red "● LIVE" badge, event name, session (FP1/Quali/Race), elapsed time |
| L2 | **"Up next"** for upcoming live events, with countdowns shown in **IST** | e.g. "Mexico GP – Practice 1 · starts in 10h 15m" |
| L3 | **Play** on a live event opens it on **FanCode** in the player window (same zero-interaction rules as shows) | Best-effort automation: pick the live match/session and start playback |
| L4 | **Where-to-watch per country for live sports**, same ✅/🌍 idea | e.g., F1: India → FanCode ✅; USA → Apple TV 🌍 (Apple holds US F1 rights in 2026) |
| L5 | Live data should refresh automatically (e.g., every 60s on the Live page) | Cache to stay within free API rate limits |
| L6 | **Demo clock** (settings toggle) that simulates a time during the next F1 session | Nothing F1 is live at demo time (see §10), so this keeps the Live section "live" on stage. Must be clearly labelled "Demo mode" in the UI. |

### 3.5 Owner's services & accounts (added 17:41 IST)
| Service | Access | Notes |
|---|---|---|
| Netflix | Owner has access | If it's someone else's account, Netflix's household checks may prompt verification. Test early. |
| JioHotstar (owner says "hotstar") | Owner has access | Hotstar merged into **JioHotstar** in 2025. ⚠️ VERIFY current web domain and that it plays in Electron/Widevine. |
| Apple TV (formerly Apple TV+) | Owner has access | ⚠️ VERIFY current branding and that tv.apple.com plays in Electron/Widevine |
| Prime Video | **Borrowed from a friend** | The first login on the Mac will likely trigger an **OTP/approval to the friend's phone/email**, so the friend must be reachable during setup. Prime also limits concurrent streams. |
| FanCode | Owner has access | Live sports (F1 etc.). Watching F1 needs an active **F1 pass/plan** on FanCode. |
| NordVPN | Owner has a subscription | See §6.7 for in-app proxy (SOCKS5 + service credentials) and manual mode |

### 3.3 Agreed expectations / honest limitations (already told to the owner)
- **One-time login** per service is unavoidable (the user types it into the official page once).
- **"No interaction"** means no browsing or clicking on their site. The service's own video controls (pause, volume, seek) will still be visible, because it's their player.
- **"Play show"** should be reliable. **"Play exactly S2E5"** is best-effort: Netflix and Prime first, the others may be choppier.
- **Video quality** may be capped (often ≤720p) compared to Chrome or Safari.
- **Netflix is the strictest** service, both for playback in Electron and for VPN detection.
- Development builds **won't play Netflix/Prime**. A **packaged, EVS-VMP-signed build** is required.
- Real playback can **only be tested on the owner's Mac** with their logins.

---

## 4. Reverse-engineering sources (based-on repos)

| Repo | URL | What we take / learn | License (⚠️ VERIFY before copying) |
|---|---|---|---|
| castLabs Electron for Content Security (ECS) | https://github.com/castlabs/electron-releases | **The engine.** A fork of Electron with Google's Widevine CDM for DRM playback, including Verified Media Path (VMP). Use `components.whenReady()` before opening windows. Supports Windows and macOS fully. | MIT (stated in repo) |
| castLabs EVS wiki | https://github.com/castlabs/electron-releases/wiki/EVS | **Production VMP signing.** Free service, signup required. Python CLI `castlabs-evs`. On macOS, VMP-sign **BEFORE** code-signing. | n/a (service) |
| aka-browser | https://github.com/hmmhmmhm/aka-browser | Electron + castLabs + Widevine side-browser for Netflix/Disney+/Prime. Copy its **electron-builder + EVS signing setup** and packaging config. Its README notes Netflix rejects dev-mode signatures and needs a production build. | MIT (stated in README badge) |
| StreamDock | https://github.com/Alex313031/StreamDock (also old npm package `streamdock`; the author says don't use the npm version) | Streaming-service viewer on castLabs ECS + EVS. **Recap/intro auto-skip and "binge mode"** across Apple TV, Disney+, HBO Max, Hulu, Netflix, Paramount+, Peacock, Prime Video. Learn its injection approach for **zero-interaction playback**. | ⚠️ VERIFY |
| Netflix-Prime-Auto-Skip | https://github.com/Dreamlinerm/Netflix-Prime-Auto-Skip | Browser extension that injects a script ("skipper.js") into Netflix, Prime, Disney+/Hotstar, etc. **Netflix player buttons are matched by `data-uia` attributes** (e.g., `player-skip-intro`, `player-skip-recap`, `player-skip-preplay`). Use this selector knowledge for auto-play and auto-skip. | ⚠️ VERIFY |
| auto-skip-for-netflix-and-prime | https://github.com/vijayalakshmik8/auto-skip-for-netflix-and-prime | Extra reference for **Indian services** (Netflix, Prime, JioCinema, Hotstar) intro/recap/next-episode skipping | ⚠️ VERIFY |
| Ferdium | https://github.com/ferdium/ferdium-app | Electron app combining many web services into one window. Learn: **persistent per-service sessions**, **user-agent cleanup** (so sites treat the app like Chrome), "recipe" style per-service config | Apache-2.0 |
| Watcharoo | https://github.com/efenow/watcharoo | Static React app using TMDB `GET /movie/{id}/watch/providers` and `GET /tv/{id}/watch/providers` for **per-country availability**; trending/popular rows | ⚠️ VERIFY |
| watchwhere | https://github.com/AlfreMK/watchwhere | Simpler TMDB web app: search, change country, see the platform. Good beginner reference. | ⚠️ VERIFY |
| simple-justwatch-python-api | https://github.com/Electronic-Mango/simple-justwatch-python-api | **Unofficial** JustWatch API using JustWatch's **private GraphQL** endpoint. Functions: `search`, `details`, `offers_for_countries` (offers per country, with deep links). We port its **GraphQL queries** to JavaScript to get **direct service links** (e.g., the Netflix title URL). This is the most "pure" reverse-engineering element. | ⚠️ VERIFY (could be GPL; if so, re-implement the queries ourselves rather than copying code) |
| netflix-linux (u61d) | https://github.com/u61d/netflix-linux | Another castLabs-based Netflix desktop app with multi-profile support, auto-skip and queue. Extra reference. | ⚠️ VERIFY |

### 4.1 Live-sports & VPN sources (added 17:41 IST)
| Source | URL | What we use it for | Notes |
|---|---|---|---|
| Jolpica-F1 API (successor of the Ergast F1 API) | https://api.jolpi.ca/ergast/f1/ | **F1 schedule** for the current season: every session (FP1–3, Sprint, Quali, Race) with UTC date/time → "Live now" / "Up next" | Free, no key, rate-limited (429 + Retry-After). Ergast shut down early 2025 and Jolpica is the drop-in replacement. Endpoint e.g. `GET /current.json` (⚠️ VERIFY exact path/shape). |
| OpenF1 | https://openf1.org (API: `https://api.openf1.org/v1/…`) | Optional extras: session info, results, weather | Historical data is free. **Live in-session access needs the paid Sponsor tier** (window ~30 min before to 30 min after a session), so don't depend on it for "live now". Use Jolpica's schedule + clock instead. |
| FanCode website (fancode.com) | https://www.fancode.com | **Reverse-engineering target:** inspect the site's own network requests (DevTools → Network) to find the JSON/GraphQL calls that list **live and upcoming matches** across sports (cricket, football, F1…) | Unofficial and private, so it may change or be blocked. Keep requests minimal and cached. ⚠️ VERIFY endpoints live; fall back to Jolpica (F1 only) if blocked. Good "reverse engineering" talking point for judges. |
| NordVPN SOCKS5 proxy docs | https://support.nordvpn.com/Connectivity/Proxy/1049258992/Proxy-setup-on-Deluge.htm | How NordVPN proxies work: **SOCKS5 with auth**, using **service credentials** (NOT the normal Nord login) from Nord Account → NordVPN → "Set up NordVPN manually"; hosts under `*.socks.nordhold.net` (or similar), port **1080** | ⚠️ VERIFY the current host list and which countries are offered. Nord's own docs say not to use it to bypass copyright. |
| proxy-chain (npm, Apify) | https://github.com/apify/proxy-chain | Run a **tiny local proxy** inside the app that forwards to NordVPN's authenticated SOCKS5, so Electron (which can't do SOCKS5 auth) can use it | ⚠️ VERIFY that its upstream SOCKS5-with-auth support works in the current version, and its license (believed Apache-2.0) |

**Explicitly excluded:** `Mikky1997/EZstream`, `LTMCEO/streaming` (Streambert). They use unofficial/pirate video sources.

**Deliverable:** `CREDITS.md` listing every repo above that we used, what we took, and its license, plus `THIRD_PARTY_LICENSES/` containing the license texts of any code we copied.

---

## 5. Technical architecture

### 5.1 Why a desktop app (not a website)
- Streaming sites block being embedded in other pages (frame-blocking headers), and a website can't use the DRM pipeline the way an app can.
- Electron with castLabs ECS gives a Chromium engine **with the Widevine CDM** plus VMP signing, which Netflix/Prime require.

### 5.2 High-level components
```
┌──────────────────────────────────────────────────────────────────┐
│                       Electron MAIN process                      │
│  - waits for components.whenReady() (Widevine CDM)               │
│  - creates Main Window (our UI) + Player Window (streaming)      │
│  - IPC handlers: TMDB/JustWatch fetches, settings, player, VPN   │
│  - persistent session 'persist:streaming' (logins, cookies)      │
│  - clean user agent (strip "Electron/x.y" and app name)          │
│  - proxy control (VPN switch) + IP-country detection             │
└───────────────┬───────────────────────────────┬──────────────────┘
                │ IPC (contextBridge preload)   │
┌───────────────▼───────────────┐   ┌───────────▼──────────────────┐
│ MAIN WINDOW (our UI)          │   │ PLAYER WINDOW                │
│ Apple-TV-style home, search,  │   │ loads official service page  │
│ details, seasons/episodes,    │   │ (netflix.com/watch/...)      │
│ filters, settings, theme      │   │ + injected automation script │
│                               │   │ (profile pick, play, episode │
│                               │   │ select, fullscreen, skip)    │
│                               │   │ close → back to Main Window  │
└───────────────────────────────┘   └──────────────────────────────┘
          ▲                                   
          │ data
┌─────────┴───────────────────────────────────────────────────────┐
│ DATA: TMDB API (images, descriptions, seasons, episodes, genres, │
│ watch providers per country) + JustWatch GraphQL (deep links)    │
└──────────────────────────────────────────────────────────────────┘
```

### 5.3 Tech choices
- **Electron:** castLabs ECS. Install as a dev dependency from GitHub:
  ```bash
  npm install "https://github.com/castlabs/electron-releases#v44.1.0+wvcus" --save-dev
  ```
  ⚠️ VERIFY: this tag is from the README example. Use a **currently supported release** from https://github.com/castlabs/electron-releases/releases and the wiki's "supported versions". It must support the owner's Mac architecture (arm64 vs x64).
- **UI:** keep it simple for a beginner-maintainable prototype. **Plain HTML + CSS + vanilla JavaScript**, no bundler, so there's no build tooling to break. If module scripts from `file://` cause problems, either use classic `<script>` tags or register a custom `app://` protocol via `protocol.handle`. (React + Vite is acceptable only if Claude Code is confident it won't eat time; the default is vanilla.)
- **Packaging:** `electron-builder` with an `afterPack` hook that runs EVS VMP signing (copy the setup from aka-browser / StreamDock).
- **Settings storage:** a JSON file in `app.getPath('userData')` (or `electron-store` ⚠️ VERIFY version compatibility with CommonJS/ESM). **Never commit the TMDB token.**
- **HTTP calls:** done from the **main process** (Node `fetch` / `net.fetch`) via IPC, so tokens aren't exposed in the renderer and CORS doesn't get in the way.

### 5.4 Proposed folder structure
```
streaming-hub/
├── package.json
├── electron-builder.yml          (or "build" key in package.json)
├── main.js                       # app lifecycle, windows, IPC
├── preload.js                    # contextBridge API for main window
├── player-preload.js             # (optional) preload for player window
├── src/
│   ├── services/
│   │   ├── tmdb.js               # TMDB client (search, details, seasons, providers, discover, genres)
│   │   ├── justwatch.js          # JustWatch GraphQL client (ported queries → deep links)
│   │   ├── providers.js          # provider registry: names, TMDB ids, URL builders, automation scripts
│   │   ├── region.js             # VPN-needed logic, home region, IP-country detection
│   │   ├── vpn.js                # proxy on/off, auth handling
│   │   └── settings.js           # load/save settings JSON
│   ├── player/
│   │   ├── playerWindow.js       # create/close player window, fullscreen, escape-to-close
│   │   └── automation/
│   │       ├── netflix.js        # profile pick, season/episode select, auto-skip
│   │       ├── prime.js
│   │       ├── hotstar.js
│   │       └── appletv.js
│   └── renderer/
│       ├── index.html
│       ├── styles/
│       │   ├── tokens.css        # colors/spacing for light + dark themes
│       │   └── app.css
│       └── js/
│           ├── app.js            # router + state
│           ├── views/home.js     # hero + rows
│           ├── views/details.js  # show/movie page, seasons, episodes
│           ├── views/search.js
│           ├── views/settings.js
│           └── components/       # card, row, hero, filters, episode-list, badges
├── scripts/
│   └── evs-sign.js               # afterPack hook: VMP sign before codesign
├── CREDITS.md
├── THIRD_PARTY_LICENSES/
├── README.md                     # beginner setup + run + build + demo steps
└── DEMO.md                       # demo script + fallback plan
```

---

## 6. Detailed build spec

### 6.1 Main process essentials (`main.js`)
- Startup pattern from the castLabs README:
  ```js
  const { app, components, BrowserWindow } = require('electron');
  app.whenReady().then(async () => {
    await components.whenReady();               // installs/loads Widevine CDM
    console.log('components ready:', components.status());
    createMainWindow();
  });
  ```
- Show **Widevine status** in Settings → "Playback engine: Widevine ready ✅ / not ready ❌" using `components.status()`.
- **Persistent streaming session:** `session.fromPartition('persist:streaming')`, used by the Player Window so logins persist across launches.
- **User agent cleanup** (Ferdium-style): take the session's default UA and strip `Electron/<ver>` and the app-name token, so services see a normal Chrome UA. This is a compatibility measure only, not DRM circumvention.
- **Security defaults:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` where possible for the main window. The Player Window must not expose Node APIs to the streaming site.
- **Window open / navigation handling** in the player: allow navigation within the provider's domains. Block or ignore popups to unrelated domains (`setWindowOpenHandler`).

### 6.2 TMDB data layer (`src/services/tmdb.js`)
- **Auth:** header `Authorization: Bearer <TMDB API Read Access Token>`. Base URL `https://api.themoviedb.org/3/`.
- **Images:** `https://image.tmdb.org/t/p/{size}{path}`. Use `w500` for posters, `w780`/`w1280`/`original` for hero backdrops, `w300` for episode stills, `w92`/`w154` for provider logos.
- **Endpoints to use:**
  - `GET /trending/all/week`: home hero + "Trending" row
  - `GET /search/multi?query=...`: search bar (filter out `media_type: person`)
  - `GET /movie/{id}` and `GET /tv/{id}`: details (overview, genres, runtime, year, rating, backdrop, poster). Use `append_to_response=watch/providers,content_ratings,external_ids` where helpful.
  - `GET /tv/{id}/season/{season_number}`: episode list (name, overview, still_path, episode_number, air_date, runtime)
  - `GET /movie/{id}/watch/providers` and `GET /tv/{id}/watch/providers`: availability **per country** (`results.IN`, `results.US`, …), with `flatrate`, `free`, `ads`, `rent`, `buy` arrays, plus a `link`
  - `GET /genre/movie/list` and `GET /genre/tv/list`: genre filter options
  - `GET /discover/movie` and `GET /discover/tv`: filtered rows. Params: `with_genres`, `with_watch_providers` (pipe-separated ids = OR), `watch_region`, `with_watch_monetization_types=flatrate|free|ads`, `sort_by=popularity.desc`
  - `GET /watch/providers/movie?watch_region=IN` and `/watch/providers/tv?watch_region=IN`: list of providers + logos (for the services filter and the "My services" settings)
- **Type filter mapping (TMDB genre ids):**
  - Movies → `/discover/movie`
  - TV Shows → `/discover/tv`
  - Documentary → genre **99** (movie and TV)
  - Kids & Cartoons → TV genre **10762 (Kids)**, plus **16 (Animation)** and **10751 (Family)**
  - ⚠️ VERIFY ids against `/genre/*/list` at runtime instead of hard-coding where possible.
- **Caching:** simple in-memory cache (e.g., 10 minutes) to keep the UI snappy during the demo.
- **Attribution:** show the TMDB notice and logo in About/Settings.

### 6.3 JustWatch deep links (`src/services/justwatch.js`)
- **Why:** TMDB tells us *which* services carry a title, but not the **direct URL** on that service (e.g., `netflix.com/title/<id>`). JustWatch's offers include web URLs per provider and country.
- **How:** port the GraphQL queries used by **simple-justwatch-python-api** (`search`, `details`, `offers_for_countries`) to JS in the main process. Endpoint: JustWatch's GraphQL API (⚠️ VERIFY exact URL/headers from that repo's source, e.g. `https://apis.justwatch.com/graphql`).
- **Matching:** match the TMDB title to the JustWatch entry by title + year + type (and TMDB/IMDb id if the JustWatch response exposes it ⚠️ VERIFY).
- **Output per offer:** provider technical name / clear name, monetization type, country, **standard web URL**, presentation (SD/HD/4K).
- **Episode-level offers:** ⚠️ VERIFY whether JustWatch returns per-episode URLs for any provider. If not, use per-show URLs plus in-player automation to select the episode (see 6.5).
- **Fallback:** if JustWatch fails, use the provider's **search URL** with the title (see the provider registry) and let the automation script click the first result. Last resort: open the provider's home page.
- **Respect:** unofficial API, so keep requests low (cache results, no bulk scraping).

### 6.4 Provider registry (`src/services/providers.js`)
For each supported service:
```js
{
  key: 'netflix',
  name: 'Netflix',
  tmdbProviderIds: [8],            // ⚠️ VERIFY ids from /watch/providers list at runtime
  domains: ['netflix.com'],
  loginUrl: 'https://www.netflix.com/login',
  homeUrl: 'https://www.netflix.com/browse',
  searchUrl: q => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`,
  automation: require('../player/automation/netflix'),
}
```
Initial set (⚠️ VERIFY every URL pattern live; they change):
- **Netflix**: title `https://www.netflix.com/title/{id}`; watch `https://www.netflix.com/watch/{id}` (watch on a *title* id usually resumes/starts the show; on an *episode* id it plays that episode)
- **Prime Video**: `https://www.primevideo.com/detail/{id}` (India may redirect to `primevideo.com/region/...` or `amazon.in`), search `https://www.primevideo.com/search?phrase={q}`
- **JioHotstar** (Hotstar merged into JioHotstar in 2025): `https://www.hotstar.com/in/...`. ⚠️ VERIFY current domain, URL patterns, and whether it plays in Electron/Widevine
- **Apple TV+**: `https://tv.apple.com/...`, search `https://tv.apple.com/search?term={q}`. ⚠️ VERIFY Widevine playback in Chromium/Electron
- **FanCode** (owner has it; live sports): `https://www.fancode.com/...` (⚠️ VERIFY URL patterns for live match pages, login flow (often phone + OTP), and that its web player plays in Electron/Widevine). TMDB won't list FanCode for movies/shows; it's used by the **Live** module (§6.11).
- Optional: Disney+, Zee5, SonyLIV (only if time allows)

**Default "My services" for this owner:** Netflix, JioHotstar, Apple TV, Prime Video, FanCode.

Match TMDB provider entries to registry entries by id, falling back to a case-insensitive name regex (e.g., `/netflix/i`, `/prime video|amazon/i`, `/hotstar/i`, `/apple tv/i`).

### 6.5 Player window & zero-interaction playback (`src/player/`)
**Goal (N10/N11):** Play → video starts with no clicks on the streaming site → close → back to our app.

Flow:
1. User clicks **Play** (show or specific episode) in our UI.
2. Main process resolves the **target URL** (JustWatch deep link → watch URL if possible, else title page, else search).
3. Open a **Player Window** (BrowserWindow) using session `persist:streaming`, dark background, **window-level fullscreen** via `win.setFullScreen(true)`. HTML fullscreen requires a user gesture, so we use window fullscreen instead.
4. On `did-finish-load` / `dom-ready`, inject that provider's **automation script** via `webContents.executeJavaScript(...)` (or the player preload). It runs a small **state machine** with timeouts and retries:
   - **Login needed?** (login form detected) → show a small overlay/toast in *our* UI saying "Log into Netflix once; we'll remember it", and pause automation. This is the only expected interaction, and only the first time.
   - **Profile gate** ("Who's watching?") → auto-click the profile whose name matches **Settings → Netflix profile name** (fallback: first profile).
   - **Title page** → if a specific episode was requested: open the season selector, choose season N, click episode M (match by episode number/title). Otherwise click the main Play button.
   - **Watch page** → ensure the video is playing (`video.play()` if paused and allowed), hide the cursor, and optionally auto-click "Skip intro/recap" buttons. Netflix matches buttons via `data-uia` attributes such as `player-skip-intro`, `player-skip-recap`, `player-skip-preplay`, as learned from Netflix-Prime-Auto-Skip.
   - ⚠️ VERIFY all selectors live in DevTools on the owner's Mac. Sites change their DOM often. Use resilient matching (data-uia, aria-labels, visible text) with fallbacks.
5. **Closing:** the `Esc` key, a small close "×" overlay (injected, top-left, auto-hiding), or closing the window → `player.on('closed')` → focus the Main Window and refresh "Continue watching" (optional).
6. **Errors:** detect Netflix error codes on screen (e.g., proxy/VPN error, DRM/VMP error) and show a friendly message in our UI: "This service blocked playback (VPN detected / app not signed). Try without VPN or open in Chrome."
7. **Fallback button** in our details page: "Open in Chrome" → `shell.openExternal(url)`.

### 6.6 Region & VPN logic (`src/services/region.js`)
- **Home region:** from Settings (default `IN`).
- **Current region:** detect with an IP-geolocation request **through the streaming session** (e.g., `session.fromPartition('persist:streaming').fetch('https://ipapi.co/json/')` or `https://ipinfo.io/json`). ⚠️ VERIFY `session.fetch` availability in the chosen ECS version, else use `net.request` with `session`. This powers **"manual VPN mode"**: if the owner turns on any VPN app themselves, the app notices the new country automatically.
- **Status per title per service** (using TMDB providers + "My services"):
  - ✅ **Available**: offered (flatrate/free/ads) in the **current region** on a service the user has
  - 🌍 **Needs VPN**: not available in the current/home region on the user's services, but available in **other countries** on a service the user has → list those countries (show flags/codes, sorted by popularity such as US, GB, CA, AU, JP…)
  - ❌ **Not on your services**: only on services the user doesn't have (show which)
  - 💰 **Rent/Buy only**: optional badge
- **Caveat to show in the UI tooltip:** some subscriptions are region-locked (e.g., JioHotstar is India-focused), so "available in US on X" may not work with an Indian account.

### 6.7 VPN switch (`src/services/vpn.js`)
Two modes, chosen in Settings:
- **Mode A: In-app proxy (recommended for demo):** only the **player session** goes through another country.
  - `session.fromPartition('persist:streaming').setProxy({ proxyRules: 'http://host:port' })` (or `socks5://host:port`) to turn on; `setProxy({ mode: 'direct' })` to turn off.
  - **Proxy authentication:** Chromium **does not support SOCKS5 username/password**, so authenticated proxies must be **HTTP/HTTPS** proxies. Handle credentials via `app.on('login', (event, webContents, details, authInfo, callback) => { if (authInfo.isProxy) { event.preventDefault(); callback(user, pass); } })`.
  - After toggling, re-detect the current country and show it ("You appear to be in: 🇺🇸 US").
  - UI flow: on a "Needs VPN" title → "Switch to US and play?" → Yes → enable proxy for that country (if a proxy for it is configured) → play.
  - Requires proxy server details from the owner's VPN provider (some paid VPNs such as NordVPN/Surfshark offer proxy endpoints ⚠️ VERIFY what the owner's provider offers).
- **Mode B: Manual / system VPN (zero cost):** the owner turns on any VPN app (e.g., Proton VPN) themselves. The app auto-detects the new country and updates badges. Optionally deep-link to open their VPN app.
- **Optional Mode C (only if time permits):** WireGuard config toggle. It changes the whole Mac's network and needs admin rights, so it's not recommended for the demo.
- **Never** implement detection evasion (see Boundaries).

**NordVPN specifics (owner's VPN, added 17:41 IST):**
- **Manual mode (default, zero setup):** the owner opens the NordVPN Mac app and connects to a country. Our app detects the new country (IP check through the streaming session) and updates all ✅/🌍 badges. Optionally add a button that opens the NordVPN app (`open -a NordVPN`, ⚠️ VERIFY the app name on the Mac).
- **In-app switch (proxy mode):** NordVPN provides **SOCKS5 proxies with username/password**, using the **service credentials** from Nord Account → NordVPN → "Set up NordVPN manually" (these are different from the normal Nord email/password). Chromium/Electron **can't send SOCKS5 credentials**, so:
  1. In the main process, start a **local, credential-free proxy** on `127.0.0.1:<random port>` (e.g., with `proxy-chain`'s `anonymizeProxy('socks5://USER:PASS@host:1080')` ⚠️ VERIFY API) that forwards to the chosen Nord SOCKS5 host.
  2. Point only the streaming session at it: `setProxy({ proxyRules: 'http://127.0.0.1:<port>' })` (or `socks5://127.0.0.1:<port>`, depending on what the local proxy exposes).
  3. Re-check the country and update badges. Turning it off = `setProxy({ mode: 'direct' })` + close the local proxy.
  4. Settings stores: Nord service username/password (saved locally only, ideally in the macOS Keychain via Electron `safeStorage`), and a small list of Nord SOCKS5 hosts per country (⚠️ VERIFY current hosts; Nord offers a limited set of proxy locations).
- **Expectations:** Nord's proxy IPs are often blocked by Netflix and other services. The app must show the friendly "service blocked VPN" message, never try to get around it.

### 6.8 UI spec (Apple-TV-inspired, our own brand)
**General**
- Font: system font stack `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif` (on Mac this is the system font; no font files shipped).
- **Themes** via CSS variables on `:root` with `[data-theme="dark"]` / `[data-theme="light"]` and a "System" option that follows `prefers-color-scheme`:
  - Dark: background `#000`, surfaces `#1c1c1e`/`#2c2c2e`, text `#f5f5f7`, secondary `#a1a1a6`
  - Light: background `#f5f5f7`, surfaces `#ffffff`, text `#1d1d1f`, secondary `#6e6e73`
  - Accent: white pill buttons on dark, black pill buttons on light
- Rounded corners 12–16px. Soft shadows. **Frosted glass** top nav (`backdrop-filter: blur(20px)` + translucent background).
- Motion: cards scale to ~1.05 on hover with a subtle shadow. Smooth horizontal scroll rows. Hero auto-advances every ~8s with fade.

**Screens**
1. **Top nav (sticky, glass):** app name/logo (ours) · Home · Movies · TV Shows · Kids · Documentaries · search icon/bar · filters button · theme toggle (☀️/🌙/System) · settings gear · current-region pill ("🇮🇳 India" / "🇺🇸 US via VPN").
2. **Home:**
   - **Hero carousel:** large backdrop image with a gradient fade, title, short overview (2–3 lines), meta line (year · genres · rating), **▶ Play** pill and **ⓘ More info** button, availability badge.
   - **Rows:** "Trending", "On your services", "Needs VPN (available abroad)", "Popular on Netflix", "Popular on Prime Video", "Documentaries", "Kids & Cartoons". Landscape 16:9 backdrop cards with title overlay, plus poster rows. Each card shows small service logo(s) and a ✅/🌍 badge.
3. **Search:** instant search (debounced ~300ms) using `/search/multi`. Results grid of posters. Filters apply to results. Empty and error states.
4. **Details page (movie/show):**
   - Full-width backdrop, logo/title, meta line, genres, overview, cast (optional)
   - **▶ Play** (plays the next/first episode or the movie) · **Open in Chrome** fallback
   - **Where to watch:** chips per service with logos and status (✅ in India / 🌍 US, GB… / ❌ not your service), plus country list
   - **Seasons:** segmented pills or dropdown (Season 1, 2, …)
   - **Episodes list:** horizontal or vertical cards with **still image**, "E1 · Title · 45m", **2-line description** (expand on click), air date, and a **▶ play on hover** button that plays that exact episode
5. **Filters panel (sheet or sidebar):**
   - **Type:** All / Movies / TV Shows / Documentary / Kids & Cartoons
   - **Genre:** multi-select chips from TMDB genre lists
   - **Streaming service:** multi-select with logos
   - **Only my services:** toggle
   - **VPN:** All / Watchable without VPN / Needs VPN
   - "Reset filters" button; active filter count badge
6. **Settings:**
   - TMDB token (masked) + "Test connection"
   - Home country (default India)
   - **My services** (checkbox list with logos)
   - Netflix profile name (for auto profile pick)
   - VPN mode (Off / In-app proxy / Manual) + proxy list (country → host, port, type, optional user/pass) + "Test" (shows the detected country)
   - Theme (Light / Dark / System)
   - Playback engine status (Widevine ready?)
   - "Log in to services" buttons (opens each login page in the player session)
   - "Sign out of all services" (clears the `persist:streaming` session storage)
   - About + TMDB attribution + Credits link
7. **Player:** fullscreen black window, the injected small close (×) overlay that auto-hides, Esc to close, a loading spinner overlay until the video starts, friendly error overlay.

### 6.9 Packaging & signing for macOS (`electron-builder` + EVS)
- **EVS (free, signup required):**
  ```bash
  python3 -m pip install --upgrade castlabs-evs
  python3 -m castlabs_evs.account signup      # interactive; emails a confirmation code
  python3 -m castlabs_evs.account reauth      # log in on a new machine / refresh tokens
  python3 -m castlabs_evs.vmp sign-pkg <path-to-DIRECTORY-containing-the-.app>
  python3 -m castlabs_evs.vmp verify-pkg <same-directory>
  ```
  - The path is the **directory containing the `.app`**, NOT the `.app` itself.
  - Default signature kind is **streaming**, which is correct for us. Don't request `--persistent`.
  - **macOS order: VMP-sign BEFORE code-signing**, or things break.
  - Use `--no-ask` / `EVS_NO_ASK` for non-interactive runs. Tokens refresh monthly.
  - Rules of conduct: don't create extra accounts, and don't force re-signing when the signature is valid.
- **electron-builder config:** ⚠️ VERIFY by copying from **aka-browser** (and/or StreamDock):
  - It must package the **castLabs** Electron, not stock Electron (typically via `electronDownload` mirror/version settings pointing at castLabs releases). ⚠️ VERIFY exact keys and values.
  - `afterPack` hook → `scripts/evs-sign.js` runs `python3 -m castlabs_evs.vmp sign-pkg ${context.appOutDir}`.
  - Code signing: no Apple Developer account is assumed. Use **ad-hoc signing** after VMP signing (Apple Silicon requires at least an ad-hoc signature): e.g., `codesign --force --deep --sign - "<App>.app"`. ⚠️ VERIFY the right approach (electron-builder `mac.identity: null` vs `"-"`) so VMP signing still happens **before** the final code signature.
  - Build target: `dir` (fastest, no DMG needed for a demo) or `dmg`. Arch must match the owner's Mac (`arm64` or `x64`).
- **Gatekeeper:** an unsigned/ad-hoc app may be blocked on first open. The owner right-clicks → Open (or System Settings → Privacy & Security → Open Anyway). Document this in the README.
- **Dev vs prod:** `npm start` (dev) is for UI work; Netflix/Prime **will not play** in dev. Playback testing needs `npm run dist` → signed app.

### 6.10 Scripts (`package.json`)
```json
{
  "scripts": {
    "start": "electron .",
    "dist": "electron-builder --mac --dir",
    "dist:dmg": "electron-builder --mac dmg",
    "evs:signup": "python3 -m castlabs_evs.account signup",
    "evs:verify": "python3 -m castlabs_evs.vmp verify-pkg dist/mac-arm64"
  }
}
```
(⚠️ Adjust `dist/mac-arm64` vs `dist/mac` depending on the arch/output folder.)

### 6.11 Live module (FanCode + F1), added 17:41 IST
**Files:** `src/services/live.js` (data), `src/services/live-f1.js` (Jolpica), `src/services/live-fancode.js` (FanCode reverse-engineered feed), `src/renderer/js/views/live.js` (UI), `src/player/automation/fancode.js`.

**Data model (one shape for all live events):**
```js
{
  id, sport: 'f1' | 'cricket' | 'football' | ...,
  title: 'Mexico City Grand Prix', session: 'Practice 1' | 'Qualifying' | 'Race' | 'Match',
  startUtc, endUtc /* estimated if unknown */, status: 'live' | 'upcoming' | 'ended',
  image /* backdrop/poster if available */,
  watch: [{ country: 'IN', service: 'fancode', url }, { country: 'US', service: 'appletv', url? }]
}
```

**F1 via Jolpica:**
- Fetch the current season schedule (`https://api.jolpi.ca/ergast/f1/current.json`, ⚠️ VERIFY). Each race has `date`/`time` (UTC) plus `FirstPractice`, `SecondPractice`, `ThirdPractice`, `Qualifying`, `Sprint`, `SprintQualifying`/`SprintShootout` (⚠️ VERIFY key names) with their own `date`/`time`.
- Estimated durations: Practice 60 min, Sprint Qualifying 45 min, Qualifying 60 min, Sprint 60 min, Race 120 min (+ 30 min buffer).
- `status = live` if `now ∈ [start, start + duration]`, `upcoming` if in the future, else `ended`. Show **IST** times (`Asia/Kolkata`).
- Where to watch: **India → FanCode** (exclusive rights through 2028); **USA → Apple TV** (2026 US F1 rights). Other countries are optional/static. This feeds the same ✅/🌍 badge logic as shows.

**Other sports via FanCode (reverse engineering):**
- Owner or Claude Code opens fancode.com in Chrome DevTools → Network tab → finds the request(s) that return live/upcoming matches (likely JSON or GraphQL). Document the endpoint, headers and response shape in `docs/fancode-api-notes.md`. This becomes part of the "reverse engineering" story.
- Implement `live-fancode.js` to call it from the main process (same session headers as a normal browser; no login unless required). Cache 60s.
- If it's blocked or too complex for the deadline → **skip** and show F1 only (Jolpica). Don't burn time here.

**UI:**
- Home page: a **"Live Now"** row at the very top (only shown when something is live) with a pulsing red "● LIVE" pill. **"Up Next"** row with countdowns.
- A **Live** tab in the top nav with a full list grouped by sport and day (IST).
- Live card: event image (or a stylish gradient with the sport icon if none), title, session, time/countdown, service logos with ✅/🌍.
- **Play** on a live card → resolve the FanCode URL → open the Player Window → `fancode.js` automation clicks into the live stream (best-effort; ⚠️ VERIFY selectors live).

**Demo clock (L6):** Settings → "Demo mode: simulate time" with a datetime picker (default: 10 minutes into the next F1 session). All live/upcoming calculations use `getNow()`, which returns the simulated time when demo mode is on. Show a small "DEMO TIME" chip in the nav when active. Never use it to fake playback; Play still opens the real FanCode page.

---

## 7. Build phases & acceptance criteria

| Phase | What | Done when… |
|---|---|---|
| P0 | **License check** of all based-on repos, create `CREDITS.md`, `THIRD_PARTY_LICENSES/` | Every repo has a license noted, and the copy vs re-implement decision is recorded |
| P1 | **Project skeleton**: castLabs ECS installed, `components.whenReady()`, main window opens, Widevine status shown | `npm start` opens the app, and Settings shows "Widevine ready" (or the CDM status) |
| P2 | **Settings + storage**: TMDB token, home country, my services, theme, Netflix profile name, VPN config | Settings persist across restarts, and the token test succeeds |
| P3 | **TMDB data layer**: trending, search, details, seasons, episodes, providers, genres, discover | Real images and descriptions load. Seasons and episodes load with stills and descriptions. |
| P4 | **UI**: home (hero + rows), search, details, episodes, theme toggle | Looks Apple-TV-inspired in both light and dark. The search bar works. |
| P5 | **Filters**: type, genre, service, only-my-services, VPN status | Each filter changes the results correctly, and the filters combine |
| P6 | **Region/VPN status**: badges + country lists + current-country detection | A known region-locked title shows 🌍 with its countries, and a local one shows ✅ |
| P7 | **JustWatch deep links** | For 3 demo titles, Play resolves to the correct service URL |
| P8 | **Player window + automation**: login detection, profile pick, play, episode select, auto-skip, close → back | On a signed build: Play starts video with no clicks (after the one-time login), and close returns to the app |
| P9 | **VPN switch**: proxy mode and/or manual mode with auto-detect | Toggling changes the detected country and the badges update. A blocked service shows a friendly message. |
| P10 | **Packaging + EVS signing** | `npm run dist` produces an app, `verify-pkg` passes, and the app opens on the owner's Mac |
| P11 | **README + DEMO.md + backup recording** | A beginner can follow the README, and a backup screen recording exists |
| P12 | **Live module**: F1 schedule (Jolpica) + Live Now / Up Next rows + Live tab + demo clock + FanCode play; optional FanCode reverse-engineered feed for other sports | With demo mode on, Mexico GP FP1 shows as LIVE, and Play opens FanCode in the player |

**Priority if time runs short (keep in this order):** P1 → P3 → P4 → P8 (show-level play on ONE service that works) → P6 → P5 → P12 (F1 via Jolpica + demo clock only) → P10 → P7 → P9 → episode-level play → FanCode other-sports feed → extras.

---

## 8. Requirements from the owner (checklist)

### 8.1 Mac setup (~20 min)
- [x] ✅ Chip: **Apple M2 Max** (arm64), provided 23:46 IST
- [x] ✅ macOS **27.0.1**
- [x] ✅ Node.js v20.17.0 installed
- [x] ✅ git 2.54.0 present (Apple Git)
- [x] ✅ Python 3.11.3. **Still to do:** run `Install Certificates.command` (see §0)
- [ ] (Recommended) **Open this project in Claude Code on the Mac** so commands run directly there

### 8.2 Accounts (~15 min)
- [x] ✅ DONE 23:45 IST (app "The Union"; key + token in §0.1). Original step: **TMDB account** at https://www.themoviedb.org → Settings → API → request a key (Developer) → copy the **"API Read Access Token"** (long token starting with `eyJ...`). Put it in the app's Settings / `.env`, never in git.
- [ ] **castLabs EVS account:** run `python3 -m castlabs_evs.account signup` and enter the emailed confirmation code. (The owner must do this; Claude can't create accounts.)

### 8.3 Information Claude needs
- [x] Services: **Netflix, JioHotstar, Apple TV, FanCode, Prime Video (friend's account)** ✅ provided 17:41 IST
- [x] ✅ **Home country:** India (`IN`)
- [x] ✅ **Netflix profile name**: `fouzan` (provided 23:46 IST)
- [x] VPN: **NordVPN** ✅ provided 17:41 IST. Owner will give the NordVPN service credentials **later**, so build manual mode first and leave the proxy settings empty until then.
- [ ] For the in-app NordVPN switch: get the **NordVPN service credentials** (Nord Account → NordVPN → "Set up NordVPN manually" → reveal/copy service username + password). These are NOT the normal Nord login. Otherwise use manual mode only.
- [ ] Prime: arrange with the friend to **approve the login / share the OTP** when signing in on the Mac
- [ ] FanCode: confirm there's an active **F1 pass/plan** (if the F1 Play demo is wanted)
- [x] ✅ **Demo titles:** the owner asked Claude to pick several per feature. They were chosen and checked live against TMDB; see [DEMO-TITLES.md](DEMO-TITLES.md).
- [x] ✅ **App name:** The Union
- [ ] Confirmation from the event coordinators that a prototype is allowed

### 8.4 During testing (owner does these on the Mac)
- [ ] Log into each service once inside the app's player window
- [ ] Test Play on each service with the **signed** build
- [ ] Record a backup screen recording of a successful run (QuickTime → New Screen Recording)

---

## 9. Testing plan
- **UI/data (dev mode):** home rows load, search returns results, details/seasons/episodes show images and descriptions, filters combine correctly, theme toggles, settings persist.
- **Region logic:** test with a title known to be India-available and one known to be US-only. Check the badges and country lists.
- **Playback (signed build only):** for each service, test (1) first-time login detection, (2) profile auto-pick, (3) show-level play, (4) episode-level play, (5) close → back to app, (6) Esc closes.
- **VPN:** toggle the proxy or a system VPN → the detected country changes → badges update. If Netflix shows a proxy error → the friendly message appears.
- **DRM check page (optional):** the Shaka Player demo (from the castLabs README example: `https://shaka-player-demo.appspot.com/`) to confirm Widevine works independently of Netflix.
- **What Claude can't test:** real playback with the owner's accounts. That's the owner's Mac only.

---

## 10. Demo plan (30 Oct, 1:45 PM)
1. Before the event: app already built and signed, logged into services, VPN set up (or off), backup video ready, laptop charged, hotspot ready as a Wi-Fi fallback.
2. **Story (3–4 min):**
   - Problem: too many apps, no idea where a show streams or which country has it.
   - "The originals we reverse-engineered": show the CREDITS slide/screen.
   - Live: home screen → search a title → details → "Where to watch" with ✅/🌍 badges → filters (Only my services, Needs VPN, Kids) → light/dark toggle.
   - Live: pick Season 2 → click an episode → it plays with no clicks → close → back in the app.
   - Optional: VPN switch → country changes → a 🌍 title becomes playable (only if tested to work; otherwise just show the detection).
   - "Beyond the original": one UI + region intelligence + episode-level zero-interaction play.
3. **Live section on demo day:** this weekend is the **Mexico City GP (30 Oct – 1 Nov 2026)**. FP1 is Fri 30 Oct 12:30 local (UTC-6) = **00:00 IST Sat 31 Oct**. FP2 is 03:30 IST Sat 31, FP3 23:00 IST Sat 31, Qualifying 02:30 IST Sun 1 Nov, and the Race 01:30 IST Mon 2 Nov (⚠️ VERIFY against Jolpica). **Nothing F1 is live at 1:45 PM IST on 30 Oct**, so the real app will show "Up next: FP1 in ~10h". Demo flow: show the real countdown first, then flip **Demo mode** to show the "● LIVE" state and press Play → FanCode opens. Check fancode.com for any other sport live at 1:45 PM (e.g., cricket) as a bonus.
4. **Fallbacks:** if a service fails live → switch to a service that worked in testing → if all fail → play the backup recording and show the code/architecture.

---

## 11. Risks & mitigations
| Risk | Mitigation |
|---|---|
| Netflix rejects the Electron app (VMP/dev signature) | Use a packaged **EVS-signed** build. Test on the 29th. Demo with Prime/others if Netflix fails. |
| Quality capped / playback errors | Accept for the prototype. Show the friendly error. "Open in Chrome" fallback. |
| Site DOM changes break automation | Resilient selectors + timeouts. The show-level play fallback still works. |
| JustWatch GraphQL changes or blocks | Cache results. Fallback to the provider search URL. |
| VPN detected by service | Expected. Show the message. Demo region detection rather than unblocking. |
| Gatekeeper blocks the app | Right-click → Open, or Privacy & Security → Open Anyway |
| Event is on-the-spot (no prototypes) | Owner to confirm with coordinators. If so, pivot to practicing cipher/reverse-coding puzzles. |
| Time | Follow the priority order in §7 |
| Nothing live during the demo | Demo clock (L6), clearly labelled; plus show the real "Up next" countdown |
| FanCode private API changes/blocks | F1 schedule via Jolpica still works; skip other sports |
| FanCode web playback fails in Electron | "Open in Chrome" fallback; show the Live UI + countdown |
| NordVPN proxy IPs blocked by services | Expected; friendly message; use manual mode or demo region detection only |
| Prime login needs the friend's OTP | Do the Prime login on the 29th with the friend reachable |
| Netflix household verification (shared account) | Log in and test early on the 29th |

---

## 12. Glossary (for the beginner owner)
- **Electron:** a way to build desktop apps using web code (HTML/CSS/JS). VS Code and Discord use it.
- **DRM / Widevine:** the "lock" on streaming video. Widevine is Google's version. Only approved apps and browsers can unlock it.
- **castLabs ECS:** a special version of Electron that includes Widevine.
- **VMP / EVS signing:** a "trusted app" stamp Netflix/Prime check for. EVS is castLabs' free service that adds it.
- **TMDB:** a free movie/TV database with images, descriptions, episodes, and where-to-watch per country.
- **JustWatch GraphQL:** JustWatch's private data feed. Reading it is a reverse-engineering step.
- **API token:** a password-like key that lets our app ask TMDB for data.
- **Proxy / VPN:** routes internet traffic through another country so services think you're there.
- **IPC / preload:** how our app's UI safely talks to the "behind the scenes" part of the app.

---

## 13. Full chat history (verbatim)

> Reproduced verbatim (user typos kept). Claude's messages are reproduced as written. Inline source-citation markup was removed, and sources are listed at the end of each message. Tool calls (web searches/fetches) are noted in [brackets].

---

### 👤 User (Wed 28 Oct 2026, ~11:52 IST)
Would it be possible to make a website or an app where you can log in to your streaming services like netflix prime hotstar apple tv etc and just access all the desired shows in that one app. Instead of going to different websiyes and finding it. Also it should show i. Which region that show can be viewed and if a vpn is required. I dont want to have a seperate netflix or prime app

### 🤖 Claude
[Searched: "JustWatch streaming availability by country app 2026"]

Partly yes, but not the way you're picturing it. You can build an app that **finds** any show across all your services and tells you where it's available. You can't build one that **plays** Netflix, Prime, Hotstar, etc. inside your own app.

**Why playback in one app isn't possible**
- **Locked video (DRM):** Netflix and the others encrypt their videos. Only their own apps, or approved browsers and TVs, are allowed to unlock and play them.
- **No access for outsiders:** These services don't offer a public way for other apps to stream their shows. Logging in on their behalf breaks their terms of service, and your app would get blocked or sued.
- **Passwords:** Collecting people's Netflix and Prime passwords is a big security and legal risk.

**What you *can* build (and what already exists)**
Apps like JustWatch already do the "search everything in one place" part. They list offers from over 4,500 streaming providers worldwide and update availability daily. When you tap a show, it sends you to the provider's own app or website to actually watch. Google TV works the same way.

**Your region idea is doable.** This kind of data already exists, because streaming rights are sold country by country, so a show can be on Netflix in the US but not in India. Your app could show something like "Not in India, available in UK and US."

**VPN label:** you could show that a show is "only available in X." But openly telling users to use a VPN is risky. Most services forbid VPNs in their terms, Netflix actively blocks many of them, and data providers might refuse to work with you.

**About not having separate apps:** if you make it a **website**, tapping a show opens netflix.com or primevideo.com in your browser, so you don't need their apps. On a phone, though, most services push you into their own app to watch.

So a realistic version of your idea is a **search + region-finder website** that sends you to the right service. If you want, I can explain how you'd build a simple version of it. For example, the free TMDB database has "where to watch by country" data you could use.

Sources:
- [JustWatch app listing (Similarweb)](https://www.similarweb.com/app/apple/979227482/bahrain/)
- [iTechGuides on JustWatch & Google TV](https://www.itechguides.com/?p=348538)
- [DocumentaryTube on JustWatch](https://www.documentarytube.com/?p=266524)

---

### 👤 User (~11:54 IST)
What if i open a browser in the app itself and it basically plays off from that?? So you press play and it opens the video on ?

### 🤖 Claude
It's a smarter idea, and it **sort of works on a computer, but mostly fails on phones.**

**How it would work:** your app has a built-in mini browser (developers call it a "WebView"). The user logs into Netflix inside it themselves, so you never see their password. When they tap a show, the mini browser opens that show's page on netflix.com and plays it. You'd basically be making a fancy browser with a show-finder on top.

**Problems on phones (Android/iPhone)**
- Netflix, Prime and Hotstar don't really play videos in phone browsers. They usually show "Watch in the app" and push you to install it.
- The locked-video system (DRM) is often missing or limited inside mini browsers, so videos may show a black screen or an error.

**Problems on computers**
- It can work, since some desktop apps are really just a browser in a wrapper. But:
- Quality is often capped (sometimes 720p or lower) because the services trust unknown apps less than Chrome or Edge.
- The services can detect and block your app at any time, and a small update on their side can break it.

**Other catches**
- Their terms of service generally don't allow wrapping their site inside another app. The App Store or Play Store may reject it.
- Your app can't control the video, for example to skip or show info, because the video lives on *their* page.

**Honest takeaway:** for personal use on a laptop, a simple "browser with bookmarks plus a show finder" is realistic. As a real app for other people, it would be fragile and could get blocked.

The easiest version: a website that finds the show and opens it in your **normal browser** tab. That gives you no extra apps, no hacks, and full quality on a computer. Want me to sketch how that would work?

---

### 👤 User (~11:56 IST)
*[Attached image: event poster. "RAMAIAH INSTITUTE OF TECHNOLOGY" logo (top-left), "ACE, DEPT. OF CSE" logo (top-right). Title: "REVERSE ENGINEERING", subtitle "BEYOND THE ORIGINAL". Date: 30 OCT, 2026. Time: 1:45 PM. Venue: LHC SEMINAR. Prizes: 1st ₹2000, 2nd ₹1500, 3rd ₹1000. For Queries: Raj Patil, Sai Pranav (phone numbers on poster). Convenor: Dr. R China Appala Naidu. Coordinators: Dr. S Seema, Dr. Sushma B, Dr. Akshata S. Bhayyar, Akshatha Kamath. QR code: "Register in teams of 3-4". Footer: "For students of CSE only". Imagery: Enigma-style cipher machine with rotors and keyboard, cipher wheel with letters.]*

Its ok, this is for a reverse engineering competition. As long as i can do a proof of concept

### 🤖 Claude
For a proof of concept, this is doable. Your app would wrap the **official** websites and let the user log in normally. I can help you build that. I can't help with breaking the video lock (DRM) or tricking the region checks, but you don't need either for a solid demo.

**The simplest PoC: a desktop app built with Electron**
Electron lets you build desktop apps using normal web code (HTML, CSS, JavaScript). VS Code and Discord are built with it.

1. **Search screen:** the user types a show name. Your app asks TMDB, a free movie database, which gives "where to watch" info for every country.
2. **Region info:** for each show, display:
   - ✅ "Available in India on Prime"
   - 🌍 "Only in US/UK on Netflix" → label it **"Region-locked"** (your "VPN needed" idea)
3. **Play button:** opens the show's official page inside a window in your app. The user logs into Netflix or Prime there once, and the app remembers the login.
4. **Video playback:** regular Electron can't play locked videos. A company called castLabs makes a version of Electron with the official DRM component built in, so some services will play. Expect Hotstar or Prime to have a better chance than Netflix, and quality may be low.
5. **Backup:** if a service refuses, a button opens the show in Chrome instead.

**Demo tips (your event is on 30 Oct, two days away)**
- Log into the accounts *before* the demo.
- Record a screen video of it working, in case the Wi-Fi or a service fails live.
- Pitch it as "one search, region info, play anywhere." The region feature is your unique part.

Want me to build the starter project for you (search + region info + in-app player), ready to run on your laptop?

---

### 👤 User (~11:59 IST)
You think you can make this by tomorrow night?

### 🤖 Claude
Yes, much sooner than that. I can have the starter app ready within this chat today. The coding part is fast for me. What takes time is **you** setting it up and testing it on your laptop, so getting it today leaves you a buffer before the 30th.

**What I can and can't do from here:**
- ✅ Write the whole app: search, region info, "Region-locked" labels, and the in-app player window
- ✅ Give you beginner-friendly steps to run it
- ❌ Test Netflix or Prime playback myself. I can't log into your accounts, so that part only gets tested on your laptop.

**What you'll need (all free):**
1. **Node.js** installed on your laptop. It's what runs the app.
2. A **TMDB API key**, which is like a password that lets your app ask TMDB for show data. You get it by signing up at themoviedb.org. It takes about 5 minutes, and I'll walk you through it.

Quick question before I start: is your laptop **Windows or Mac**? That changes a few setup steps.

---

### 👤 User (~12:00 IST)
I also want to add the ability to link a vpn into it and just switch it on. Like it should nr able to turn it on for you

### 🤖 Claude
Yes, I can add a VPN on/off switch. To be clear about the limit: the switch turns on **your own VPN**, and I won't build anything that sneaks past Netflix's VPN detection. If a service blocks the VPN, the app will just show a message.

**How the switch would work (two options):**

1. **Control a real VPN:** the app turns on a VPN you already have, using a "WireGuard" config file. WireGuard is a free, standard VPN tool, and many VPN providers give you these files. This changes the internet for your *whole laptop*. It usually needs admin permission, so a "Allow changes?" popup will appear.
2. **VPN just for the app (cleaner):** only your app's traffic goes through another country, and the rest of your laptop is untouched. Electron supports this with a few lines of code. It needs a "SOCKS5 proxy" address, which some paid VPNs (like NordVPN or Surfshark) provide.

I'd recommend **option 2** for the demo. No admin popups, and it looks slick: tap a region-locked show → "Switch to US?" → tap Yes → it loads.

**Heads-up for the demo:**
- Netflix is very good at spotting VPNs and may show a "proxy" error. Others are often less strict. Test before the event.
- Streaming services' terms don't allow VPN use, so pitch it to judges as **"region detection + optional VPN switch"** rather than "unblock Netflix."

Two things I still need:
1. **Windows or Mac?**
2. **Do you have a VPN subscription?** If yes, which one? If not, I'll set up the switch so it works once you add details later.

---

### 👤 User (~12:01 IST)
Yes thats the intention. I just need a prototype that can actually play it from something. Is this a reverse engineering project though? Does it count?

### 🤖 Claude
Honestly, it probably doesn't fit, for two reasons.

**1. It's building, not reverse engineering.**
Reverse engineering means taking something that already exists, like an app, a program, or a code, and working backwards to figure out *how it works inside*. Your app is a new product built on top of other services. That's closer to a hackathon project.

**2. The poster hints it's an on-the-spot event, not a project showcase.**
- It's a single afternoon slot (1:45 PM) in a seminar hall, for teams of 3–4.
- The Enigma machine and cipher wheels suggest puzzles: cracking codes, or figuring out what a program does from its output.
- College events like this usually give you the challenge *on the day*, often something like "here's a program's output, write the code that produces it" or "decode this message."

If that's the format, you'd show up and get the problem there, and a prepared app wouldn't be used.

**How you could make your idea count, if they allow projects:** pitch it as reverse engineering JustWatch. Study how it gets its data and how it shows region availability, then rebuild it "beyond the original" with in-app playback and a VPN switch. That fits their tagline nicely.

**Best move:** message one of the query contacts on the poster today and ask, "Is this an on-the-spot challenge or can we bring a prototype?" If it's on-the-spot, I can help you prepare instead with practice puzzles, cipher basics, and reverse-coding problems.

---

### 👤 User (~12:03 IST)
Is there any github repi tgat we can say its based off from? Look it up on github reddit and any other sute that makes sense

### 🤖 Claude
[Searched: "github open source streaming aggregator where to watch TMDB watch providers app"; "github electron app netflix prime video widevine castlabs"; "reddit open source app combine netflix prime disney one app"; "Ferdium open source multiple web services one app github"]

Yes, there are good ones. Your idea is basically **two existing open-source projects combined**, which is a nice "we studied these and went beyond them" story for a reverse engineering event.

**For the "play Netflix/Prime inside the app" part**
- **aka-browser:** a small desktop browser built for Netflix and similar sites, using Electron with castLabs and Widevine (the DRM part), and it supports Netflix, Disney+ and Prime Video. This is the closest match to your player.
- **StreamDock (on npm):** a streaming viewer built on the castLabs Electron fork, with extras like auto-skipping intros and recaps on Netflix, Hulu, Disney+ and Prime.
- **castLabs electron-releases:** the foundation both of these use. It's a version of Electron that adds Google's Widevine module so DRM-protected video can play.

**For the "search + which region" part**
- **Watcharoo:** search any movie or show and see which streaming services carry it, filtered by country, using the free TMDB API.
- **watchwhere:** a simpler version where you change the country to see which platform has the show. Easier for a beginner to read.

**For "all services in one app"**
- **Ferdium:** an open-source desktop app that combines your favourite web apps into one application. In simple terms, it's a browser that opens web versions of services, with buttons on a side panel instead of tabs.

**⚠️ One important catch:** aka-browser's notes say Netflix and other streaming services reject development-mode signatures, and Netflix and Prime need a production build. That means an extra signing step through castLabs' EVS service. Try it **today** on your laptop. If it fails, demo with a service that works, and show the region search as your main feature.

**Avoid** repos like EZstream or Streambert. They pull videos from unofficial pirate sources, and judges won't like that.

**Your pitch:** "We reverse-engineered how aka-browser plays DRM video and how Watcharoo finds regional availability, then merged them, going beyond the original with a VPN switch."

Want me to start building it now? I still need to know: **Windows or Mac?**

Sources:
- https://github.com/hmmhmmhm/aka-browser
- https://www.npmjs.com/package/streamdock
- https://github.com/castlabs/electron-releases
- https://github.com/efenow/watcharoo
- https://github.com/AlfreMK/watchwhere
- https://github.com/ferdium/ferdium-app
- https://www.alternativeto.net/software/ferdium/about/

---

### 👤 User (~12:05 IST)
Mac

### 🤖 Claude
Mac it is. I'll build the starter app now: show search, region info, an in-app player, and the VPN switch. First I'll check the exact signing steps Netflix and Prime need.

[Fetched: https://github.com/castlabs/electron-releases (README: install via `npm install "https://github.com/castlabs/electron-releases#v44.1.0+wvcus" --save-dev`; use `components.whenReady()`; builds are VMP-signed for development; production VMP signing via EVS; full Windows/macOS support)]
[Fetched: https://github.com/castlabs/electron-releases/wiki/EVS (EVS is free but requires signup; `python3 -m pip install --upgrade castlabs-evs`; `python3 -m castlabs_evs.account signup`; `python3 -m castlabs_evs.vmp sign-pkg path/to/package-directory`; on macOS VMP-sign BEFORE code-signing; path is the directory containing the .app)]

*(Interrupted by the user before any files were built.)*

---

### 👤 User (~12:06 IST)
No no

Wait now

Not now

### 🤖 Claude
Okay, I've stopped and haven't built anything yet.

One useful thing I found, for whenever you pick this back up: castLabs' signing service (EVS), the step Netflix and Prime need, is free and only needs a signup. So that part won't cost you anything.

Just tell me when you're ready to continue.

---

### 👤 User (~17:30 IST)
ok i need you to make a detailed checklist of everything that needs to be done prior to doing it. tell e what you need from my end and what you need from your end. let me tell you about the smaller more niche features i want so that you know exactly what to do.

This is a prototype. i need you to make it work even if its a bit choppy but it should prove the concept. i need you to tell me who it is based off from and what elements and give their github repo. and actually implement it from their work as this is reverse engineering after all.

Niche features: i want the ui to resemble that of Apple tv +, i need you to include actual images and description of tv shows and movies, a working search bar, a propr list of selectable episodes and seasons and their descriptions. a filter to filter out by with vpn or without, streaming service, include only the services i have. and a seperate filter for genre and moves or tv shows or documentery or kids cartoon like that. i want a choice to have light and dark mode.

When you hit play on the show or the specific episode, there should be no interaction for the user from the streaming service. its should just play the episode from it and when you close it, it goes back to the app rather than the streaming service page.

Let me know before hand if this is going to be an app or a website?

### 🤖 Claude
[Searched: "simple-justwatch-python-api github GraphQL deep links offers"; "streamdock electron github netflix prime auto-skip binge mode castlabs"]

**It'll be a Mac desktop app, not a website.** A website can't play Netflix or Prime inside itself. Those sites refuse to load inside other pages, and websites can't use the DRM unlock the way an app can. A desktop app built with Electron can.

Here's the full plan. Nothing is built yet.

---

## Reality check (what "works" will look like)

- **One-time login:** you log into each service once inside the app. After that, it remembers you.
- **No clicking on their site:** you tap Play → the episode starts → you close it → you're back in the app. You'll still see *their* video controls (pause, volume), since that's their player.
- **Episode-specific play:** "Play show" will be reliable. "Play exactly S2 E5" will be best-effort. Netflix and Prime first, the others may be choppier.
- **Apple TV+ look:** I'll copy the *style* (big banner, sliding rows, rounded cards, blurry glass effects). I won't use Apple's logos or name, so it's "inspired by", not a clone.
- **Quality** may be lower than in Chrome, and Netflix is the strictest service.

---

## What it's based on (and what we take from each)

| Repo | What we reverse-engineer and reuse |
|---|---|
| [castlabs/electron-releases](https://github.com/castlabs/electron-releases) | The engine. Electron with Google's Widevine DRM added. |
| [hmmhmmhm/aka-browser](https://github.com/hmmhmmhm/aka-browser) | Their build and signing setup that makes Netflix/Prime play |
| [Alex313031/StreamDock](https://github.com/Alex313031/StreamDock) | Streaming viewer on castLabs Electron, with auto-skip and binge mode across Apple TV, Netflix, Prime and others. We use its approach for "no interaction" playback. |
| [Dreamlinerm/Netflix-Prime-Auto-Skip](https://github.com/Dreamlinerm/Netflix-Prime-Auto-Skip) | Its tricks for finding Netflix's on-screen buttons (skip intro, recap, next episode). It also covers Hotstar. |
| [ferdium/ferdium-app](https://github.com/ferdium/ferdium-app) | How it runs many services in one app and keeps each login saved |
| [efenow/watcharoo](https://github.com/efenow/watcharoo) | How it gets "where to watch per country" from TMDB |
| [Electronic-Mango/simple-justwatch-python-api](https://github.com/Electronic-Mango/simple-justwatch-python-api) | An unofficial JustWatch API that reads JustWatch's hidden data feed to get direct links to the show on each service. This one is literally reverse engineering. |

Two facts that matter for us: Netflix and Prime reject apps in "development mode", and the fix (castLabs' signing service, EVS) is free but needs a signup.

---

## ✅ Checklist: from YOUR end

**Mac setup (about 20 min)**
- [ ] Tell me: **Apple chip (M1/M2/M3/M4) or Intel?** (Apple menu → About This Mac)
- [ ] Install **Node.js LTS** from nodejs.org
- [ ] Open the Terminal app, run `xcode-select --install`, and click Install
- [ ] Check Python is there: run `python3 --version` in Terminal

**Accounts (about 15 min)**
- [ ] Make a free **TMDB account** → Settings → API → request a key → send me the **"API Read Access Token"** (this gives us show images, descriptions and episodes)
- [ ] Sign up for **castLabs EVS**. I'll give you the exact command; it emails you a code. I can't make accounts for you.

**Info I need**
- [ ] Which services you actually pay for (Netflix? Prime? JioHotstar? Apple TV+?)
- [ ] Your home country (India, I assume)
- [ ] VPN: what you have, if anything. Options: (a) a paid VPN with proxy details, which gives an in-app switch, or (b) "manual mode": you turn on any VPN yourself and the app detects your new country automatically
- [ ] 3 demo shows you know are on your services
- [ ] An app name

**Big time-saver:** open this chat in the **Claude desktop app on your Mac** and keep it open. Then I can run the installs and builds on your Mac myself, and you'd only do the signups and logins.

**Also:** have you confirmed with the coordinators that you can bring a prototype?

---

## ✅ Checklist: from MY end

1. **Check licenses** of each repo above. I'll copy code only where the license allows it, re-create the rest, and list everyone in a Credits file.
2. **Set up the project:** Electron (castLabs) app skeleton, Mac-ready.
3. **Data layer (TMDB + JustWatch):** trending shows, search, posters and banners, descriptions, seasons, episodes with images and descriptions, and availability per country.
4. **UI (Apple TV+-style):**
   - Home screen with a big banner and rows
   - Show page with a season picker and episode list
   - Working search bar
   - Light/dark mode toggle
5. **Filters:**
   - Type: Movies / TV / Documentary / Kids & Cartoons
   - Genre
   - Streaming service, plus "Only my services"
   - "Watchable without VPN" / "Needs VPN"
6. **Player window:**
   - Opens the episode's direct link
   - Auto-picks your Netflix profile
   - Auto-plays and goes fullscreen
   - Skips intros
   - Closing it returns you to the app
7. **VPN:** in-app switch (proxy) or manual mode with automatic country detection
8. **Mac build + signing script** so Netflix and Prime accept the app
9. **Beginner README** plus a **demo script** with a backup plan

**What I can't test from here:** actual playback with your logins. That gets tested on your Mac, which is why being linked to your Mac helps a lot.

---

## Timeline (event is 30 Oct, 1:45 PM)

- **Tonight:** you do your checklist, and I build steps 1–7
- **Tomorrow (29th):** signing, testing on your Mac, fixes, and recording a backup demo video
- **30th morning:** a dry run only, no new features

Send me the Mac chip type, TMDB token, your services and the VPN choice, and I'll start.

---

### 👤 User (~17:34 IST)
make a very detailed .md file covering the entire project plan, chat history between us verbatum and the requirements you cant from me. ill open this in claude code. make it very detailed with no room to spare in context

### 🤖 Claude
*(The first version of this file was that response.)*

The plan file is ready: **streaming-hub-project-plan.md**. It has the full feature list, the repos it's based on, a step-by-step build spec, what you need to provide, a demo plan, and our whole chat word for word.

Section 14 at the bottom tells Claude Code where to start. Items marked **⚠️ VERIFY** are things it should double-check against the live websites or repos before relying on them.

Before you open it in Claude Code, have these ready:
- Your Mac chip type (Apple chip like M1–M4, or Intel)
- Your TMDB token
- Which streaming services you pay for
- Your VPN choice

---

### 👤 User (~17:41 IST)
vpn choice: nord vpn
streaming services i got access for: netflix, hotstar, apple tv, i can borrow prime from my friend, fancode

oh which reminds me also include live stuff like fancode, it should show whats live now like a f1 race.

### 🤖 Claude
[Searched: "FanCode F1 2026 streaming India"; "NordVPN SOCKS5 proxy server list service credentials"; "OpenF1 API live session data free"; "Jolpica F1 API current season schedule Ergast replacement"; "F1 Mexico City Grand Prix 2026 date schedule IST"]
[Updated this file: §0, §3.4 Live features, §3.5 services, §4.1 live/VPN sources, §6.4 FanCode, §6.7 NordVPN, §6.11 Live module, §7 P12, §8.3, §10, §11, §13]

Added to the plan. The updated file is **streaming-hub-project-plan.md**.

**What changed:**
- **Your services:** Netflix, JioHotstar, Apple TV, FanCode, plus Prime via your friend's account.
- **New "Live Now" section:** shows what's live right now and what's coming up, with countdowns in Indian time. F1 times come from Jolpica, a free F1 schedule service. For other FanCode sports, we read FanCode's own website data, which is a genuine reverse-engineering step. Press Play on a live event and it opens on FanCode, just like shows.
- **Region info for live sports too:** for example, F1 shows "India → FanCode ✅, US → Apple TV 🌍".
- **NordVPN, two ways:**
  - Easiest: you switch on the NordVPN app yourself, and our app notices your new country.
  - In-app switch: uses NordVPN's proxy servers with your special "service credentials", which are different from your normal Nord login. Electron can't log into those proxies directly, so the app runs a tiny helper in between.

**Two heads-ups:**
- **Nothing F1 will be live during your demo.** FanCode has F1 rights in India through 2028, and this weekend is the Mexico GP, but Practice 1 starts at midnight IST on 31 Oct. So the plan adds a clearly-labelled "demo mode" setting that pretends it's race time, so the Live section looks live on stage.
- **Prime login:** Amazon will probably send a code to your friend's phone the first time you log in on your Mac. Keep him reachable when testing.

---

### 👤 User (~18:11 IST)
*[Attached screenshot: TMDB "Manage API Services" page for user "mclovin75", Developer Plan (Free). Application Details form: Application Name "The Union"; Application URL empty with red "Field is required"; Type of Use "Desktop Application"; Application Summary "This is for a college competition."; Contact Info section partly visible; cookie banner at the bottom.]*

what do i give url

### 🤖 Claude
You don't need a real website for this. TMDB just wants a link that says where the app lives. Any of these is fine:

1. **Your GitHub profile (easiest):** `https://github.com/your-username`. Make a free GitHub account if you don't have one.
2. **A GitHub repo for the project (best):** make an empty repo called `the-union` and use `https://github.com/your-username/the-union`. You'll need a repo for the code anyway.
3. **Your college or event page**, if there is one online.

Don't make up a fake domain. Use a real link you own.

**One tip:** make the Application Summary a bit more specific, since TMDB sometimes reviews these. For example:

> A desktop app prototype for a college reverse-engineering competition at Ramaiah Institute of Technology. It shows movie and TV details, seasons, episodes, and where-to-watch information by country using TMDB data. Non-commercial, personal/educational use.

After you submit, you'll get an **API Key** and an **API Read Access Token** (the long one starting with `eyJ`). Copy the **Read Access Token**; that's the one the app uses. Keep it private, so don't paste it anywhere public like GitHub.

---

### 👤 User (~23:45 IST)
key: <REDACTED: see .env>
access token: <REDACTED: see .env>

include this in the .md file as well ad the streaming services i mentioned i have.

### 🤖 Claude
[Updated this file: added §0.1 Credentials & accounts (TMDB key + token, the owner's streaming services, VPN, home country) and ticked the TMDB step in §8.2]

Done. Your TMDB key, access token and streaming services are now in a "Credentials & accounts" section near the top of **streaming-hub-project-plan.md** (section 0.1).

Since that file now contains your private token:
- **Don't upload it to GitHub** or share it publicly. If it ever leaks, just regenerate the token on TMDB's API settings page.
- I've told Claude Code to move the keys into a private `.env` file that never gets uploaded.

Still missing:
- Your **Mac chip type**
- Your **Netflix profile name**
- Your **NordVPN service credentials**, only if you want the in-app VPN switch

---

### 👤 User (~23:46 IST)
i got a m2 max, profile is fouzan, ill give the vpn info later

### 🤖 Claude
[Updated this file: M2 Max (arm64) in §0, Netflix profile `fouzan` in §0/§0.1, ticked §8.1 and §8.3, noted VPN credentials come later]

Updated. The file now has your M2 Max (so Claude Code will build the Apple-chip version) and your Netflix profile "fouzan".

The VPN details can wait. Claude Code will build the "turn on the NordVPN app yourself" mode first, which needs nothing from you, and add the in-app switch once you send the details.

You're ready to open **streaming-hub-project-plan.md** in Claude Code. Tell it: "Read this file and start with section 14."

---

## 14. Instructions for Claude Code (start here)

1. Read this whole file. The owner is a **beginner**, so explain each step simply.
2. Ask the owner for the open items in **§8.3** (chip type, services, VPN choice, demo titles, app name, Netflix profile name) and confirm the TMDB token and EVS account exist (**§8.2**).
3. Do **P0 (license check)** first. Open each repo in §4, record its license, and decide copy vs re-implement.
4. Follow the phases in **§7** in the priority order given. After each phase, run it on the Mac and show the owner what works.
5. Resolve every **⚠️ VERIFY** item against live sources as you hit it.
6. Respect **§2 Hard boundaries** at all times.
7. Before the 29th evening: produce a **signed build**, test playback per service, write `README.md` + `DEMO.md`, and remind the owner to record a backup video.
