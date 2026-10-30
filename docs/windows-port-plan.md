# Union for Windows: plan and workflow

**Goal:** Union 1.1.0 ships a Windows installer alongside the Mac DMG, from the **same codebase**, with the same features, for up to ~10 users.
**Status:** planning (written 30 Oct 2026, after Union 1.0.0 for Mac).
**Estimate:** about 5–7 working days, plus access to a real Windows PC for testing.

---

## 1. What carries over, and what doesn't

About 80% of Union is plain JavaScript that doesn't care which OS it runs on: TMDB, JustWatch, availability decisions, search and filters, play order, Continue Watching, My List, ratings, the VPN bridge and the player automation (it drives the same Netflix/Hotstar/Prime web pages on both systems).

The engine is available for Windows: castLabs publishes `electron-v44.9.3+wvcus-win32-x64.zip` and `-win32-arm64.zip` for the exact version Union uses.

These are the places that are Mac-only today (found by going through the code):

| # | Where | Mac today | Windows plan |
|---|---|---|---|
| 1 | `main.js` main window | `titleBarStyle: 'hiddenInset'` + traffic lights; top bar leaves 96 px on the left for them | `titleBarStyle: 'hidden'` + `titleBarOverlay` (Windows draws — ☐ ✕ on the right); move the reserved space to the right |
| 2 | `src/player/playerWindow.js` | `titleBarStyle: 'hidden'`; login window is windowed | Fullscreen playback works as is; the **login window needs `titleBarOverlay`**, or it has no close button on Windows |
| 3 | `main.js` | No single-instance lock (macOS prevents two copies by itself) | `app.requestSingleInstanceLock()`; a second launch focuses the open window |
| 4 | `src/renderer/js/app.js` | ⌘F focuses search | Ctrl+F on Windows (keep ⌘F on Mac) |
| 5 | `tokens.css`, `automation/runtime.js` | Font stack starts with `-apple-system` / SF Pro | Add `"Segoe UI Variable", "Segoe UI"` to the stack (Mac unaffected) |
| 6 | `src/services/providers.js` | Apple TV hands off to the TV app with `videos://…` | **Research needed:** Apple's TV app for Windows (Microsoft Store) and its link scheme. Fallback: open `tv.apple.com` in the default browser |
| 7 | `src/services/vpn.js` `openVpnApp()` | `/Applications/NordVPN.app` | `C:\Program Files\NordVPN\NordVPN.exe` (confirm on a real install); fallback: nordvpn.com |
| 8 | `vpn.js`, `settings.js` wording | "macOS Keychain" | Same code: Electron's `safeStorage` uses Windows DPAPI. Only the wording changes ("encrypted by Windows") |
| 9 | `src/services/appData.js` (Delete Union completely) | Trashes `Union.app`; deletes `~/Library/...`, the plist and the Keychain entry | Deletes `%APPDATA%\The Union` (+ stray `%APPDATA%\Union`), then runs the installer's own `Uninstall Union.exe /S`. No Keychain step (the DPAPI key lives inside the data folder) |
| 10 | `scripts/evs-sign.js` | Mac only: VMP-sign, then ad-hoc `codesign` | Add a Windows branch that VMP-signs **after** code-signing (see §4) |
| 11 | `package.json` build | `mac` target + DMG | `win` target: NSIS installer, `build/icon.ico` |
| 12 | Comments/docs | `~/Library/Application Support/...` | Mention `%APPDATA%` too |

Not affected (checked): the VPN bridge listens on `127.0.0.1` only, so Windows Firewall won't prompt; the TMDB key bundling script is plain Node; region detection, history and settings use Electron's paths.

---

## 2. Design rule: one codebase, one platform module

All OS differences live in **one new file, `src/platform.js`**, instead of `if (process.platform === 'win32')` scattered everywhere:

```js
// src/platform.js (sketch)
const isWin = process.platform === 'win32';
module.exports = {
  isWin, isMac: process.platform === 'darwin',
  windowChrome: () => isWin ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#ffffff', height: 56 } }
                            : { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 20 } },
  nordVpnAppPaths: isWin ? ['C:\\Program Files\\NordVPN\\NordVPN.exe'] : ['/Applications/NordVPN.app', '/Applications/NordVPN IKE.app'],
  secretStoreName: isWin ? 'Windows' : 'the macOS Keychain',
  // …uninstall paths, Apple TV hand-off, etc.
};
```

The renderer gets `platform` through `preload.js` and sets `<body class="win">` or `<body class="mac">`, so CSS can move the top-bar padding and keyboard hints can say Ctrl or ⌘.

**Rule:** every phase must leave the Mac build working exactly as 1.0.0 does.

---

## 3. Workflow

```mermaid
flowchart LR
  A[Phase 0<br/>Set up Windows PC] --> B[Phase 1<br/>Platform layer<br/>on Mac]
  B --> C[Phase 2<br/>Windows changes]
  C --> D[Phase 3<br/>Build + sign<br/>installer]
  D --> E[Phase 4<br/>Test on Windows]
  E -->|bugs| C
  E --> F[Phase 5<br/>Release 1.1.0]
  F -.-> G[Phase 6, optional<br/>CI, ARM, cert]
```

**Branches and commits**
- Work on a branch `windows` cut from `main` (v1.0.0). `main` stays releasable for Mac at all times.
- One commit per task in the tables below, with a clear message; push the branch daily.
- Merge into `main` once Phase 4 passes; tag `v1.1.0`.
- Mac bug fixes found meanwhile go to `main` first, then `main` is merged into `windows`.

**Each task is done when:** it works on Windows, the Mac build is unchanged (quick smoke test: launch, play House on Netflix, VPN on/off), and the code passes `node --check`.

---

### Phase 0: Set up the Windows PC (½ day)

| Task | Done when |
|---|---|
| Windows 10/11 **x64** PC (Intel/AMD). A Mac virtual machine runs Windows **ARM**, and DRM is unreliable in VMs; use it only for UI checks | PC available |
| Install Git, **Node.js 22 LTS** (castLabs' installer needs ≥ 22.12), **Python 3** (`pip install castlabs-evs`) | `node -v`, `python -m castlabs_evs.vmp --help` work |
| `git clone` the repo, add the private `.env` (TMDB key), `npm install` | `node_modules/electron/dist/electron.exe` exists |
| Log in to EVS on that PC: `python -m castlabs_evs.account reauth` | `python -m castlabs_evs.vmp sign-pkg node_modules/electron/dist` prints "Signing: …electron.exe" |
| `npm start` | Union opens on Windows (Mac title bar, but working) |
| Install NordVPN for Windows and the Apple TV app (Microsoft Store) | Paths and app present for Phase 2 |

### Phase 1: Platform layer, done on the Mac (1 day)

| Task | Files | Done when |
|---|---|---|
| Create `src/platform.js`; move window chrome, NordVPN paths, secret-store wording, uninstall paths into it | `main.js`, `vpn.js`, `appData.js`, `playerWindow.js` | Mac behaves exactly as 1.0.0 |
| Expose `platform` in `preload.js`; set `body.mac` / `body.win` | `preload.js`, `app.js` | Class appears on `<body>` |
| CSS: top-bar padding and keyboard hints driven by the body class | `app.css` | Mac look unchanged |
| Single-instance lock (harmless on Mac) | `main.js` | Launching twice focuses the open window |

### Phase 2: Windows changes (1½–2 days)

| Task | Files | Done when |
|---|---|---|
| Title bar: `titleBarOverlay` with colours that follow light/dark; reserve ~140 px on the right of the top bar | `platform.js`, `app.css` | Window controls visible and not overlapping the VPN switch or ⚙︎, in both themes |
| Player login window gets the overlay too | `playerWindow.js` | Login windows can be closed/minimised |
| Ctrl+F for search; "Ctrl+W" in the player's close hint | `app.js`, `playerWindow.js` | Shortcuts work |
| Fonts: Segoe UI in the stack | `tokens.css`, `runtime.js` | Text looks native |
| "Open NordVPN app" uses the Windows path | `vpn.js` via `platform.js` | Button opens NordVPN |
| Settings/VPN wording: "encrypted by Windows" | `settings.js`, `vpn.js` | No "Keychain" on Windows |
| **Apple TV:** find the Windows TV app's link scheme (read its `AppxManifest.xml` protocols); if none, open `tv.apple.com` in the browser | `providers.js`, `play.js` | Play on an Apple TV title starts playback on Windows somehow, and the toast says where |
| **Delete Union completely** for Windows: detached `cmd` waits for Union to exit, deletes `%APPDATA%\The Union`, then runs `Uninstall Union.exe /S` | `appData.js` | Tested on a throwaway profile (`UNION_USER_DATA`), then once for real on the test PC |
| Scaling: check player automation clicks at 100%, 125% and 150% display scaling | — | Profile pick, episode click and Skip Intro work at each |

### Phase 3: Build and sign the installer (1 day)

| Task | Files | Done when |
|---|---|---|
| `build/icon.ico` from `build/icon.png` (16–256 px) | `build/` | Icon shows in Explorer and the taskbar |
| `win` config: NSIS, x64, **per-user install** (no admin prompt), desktop + Start menu shortcuts, `artifactName: Union-${version}-x64-setup.exe` | `package.json` | `npm run dist:win` produces the installer |
| `"dist:win": "node scripts/bundle-tmdb-key.js && electron-builder --win nsis --x64 -c.directories.output=release"` | `package.json` | TMDB key is bundled (same script as Mac) |
| **VMP signing for Windows** in an `afterSign` hook (see §4) | `scripts/evs-sign.js`, `package.json` | `python -m castlabs_evs.vmp verify-pkg release/win-unpacked` → "Signature is valid: streaming" |

### Phase 4: Test on Windows (1–1½ days)

See the test matrix in §5. Bugs go back to Phase 2 as small commits; re-run only the affected rows plus the smoke test.

### Phase 5: Release 1.1.0 (½ day)

| Task | Done when |
|---|---|
| Bump to `1.1.0`; build both installers (`npm run dist:dmg` on Mac, `npm run dist:win` on Windows) | `Union-1.1.0-arm64.dmg` and `Union-1.1.0-x64-setup.exe` |
| Merge `windows` → `main`, tag `v1.1.0`, GitHub release notes (no installers attached: they contain the TMDB key) | Release page live |
| Send installers to friends directly; tell Windows users about the SmartScreen screen (§6) | Friends installed |

### Phase 6 (optional, later)

- **GitHub Actions builds:** a `macos-14` + `windows-latest` matrix that builds both installers on every tag. Secrets: `TMDB_READ_ACCESS_TOKEN`, `EVS_ACCOUNT_NAME`, `EVS_PASSWD`; set `EVS_NO_ASK=1` and run `python -m castlabs_evs.account refresh -A … -P …` before signing (EVS tokens expire monthly). Keep the repo private, since build artifacts would contain the TMDB key.
- **Windows on ARM:** castLabs ships `win32-arm64`, but castLabs' docs say nothing about Widevine on Windows ARM; needs testing on real ARM hardware.
- **Code-signing certificate** (e.g. Azure Trusted Signing) to remove the SmartScreen warning. Not needed for 10 friends.

---

## 4. Build and signing pipeline (the order matters)

From castLabs' EVS docs: *"On macOS the VMP-signing needs to take place BEFORE the code-signing, whereas on Windows the VMP-signing needs to take place AFTER the code-signing, or things will break."*

```mermaid
flowchart TB
  subgraph Mac [Mac: npm run dist / dist:dmg]
    M1[Bundle TMDB key] --> M2[electron-builder packs Union.app] --> M3[afterPack: VMP sign] --> M4[ad-hoc codesign] --> M5[DMG]
  end
  subgraph Win [Windows: npm run dist:win]
    W1[Bundle TMDB key] --> W2[electron-builder packs win-unpacked] --> W3[Authenticode signing<br/>skipped for now: no certificate] --> W4[afterSign: VMP sign] --> W5[NSIS installer]
  end
```

- electron-builder runs `afterPack` before code-signing and `afterSign` after it, then builds the installer. So: Mac keeps VMP signing in `afterPack`; Windows does it in `afterSign`. If a certificate is added later, the order is already correct.
- `sign-pkg` takes the **folder that contains `Union.exe`** (`release/win-unpacked`), not the exe itself.
- Build the Windows installer **on Windows**. Electron-builder's `electronDist` only works for the platform that's installed, and editing the exe's icon/metadata from a Mac needs extra tools.
- Use the `streaming` signature (castLabs: persistent licences were removed from the CDM as of ECS v42).
- Don't publish to the Microsoft Store: castLabs says its sandbox breaks the Widevine CDM.

---

## 5. Test matrix (Windows 11 x64; repeat key rows on Windows 10)

| Area | Test | Pass when |
|---|---|---|
| Install | Run `Union-1.1.0-x64-setup.exe` on a clean user | SmartScreen → Run anyway; installs without admin; Start menu + desktop shortcut |
| First run | Splash → setup (no TMDB step, key bundled) | Services, country, sign-in, VPN, look all save |
| Window | Title bar overlay, light + dark, resize to minimum | Controls never overlap; top bar fits at 980 px |
| Single instance | Open Union twice | Second launch focuses the first |
| Playback | Netflix: House S2 episode | Profile picked, episode starts, intro skipped, Esc returns |
| Playback | JioHotstar, Prime Video, FanCode | Each starts or explains clearly |
| Apple TV | Severance S1 E2 | Opens per the Phase 2 decision, toast says where |
| Tracking | Continue Watching after 2 min | Episode + minutes left correct |
| VPN | Manual on/off; Automatic on a VPN-only title; Cancel | Country pill animates; player only; turns off on leave |
| Services | Switch Prime off | Prime gone everywhere except My List |
| Search | "lupin", "the office" | Only playable titles |
| Scaling | 100 / 125 / 150% | Automation clicks still land |
| Cache | Clear cache | Size drops, logins kept |
| Uninstall | Delete Union completely | Signed out; `%APPDATA%\The Union` gone; app removed from Apps & features |
| Mac regression | Smoke test on the Mac build | Same as 1.0.0 |

---

## 6. Risks and fallbacks

| Risk | Likelihood | Fallback |
|---|---|---|
| castLabs Electron doesn't install on Windows (Node too old) | Low | Node 22 LTS; or unzip `electron-v44.9.3+wvcus-win32-x64.zip` into `node_modules/electron/dist` (same as the README note for Mac) |
| VMP signing fails on Windows | Low | Check the EVS login on that PC; run `sign-pkg` by hand on `release/win-unpacked` |
| Netflix refuses playback on Windows | Medium | Verify the signature status; Netflix in Chromium on Windows is capped at 720p (expected, not a bug) |
| Apple TV app has no usable link scheme | Medium | Open `tv.apple.com` in the default browser |
| Player clicks miss at high display scaling | Medium | Use element clicks where possible; convert coordinates with the zoom factor |
| SmartScreen scares friends off | Medium | One line in the message: "More info → Run anyway"; later a certificate (Phase 6) |
| EVS token expired at build time | Medium | `python -m castlabs_evs.account reauth` (tokens last about a month) |
| Mac breaks while adding Windows | Low | `platform.js` rule + Mac smoke test on every task |

---

## 7. Definition of done for 1.1.0

- Every row of the test matrix passes on a real Windows 11 x64 PC.
- The Mac build passes the smoke test and is otherwise unchanged from 1.0.0.
- Both installers are VMP-signed (`verify-pkg` → "streaming") and include the TMDB key.
- README lists Windows install steps and the `%APPDATA%` data location.
- `v1.1.0` is tagged and released, with installers shared directly.
