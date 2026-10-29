// The Union — Electron main process.
// Engine: castLabs Electron for Content Security (Widevine CDM). Startup pattern from the castLabs README:
// wait for components.whenReady() before opening windows that play DRM video.
const { app, components, BrowserWindow, ipcMain, session, shell, nativeTheme } = require('electron');
const path = require('path');

const settings = require('./src/services/settings');
const tmdb = require('./src/services/tmdb');
const region = require('./src/services/region');
const catalog = require('./src/services/catalog');
const providers = require('./src/services/providers');
const live = require('./src/services/live');
const vpn = require('./src/services/vpn');
const play = require('./src/services/play');
const player = require('./src/player/playerWindow');
const auth = require('./src/services/auth');
const history = require('./src/services/history');

app.setName('The Union');
let mainWindow = null;
let engine = { ready: false, status: {}, error: null };

// Ferdium-style user-agent cleanup: drop "Electron/x" and our app token so services see plain Chrome.
// Compatibility only (some sites refuse unknown browsers); this is not DRM circumvention.
function cleanUserAgent(ua) {
  return ua.replace(/\s?Electron\/[\d.]+\S*/g, '').replace(/\s?(the-union|The ?Union)\/[\d.]+\S*/gi, '').replace(/\s{2,}/g, ' ').trim();
}

function createMainWindow() {
  const s = settings.get();
  nativeTheme.themeSource = s.theme;
  mainWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 20 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#f5f5f7',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  // Surface UI warnings/errors in the terminal (handy when running `npm start`).
  mainWindow.webContents.on('console-message', (event, level, legacyMessage, line, source) => {
    const lvl = event?.level ?? level;
    if (lvl === 'warning' || lvl === 'error' || lvl >= 2) console.log(`[ui:${lvl}] ${event?.message ?? legacyMessage} (${(event?.sourceId ?? source ?? '').split('/').pop()}:${event?.lineNumber ?? line})`);
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

const send = (channel, payload) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send(channel, payload);

player.setEventHandler(evt => {
  // Remember sign-in state so the next Play can skip services you're signed out of.
  if (evt.type === 'login') auth.record(evt.service, false);
  if (evt.type === 'logged-in' || evt.type === 'playing') auth.record(evt.service, true);
  send('player:event', evt);
  // A playback error closes the player, so you land back in The Union with the explanation.
  if (evt.type === 'error' && evt.kind !== 'network') setTimeout(() => player.close(), 1200);
  if (evt.type === 'closed' && mainWindow) { mainWindow.show(); mainWindow.focus(); }
});

// ---------- IPC: everything the UI can ask for ----------
const handle = (channel, fn) => ipcMain.handle(channel, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; } catch (err) { console.error(`[ipc ${channel}]`, err); return { ok: false, error: err.message }; }
});

handle('settings:get', () => settings.publicView());
handle('settings:set', async patch => {
  const clean = { ...patch };
  delete clean.hasToken; delete clean.tokenPreview;
  if (clean.tmdbToken === '' || clean.tmdbToken === undefined) delete clean.tmdbToken;
  if (clean.proxies) { // keep existing passwords unless a new one was typed
    const old = settings.get().proxies;
    clean.proxies = clean.proxies.map(p => ({ ...p, password: p.password || old.find(o => o.country === p.country)?.password || '' }));
  }
  if (clean.demoMode) clean.demoMode = { ...clean.demoMode, setAt: Date.now() };
  settings.update(clean);
  if (clean.theme) nativeTheme.themeSource = clean.theme;
  if (clean.vpnMode || clean.proxies) await vpn.applyFromSettings();
  return settings.publicView();
});
handle('tmdb:test', () => tmdb.testConnection());
handle('engine:status', () => ({ ...engine, status: safeStatus() }));
handle('providers:list', () => providers.publicList());

handle('home:rows', () => catalog.ROWS);
handle('home:row', id => catalog.row(id));
handle('catalog:browse', filters => catalog.browse(filters));
handle('catalog:search', (query, filters) => catalog.search(query, filters));
handle('catalog:filters', () => catalog.filterOptions());
handle('title:details', (type, id) => tmdb.details(type, id));
handle('title:season', (id, n) => tmdb.season(id, n));
handle('title:availability', (type, id) => region.forTitle(type, id));

handle('region:detect', force => region.detectCountry(force));
handle('vpn:status', force => vpn.status(force));
handle('vpn:on', country => vpn.turnOn(country));
handle('vpn:off', () => vpn.turnOff());
handle('vpn:openApp', () => vpn.openVpnApp());

handle('live:list', () => live.list());
handle('live:demoTime', () => live.suggestedDemoTime());

handle('play:title', async req => {
  const r = await play.resolve(req);
  if (r.ok && r.external) await shell.openExternal(r.url); // e.g. Apple's TV app
  else if (r.ok) player.open(r.player);
  if (r.ok) {
    history.record({ ...req, service: r.external ? r.service : r.player.service, external: Boolean(r.external) });
    send('history:changed', history.list());
  }
  return r;
});
handle('play:live', async event => {
  const here = region.currentRegion();
  const w = event.watch.find(x => x.country === here) || event.watch.find(x => x.service === 'fancode');
  if (!settings.get().myServices.includes(w.service)) return { ok: false, reason: 'not-mine', service: w.service };
  player.open({ service: w.service, url: w.url, title: `${event.title} ${event.session}`, mode: 'live', autoSkip: false });
  return { ok: true, service: w.service, url: w.url };
});
handle('services:login', key => {
  const p = providers.byKey[key];
  if (!p) throw new Error(`Unknown service ${key}`);
  player.open({ service: key, url: p.loginUrl, title: `Log in to ${p.name}`, mode: 'login', profile: settings.get().netflixProfile });
  return true;
});
handle('services:signOutAll', async () => {
  await session.fromPartition('persist:streaming').clearStorageData();
  auth.forgetAll();
  return true;
});
handle('services:status', () => auth.statusAll(providers.PROVIDERS.map(p => p.key)));
handle('player:close', () => player.close());
handle('history:list', () => history.list());
handle('history:remove', (type, id) => history.remove(type, id));
handle('history:clear', () => history.clear());
handle('shell:open', url => {
  if (!/^https:\/\//.test(url)) throw new Error('Only https links can be opened');
  return shell.openExternal(url);
});

function safeStatus() { try { return components.status(); } catch { return {}; } }

// ---------- startup ----------
app.whenReady().then(async () => {
  app.userAgentFallback = cleanUserAgent(app.userAgentFallback);
  const streaming = session.fromPartition('persist:streaming');
  streaming.setUserAgent(cleanUserAgent(streaming.getUserAgent()));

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
});

app.on('activate', () => { if (!mainWindow) createMainWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
