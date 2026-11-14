// Player window: loads the service's OFFICIAL page in a persistent session (logins are kept),
// fullscreen, with our recipe injected. Closing it (✕, Esc, ⌘W / Ctrl+W) brings you back to Union.
// Playback uses castLabs' Widevine CDM only — we never touch or extract DRM.
const { BrowserWindow } = require('electron');
const { byKey } = require('../services/providers');
const platform = require('../platform');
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

function close() {
  if (player && !player.isDestroyed()) {
    if (player.isFullScreen()) {
      player.once('leave-full-screen', () => player && !player.isDestroyed() && player.close());
      player.setFullScreen(false);
    } else player.close();
  }
}

// opts: { service, url, title, season, episode, needsEpisodePick, profile, autoSkip, mode: 'play'|'login'|'live', titleId }
function open(opts) {
  const provider = byKey[opts.service];
  current = { ...opts, serviceName: provider?.name || opts.service, version: Date.now() };

  if (!player || player.isDestroyed()) {
    player = new BrowserWindow({
      width: 1280, height: 800, backgroundColor: '#000000', show: false,
      title: provider ? `${provider.name} · Union` : 'Union',
      ...platform.playerWindowChrome(),
      webPreferences: {
        partition: 'persist:streaming', // shared, persistent cookies = log in once
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        backgroundThrottling: false,
      },
    });
    const wc = player.webContents;

    // Re-inject on every page load and in-page (SPA) navigation.
    wc.on('dom-ready', () => inject(wc));
    wc.on('did-navigate-in-page', () => inject(wc));

    // Messages from the injected script arrive as console lines.
    wc.on('console-message', (event, _level, legacyMessage) => {
      const message = event?.message ?? legacyMessage;
      if (typeof message !== 'string' || !message.startsWith('__UNION__')) return;
      let msg; try { msg = JSON.parse(message.slice(9)); } catch { return; }
      if (msg.type === 'close') return close();
      if (msg.type === 'tap') return realClick(wc, msg.x, msg.y);
      if (msg.type === 'hover') return wc.isDestroyed() || wc.sendInputEvent({ type: 'mouseMove', x: msg.x, y: msg.y }); // reveals player controls
      if (msg.type === 'login' && player && !player.isDestroyed() && player.isFullScreen()) player.setFullScreen(false);
      onEvent({ ...msg, service: current?.service, title: current?.title, tmdb: current?.tmdb });
    });

    // Esc / ⌘W (Mac) / Ctrl+W (Windows) → back to the app.
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'Escape' || platform.isCloseShortcut(input)) { event.preventDefault(); close(); }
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
      onEvent({ type: 'closed', service: last?.service, title: last?.title });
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
