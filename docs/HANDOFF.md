# Handoff: continuing Union on the Windows PC

**For a new Claude Code session (or anyone) picking this project up.** Written 30 Oct 2026 at the end of the Mac session that built Union 1.0 (updated for 1.0.1 the same day). Read this file and [windows-port-plan.md](windows-port-plan.md) before changing anything.

---

## 1. The owner and how to work with them

- **Owner:** Mohammed Fouzan Anwar (GitHub `SAMURAI-75`), lead of a 4-person student team. Union was built for the "Reverse Engineering: Beyond the Original" competition (30 Oct 2026, presented, went well) and is now being polished for ~10 friends on Mac and Windows.
- **They're a beginner.** Explain simply and briefly: what you did, what it means for them, and what you need from them. No jargon without a one-line explanation.
- **Ask before outward or hard-to-undo actions:** pushing to `main`, tags, GitHub releases, uploading files, deleting things, quitting their running Union. Pushing to the `windows` branch is routine.
- **Never handle their passwords or keys in chat.** They type their own NordVPN and castLabs credentials, and add GitHub secrets themselves (§7).
- **Ethics lines (kept throughout the project):** no DRM circumvention, no hiding the VPN or evading VPN detection, no pirate sources, never pick a streaming profile on their behalf or click "Add profile", never weaken TLS/certificate checks.

## 2. What Union is

An Electron desktop app (castLabs Electron **v44.9.3+wvcus**, which includes Google's Widevine DRM) that puts Netflix, Prime Video, JioHotstar, Apple TV and FanCode in one Apple-TV-style interface: search across services, where-to-watch by country, zero-click Play (picks the profile, opens the exact episode, skips intros), a VPN of your choice (any VPN app such as the free Proton VPN, which Union detects, or NordVPN built in for the player window only), Continue Watching with episode + minutes left, IMDb/Rotten Tomatoes/Letterboxd ratings, My List, Coming Soon, Live F1, first-run setup, Clear cache, Delete Union completely.

- **Repo:** `github.com/SAMURAI-75/Union` (private). README and CREDITS explain features and every open-source project used.
- **Branches:** `main` = Union **1.0.2** for Mac (tags `v1.0.0`, `v1.0.1`, `v1.0.2`; each GitHub release has a keyless DMG). `windows` = the Windows work in progress, with 1.0.1 merged in (this file lives here).
- **App id:** `com.theunion.app` (kept from the old name on purpose: changing it would lose saved logins). Data folder: `~/Library/Application Support/The Union` on Mac, `%APPDATA%\The Union` on Windows.

## 3. Code map

```
main.js                    startup, IPC handlers, fresh-install check, single-instance lock
preload.js                 the only bridge to the UI (window.union.*); also exposes union.platform
src/platform.js            EVERYTHING that differs between Mac and Windows (see rule in §6)
src/services/
  settings.js              settings.json; reads the TMDB key from bundled-key.json or .env
  tmdb.js                  TMDB (via api.tmdb.org: Jio blocks api.themoviedb.org), queued + disk cache
  justwatch.js             JustWatch private GraphQL: episode deep links, IMDb/RT scores
  region.js                watch now / needs VPN / not yours; hides switched-off services
  catalog.js               home rows, browse, search (only titles Union can play)
  play.js                  picks service + URL for Play, play order
  vpn.js, proxyBridge.js   NordVPN HTTPS proxies through a local 127.0.0.1 bridge (player only)
  history.js, progress.js  Continue Watching; progress reported by the player
  ratings.js, watchlist.js, upcoming.js, live.js, auth.js, providers.js
  appData.js               Clear cache, Delete Union completely (Mac + Windows paths)
src/player/playerWindow.js player window (persist:streaming session)
src/player/automation/*.js per-service "recipes" injected into the streaming sites
src/renderer/              UI: plain HTML/CSS/JS, no build step; js/setup.js = splash + first-run setup
scripts/
  evs-sign.js              Mac: castLabs VMP signing in afterPack (BEFORE code-signing)
  evs-sign-win.js          Windows: VMP signing in afterSign (AFTER code-signing)
  bundle-tmdb-key.js       copies the TMDB key into the build (or --none for public builds)
  ci-smoke.mjs             launches a built app on a throwaway profile and checks it works
.github/workflows/windows-build.yml   builds + smoke-tests the Windows installer on GitHub
build/                     icon.icns, icon.ico, DMG background
```

## 4. Setting up the PC

1. Install **Git**, **Node.js 22 LTS** (castLabs needs ≥ 22.12), **Python 3**, and Claude Code.
2. Get the code (Git asks you to sign in to GitHub once, the repo is private), then switch to the Windows branch:
   ```bash
   git clone https://github.com/SAMURAI-75/Union.git
   ```
   ```bash
   git checkout windows
   ```
3. Install, then download castLabs Electron (**its package has no install hook**, this step is required):
   ```bash
   npm ci
   ```
   ```bash
   node node_modules/electron/install.js
   ```
4. castLabs signing tools and login (the login lasts about a month; rerun `reauth` when signing fails):
   ```bash
   pip install castlabs-evs
   ```
   ```bash
   python -m castlabs_evs.account reauth
   ```
5. Create `.env` in the project folder with one line, `TMDB_READ_ACCESS_TOKEN=<the owner's key>`. The owner types it; it's never committed.
6. Run it:
   ```bash
   npm start
   ```
7. Optional: copy over the two local-only files from the Mac (§6) by USB/Drive.

## 5. Build commands

| Command | Makes | TMDB key inside? | Where |
|---|---|---|---|
| `npm start` | dev run | from `.env` | — |
| `npm run dist` | Mac app | yes | `dist/mac-arm64/Union.app` |
| `npm run dist:dmg` | Mac installer for friends | yes | `release/` |
| `npm run dist:dmg:public` | Mac installer for GitHub | **no** (setup asks) | `release/public/` |
| `npm run dist:win` | Windows installer for friends | yes | `release/Union-<v>-x64-setup.exe` |
| `npm run dist:win:public` | Windows installer for GitHub | **no** | `release/public/` |
| `npm run evs:verify` | checks the Mac app's castLabs signature | | |

Windows signature check: `python -m castlabs_evs.vmp verify-pkg release/win-unpacked` → must say *"Signature is valid: streaming"*. Build Mac things on the Mac and Windows things on Windows.

## 6. House rules

- **Secrets never go to GitHub:** `.env`, `src/services/bundled-key.json` and `release/` are git-ignored. Installers *with* the key are shared directly with friends; GitHub releases get the `:public` (keyless) builds only.
- **Local-only files on the Mac** (not in git, keep it that way if copied to the PC): `streaming-hub-project-plan.md` (the original context file; on the Mac it's marked `git update-index --skip-worktree`) and `presentation_explaination.md` (listed in `.git/info/exclude`).
- **One codebase:** OS differences go in `src/platform.js` (main process) and `U.isWin` / `U.device` / `U.secretStore` / `U.appleTvTarget` in `src/renderer/js/util.js`. **Every change must leave the Mac app behaving exactly like 1.0.**
- **Commits:** small, one task each, message explains what and why, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push the `windows` branch freely; merge to `main` only when the owner agrees.
- **Pull before you start** on either machine: `git pull`.
- **Test on throwaway profiles:** set `UNION_USER_DATA` to a folder whose path contains `union-test` (e.g. `%TEMP%\union-test-1`). That is also what puts "Delete Union completely" into its safe test mode. Never test the delete on the real data folder.
- **One Union at a time:** the single-instance lock means a dev run and the installed app can't share the real data folder. Quit the installed app first, or use a throwaway profile.
- **Don't rebuild an app while it's running.** Quit it first, or build into another folder (`-c.directories.output=...`).

### Product decisions to keep
Only titles one of *your* services can play appear (search, browse, rows). A service switched off in Settings disappears everywhere except My List. No "Available" badge (logos say it). Continue Watching shows "S1 E2 · Name" and "N min left", or nothing, never "… ago". Play order is drag-only. The VPN menu opens from a chevron; the country pill pops out of the VPN switch only while a VPN is on. Unsupported VPN region = plain red bar. Wording must be consistent across the app.
1.0.1 additions: **Coming Soon** lists only launches on your enabled services (no cinema-only or "platform TBA"). The **Home banner** is built daily from new releases on your services (shows that premiered or started a new season in the last 30 days, new-to-streaming movies) mixed with today's TMDB trending, only titles playable now without a VPN; the old curated list is just a fallback (`catalog.featuredNow`). **VPN is not NordVPN-only:** setting `vpnProvider` = `'app'` (default for new installs: any VPN app; the first-run setup gives step-by-step links for the free Proton VPN; Union re-checks the country on window focus and every 3 min) or `'nord'` (built-in NordVPN, Manual/Automatic; installs that already had a NordVPN login keep it). Proton offers no proxy logins, so it can't be built in. **Google sign-in** pop-ups in the player are denied with a toast pointing to the service's phone/email login: Google blocks sign-in inside apps, and getting round that would mean disguising the app (don't).

## 7. Where the Windows work stands

**Done (on `windows`, pushed):**
- Phase 1: `src/platform.js`, single-instance lock, `body.win`/`body.mac`, Ctrl+F/⌘F, "PC"/"Mac" wording, top bar leaves 150 px for the Windows buttons, Segoe UI font.
- Phase 2 (code): Windows title-bar overlay (follows light/dark), player login window overlay, Ctrl+W closes the player, NordVPN app path, Apple TV opens tv.apple.com in the browser, Delete Union completely runs the NSIS uninstaller via PowerShell.
- Phase 3: NSIS installer (x64, per-user, shortcuts, `build/icon.ico`), Windows VMP signing in `afterSign`.
- GitHub Actions build: green. Union starts on Windows, shows first-run setup, no JS errors. Installer downloadable from the run's artifacts.

**TV mode (1.0.3, from `main`):** Settings → Appearance → TV mode = full screen, zoom sized to the screen, arrow keys/Enter/Esc (`src/renderer/js/tv.js`, `applyTvMode` in `main.js`). Tested on the Mac only. The Windows CI smoke test checks it (1.0.4): full screen, focus ring, arrows along the tabs, Enter opens the tab: passed. The ☐ ✕ buttons stay visible in full screen (`windowControlsOverlay.visible`), so the top bar keeps its 150 px on the right. Still to check on the PC: the zoom on a real TV at 100%/150% scaling.

**Not verified yet (needs this PC):** the Proton VPN install path on Windows (`platform.otherVpnApps`, a guess) and that "Your VPN app" mode notices a Proton connection on Windows, Netflix/Prime playback (CI builds aren't VMP-signed until secrets exist), logins and profile picking, the VPN, Apple TV in the browser, the uninstaller, clicks at 125%/150% display scaling, whether the welcome-screen service logos load (they hadn't in the CI screenshot).

**Next, in order:**
1. Set up the PC (§4) and run `npm start`: check the Windows title bar, light/dark, and the app basics.
2. Work through the **test matrix in windows-port-plan.md §5**; fix issues as small commits on `windows`.
3. Research items: Apple's Windows TV app link scheme (read its `AppxManifest.xml` protocols; if usable, use it in `platform.appleTvLink`); confirm the NordVPN install path; display scaling.
4. Optional GitHub secrets for signed CI builds (owner adds them; GitHub → repo → Settings → Secrets and variables → Actions): `EVS_ACCOUNT_NAME`, `EVS_PASSWD`, and `TMDB_READ_ACCESS_TOKEN`.
5. Release 1.1.0 (plan §Phase 5): bump version (currently 1.0.6-beta.1), build both installers, merge to `main` with the owner's OK, tag, keyless installers on the release.

## 8. Gotchas we already hit (don't rediscover them)

- **castLabs Electron doesn't download on `npm install`**: run `node node_modules/electron/install.js`. Needs Node ≥ 22.12 (the Mac has Node 20 and an Electron unzipped by hand).
- **Signing order differs:** Mac = VMP before code-signing (afterPack); Windows = VMP after code-signing (afterSign). `sign-pkg` takes the folder containing the `.app`/`.exe`, not the file.
- **electron-builder strips `build` from the packaged `package.json`**: never read it at runtime (that crashed the signed app once; `APP_ID` is hard-coded in `appData.js`).
- **electron-builder publishes to GitHub by itself on CI**: every build script has `--publish never`.
- **Resolve paths lazily:** anything computed when a module loads runs before `main.js` pins the data folder (the TMDB cache once went to a stray "Union" folder; it's tidied on startup now).
- **Jio blocks `api.themoviedb.org`**: use `api.tmdb.org`.
- **NordVPN's server API is fetched with Electron's `net.fetch`** (Chromium's network stack), not Node's `fetch`: on a home network with broken IPv6 / HTTPS inspection, Node's fetch failed with a bare "fetch failed" while Safari worked (fixed in 1.0.2). Prefer `net.fetch` for new network code.
- **Testing through DevTools (CDP):** run with `--remote-debugging-port=9333`. Background windows freeze rendering, so bring the window to the front before screenshots. Node 20 needs `--experimental-websocket` for the CDP scripts; Node 22 doesn't.
- **Expected limits:** Netflix in Chromium on Windows is capped at 720p; Apple refuses third-party players (error -1002), hence the hand-off; Microsoft Store packaging breaks Widevine (don't).
- **First launch is blocked** on unsigned apps: Mac → System Settings → Privacy & Security → Open Anyway; Windows SmartScreen → More info → Run anyway.

## 9. Suggested first message on the PC

> Read docs/HANDOFF.md and docs/windows-port-plan.md. I've set up the PC (§4). Start the Windows testing from step 1 of §7 and explain each result simply.
