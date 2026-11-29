// Player window: loads the service's OFFICIAL page in a persistent session (logins are kept),
// fullscreen, with our recipe injected. Closing it (Cancel, ✕, Esc, ⌘W / Ctrl+W) brings you back to Union,
// always: those buttons are drawn by the app (not the page), and a page can't refuse to close.
// Playback uses castLabs' Widevine CDM only — we never touch or extract DRM.
const { BrowserWindow, WebContentsView } = require('electron');
const { byKey } = require('../services/providers');
const platform = require('../platform');
const padKeys = require('../padKeys');
// Game controller in the player: A = play/pause, d-pad = seek / volume, B = back to Union.
const PAD_SCRIPT = `${require('fs').readFileSync(require('path').join(__dirname, '..', 'renderer', 'js', 'gamepad.js'), 'utf8')}
window.UnionPad({ up: 'Up', down: 'Down', left: 'Left', right: 'Right', a: 'Space', b: 'Escape' }, key => {
  const f = document.getElementById('__union_log');
  ((f && f.contentWindow && f.contentWindow.console) || console).log('__UNION__' + JSON.stringify({ type: 'pad', key }));
}, { needFocus: false });`;
const runtime = require('./automation/runtime');
const settings = require('../services/settings');
const { inWindowPlayer } = require('./inWindow');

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
let chrome = null; // the app's own layer over the page (Cancel screen / ✕ button)
let onEvent = () => {};
let hostWindow = () => null; // Union's window, for "Same Window" (see inWindow.js)

function setEventHandler(fn) { onEvent = fn; }
function setHost(fn) { hostWindow = fn; }

function inject(wc) {
  if (!current) return;
  const recipe = RECIPES[current.service] || (() => ({}));
  const code = `(${runtime.toString()})(${JSON.stringify(current)}, ${recipe.toString()});`;
  wc.executeJavaScript(code, true).catch(() => { /* page navigated mid-injection; next load re-injects */ });
  wc.executeJavaScript(PAD_SCRIPT, true).catch(() => {});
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

// The app's own layer over the streaming page (a WebContentsView, so the page can't break it):
// - while a title is starting: a full black "Starting…" screen whose ONLY button is Cancel;
// - once the video plays (or the page needs you: sign-in, profile, an error): just the ✕ top-left,
//   which fades after a few idle seconds and comes back when the mouse moves.
const CHROME_HTML = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden;font-family:-apple-system,system-ui,"Segoe UI",sans-serif;-webkit-user-select:none;user-select:none}
body{background:transparent}
body.loading{background:#000}
#close{all:unset;box-sizing:border-box;position:fixed;top:4px;left:4px;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;
background:rgba(30,30,32,.78);color:#fff;font:600 19px/1 inherit;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4);transition:opacity .35s,background .15s,transform .15s}
#close:hover{background:rgba(70,70,74,.95);transform:scale(1.06)}#close:active{transform:scale(.94)}
body.idle #close{opacity:0}
#veil{display:none;position:fixed;inset:0;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:#f5f5f7;font-size:17px;font-weight:500;text-align:center;padding:0 40px}
body.loading #veil{display:flex}body.loading #close{display:none}
.spin{width:44px;height:44px;border-radius:50%;border:3px solid rgba(255,255,255,.18);border-top-color:#fff;animation:spin 1s linear infinite}
small{color:#a1a1a6;font-size:13px}
#cancel{all:unset;margin-top:8px;height:40px;padding:0 28px;border-radius:999px;background:#fff;color:#000;font:600 15px inherit;cursor:pointer;transition:transform .15s}
#cancel:hover{transform:scale(1.04)}#cancel:active{transform:scale(.97)}#cancel:focus-visible{outline:3px solid #ffb800;outline-offset:3px}
@keyframes spin{to{transform:rotate(360deg)}}
</style><body><button id="close" title="Back to Union (Esc)" aria-label="Close">✕</button>
<div id="veil" role="dialog" aria-live="polite"><div class="spin"></div><div id="what"></div><small id="sub"></small><button id="cancel">Cancel</button></div><script>
let t;
const wake = () => { document.body.classList.remove('idle'); clearTimeout(t); t = setTimeout(() => document.body.classList.add('idle'), 2500); };
window.wake = wake;
window.loading = (what, sub) => { document.getElementById('what').textContent = what; document.getElementById('sub').textContent = sub || ''; document.body.className = 'loading'; document.getElementById('cancel').focus(); };
window.button = () => { document.body.className = ''; wake(); };
document.getElementById('close').addEventListener('click', () => console.log('__UNION_CLOSE__'));
document.getElementById('cancel').addEventListener('click', () => console.log('__UNION_CANCEL__'));
document.addEventListener('mousemove', wake);
wake();
</script>`;

function addChrome(win) {
  const view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  view.setBackgroundColor('#00000000');
  win.contentView.addChildView(view);
  let mode = 'button';
  let poll = null;
  const place = () => {
    if (win.isDestroyed()) return;
    if (mode === 'loading') { const [w, h] = win.getContentSize(); return view.setBounds({ x: 0, y: 0, width: w, height: h }); }
    // Windowed on macOS: sit to the right of the red/yellow/green buttons instead of on top of them.
    const left = process.platform === 'darwin' && !win.isFullScreen() ? 78 : 14;
    view.setBounds({ x: left, y: 14, width: 46, height: 46 });
  };
  for (const e of ['enter-full-screen', 'leave-full-screen', 'resize']) win.on(e, place);
  view.webContents.on('console-message', (event, _l, legacy) => {
    const m = event?.message ?? legacy;
    if (m === '__UNION_CLOSE__') close();
    if (m === '__UNION_CANCEL__') { onEvent({ type: 'cancel', service: current?.service, title: current?.title }); close(); }
  });
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'Escape' || platform.isCloseShortcut(input))) { event.preventDefault(); close(); }
  });
  const ready = new Promise(r => view.webContents.once('did-finish-load', r));
  view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(CHROME_HTML)}`);
  const run = js => ready.then(() => { if (!view.webContents.isDestroyed()) return view.webContents.executeJavaScript(js); }).catch(() => {});
  const stopPoll = () => { clearInterval(poll); poll = null; };
  const toButton = () => { if (mode === 'button') return; mode = 'button'; stopPoll(); place(); run('button()'); };
  win.on('closed', () => { stopPoll(); if (!view.webContents.isDestroyed()) view.webContents.close(); });
  place();
  return {
    toButton,
    wake: () => { if (mode === 'button') run('wake()'); },
    // Starting a title: cover the page until it plays. Besides the page script's own reports, look
    // at the page every second (works even when a site silences its console, like SonyLIV does).
    loading(what, sub) {
      mode = 'loading'; place(); run(`loading(${JSON.stringify(what)}, ${JSON.stringify(sub)})`);
      stopPoll();
      const started = Date.now();
      poll = setInterval(async () => {
        if (win.isDestroyed()) return stopPoll();
        if (Date.now() - started > 45000) return toButton(); // never stuck behind it
        const st = await win.webContents.executeJavaScript(`(() => {
          const u = window.__union;
          const playing = [...document.querySelectorAll('video')].some(v => !v.paused && v.currentTime > 0.5 && v.readyState >= 2);
          return { lifted: Boolean(u && u.veilDone), playing };
        })()`, true).catch(() => null);
        if (st?.playing) setTimeout(() => fillScreen(win.webContents), 800);
        if (st && (st.lifted || st.playing)) toButton();
      }, 1000);
    },
  };
}

// Video playing in a box on the page (SonyLIV, FanCode live pages)? Make the player fill the screen,
// with the service's own controls: the biggest video's player wrapper goes HTML full screen. Pages
// that already fill the window (Netflix, Prime…) are left alone. Once per page, so if you leave full
// screen yourself it stays that way. (userGesture = true lets requestFullscreen work.)
const FILL_SCREEN = `(() => {
  if (document.fullscreenElement) return 'already full screen';
  const v = [...document.querySelectorAll('video')].filter(x => x.readyState >= 2 && !x.paused)
    .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!v) return 'no video';
  const r = v.getBoundingClientRect();
  if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.85) return 'fills the window';
  let box = v; // the player wrapper: climb while the parent is about the video's size (it holds the controls)
  for (let p = v.parentElement; p && p !== document.body; p = p.parentElement) {
    const q = p.getBoundingClientRect();
    if (q.width > r.width * 1.25 || q.height > r.height * 1.4) break;
    box = p;
  }
  return box.requestFullscreen().then(() => 'full screen', e => 'refused: ' + e.message);
})()`;
let filledUrl = null;
function fillScreen(wc) {
  if (!wc || wc.isDestroyed() || current?.mode === 'login') return;
  const url = wc.getURL();
  if (filledUrl === url) return;
  filledUrl = url;
  wc.executeJavaScript(FILL_SCREEN, true).catch(() => { filledUrl = null; });
}

// opts: { service, url, title, season, episode, needsEpisodePick, profile, autoSkip, mode: 'play'|'login'|'live', titleId }
function open(opts) {
  const provider = byKey[opts.service];
  current = { ...opts, serviceName: provider?.name || opts.service, version: Date.now() };

  if (!player || player.isDestroyed()) {
    const webPreferences = {
      partition: 'persist:streaming', // shared, persistent cookies = log in once
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
    };
    // "Same Window" (Settings → Playback): inside Union's window. Otherwise a window of its own.
    // (UNION_PLAYER_IN_WINDOW=1 forces it, for testing.)
    const main = hostWindow();
    const same = (settings.get().sameWindow || process.env.UNION_PLAYER_IN_WINDOW === '1') && main && !main.isDestroyed();
    player = same
      ? inWindowPlayer(main, { backgroundColor: '#000000', webPreferences })
      : new BrowserWindow({
        width: 1280, height: 800, backgroundColor: '#000000', show: false,
        title: provider ? `${provider.name} · Union` : 'Union',
        ...platform.playerWindowChrome(),
        webPreferences,
      });
    const inWindow = !(player instanceof BrowserWindow);
    const wc = player.webContents;
    chrome = addChrome(player);
    // A page asking "Leave site?" on close: ignore it and close anyway.
    wc.on('will-prevent-unload', event => event.preventDefault());

    // Re-inject on every page load and in-page (SPA) navigation.
    wc.on('dom-ready', () => { filledUrl = null; inject(wc); });
    wc.on('did-navigate-in-page', () => inject(wc));

    // Messages from the injected script arrive as console lines.
    wc.on('console-message', (event, _level, legacyMessage) => {
      const message = event?.message ?? legacyMessage;
      if (typeof message !== 'string' || !message.startsWith('__UNION__')) return;
      let msg; try { msg = JSON.parse(message.slice(9)); } catch { return; }
      if (msg.type === 'close') return close();
      if (msg.type === 'pad') { if (player?.isFocused()) msg.key === 'Escape' ? close() : padKeys.press(wc, msg.key); return; }
      if (msg.type === 'wake') return chrome?.wake();
      if (msg.type === 'playing') setTimeout(() => fillScreen(wc), 800);
      // The page script lifted its cover (video playing, or it needs you): swap Cancel for the ✕.
      if (['veil', 'playing', 'login', 'profile-needed', 'error', 'timeout'].includes(msg.type)) chrome?.toButton();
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
      // Same Window: no pop-up windows either, so the sign-in page opens in place.
      if (ok && inWindow) { wc.loadURL(url).catch(() => {}); return { action: 'deny' }; }
      return ok ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, webPreferences: { partition: 'persist:streaming' } } } : { action: 'deny' };
    });

    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) { chrome?.toButton(); onEvent({ type: 'error', kind: 'network', detail: `${desc} (${code})`, url, service: current?.service }); }
    });
    wc.on('render-process-gone', (_e, details) => onEvent({ type: 'error', kind: 'crash', detail: details.reason, service: current?.service }));

    player.on('closed', () => {
      const last = current;
      player = null; current = null; chrome = null;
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

  // Starting something to watch: Union's own "Starting…" screen (Cancel only) until it plays.
  if (opts.mode === 'login') chrome.toButton();
  else {
    const ep = opts.season ? ` · S${opts.season} E${opts.episode}` : '';
    chrome.loading(`Starting ${opts.title || 'playback'}${ep}…`, `${current.serviceName}${opts.vpnCountry ? ` · via NordVPN (${opts.vpnCountry})` : ''}`);
  }
  player.loadURL(opts.url);
  return true;
}

const isOpen = () => Boolean(player && !player.isDestroyed());

module.exports = { open, close, isOpen, setEventHandler, setHost };
