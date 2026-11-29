// Game controllers (the Steam Deck's own buttons, or an Xbox / PlayStation pad): the d-pad or
// left stick acts like the arrow keys, and each button like a key. The page only reads the pad;
// the main process presses the real key (src/padKeys.js), so everything behaves as if typed.
// Used by Union's window (tv.js) and injected into the player window (src/player/playerWindow.js),
// so it must not use anything from outside this function.
// map: { up, down, left, right, a, b, x, y } → key name; send(key) presses it.
// needFocus: only while this page has the focus (Union's window). The player passes false, since its
// "Starting…" layer holds the focus there, and the main process checks the player window instead.
window.UnionPad = window.UnionPad || function UnionPad(map, send, { needFocus = true } = {}) {
  if (window.__unionPadOn) return;
  window.__unionPadOn = true;
  const FIRST = 420, REPEAT = 130, DEAD = 0.55; // hold a direction: first repeat after 0.42 s, then every 0.13 s
  const MOVES = ['up', 'down', 'left', 'right'];
  let held = {};
  let ready = false; // false = just started or just got focus: ignore buttons already down
  const read = p => {
    const b = i => Boolean(p.buttons[i] && p.buttons[i].pressed);
    const x = p.axes[0] || 0, y = p.axes[1] || 0;
    // "Standard" button layout: 0 A, 1 B, 2 X, 3 Y, 12–15 d-pad up/down/left/right.
    return { up: b(12) || y < -DEAD, down: b(13) || y > DEAD, left: b(14) || x < -DEAD, right: b(15) || x > DEAD, a: b(0), b: b(1), x: b(2), y: b(3) };
  };
  setInterval(() => {
    if (document.visibilityState !== 'visible' || (needFocus && !document.hasFocus())) { ready = false; held = {}; return; }
    const pads = [...((navigator.getGamepads && navigator.getGamepads()) || [])].filter(Boolean);
    const down = {};
    for (const p of pads) for (const [k, v] of Object.entries(read(p))) if (v) down[k] = true;
    const now = performance.now();
    for (const name of Object.keys(map)) {
      if (!down[name]) { delete held[name]; continue; }
      const h = held[name];
      if (!h) {
        held[name] = { since: now, last: now };
        // A button still held from the other window (A on Play opens the player) mustn't press here too.
        if (ready) send(map[name]);
      } else if (ready && MOVES.includes(name) && now - h.since > FIRST && now - h.last > REPEAT) {
        h.last = now;
        send(map[name]);
      }
    }
    ready = true;
  }, 33);
};
