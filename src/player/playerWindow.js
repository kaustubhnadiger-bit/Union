// Player window: loads the service's OFFICIAL page in a persistent session (logins are kept),
// fullscreen, with our recipe injected. Closing it (✕, Esc, Cmd+W) brings you back to Union, always:
// the ✕ is drawn by the app (not the page), so it works mid-load, and a page can't refuse to close.
// Playback uses castLabs' Widevine CDM only — we never touch or extract DRM.
const { BrowserWindow, WebContentsView } = require('electron');
const { byKey } = require('../services/providers');
const runtime = require('./automation/runtime');

const RECIPES = {
  netflix: require('./automation/netflix'),
  prime: require('./automation/prime'),
  hotstar: require('./automation/hotstar'),
  appletv: require('./automation/appletv'),
  sonyliv: require('./automation/sonyliv'),
  fancode: require('./automation/fancode'),
};

let player = null;
let current = null;
let onEvent = () => {};

function setEventHandler(fn) { onEvent = fn; }

function inject(wc) {
  if (!current) return;
  const recipe = RECIPES[current.service] || (() => ({}));
  const code = `(${runtime.toString()})(${JSON.stringify(current)}, ${recipe.toString()});`;
  wc.executeJavaScript(code, true).catch(() => { /* page navigated mid-injection; next load re-injects */ });
}

// Genuine mouse input (isTrusted = true), for players that ignore script clicks on Play.
function realClick(wc, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || wc.isDestroyed()) return;
  wc.sendInputEvent({ type: 'mouseMove', x, y });
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
}

// Close no matter what: skip any "Leave site?" prompt (see will-prevent-unload below), leave full
// screen first so macOS doesn't leave a black Space behind, and if anything hangs, destroy it.
function close() {
  const w = player;
  if (!w || w.isDestroyed()) return;
  if (!w.webContents.isDestroyed()) { w.webContents.setAudioMuted(true); w.webContents.stop(); }
  const kill = () => { if (!w.isDestroyed()) w.destroy(); };
  if (w.isFullScreen()) {
    w.once('leave-full-screen', () => w.isDestroyed() || w.close());
    w.setFullScreen(false);
    setTimeout(() => w.isDestroyed() || w.close(), 1200); // leave-full-screen never came
  } else w.close();
  setTimeout(kill, 2500); // still open (page blocked it, or it hung): force it
}

// The ✕ button: a tiny view the app owns, layered over the page. Shown while a page loads and
// whenever the mouse moves (the page script reports that), hidden after a few idle seconds.
const CLOSE_HTML = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;overflow:hidden}
button{all:unset;box-sizing:border-box;display:grid;place-items:center;width:38px;height:38px;margin:4px;border-radius:50%;
background:rgba(30,30,32,.78);color:#fff;font:600 19px/1 -apple-system,system-ui,"Segoe UI",sans-serif;cursor:pointer;
box-shadow:0 2px 10px rgba(0,0,0,.4);transition:opacity .35s,background .15s,transform .15s}
button:hover{background:rgba(70,70,74,.95);transform:scale(1.06)}button:active{transform:scale(.94)}
body.idle button{opacity:0}
</style><body><button title="Back to Union (Esc)" aria-label="Close">✕</button><script>
let t, pinned = false;
const wake = () => { document.body.classList.remove('idle'); clearTimeout(t); if (!pinned) t = setTimeout(() => document.body.classList.add('idle'), 2500); };
window.pin = on => { pinned = on; wake(); };
window.wake = wake;
document.querySelector('button').addEventListener('click', () => console.log('__UNION_CLOSE__'));
document.addEventListener('mousemove', wake);
wake();
</script>`;

function addCloseButton(win) {
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  view.setBackgroundColor('#00000000');
  win.contentView.addChildView(view);
  const place = () => {
    if (win.isDestroyed()) return;
    // Windowed on macOS: sit to the right of the red/yellow/green buttons instead of on top of them.
    const left = process.platform === 'darwin' && !win.isFullScreen() ? 78 : 14;
    view.setBounds({ x: left, y: 14, width: 46, height: 46 });
  };
  place();
  for (const e of ['enter-full-screen', 'leave-full-screen', 'resize']) win.on(e, place);
  view.webContents.on('console-message', (event, _l, legacy) => { if ((event?.message ?? legacy) === '__UNION_CLOSE__') close(); });
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'Escape' || (input.meta && input.key.toLowerCase() === 'w'))) { event.preventDefault(); close(); }
  });
  view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(CLOSE_HTML)}`);
  const run = js => { if (!view.webContents.isDestroyed()) view.webContents.executeJavaScript(js).catch(() => {}); };
  win.on('closed', () => { if (!view.webContents.isDestroyed()) view.webContents.close(); });
  return { pin: on => run(`window.pin && pin(${on})`), wake: () => run('window.wake && wake()') };
}

// opts: { service, url, title, season, episode, needsEpisodePick, profile, autoSkip, mode: 'play'|'login'|'live', titleId }
function open(opts) {
  const provider = byKey[opts.service];
  current = { ...opts, serviceName: provider?.name || opts.service, version: Date.now() };

  if (!player || player.isDestroyed()) {
    player = new BrowserWindow({
      width: 1280, height: 800, backgroundColor: '#000000', show: false,
      title: provider ? `${provider.name} · Union` : 'Union',
      titleBarStyle: 'hidden',
      webPreferences: {
        partition: 'persist:streaming', // shared, persistent cookies = log in once
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        backgroundThrottling: false,
      },
    });
    const wc = player.webContents;
    const closeBtn = addCloseButton(player);
    wc.on('did-start-loading', () => closeBtn.pin(true));
    wc.on('did-stop-loading', () => closeBtn.pin(false));
    // A page asking "Leave site?" on close: ignore it and close anyway.
    wc.on('will-prevent-unload', event => event.preventDefault());

    // Re-inject on every page load and in-page (SPA) navigation.
    wc.on('dom-ready', () => inject(wc));
    wc.on('did-navigate-in-page', () => inject(wc));

    // Messages from the injected script arrive as console lines.
    wc.on('console-message', (event, _level, legacyMessage) => {
      const message = event?.message ?? legacyMessage;
      if (typeof message !== 'string' || !message.startsWith('__UNION__')) return;
      let msg; try { msg = JSON.parse(message.slice(9)); } catch { return; }
      if (msg.type === 'close') return close();
      if (msg.type === 'wake') return closeBtn.wake();
      if (msg.type === 'tap') return realClick(wc, msg.x, msg.y);
      if (msg.type === 'hover') return wc.isDestroyed() || wc.sendInputEvent({ type: 'mouseMove', x: msg.x, y: msg.y }); // reveals player controls
      if (msg.type === 'login' && player && !player.isDestroyed() && player.isFullScreen()) player.setFullScreen(false);
      onEvent({ ...msg, service: current?.service, title: current?.title, tmdb: current?.tmdb });
    });

    // Esc / Cmd+W → back to the app.
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'Escape' || (input.meta && input.key.toLowerCase() === 'w')) { event.preventDefault(); close(); }
    });

    // Popups: allow sign-in popups on the provider's own domains, block everything else.
    wc.setWindowOpenHandler(({ url }) => {
      const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
      // Google refuses sign-in inside apps ("This browser or app may not be secure"), and getting
      // round that would mean disguising Union, so skip the dead-end pop-up and point to the
      // service's own login (e.g. FanCode's phone number + OTP) instead.
      if (host === 'accounts.google.com') { onEvent({ type: 'google-signin', service: current?.service }); return { action: 'deny' }; }
      const ok = Object.values(byKey).some(p => p.domains.some(d => host === d || host.endsWith(`.${d}`))) || /(^|\.)(apple|amazon|google)\.com$/.test(host);
      return ok ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, webPreferences: { partition: 'persist:streaming' } } } : { action: 'deny' };
    });

    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) onEvent({ type: 'error', kind: 'network', detail: `${desc} (${code})`, url, service: current?.service });
    });
    wc.on('render-process-gone', (_e, details) => onEvent({ type: 'error', kind: 'crash', detail: details.reason, service: current?.service }));

    player.on('closed', () => {
      const last = current;
      player = null; current = null;
      onEvent({ type: 'closed', service: last?.service, title: last?.title, mode: last?.mode });
    });
    player.once('ready-to-show', () => {
      player.show();
      if (opts.mode !== 'login') player.setFullScreen(true);
    });
  } else {
    player.show(); player.focus();
    if (opts.mode !== 'login' && !player.isFullScreen()) player.setFullScreen(true);
  }

  player.loadURL(opts.url);
  return true;
}

const isOpen = () => Boolean(player && !player.isDestroyed());

module.exports = { open, close, isOpen, setEventHandler };
