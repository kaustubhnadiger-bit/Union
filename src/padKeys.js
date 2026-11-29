// Game controller → real key presses (see src/renderer/js/gamepad.js, which reads the pad).
// sendInputEvent makes genuine keyboard input, so buttons, menus and the streaming players react
// exactly as they do to a keyboard. Only these keys can be pressed this way.
const CHARS = { Enter: '\r', Space: ' ', '/': '/' }; // keys that also type a character
const KEYS = new Set(['Up', 'Down', 'Left', 'Right', 'Enter', 'Escape', 'Space', '/']);

function press(wc, key) {
  if (!KEYS.has(key) || !wc || wc.isDestroyed()) return false;
  wc.sendInputEvent({ type: 'keyDown', keyCode: key });
  if (CHARS[key]) wc.sendInputEvent({ type: 'char', keyCode: CHARS[key] });
  wc.sendInputEvent({ type: 'keyUp', keyCode: key });
  return true;
}

module.exports = { press };
