// Union — Electron main process.
// Engine: castLabs Electron for Content Security (Widevine CDM). Startup pattern from the castLabs README:
// wait for components.whenReady() before opening windows that play DRM video.
const { app, components, BrowserWindow, ipcMain, session, shell, nativeTheme, screen, net, safeStorage } = require('electron');

// Test hook (only with UNION_TEST_BLOCK=<file>): requests to any host named in that file (one per
// line, checked on every request) fail as if the service were down. For testing outage handling.
if (process.env.UNION_TEST_BLOCK) {
  const blocked = url => { try { const host = new URL(String(url?.url || url)).host; return require('fs').readFileSync(process.env.UNION_TEST_BLOCK, 'utf8').split(/\s+/).some(x => x && host.includes(x)); } catch { return false; } };
  const wrap = f => (url, ...rest) => (blocked(url) ? Promise.reject(new Error('blocked by UNION_TEST_BLOCK')) : f(url, ...rest));
  globalThis.fetch = wrap(globalThis.fetch);
  net.fetch = wrap(net.fetch.bind(net));
}
const fs = require('fs');
const path = require('path');

const settings = require('./src/services/settings');
const tmdb = require('./src/services/tmdb');
const region = require('./src/services/region');
const catalog = require('./src/services/catalog');
const providers = require('./src/services/providers');
const platform = require('./src/platform');
const live = require('./src/services/live');
const health = require('./src/services/health');
const liveTiming = require('./src/services/liveTiming');
const vpn = require('./src/services/vpn');
const play = require('./src/services/play');
const player = require('./src/player/playerWindow');
const auth = require('./src/services/auth');
const history = require('./src/services/history');
const upcoming = require('./src/services/upcoming');
const progress = require('./src/services/progress');
const ratings = require('./src/services/ratings');
const watchlist = require('./src/services/watchlist');
const justwatch = require('./src/services/justwatch');
const appData = require('./src/services/appData');
const padKeys = require('./src/padKeys');

app.setName('Union');
platform.useOwnSecretStore(app); // Linux (Steam Deck): one password store in Game Mode and Desktop Mode
// The app used to be called "The Union". Keep its data folder (logins, settings, Continue
// Watching) where it was, so the rename doesn't sign you out of everything.
app.setPath('userData', path.join(app.getPath('appData'), 'The Union'));
// Test hook: a throwaway data folder (tests of first-run setup and "Delete Union completely").
if (process.env.UNION_USER_DATA) app.setPath('userData', process.env.UNION_USER_DATA);
// Fresh install = no settings file yet. Only then do the splash screen and setup appear.
if (!fs.existsSync(path.join(app.getPath('userData'), 'settings.json'))) settings.update({ setupDone: false });
let mainWindow = null;
let engine = { ready: false, status: {}, error: null };

// Ferdium-style user-agent cleanup: drop "Electron/x" and our app token so services see plain Chrome.
// Compatibility only (some sites refuse unknown browsers); this is not DRM circumvention.
function cleanUserAgent(ua) {
  return ua.replace(/\s?Electron\/[\d.]+\S*/g, '').replace(/\s?(the-union|(The ?)?Union)\/[\d.]+\S*/gi, '').replace(/\s{2,}/g, ' ').trim();
}

function createMainWindow() {
  const s = settings.get();
  nativeTheme.themeSource = s.theme;
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    ...platform.mainWindowChrome({ dark: nativeTheme.shouldUseDarkColors }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#f5f5f7',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('did-finish-load', () => applyTvMode(settings.get().tvMode));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  // Surface UI warnings/errors in the terminal (handy when running `npm start`).
  mainWindow.webContents.on('console-message', (event, level, legacyMessage, line, source) => {
    const lvl = event?.level ?? level;
    if (lvl === 'warning' || lvl === 'error' || lvl >= 2) console.log(`[ui:${lvl}] ${event?.message ?? legacyMessage} (${(event?.sourceId ?? source ?? '').split('/').pop()}:${event?.lineNumber ?? line})`);
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

// TV mode (Settings → Appearance): full screen and everything bigger, sized to the screen
// (a 1080p TV → 1.5×). The arrow-key moving is in the UI (src/renderer/js/tv.js).
function applyTvMode(on) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { width } = screen.getDisplayMatching(mainWindow.getBounds()).workAreaSize;
  mainWindow.webContents.setZoomFactor(on ? Math.min(2, Math.max(1.25, width / 1280)) : 1);
  if (mainWindow.isFullScreen() !== Boolean(on)) mainWindow.setFullScreen(Boolean(on));
}

const send = (channel, payload) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send(channel, payload);

player.setHost(() => mainWindow); // the Steam Deck's in-window player lives in Union's window
player.setEventHandler(evt => {
  // Remember sign-in state so the next Play can skip services you're signed out of.
  if (evt.type === 'login') auth.record(evt.service, false);
  // 'signed-in' = the site itself says so (no toast; e.g. JioHotstar, which has no tell-tale cookie).
  if (evt.type === 'logged-in' || evt.type === 'signed-in' || evt.type === 'playing') auth.record(evt.service, true);
  if (evt.type === 'live-link' && evt.title && /^https:\/\//.test(evt.url || '')) liveLinks.set(evt.title, { url: evt.url, at: Date.now() });
  // Remember profile names seen on a service's "Who's watching?" screen, for the Settings dropdown.
  if (evt.type === 'profiles' && evt.service && Array.isArray(evt.names)) {
    const known = settings.get().knownProfiles || {};
    settings.update({ knownProfiles: { ...known, [evt.service]: evt.names.slice(0, 12) } });
  }
  // Episode + position tracking (saved in history.json); a finished show leaves Continue Watching.
  if (evt.type === 'progress') {
    progress.onProgress(evt).then(async r => {
      if (!r.changed) return;
      send('history:changed', await historyWithArt());
      if (r.removed) send('player:event', { type: 'finished-title', title: r.entry?.title, service: evt.service });
    }).catch(err => console.error('[progress]', err));
  }
  // Not on that service (or not in your plan there): move on to your next service that has it; the
  // app says what happened when it opens it ('switched'), so this error isn't shown on its own.
  const movingOn = evt.type === 'error' && (evt.kind === 'not-found' || (evt.kind === 'subscription' && lastPlay?.service === evt.service && Date.now() - lastPlay.at < 15 * 60000));
  if (movingOn) { notOnService(evt).catch(e => console.error('[play] next service:', e)); return; }
  send('player:event', evt);
  // A playback error closes the player, so you land back in Union with the explanation.
  if (evt.type === 'error' && evt.kind !== 'network') setTimeout(() => player.close(), 1200);
  // "Cancel" under the loading spinner: stop and go back.
  if (evt.type === 'cancel') player.close();
  if (evt.type === 'closed') {
    vpn.endAutoSession().catch(() => {}); // Automatic mode turned the VPN on for this show → off again
    if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
    // Just closed a "Log in" window: look again so Settings shows the new sign-in state.
    if (evt.mode === 'login' && evt.service) auth.refresh(evt.service).then(() => send('services:changed')).catch(() => {});
  }
});

vpn.setChangeHandler(st => { send('vpn:changed', st); send('region:changed', st.detected); });

// ---------- IPC: everything the UI can ask for ----------
// Read once by preload (sync): where Apple TV titles open, for the UI's wording.
// Game controller in Union's window (src/renderer/js/gamepad.js): press the matching real key.
ipcMain.on('pad:key', (e, key) => { if (mainWindow && e.sender === mainWindow.webContents) padKeys.press(e.sender, key); });
ipcMain.on('platform:appleTvTarget', e => { e.returnValue = platform.appleTvTarget(); });

const handle = (channel, fn) => ipcMain.handle(channel, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; } catch (err) { console.error(`[ipc ${channel}]`, err); return { ok: false, error: err.message }; }
});

// Service-health tape: which data sources are down (see src/services/health.js).
health.onChange(list => send('health:changed', list));
handle('health:get', () => health.list());
handle('health:reset', () => health.reset());

handle('settings:get', () => settings.publicView());
handle('settings:set', async patch => {
  const clean = { ...patch };
  delete clean.hasToken; delete clean.tokenPreview;
  if (clean.tmdbToken === '' || clean.tmdbToken === undefined) delete clean.tmdbToken;
  delete clean.nord; delete clean.vpnOn; // credentials and the switch have their own calls below
  settings.update(clean);
  if (clean.theme) nativeTheme.themeSource = clean.theme;
  if (clean.tvMode !== undefined) applyTvMode(clean.tvMode);
  return settings.publicView();
});
handle('tmdb:test', () => tmdb.testConnection());
handle('engine:status', () => ({ ...engine, status: safeStatus() }));
handle('providers:list', () => providers.publicList());

// Services switched off in Settings are hidden everywhere except My List (and Settings itself).
const enabled = () => new Set(settings.get().myServices);
const onlyEnabled = key => !key || !providers.byKey[key] || enabled().has(key);

handle('home:rows', () => catalog.ROWS.filter(r => onlyEnabled(r.id))); // e.g. no "Popular on Prime Video" 
handle('home:row', id => catalog.row(id));
handle('catalog:browse', filters => catalog.browse(filters));
handle('catalog:search', (query, filters) => catalog.search(query, filters));
handle('catalog:filters', () => catalog.filterOptions());
handle('title:details', async (type, id) => {
  const d = await tmdb.details(type, id);
  const launch = upcoming.launchFor(d); // upcoming premiere / season / release, if any
  // Only launches on one of your streaming services (no cinema-only or "platform TBA" releases).
  return { ...d, launch: launch?.service && onlyEnabled(launch.service) ? launch : null };
});
handle('upcoming:list', async () => (await upcoming.list()).filter(i => i.launch?.service && onlyEnabled(i.launch.service)));
handle('title:ratings', (type, id) => ratings.forTitle(type, id));

// My List: saved titles, returned with today's availability so the tab can group them.
handle('watchlist:list', async () => region.annotate(watchlist.list()));
handle('watchlist:has', (type, id) => watchlist.has(type, id));
handle('watchlist:add', async item => {
  // Cards like Continue Watching don't carry genres/year; fetch them so My List can group by genre.
  if (!item.genreIds?.length || !item.year || !item.poster) {
    try { const d = await tmdb.details(item.type, item.id); item = { ...d, ...Object.fromEntries(Object.entries(item).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))) }; } catch { /* save what we have */ }
  }
  const l = watchlist.add(item); send('watchlist:changed', l); return l;
});
handle('watchlist:remove', (type, id) => { const l = watchlist.remove(type, id); send('watchlist:changed', l); return l; });
handle('play:order', () => ({ recommended: play.RECOMMENDED, effective: play.playOrder() }));
handle('title:season', (id, n) => tmdb.season(id, n));
handle('title:availability', (type, id) => region.forTitle(type, id));

handle('region:detect', force => region.detectCountry(force));
handle('vpn:status', force => vpn.status(force));
handle('vpn:on', country => vpn.turnOn(country));
handle('vpn:off', () => vpn.turnOff());
handle('vpn:openApp', () => vpn.openVpnApp());
handle('vpn:saveLogin', (username, password) => { vpn.saveCredentials(username, password); return vpn.status(); });
handle('vpn:clearLogin', async () => { await vpn.turnOff(); vpn.clearCredentials(); return vpn.status(); });
handle('vpn:testLogin', country => vpn.testLogin(country));

handle('live:list', async () => {
  const data = await live.list();
  // Something's live or about to start: open the connection to its service now.
  play.warm([...data.live, ...(data.startingSoon || [])].flatMap(e => e.watch.map(w => w.service)).filter(onlyEnabled));
  const trim = ev => ({ ...ev, watch: ev.watch.filter(w => onlyEnabled(w.service)) });
  return { ...data, live: data.live.map(trim), upcoming: data.upcoming.map(trim) };
});

// Live banner (Live tab): the UI keeps asking for a sport while the banner is on screen.
liveTiming.setUpdateHandler(view => send('live:timing', view));
handle('live:watch', sport => liveTiming.watch(sport));
handle('live:unwatch', sport => { liveTiming.unwatch(sport); return true; });

// Automatic VPN: a title that needs a VPN → pick the NordVPN country (from where your services
// have it, in your Play order), connect, then play. "Cancel" while connecting turns it off again.
let pendingPlay = 0;
handle('play:cancel', async () => { pendingPlay++; await vpn.endAutoSession(); player.close(); return true; });
const checkingSignIn = k => send('player:event', { type: 'checking-signin', service: k });
// Titles a service turned out not to have (its link led elsewhere): skipped for the rest of the session.
const notHere = new Set();
const notHereKey = (service, req) => `${service}|${req.type}|${req.id}`;
let lastPlay = null; // the last Play, so "not on this service" can move on to the next one
handle('play:title', req => playTitle(req));
// Test hook (only with UNION_TEST_HOOKS=1): open the player on any page, as if Play had chosen it.
if (process.env.UNION_TEST_HOOKS) handle('test:window', what => { if (what === 'minimize') mainWindow.minimize(); else if (what === 'hide') mainWindow.hide(); else { mainWindow.restore(); mainWindow.show(); mainWindow.focus(); mainWindow.moveTop(); } return true; });
if (process.env.UNION_TEST_HOOKS) handle('test:openPlayer', ({ opts, req }) => { lastPlay = { req, service: opts.service, at: Date.now() }; player.open(opts); return true; });
async function playTitle(req) {
  const ticket = ++pendingPlay;
  req = { ...req, exclude: [...new Set([...play.playOrder().filter(k => notHere.has(notHereKey(k, req))), ...play.knownUnavailable(req.type, req.id)])] };
  let r = await play.resolve(req, { onChecking: checkingSignIn });
  if (!r.ok && r.reason === 'vpn' && settings.get().vpnProvider === 'nord' && settings.get().vpnMode === 'auto') {
    const st = await vpn.status();
    const pick = st.hasCredentials && await vpn.bestCountry(r.abroad || {}, play.playOrder());
    if (pick) {
      send('vpn:connecting', { country: pick.country, title: req.title });
      try { await vpn.turnOn(pick.country, { auto: true }); }
      catch (err) { send('vpn:connecting', null); return { ok: false, reason: 'vpn-failed', error: err.message, country: pick.country }; }
      send('vpn:connecting', null);
      if (ticket !== pendingPlay) { await vpn.endAutoSession(); return { ok: false, reason: 'cancelled' }; }
      r = await play.resolve({ ...req, service: req.service || pick.service, region: pick.country }, { onChecking: checkingSignIn });
      if (r.ok) r.vpnAuto = { country: pick.country };
      else await vpn.endAutoSession();
    } else if (st.hasCredentials) {
      r.noNordCountry = true; // available abroad, but only in countries NordVPN has no servers in
    }
  }
  if (r.ok && r.player) { // the loading screen says which VPN country it's going through
    const v = await vpn.status();
    Object.assign(r.player, { vpnCountry: v.on ? v.country : null, vpnAuto: Boolean(r.vpnAuto) });
  }
  if (r.ok && r.external) await shell.openExternal(r.url); // e.g. Apple's TV app
  else if (r.ok) player.open(r.player);
  if (r.ok) {
    lastPlay = { req, service: r.external ? r.service : r.player.service, at: Date.now() };
    history.record({ ...req, service: r.external ? r.service : r.player.service, external: Boolean(r.external) });
    send('history:changed', await historyWithArt());
  }
  return r;
}

// The player says the title isn't on that service after all (stale link, home-page banner…):
// close it, remember, and open the next of your services that has it.
async function notOnService(evt) {
  const lp = lastPlay;
  player.close();
  if (!lp || lp.service !== evt.service || Date.now() - lp.at > 15 * 60000) return;
  notHere.add(notHereKey(evt.service, lp.req));
  play.noteVerdict(evt.service, lp.req.type, lp.req.id, evt.kind === 'subscription' ? 'plan' : 'missing'); // the show's page says so next time
  for (let i = 0; i < 40 && player.isOpen(); i++) await new Promise(r => setTimeout(r, 100)); // let it close first
  const r = await playTitle({ ...lp.req, service: undefined }).catch(e => ({ ok: false, error: e.message }));
  console.log('[play] not on', evt.service, '→ next:', JSON.stringify({ ok: r.ok, reason: r.reason, error: r.error, service: r.player?.service || r.service }));
  const to = r.ok ? (r.external ? r.service : r.player?.service) : null;
  send('player:event', to ? { type: 'switched', from: evt.service, service: to, title: lp.req.title, why: evt.kind } : { type: 'not-anywhere', service: evt.service, title: lp.req.title, reason: r.reason, why: evt.kind });
}
// Live pages the player found (e.g. SonyLIV's page for tonight's UFC card), by event: reopening goes straight there.
const liveLinks = new Map();
handle('play:prefetch', req => play.prefetch(req));
handle('play:checkListings', (req, opts) => play.checkListings(req, opts));
handle('play:live', async event => {
  const here = region.currentRegion();
  const w = event.watch?.find(x => x.country === here) || event.watch?.find(x => x.service === 'fancode');
  if (!w) return { ok: false, reason: 'no-stream' };
  if (!settings.get().myServices.includes(w.service)) return { ok: false, reason: 'not-mine', service: w.service };
  // Signed in? Don't open the stream just to land on a login page.
  let signedIn = await auth.isSignedIn(w.service);
  if (signedIn === null) { checkingSignIn(w.service); signedIn = await auth.refresh(w.service); }
  if (signedIn === false) return { ok: false, reason: 'signin', service: w.service };
  // Opened this event before? Go straight to the live page the player found last time.
  const title = `${event.title} ${event.session}`;
  const known = liveLinks.get(title);
  const url = known && Date.now() - known.at < 6 * 3600000 ? known.url : w.url;
  player.open({ service: w.service, url, title, mode: 'live', autoSkip: false });
  return { ok: true, service: w.service, url };
});
handle('services:login', key => {
  const p = providers.byKey[key];
  if (!p) throw new Error(`Unknown service ${key}`);
  player.open({ service: key, url: p.loginUrl, title: `Log in to ${p.name}`, mode: 'login', profile: settings.get().profiles?.[key] || '' });
  return true;
});
handle('services:signOutAll', async () => {
  await session.fromPartition('persist:streaming').clearStorageData();
  auth.forgetAll();
  return true;
});
handle('services:status', () => auth.statusAll(providers.PROVIDERS.map(p => p.key)));
// Settings → Services → Refresh: check each turned-on service again now (one at a time).
handle('services:refresh', async keys => {
  const list = (Array.isArray(keys) && keys.length ? keys : settings.get().myServices).filter(k => providers.byKey[k]);
  for (const k of list) await auth.refresh(k).catch(() => {});
  return auth.statusAll(providers.PROVIDERS.map(p => p.key));
});
handle('player:close', () => player.close());
// Every card looks the same ("S1 E2 · Half Loop"): fill in missing artwork and missing or junk
// episode names (page-title scraps like "on JioHotstar") from TMDB, and remember them.
const JUNK_NAME = /\b(jio ?hotstar|hotstar|netflix|prime video|apple tv|disney)\b|^on\s/i;
async function historyWithArt() {
  for (const e of history.list()) {
    const patch = {};
    try {
      if (!e.backdrop && !e.poster) { const d = await tmdb.details(e.type, e.id); Object.assign(patch, { backdrop: d.backdrop, poster: d.poster }); }
      if (e.type === 'tv' && e.season && e.episode && (!e.episodeName || JUNK_NAME.test(e.episodeName))) {
        const s = await tmdb.season(e.id, e.season);
        patch.episodeName = s.episodes.find(x => x.number === e.episode)?.name || null;
      }
    } catch { /* offline: try next time */ }
    if (Object.keys(patch).length) history.update(e.type, e.id, patch);
  }
  return history.list().filter(e => onlyEnabled(e.service)); // kept on disk; back when you switch it on
}
handle('history:list', () => historyWithArt());
handle('history:remove', (type, id) => history.remove(type, id).filter(e => onlyEnabled(e.service)));
handle('history:clear', () => history.clear());
// First-run setup, cache and "Delete Union completely" (Settings → Data & privacy).
handle('app:setup', () => { const s = settings.get(); return { needed: s.setupDone === false, hasToken: Boolean(s.tmdbToken), vpnBuiltIn: Boolean(settings.bundledNord()), packaged: app.isPackaged }; });
handle('app:cacheSize', () => appData.cacheSize());
handle('app:clearCache', () => appData.clearCache([tmdb, ratings, justwatch, upcoming]));
handle('app:uninstall', () => appData.uninstall({ vpn, auth, player }));
// Really online? (Wi-Fi can be connected with no internet behind it.) A tiny request to Google's
// "generate_204" check page, the same one phones use; 4 s at most.
handle('app:online', async () => {
  if (!net.isOnline()) return false;
  try {
    const res = await Promise.race([net.fetch('https://www.gstatic.com/generate_204', { method: 'HEAD', cache: 'no-store' }), new Promise((_, j) => setTimeout(() => j(new Error('timeout')), 4000))]);
    return res.status === 204 || res.ok;
  } catch { return false; }
});
handle('shell:open', url => {
  if (!/^https:\/\//.test(url)) throw new Error('Only https links can be opened');
  return shell.openExternal(url);
});

function safeStatus() { try { return components.status(); } catch { return {}; } }

// ---------- one Union at a time ----------
// macOS already opens the running copy; Windows would start a second one.
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();
app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
});

// ---------- startup ----------
app.whenReady().then(async () => {
  if (!firstInstance) return;
  platform.allowOwnSecretStore(safeStorage);
  // Windows draws its title-bar buttons itself: keep them readable after a light/dark switch (no-op on Mac).
  nativeTheme.on('updated', () => platform.updateTitleBar(mainWindow, nativeTheme.shouldUseDarkColors));
  app.userAgentFallback = cleanUserAgent(app.userAgentFallback);
  const streaming = session.fromPartition('persist:streaming');
  streaming.setUserAgent(cleanUserAgent(streaming.getUserAgent()));

  appData.tidyStrayFolder();
  // Steam Deck: give Union's Steam library entry its art (src/steamArt.js). Only adds missing files.
  if (platform.isLinux && app.isPackaged) {
    setTimeout(() => { try { const added = require('./src/steamArt').install(); if (added.length) console.log('[steam] library art added:', added.length, 'files'); } catch (e) { console.error('[steam] art:', e.message); } }, 3000);
  }
  createMainWindow(); // our UI doesn't need DRM, so show it straight away

  try {
    await components.whenReady();
    engine = { ready: true, status: safeStatus(), error: null };
    console.log('[engine] components ready:', engine.status);
  } catch (err) {
    engine = { ready: false, status: safeStatus(), error: err.message };
    console.error('[engine] components failed:', err);
  }
  send('engine:changed', engine);

  await vpn.applyFromSettings();
  region.detectCountry(true).then(r => send('region:changed', r)).catch(() => {});

  // Head start: a little after launch, quietly check any of your services we're unsure you're
  // signed in to (so the first Play doesn't wait for it), then open connections to them.
  setTimeout(async () => {
    const mine = settings.get().myServices;
    for (const k of mine) if (await auth.isSignedIn(k) === null) await auth.refresh(k).catch(() => {});
    send('services:changed');
    play.warm(mine);
  }, 20000);
});

app.on('activate', () => { if (!mainWindow) createMainWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
