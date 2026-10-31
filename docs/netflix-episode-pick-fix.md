# Windows testing, 31 Oct 2026: bugs found and fixed

**For Claude on the Mac.** These bugs turned up while testing the `windows` branch on the Windows PC. **None of them is Windows-only**, so the Mac build (Union 1.0.2 on `main`) most likely has all three. This file says what was wrong, how it was found, what changed, and how to check the same thing on the Mac.

Commits on `windows` (merge or cherry-pick them into `main` once they're confirmed on the Mac):

| Commit | What |
|---|---|
| `98c1ae7` | Netflix: pick the profile and the right season again (bugs 1–3) |
| `f9026ad` | JioHotstar: know you're signed in without playing first (bug 4) |
| `6b2fc9c` | Windows only: Apple TV titles go to Apple's TV app when it's installed (not a bug, listed for completeness) |

---

## The Netflix episode bug (bugs 1–3)

### Symptom
Play on a specific episode that JustWatch has no direct link for (so Union has to pick it on Netflix's title page) played the **wrong episode**.

- Test: **House**, TMDB `tv/1408`, ask for **S2 E3** ("Humpty Dumpty"). Netflix title `70136117`.
- Got: **S6 E3** "Epic Fail" (or the show just resumed where it was left off, S6 E12).
- Same at 100%, 125% and 150% display scaling, so it wasn't a scaling problem.

The flow in `src/player/automation/netflix.js`: "Who's watching?" → pick the profile → title page → open the season menu → pick the season → click episode N. It broke in three places.

### Bug 1: the profile screen was never handled
Netflix now draws profile tiles as

```html
<div data-uia="profile-selector">
  <button data-uia="profile-selector+tile-CENFWAAEVRGG5CXMW4BKDI32QU">… Fouzan</button>
```

The recipe only looked for `[data-uia="profile-link"], .profile-link, .list-profiles a`, so it found no profiles and never clicked one. After ~17 s of "episode list not found" it fell back to `/watch/<titleId>`, which **resumes** the show.

**Fix:** add `[data-uia^="profile-selector+tile"]` to the profile selector list (old selectors kept).

### Bug 2: the season menu ignores script clicks
The season toggle is `<button data-uia="dropdown-toggle" aria-haspopup="true">Season 6</button>`. A script `click()` (synthetic events) does nothing; `aria-expanded` stays `false`. Items, once open:

```html
<ul data-uia="dropdown-menu" role="menu">
  <li data-uia="dropdown-menu-item" role="menuitem">Season 2&nbsp;&nbsp;<span>(24 Episodes)</span></li>
```

**Fix:** use `c.press()` (a real mouse click via `webContents.sendInputEvent`, already in the runtime for Apple TV) for the toggle and the menu item. A real click lands a tick or two later (the loop ticks every 700 ms), so the recipe waits **2 s after each press** (`c.state.seasonPressAt`); pressing the toggle again sooner just closes the menu. It only opens the menu if `aria-expanded !== 'true'`.

### Bug 3 (the real cause of "S6 E3"): reading the current season from the wrong element
```js
const currentSeason = text(q('[data-uia="dropdown-toggle"], .episodeSelector-dropdown', selector));
```
`querySelector` with a comma list returns the **first match in document order**, which is the wrapper `.episodeSelector-dropdown`. That wrapper also contains the open menu, so while the menu is open its text is "Season 6 Season 1 (22 Episodes) Season 2 (24 Episodes) …". The regex `Season\s*2\b` matched, the recipe thought Season 2 was already selected, and it clicked episode 3 of Season 6.

**Fix:** read the toggle button first: `q('[data-uia="dropdown-toggle"]', selector) || q('.episodeSelector-dropdown', selector)`.

### How it was found (works the same on the Mac)
1. Run Union with a debug port and a throwaway profile:
   ```bash
   UNION_USER_DATA=/tmp/union-test-mac npx electron . --remote-debugging-port=9333
   ```
   (Use a signed engine, or Netflix won't play. Log in to Netflix in that profile once.)
2. From the main window (CDP target whose URL contains `index.html`), start the play:
   ```js
   union.play.title({ type: 'tv', id: 1408, title: 'House', year: 2004, season: 2, episode: 3, service: 'netflix' })
   ```
3. On the Netflix page target (URL contains `netflix.com`), record every click as soon as the path starts with `/title`:
   ```js
   window.__clk = []; const t0 = performance.now();
   for (const type of ['mousedown', 'click']) document.addEventListener(type, e => __clk.push(
     ((performance.now() - t0) / 1000).toFixed(1) + 's ' + type + (e.isTrusted ? ' REAL ' : ' script ') +
     ((e.target.closest('[data-uia]') || e.target).dataset?.uia) + ' ' + (e.target.innerText || '').trim().slice(0, 30)), true);
   ```
   ~6 s later read `JSON.stringify({ path: location.pathname, clicks: __clk, attempts: window.__union.attempts })`.

   **Before the fix:** `REAL dropdown-toggle "Season 6"`, then ~1 s later `script titleCard--container "3 Epic Fail"`: the season was never picked.
   **After the fix:** `REAL dropdown-toggle "Season 6"` → 2 s → `REAL dropdown-menu-item "Season 2 (24 Episodes)"` → `script titleCard--container "3 Humpty Dumpty"`.
4. Close the player and read `(await union.history.list())[0]`: it must say `season: 2, episode: 3`.

### Test on the Mac
After merging `98c1ae7`, restart Union (recipes are loaded once at startup), then:

| Test | Pass when |
|---|---|
| House S2 E3 (`tv/1408`) | Profile **Fouzan** picked by itself; plays "Humpty Dumpty" |
| House S3 E5 | Plays "Fools for Love" |
| Any show + Play (no episode) | Starts or resumes as before |
| A movie | Plays as before |

If Netflix changed again: the selectors to re-check are `profile-selector+tile-*`, `episode-selector`, `dropdown-toggle`, `dropdown-menu-item`, `titleCard--container`.

---

## Bug 4: JioHotstar always looked signed out

### Symptom
After logging in to JioHotstar in Union, Settings and the first-run setup still showed it as not signed in, and Play treated it as unknown.

### Cause
`src/services/auth.js` decides "signed in?" from cookies, but JioHotstar has no rule there: guests get the same cookies as members (`userUP`, `userHID`, `userPID`, `deviceId`…). The fallback is what the player saw, and the player only reports `logged-in` if it saw the login form and then saw it go away in the same window. So a login done earlier, or one the recipe didn't recognise, never counted.

The site does record it itself: `localStorage.loginState` = `{"value":"LOGGEDIN"}` when signed in.

### Fix (`f9026ad`)
- `src/player/automation/hotstar.js`: if `loginState` is `LOGGEDIN`, report a silent `signed-in` event once (the value never leaves the page).
- `main.js`: `signed-in` records the service as signed in, like `logged-in` (no toast).
- `src/renderer/js/setup.js`: the sign-in step refreshes on `signed-in`.

### Test on the Mac
In a profile that's logged in to JioHotstar, from the main window:
```js
const before = (await union.services.status()).hotstar;   // was null before the fix
union.services.login('hotstar');                          // opens hotstar.com in the player
await new Promise(r => setTimeout(r, 12000));
(await union.services.status()).hotstar;                  // must be true
```

---

## Other findings from the Windows test (no code change)

- **Netflix needs a VMP-signed engine even in dev.** `python -m castlabs_evs.vmp sign-pkg node_modules/electron/dist` once per machine (after `castlabs_evs.account reauth`) makes `npm start` play Netflix.
- **Apple TV fails in Chrome too** ("An Error Occurred" on tv.apple.com in plain Chrome on Windows), so the browser hand-off isn't a real option on Windows. The Windows Apple TV app registers `videos://` (its `AppxManifest.xml`), and `videos://…?action=play` starts the episode, so Union now uses it when installed (`6b2fc9c`; Mac behaviour unchanged).
- **Jio DNS blocks `api.themoviedb.org`** on the PC too (resolves to a Jio address). Union already uses `api.tmdb.org`; only manual tests against `api.themoviedb.org` were affected.
