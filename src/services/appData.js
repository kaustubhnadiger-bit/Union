// Union's own files on this computer: "Clear cache" and "Delete Union completely" (Settings → Data & privacy).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { app, session, shell } = require('electron');
const platform = require('../platform');

// Same as "appId" in package.json. Hard-coded: electron-builder strips the "build" section from
// the packaged package.json, so reading it there crashed the signed app at startup.
const APP_ID = 'com.theunion.app';
const LIB = path.join(os.homedir(), 'Library');
// Builds from 29–30 Oct put the TMDB cache in a separate "Union" folder by mistake
// (~/Library/Application Support/Union on Mac; %APPDATA%\Union on Windows).
const STRAY = path.join(app.getPath('appData'), 'Union');
// Test hook: run against a throwaway data folder, never touching the real one, the Keychain or the app.
const TEST = Boolean(process.env.UNION_USER_DATA);

// Chromium's caches inside the data folder (safe to delete: they're rebuilt as needed).
const CACHE_DIRS = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GraphiteDawnCache', 'GPUPersistentCache', 'Shared Dictionary', 'component_crx_cache'];

function sizeOf(p) {
  try {
    const st = fs.lstatSync(p);
    if (!st.isDirectory()) return st.size;
    return fs.readdirSync(p).reduce((n, f) => n + sizeOf(path.join(p, f)), 0);
  } catch { return 0; }
}

const strayDir = () => (TEST || path.resolve(STRAY) === path.resolve(app.getPath('userData')) ? null : STRAY);

// Move the TMDB cache out of the stray folder (once), so nothing is left behind there.
function tidyStrayFolder() {
  const dir = strayDir();
  if (!dir || !fs.existsSync(dir)) return;
  const from = path.join(dir, 'tmdb-cache.json'), to = path.join(app.getPath('userData'), 'tmdb-cache.json');
  try {
    if (fs.existsSync(from)) {
      if (!fs.existsSync(to) || fs.statSync(from).mtimeMs > fs.statSync(to).mtimeMs) fs.renameSync(from, to);
      else fs.rmSync(from, { force: true });
    }
    fs.rmdirSync(dir); // only if it's now empty
  } catch { /* something else in there: leave it */ }
}

function cacheFiles() {
  const ud = app.getPath('userData');
  return [...CACHE_DIRS.map(d => path.join(ud, d)), path.join(ud, 'tmdb-cache.json')];
}
const cacheSize = () => cacheFiles().reduce((n, p) => n + sizeOf(p), 0);

// Posters, search results, ratings and web caches. Logins, settings and lists are kept.
async function clearCache(caches) {
  const before = cacheSize();
  caches.forEach(c => c.clearCache());
  for (const ses of [session.defaultSession, session.fromPartition('persist:streaming')]) {
    await ses.clearCache();
    await ses.clearCodeCaches({});
    await ses.clearStorageData({ storages: ['shadercache', 'cachestorage'] });
  }
  return { freed: Math.max(0, before - cacheSize()) };
}

// Everything Union created outside the app itself.
function leftovers() {
  if (TEST) return [app.getPath('userData')];
  const out = [app.getPath('userData'), STRAY];
  if (app.isPackaged && platform.isMac) {
    out.push(path.join(LIB, 'Preferences', `${APP_ID}.plist`), path.join(LIB, 'Saved Application State', `${APP_ID}.savedState`),
      path.join(LIB, 'Caches', APP_ID), path.join(LIB, 'HTTPStorages', APP_ID), path.join(LIB, 'Logs', 'Union'));
  }
  return [...new Set(out)];
}

// Never delete anything that isn't clearly Union's.
function assertOurs(p) {
  const abs = path.resolve(p);
  const underHome = !path.relative(os.homedir(), abs).startsWith('..');
  const named = /union/i.test(path.basename(abs)) || abs.includes(APP_ID) || (TEST && /union-test/i.test(abs));
  if (!path.isAbsolute(p) || abs.split(path.sep).length < 4 || !named || (!underHome && !TEST)) throw new Error(`Refusing to delete ${p}`);
}

// "Delete Union completely": sign out of everything first, then remove every trace.
async function uninstall({ vpn, auth, player }) {
  const paths = leftovers();
  paths.forEach(assertOurs);
  try { player.close(); } catch { /* not open */ }
  await vpn.turnOff().catch(() => {});
  // 1. Log out: every service's cookies and storage, then the NordVPN login.
  for (const ses of [session.fromPartition('persist:streaming'), session.defaultSession]) {
    await ses.clearStorageData();
    await ses.clearCache();
  }
  auth.forgetAll();
  vpn.clearCredentials();
  if (platform.isWin) return uninstallWindows(paths);
  if (platform.isLinux) return uninstallLinux(paths);
  // 2. The app goes to the Trash (packaged builds only; never the Electron used for development).
  let trashed = null;
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  if (app.isPackaged && !TEST && bundle.endsWith('.app')) { await shell.trashItem(bundle); trashed = bundle; }
  // 3. The data folders, preferences and the Keychain entry go right after Union quits,
  //    because Chromium still writes a few files while it shuts down.
  const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const script = [
    `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`, 'sleep 1',
    ...(!TEST && app.isPackaged ? [`defaults delete ${q(APP_ID)} >/dev/null 2>&1`] : []),
    ...paths.map(p => `rm -rf ${q(p)}`),
    ...(!TEST ? [`security delete-generic-password -s 'Union Safe Storage' -a 'Union Key' >/dev/null 2>&1`] : []),
  ].join('\n');
  spawn('/bin/sh', ['-c', script], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.exit(0), 400);
  return { paths, trashed };
}

// Windows: after Union quits, a hidden PowerShell deletes the data folders, then runs the installer's
// own uninstaller silently (removes the app, Start menu and desktop shortcuts). No Keychain step:
// the key that encrypts the VPN password lives inside the data folder (DPAPI).
function uninstallWindows(paths) {
  const uninstaller = path.join(path.dirname(process.execPath), 'Uninstall Union.exe');
  const runUninstaller = app.isPackaged && !TEST && fs.existsSync(uninstaller);
  const q = s => `'${String(s).replace(/'/g, "''")}'`; // PowerShell single-quoted string
  const script = [
    `Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue`, 'Start-Sleep -Seconds 1',
    ...paths.map(p => `Remove-Item -LiteralPath ${q(p)} -Recurse -Force -ErrorAction SilentlyContinue`),
    ...(runUninstaller ? [`Start-Process -FilePath ${q(uninstaller)} -ArgumentList '/S'`] : []),
  ].join('; ');
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  setTimeout(() => app.exit(0), 400);
  return { paths, trashed: runUninstaller ? uninstaller : null };
}

// Linux (Steam Deck): after Union quits, delete the data folders and the AppImage file itself.
// Steam's library entry stays: Steam keeps it outside Union, so you remove that in Steam.
function uninstallLinux(paths) {
  const appImage = process.env.APPIMAGE;
  const removeApp = app.isPackaged && !TEST && /\.AppImage$/i.test(appImage || '') && fs.existsSync(appImage);
  const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const script = [
    `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`, 'sleep 1',
    ...paths.map(p => `rm -rf ${q(p)}`),
    ...(removeApp ? [`rm -f ${q(appImage)}`] : []),
  ].join('\n');
  spawn('/bin/sh', ['-c', script], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.exit(0), 400);
  return { paths, trashed: removeApp ? appImage : null };
}

module.exports = { tidyStrayFolder, cacheSize, clearCache, uninstall, isTest: TEST };
