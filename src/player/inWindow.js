// "Same Window" (Settings → Playback): the player becomes a full-size layer inside Union's window
// instead of a window of its own, and goes away on close, leaving Union as it was. For places that
// show one window at a time, like a Steam Deck in Game Mode. This object stands in for the
// player's BrowserWindow, with just the parts playerWindow.js uses, so the rest of the player works
// the same either way.
const { EventEmitter } = require('events');
const { View, WebContentsView } = require('electron');

function inWindowPlayer(host, { backgroundColor = '#000000', webPreferences } = {}) {
  const events = new EventEmitter();
  const contentView = new View(); // the page, plus Union's own Cancel / ✕ layer added on top
  contentView.setBackgroundColor(backgroundColor);
  const page = new WebContentsView({ webPreferences });
  page.setBackgroundColor(backgroundColor);
  contentView.addChildView(page);
  let destroyed = false, shown = false, announced = false;
  let madeFull = false; // we put Union's window in full screen for playing (so we undo it after)

  const fit = () => {
    if (destroyed || host.isDestroyed()) return;
    const [width, height] = host.getContentSize();
    contentView.setBounds({ x: 0, y: 0, width, height });
    page.setBounds({ x: 0, y: 0, width, height });
    events.emit('resize');
  };
  const hostEvents = {
    resize: fit,
    'enter-full-screen': () => { fit(); events.emit('enter-full-screen'); },
    'leave-full-screen': () => { fit(); events.emit('leave-full-screen'); },
    closed: () => destroy(),
  };
  for (const [e, fn] of Object.entries(hostEvents)) host.on(e, fn);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const [e, fn] of Object.entries(hostEvents)) host.removeListener(e, fn);
    if (!host.isDestroyed()) {
      if (shown) host.contentView.removeChildView(contentView);
      if (madeFull && host.isFullScreen()) host.setFullScreen(false);
      host.webContents.focus(); // keys (and the controller) go back to Union
    }
    if (!page.webContents.isDestroyed()) page.webContents.close();
    events.emit('closed');
  }

  return {
    webContents: page.webContents,
    contentView,
    isDestroyed: () => destroyed,
    getContentSize: () => host.getContentSize(),
    show() {
      if (destroyed || host.isDestroyed()) return;
      if (!shown) { host.contentView.addChildView(contentView); shown = true; }
      fit();
      host.show();
    },
    focus() { if (destroyed || host.isDestroyed()) return; host.focus(); page.webContents.focus(); },
    isFocused: () => shown && !destroyed && !host.isDestroyed() && host.isFocused(),
    // Full screen = Union's window. If it already was (TV mode, Game Mode), it stays that way.
    setFullScreen(on) {
      if (destroyed || host.isDestroyed()) return;
      if (on && !host.isFullScreen()) { madeFull = true; host.setFullScreen(true); }
      else if (!on && madeFull) { madeFull = false; host.setFullScreen(false); }
    },
    isFullScreen: () => madeFull && !host.isDestroyed() && host.isFullScreen(),
    loadURL(url) {
      const p = page.webContents.loadURL(url).catch(() => {}); // failures arrive as did-fail-load
      if (!announced) { announced = true; setImmediate(() => events.emit('ready-to-show')); }
      return p;
    },
    close: destroy,
    destroy,
    on: (e, fn) => events.on(e, fn),
    once: (e, fn) => events.once(e, fn),
    removeListener: (e, fn) => events.removeListener(e, fn),
  };
}

module.exports = { inWindowPlayer };
