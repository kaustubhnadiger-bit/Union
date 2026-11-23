// Which of the services Union depends on are down right now (calendars, live data, the movie and
// show catalogue). Each source reports after every request; the window shows a caution-tape strip
// at the bottom while anything is down, so an outage never looks like "season finished" or an
// empty page. A backup that covers for a failed service doesn't count as down.
const SOURCES = {
  tmdb: 'Movies & shows (TMDB)',
  'f1-calendar': 'F1 calendar',
  'f1-live': 'F1 live timing',
  motogp: 'MotoGP',
  espn: 'UFC (ESPN)',
};

const state = new Map(); // key → { fails, down, since, detail }
let listener = () => {};

function snapshot() {
  return [...state.entries()].filter(([, s]) => s.down)
    .map(([key, s]) => ({ key, label: SOURCES[key] || key, detail: s.detail || '', since: s.since }));
}
const changed = () => listener(snapshot());

// ok: the request worked. Otherwise down after `after` failures in a row (polled feeds pass 2, so
// one dropped request doesn't flash the tape). detail: what Union is doing about it.
function report(key, ok, { detail = '', after = 1 } = {}) {
  const s = state.get(key) || { fails: 0, down: false };
  if (ok) {
    state.set(key, { fails: 0, down: false });
    if (s.down) changed();
    return;
  }
  s.fails++;
  const down = s.fails >= after;
  const news = down && (!s.down || s.detail !== detail);
  if (down && !s.down) s.since = Date.now();
  s.down = down; s.detail = detail;
  state.set(key, s);
  if (news) changed();
}

// After being offline every source looks down; forget that, the next requests will tell.
function reset() { const any = snapshot().length; state.clear(); if (any) changed(); }

module.exports = { report, reset, list: snapshot, onChange: fn => { listener = fn; } };
