// Live timing for the banner on the Live tab: positions, gaps, tyres, lap count, weather, flags and
// the track outline, for the F1 or MotoGP session that's running. Only runs while the Live tab
// shows the banner (the UI pings watch() every few seconds; no ping for 30 s = stop).
//
// F1: F1's own live timing feed (SignalR Core on livetiming.formula1.com, free, no login; the same
//     feed FastF1 and MultiViewer read). Unofficial: it may change without notice. Car positions
//     (Position.z) need an F1 TV login, so the map is the outline only. Outline: OpenF1's free
//     historical car-location data (CC BY-NC-SA 4.0) from the last race at that circuit, cached.
// MotoGP: MotoGP's own free timing feed (api.motogp.pulselive.com livetiming-lite) every 4 s, the
//     track outline image from its calendar, and the weather from Open-Meteo (free, no key).
// UFC: ESPN's public scoreboard (live round and clock) every 10 s plus its fight center (names, photos,
//     results) every minute; rankings from ufc.com twice a day.
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');
const health = require('./health');

const F1_HUB = 'https://livetiming.formula1.com/signalrcore';
const F1_TOPICS = ['SessionInfo', 'SessionStatus', 'TrackStatus', 'LapCount', 'ExtrapolatedClock', 'TimingData', 'TimingAppData', 'DriverList', 'RaceControlMessages', 'WeatherData'];
const MOTOGP_API = 'https://api.motogp.pulselive.com/motogp/v1';
const RS = '\x1e'; // SignalR message separator

let onUpdate = () => {};

// Every live-data request gives up after 10 s (a stuck request must never stall the banner).
const fetchWithin = (url, opts = {}, ms = 10000) => Promise.race([net.fetch(url, opts), new Promise((_, j) => setTimeout(() => j(new Error(`${new URL(url).host} took too long`)), ms))]);
// Feeds that matter to the user report to the service-health tape (track outlines, weather and
// rankings are extras: no tape for those). Polled feeds need 2 failures in a row.
const HEALTH_HOSTS = { 'api.motogp.pulselive.com': 'motogp', 'site.api.espn.com': 'espn', 'site.web.api.espn.com': 'espn' };
const getJson = async url => {
  const key = HEALTH_HOSTS[new URL(url).host];
  try {
    const res = await fetchWithin(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
    const json = await res.json();
    if (key) health.report(key, true);
    return json;
  } catch (e) {
    if (key) health.report(key, false, { detail: 'live data may be out of date, retrying', after: 2 });
    throw e;
  }
};

// Merge a feed update into the state. Updates to lists arrive as {"3": {...}} (index → change).
function merge(target, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out = target && typeof target === 'object' ? target : {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === '_kf' || k === '_deleted') continue;
    out[k] = merge(out[k], v);
  }
  return out;
}
const last = list => (list ? Object.values(list).pop() : undefined); // works for arrays and {"0":…} lists

// ---------- track outlines (F1: from OpenF1 history, cached on disk) ----------
const trackFile = () => path.join(app.getPath('userData'), 'live-tracks.json');
let tracks = null;
function trackCache() {
  if (!tracks) { try { tracks = JSON.parse(fs.readFileSync(trackFile(), 'utf8')); } catch { tracks = {}; } }
  return tracks;
}
const pause = ms => new Promise(r => setTimeout(r, ms)); // OpenF1's free tier allows 3 requests a second

// First choice: MultiViewer's free circuit data (api.multiviewer.app, unofficial, no key), keyed by
// the same circuit number F1's feed gives. OpenF1 is only a backup: it refuses every request without
// a paid key while any F1 session is live, which is exactly when the banner needs the outline.
async function multiviewerTrack(circuitKey) {
  const c = await getJson(`https://api.multiviewer.app/api/v1/circuits/${circuitKey}/${new Date().getUTCFullYear()}`);
  return Array.isArray(c?.x) && Array.isArray(c?.y) ? outline(c.x.map((x, i) => [x, c.y[i]])) : null;
}

async function f1Track(circuitKey) {
  const cache = trackCache();
  if (cache[`f1-${circuitKey}`]) return cache[`f1-${circuitKey}`];
  let points = null;
  try { points = await multiviewerTrack(circuitKey); } catch (err) { console.warn('[live] track outline (MultiViewer):', err.message); }
  if (points) { cache[`f1-${circuitKey}`] = points; try { fs.writeFileSync(trackFile(), JSON.stringify(cache)); } catch { /* fine */ } return points; }
  try {
    const now = Date.now();
    const sessions = (await getJson(`https://api.openf1.org/v1/sessions?circuit_key=${circuitKey}`))
      .filter(s => new Date(s.date_end).getTime() < now - 3600000 && !s.is_cancelled)
      .sort((a, b) => (a.session_name === 'Race') - (b.session_name === 'Race') || a.date_start.localeCompare(b.date_start));
    const s = sessions.pop();
    if (s) {
      await pause(400);
      const laps = await getJson(`https://api.openf1.org/v1/laps?session_key=${s.session_key}&lap_number=5`);
      const lap = laps.find(l => l.lap_duration && !l.is_pit_out_lap);
      if (lap) {
        await pause(400);
        const from = new Date(lap.date_start), to = new Date(from.getTime() + lap.lap_duration * 1000);
        const loc = await getJson(`https://api.openf1.org/v1/location?session_key=${s.session_key}&driver_number=${lap.driver_number}&date>${encodeURIComponent(from.toISOString())}&date<${encodeURIComponent(to.toISOString())}`);
        points = outline(loc.map(p => [p.x, p.y]));
      }
    }
  } catch (err) {
    console.warn('[live] track outline:', err.message);
    return null; // try again next time
  }
  cache[`f1-${circuitKey}`] = points; // null = this circuit has no history yet (new track)
  try { fs.writeFileSync(trackFile(), JSON.stringify(cache)); } catch { /* fine */ }
  return points;
}

// Scale raw x/y into a 1000×1000 box (y flipped: the data's y grows upwards), as an SVG path.
function outline(xy) {
  const pts = xy.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && (x || y));
  if (pts.length < 50) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const size = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
  const w = (Math.max(...xs) - minX) / size, hgt = (Math.max(...ys) - minY) / size;
  const sx = x => Math.round(((x - minX) / size + (1 - w) / 2) * 1000);
  const sy = y => Math.round((1 - (y - minY) / size - (1 - hgt) / 2) * 1000);
  return `M${pts.map(([x, y]) => `${sx(x)} ${sy(y)}`).join('L')}Z`;
}

// ---------- F1 ----------
// TrackStatus codes from F1's feed.
const F1_FLAGS = { 1: null, 2: 'yellow', 4: 'sc', 5: 'red', 6: 'vsc', 7: 'vsc' };

function f1View(st) {
  const info = st.SessionInfo || {};
  const lines = st.TimingData?.Lines || {};
  const apps = st.TimingAppData?.Lines || {};
  const drivers = st.DriverList || {};
  const rows = Object.values(lines).filter(l => l && l.Position).map(l => {
    const n = l.RacingNumber, d = drivers[n] || {}, stint = last(apps[n]?.Stints);
    const grid = Number(apps[n]?.GridPos) || null;
    return {
      pos: Number(l.Position), code: d.Tla || n, number: n, name: d.LastName || d.BroadcastName || n, team: d.TeamName || '', colour: d.TeamColour ? `#${d.TeamColour}` : null,
      photo: d.HeadshotUrl || null,
      lastLap: l.LastLapTime?.Value || '',
      fastest: l.LastLapTime?.OverallFastest ? 'overall' : l.LastLapTime?.PersonalFastest ? 'personal' : null,
      gained: st.LapCount && grid ? grid - Number(l.Position) : null, // places since the start (races only)
      stops: l.NumberOfPitStops ?? null,
      gap: l.GapToLeader || l.TimeDiffToFastest || '', interval: l.IntervalToPositionAhead?.Value || l.TimeDiffToPositionAhead || '',
      tyre: stint?.Compound || null, tyreLaps: stint?.TotalLaps ?? null,
      pit: Boolean(l.InPit), out: Boolean(l.Retired || l.Stopped),
    };
  }).sort((a, b) => a.pos - b.pos);
  const status = st.SessionStatus?.Status || '';
  const finished = /^(Finished|Finalised|Ends)$/.test(status) || /CHEQUERED/.test(last(st.RaceControlMessages?.Messages)?.Flag || '');
  const flagKind = finished ? 'chequered' : F1_FLAGS[st.TrackStatus?.Status] ?? null;
  const msg = last(st.RaceControlMessages?.Messages);
  const w = st.WeatherData || {};
  return {
    sport: 'f1',
    title: info.Meeting?.Name || 'Formula 1',
    session: info.Name || '',
    circuit: info.Meeting?.Circuit?.ShortName || '',
    circuitKey: info.Meeting?.Circuit?.Key || null,
    country: info.Meeting?.Country?.Code || '',
    status: finished ? 'finished' : status === 'Started' ? 'running' : status === 'Aborted' ? 'stopped' : 'waiting',
    lap: st.LapCount ? { now: st.LapCount.CurrentLap, total: st.LapCount.TotalLaps } : null,
    clock: !st.LapCount ? f1Clock(st.ExtrapolatedClock) : null,
    // Double yellow = race control's latest yellow is DOUBLE YELLOW (F1's track status says only "yellow").
    flag: flagKind ? { kind: flagKind, double: flagKind === 'yellow' && /DOUBLE/.test(msg?.Flag || ''), text: flagText(flagKind, msg) } : null,
    weather: w.AirTemp ? { air: Number(w.AirTemp), track: Number(w.TrackTemp), rain: w.Rainfall === '1' || Number(w.Rainfall) > 0, wind: Number(w.WindSpeed) } : null,
    delay: f1Delay(st, status, finished),
    rows,
  };
}
// Time left in practice and qualifying. F1 sends it only when the clock starts or stops ("40:01 left
// at 17:19:58, counting"), not every second, so the banner counts down from that itself.
function f1Clock(c) {
  const m = /^(\d+):(\d{2}):(\d{2})$/.exec(c?.Remaining || '');
  if (!m) return null;
  const at = Date.parse(c.Utc) || Date.now();
  return { seconds: +m[1] * 3600 + +m[2] * 60 + +m[3], at, running: c.Extrapolating === true };
}
// Delays: race control announces them ("START DELAYED", "RACE SUSPENDED", "THE RACE WILL RESUME
// AT 15:32"). Times are the track's local time, shown as they are. Gone once the session (re)starts.
function f1Delay(st, status, finished) {
  if (finished || status === 'Started') return null;
  const msgs = Object.values(st.RaceControlMessages?.Messages || {}).reverse();
  const pattern = status === 'Aborted' ? /RESUME|RESTART|SUSPEND|DELAY|POSTPON/i : /DELAY|POSTPON|WILL (BE )?(RE)?START|START TIME|NEW START|SUSPEND/i;
  const m = msgs.find(x => pattern.test(x?.Message || ''));
  if (!m && status !== 'Aborted') return null;
  const text = m?.Message || '';
  const kind = /POSTPON/i.test(text) ? 'Postponed' : /CANCEL/i.test(text) ? 'Cancelled' : status === 'Aborted' || /SUSPEND/i.test(text) ? 'Suspended' : 'Delayed';
  const t = /\bAT (\d{1,2})[:.](\d{2})\b/i.exec(text) || /\b(\d{1,2})[:.](\d{2})\b/.exec(text);
  return { kind, at: t ? `${t[1].padStart(2, '0')}:${t[2]}` : null, message: text };
}
function flagText(kind, msg) {
  const base = kind === 'yellow' && /DOUBLE/.test(msg?.Flag || '') ? 'Double Yellow'
    : { yellow: 'Yellow Flag', red: 'Red Flag', sc: 'Safety Car', vsc: 'Virtual Safety Car', chequered: 'Chequered Flag' }[kind];
  // e.g. "YELLOW IN TRACK SECTOR 7" → "Yellow Flag · Sector 7"
  const sector = kind === 'yellow' && /SECTOR (\d+)/i.exec(msg?.Message || '')?.[1];
  return sector ? `${base} · Sector ${sector}` : base;
}

function f1Live() {
  let ws = null, stopped = false, state = {}, timer = null, pinger = null, retry = 0, track, trackKey;
  const emit = () => {
    if (timer) return; // at most once a second
    timer = setTimeout(async () => {
      timer = null;
      const view = f1View(state);
      if (view.circuitKey && view.circuitKey !== trackKey) {
        const key = trackKey = view.circuitKey; track = undefined;
        f1Track(key).then(t => {
          track = t; emit();
          if (!t) setTimeout(() => { if (trackKey === key && !track) trackKey = undefined; }, 120000); // no outline: try again in 2 min
        });
      }
      onUpdate({ ...view, track: track ? { path: track } : null, updatedAt: Date.now() });
    }, 1000);
  };

  // Test hook: replay a saved feed snapshot and cycle the flags (UNION_LIVE_FIXTURE=file.json).
  const fixture = process.env.UNION_LIVE_FIXTURE && JSON.parse(fs.readFileSync(process.env.UNION_LIVE_FIXTURE, 'utf8')).f1;
  if (fixture) {
    state = merge({}, fixture);
    const cycle = ['1', '2', '2d', '4', '6', '5', 'chq'];
    let i = 0;
    state.SessionStatus = { Status: 'Started' };
    state.RaceControlMessages = { Messages: [] }; // a finished race's last message is the chequered flag
    emit();
    const t = setInterval(() => {
      const step = cycle[i++ % cycle.length];
      state.SessionStatus = { Status: step === 'chq' ? 'Finished' : 'Started' };
      state.TrackStatus = { Status: step === '2d' ? '2' : step === 'chq' ? '1' : step };
      state.RaceControlMessages = { Messages: step === '2d' ? [{ Category: 'Flag', Flag: 'DOUBLE YELLOW', Scope: 'Sector', Sector: 9, Message: 'DOUBLE YELLOW IN TRACK SECTOR 9' }] : [] };
      emit();
    }, 6000);
    // Every 3 s someone in the top 10 passes the car ahead and sets the fastest lap.
    const t2 = setInterval(() => {
      const lines = Object.values(state.TimingData.Lines);
      const a = lines.find(l => Number(l.Position) === 2 + Math.floor(Math.random() * 9));
      const b = a && lines.find(l => Number(l.Position) === Number(a.Position) - 1);
      if (!b) return;
      [a.Position, b.Position] = [b.Position, a.Position];
      for (const l of lines) if (l.LastLapTime) l.LastLapTime.OverallFastest = false;
      a.LastLapTime = { ...a.LastLapTime, OverallFastest: true };
      emit();
    }, 3000);
    return { stop() { clearInterval(t); clearInterval(t2); } };
  }

  async function connect() {
    if (stopped) return;
    try {
      // Negotiate (Node's fetch: we need its sticky-session cookie for the socket).
      const res = await fetch(`${F1_HUB}/negotiate?negotiateVersion=1`, { method: 'POST' });
      if (!res.ok) throw new Error(`F1 live timing ${res.status}`);
      const cookie = (res.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
      const { connectionToken } = await res.json();
      ws = new WebSocket(`wss://livetiming.formula1.com/signalrcore?id=${encodeURIComponent(connectionToken)}`, { headers: cookie ? { cookie } : {} });
      ws.onopen = () => {
        retry = 0;
        health.report('f1-live', true);
        ws.send(JSON.stringify({ protocol: 'json', version: 1 }) + RS);
        ws.send(JSON.stringify({ type: 1, invocationId: '1', target: 'Subscribe', arguments: [F1_TOPICS] }) + RS);
        pinger = setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ type: 6 }) + RS), 15000);
      };
      ws.onmessage = m => {
        for (const part of String(m.data).split(RS)) {
          if (!part) continue;
          let d; try { d = JSON.parse(part); } catch { continue; }
          if (d.type === 3 && d.result) { state = merge(state, d.result); emit(); } // first full snapshot
          else if (d.type === 1 && d.target === 'feed' && Array.isArray(d.arguments)) {
            const [topic, data] = d.arguments;
            if (F1_TOPICS.includes(topic)) { state[topic] = merge(state[topic], data); emit(); }
          }
        }
      };
      ws.onclose = () => { clearInterval(pinger); if (!stopped) { if (retry >= 1) health.report('f1-live', false, { detail: 'reconnecting' }); setTimeout(connect, Math.min(30000, 2000 * 2 ** retry++)); } };
      ws.onerror = () => {}; // onclose follows and reconnects
    } catch (err) {
      console.warn('[live] F1:', err.message);
      onUpdate({ sport: 'f1', error: 'Couldn’t reach F1 live timing. Retrying…' });
      health.report('f1-live', false, { detail: 'reconnecting', after: 2 });
      setTimeout(connect, Math.min(30000, 2000 * 2 ** retry++));
    }
  }
  connect();
  return { stop() { stopped = true; health.report('f1-live', true); clearInterval(pinger); clearTimeout(timer); try { ws?.close(); } catch { /* gone */ } } };
}

// ---------- MotoGP ----------
let motoCalendar = { at: 0, events: [] };
async function motoEvents() {
  if (Date.now() - motoCalendar.at < 12 * 3600000 && motoCalendar.events.length) return motoCalendar.events;
  try { motoCalendar = { at: Date.now(), events: await getJson(`${MOTOGP_API}/events?seasonYear=${new Date().getUTCFullYear()}`) }; }
  catch (e) {
    if (!motoCalendar.events.length) throw e;
    health.report('motogp', false, { detail: 'showing the last loaded schedule' }); // keep what we had, retry in 30 min
    motoCalendar.at = Date.now() - 11.5 * 3600000;
  }
  return motoCalendar.events;
}

function motoView(lt, circuit, weather) {
  const head = lt.head || {};
  // Running order = `order`; riders out of the session (status RT etc.) have pos -1 and come last.
  const rows = Object.values(lt.rider || {}).sort((a, b) => a.order - b.order).map(r => {
    const out = /^(OUT|NC|DNF|DNS|DSQ|RT)$/i.test(r.status_name || '') || Number(r.pos) < 1;
    const plus = v => (!out && v && v !== '0.000' && !v.startsWith('-') ? `+${v}` : '');
    return {
      pos: Number(r.pos) > 0 ? Number(r.pos) : null, code: String(r.rider_number), number: String(r.rider_number), name: r.rider_surname || r.rider_shortname,
      team: r.team_name || '', colour: r.color ? `#${r.color}` : null, ink: r.text_color ? `#${r.text_color}` : null, photo: null, gained: null, stops: null, fastest: null,
      lastLap: r.last_lap_time || '', gap: plus(r.gap_first), interval: plus(r.gap_prev),
      tyre: null, tyreLaps: null, pit: Boolean(r.on_pit) && !out, out,
    };
  });
  // Purple = the quickest last lap of everyone still running (MotoGP's feed has no fastest-lap flag).
  const secs = t => { const m = /^(?:(\d+)')?(\d+)\.(\d+)$/.exec(t || ''); return m ? Number(m[1] || 0) * 60 + Number(`${m[2]}.${m[3]}`) : Infinity; };
  const best = Math.min(...rows.filter(r => !r.out).map(r => secs(r.lastLap)));
  for (const r of rows) if (Number.isFinite(best) && secs(r.lastLap) === best) r.fastest = 'overall';
  const leaderLaps = Number(Object.values(lt.rider || {}).find(r => Number(r.pos) === 1)?.num_lap || 0);
  const total = Number(head.num_laps) || 0;
  const finished = head.session_status_id === 'F';
  const red = /red/i.test(head.session_status_name || '') || head.session_status_id === 'R';
  const kind = finished ? 'chequered' : red ? 'red' : null;
  const left = Number(head.remaining);
  return {
    sport: 'motogp',
    title: head.event_tv_name || 'MotoGP',
    session: [head.category !== 'MotoGP' ? head.category : null, head.session_name].filter(Boolean).join(' · '),
    circuit: head.circuit_name || '',
    status: finished ? 'finished' : 'running',
    lap: total ? { now: Math.min(total, leaderLaps + (finished ? 0 : 1)), total } : null,
    // Polled every 4 s; the banner counts the seconds in between (stopped while red-flagged).
    clock: !total && left > 0 ? { seconds: left, at: Date.now(), running: !finished && !red } : null,
    flag: kind ? { kind, text: kind === 'red' ? 'Red Flag' : 'Chequered Flag' } : null,
    // Delayed / postponed / cancelled per MotoGP's own status; the start time is the track's local time.
    delay: motoDelay(head),
    weather,
    rows,
    track: circuit?.track?.assets?.simple?.path ? { image: circuit.track.assets.simple.path } : null,
  };
}

function motoDelay(head) {
  const name = `${head.session_status_name || ''} ${head.session_status_id || ''}`;
  const kind = /postpon/i.test(name) ? 'Postponed' : /cancel/i.test(name) ? 'Cancelled' : /delay/i.test(name) ? 'Delayed' : null;
  if (!kind) return null;
  const t = /^(\d{1,2}):(\d{2})/.exec(head.date_formated || '');
  return { kind, at: t ? `${t[1].padStart(2, '0')}:${t[2]}` : null, message: head.session_status_name || '' };
}

function motoLive() {
  let stopped = false, timer = null, weather = null, weatherAt = 0, circuit = null, clockSeen = { seconds: Infinity, at: 0, falling: false };
  const fixture = process.env.UNION_LIVE_FIXTURE && JSON.parse(fs.readFileSync(process.env.UNION_LIVE_FIXTURE, 'utf8')).motogp;
  async function tick() {
    if (stopped) return;
    try {
      const lt = fixture || await getJson(`${MOTOGP_API}/timing-gateway/livetiming-lite`);
      const name = lt.head?.circuit_name;
      if (name && circuit?.name !== name) {
        const ev = (await motoEvents()).find(e => e.circuit?.name === name);
        circuit = ev?.circuit || { name };
      }
      if (circuit?.lat && Date.now() - weatherAt > 10 * 60000) {
        weatherAt = Date.now();
        try {
          const c = (await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${circuit.lat}&longitude=${circuit.lng}&current=temperature_2m,precipitation,wind_speed_10m`)).current;
          weather = { air: c.temperature_2m, track: null, rain: c.precipitation > 0, wind: Math.round(c.wind_speed_10m / 3.6 * 10) / 10 };
        } catch { /* keep the last one */ }
      }
      const view = motoView(lt, circuit, weather);
      // The feed's time left only counts while the session runs (before the start it sits at 900).
      // Count it in between polls only while it has been going down; count from when it last changed.
      if (view.clock) {
        if (view.clock.seconds !== clockSeen.seconds) clockSeen = { seconds: view.clock.seconds, at: Date.now(), falling: Number.isFinite(clockSeen.seconds) && view.clock.seconds < clockSeen.seconds };
        view.clock = { seconds: clockSeen.seconds, at: clockSeen.at, running: view.clock.running && clockSeen.falling && Date.now() - clockSeen.at < 15000 };
      }
      onUpdate({ ...view, updatedAt: Date.now() });
    } catch (err) {
      console.warn('[live] MotoGP:', err.message);
      onUpdate({ sport: 'motogp', error: 'Couldn’t reach MotoGP live timing. Retrying…' });
    }
    if (!stopped) timer = setTimeout(tick, 4000);
  }
  tick();
  return { stop() { stopped = true; clearTimeout(timer); } };
}

// ---------- UFC ----------
// ESPN's public feeds: the scoreboard (live round and clock) every 10 s, and its "fight center" for
// the same card every minute (first/last names, full-body photos, countries, weight class, Main
// Event / Title Fight, how each fight ended). Rankings: UFC's own rankings page, twice a day.
const ESPN_SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard';
const ESPN_FIGHTCENTER = id => `https://site.web.api.espn.com/apis/common/v3/sports/mma/ufc/fightcenter/${encodeURIComponent(id)}`;
const ESPN_IMG = (pathPart, w) => `https://a.espncdn.com/combiner/i?img=${encodeURIComponent(pathPart)}&w=${w}`;
const nameKey = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
// "W Bantamweight" / "Women's Bantamweight" → "womens bantamweight"
const divisionKey = s => nameKey(String(s || '').replace(/^W\.? /, "Women's ").replace(/ - .*/, ''));
const DIVISION_LB = { flyweight: 125, bantamweight: 135, featherweight: 145, lightweight: 155, welterweight: 170, middleweight: 185, 'light heavyweight': 205, heavyweight: 265, 'womens strawweight': 115, 'womens flyweight': 125, 'womens bantamweight': 135, 'womens featherweight': 145 };
const decodeHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// name → { division, rank } (rank 0 = champion), from ufc.com/rankings (the official ones).
let rankings = { at: 0, byName: new Map(), loading: null };
// Never waits: returns what we have now and refreshes in the background (ranks fill in a moment later).
function ufcRankings() {
  if (Date.now() - rankings.at >= 12 * 3600000 && !rankings.loading) rankings.loading = loadRankings().finally(() => { rankings.loading = null; });
  return rankings.byName;
}
async function loadRankings() {
  try {
    const res = await fetchWithin('https://www.ufc.com/rankings', { headers: { accept: 'text/html' } }, 15000);
    if (!res.ok) throw new Error(`ufc.com ${res.status}`);
    const page = await res.text();
    const byName = new Map();
    for (const group of page.split('<div class="view-grouping-header">').slice(1)) {
      const division = divisionKey(decodeHtml(group.slice(0, group.indexOf('</div>'))));
      if (/pound/.test(division)) continue;
      const champ = /<h5>\s*<a[^>]*>([\s\S]*?)<\/a>/.exec(group);
      if (champ) byName.set(nameKey(decodeHtml(champ[1])), { division, rank: 0 });
      for (const m of group.matchAll(/views-field-weight-class-rank">\s*(\d+)\s*<\/td>[\s\S]*?views-field-title">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/g)) {
        const k = nameKey(decodeHtml(m[2]));
        if (!byName.has(k)) byName.set(k, { division, rank: Number(m[1]) });
      }
    }
    if (!byName.size) throw new Error('no rankings found on the page');
    rankings.byName = byName; rankings.at = Date.now();
  } catch (err) {
    console.warn('[live] UFC rankings:', err.message);
    rankings.at = Date.now() - 11 * 3600000; // try again in an hour
  }
}
const titleCase = s => s.replace(/\bwomens\b/, "women's").replace(/\b\w/g, c => c.toUpperCase());
function rankLabel(name, division, byName) {
  const r = byName.get(nameKey(name));
  if (!r) return null;
  const here = r.division === division;
  if (r.rank === 0) return here ? 'Champion' : `${titleCase(r.division)} champion`;
  return here ? `#${r.rank}` : `#${r.rank} ${titleCase(r.division)}`;
}

// ESPN status names for things that didn't go to plan.
const espnNotice = name => (/POSTPONED/.test(name || '') ? 'Postponed' : /CANCEL/.test(name || '') ? 'Cancelled' : /DELAY/.test(name || '') ? 'Delayed' : null);

// Per-bout memory between polls: is the clock moving (paused?), when did a fight finish.
const ufcMemo = { clocks: new Map(), finishedAt: new Map(), countsDown: true }; // ESPN's live clock counts down
const ROUND_SECONDS = 300;

function ufcView(ev, fc, byName) {
  const now = Date.now();
  const fcComps = new Map();
  for (const card of Object.values(fc?.cards || {})) for (const c of card.competitions || []) fcComps.set(String(c.id), c);
  const comps = ev.competitions || [];
  const starts = [...new Set(comps.map(c => c.date))].sort();
  const partsByTime = ['Early Prelims', 'Prelims', 'Main Card'].slice(-starts.length);

  const bouts = comps.map(c => {
    const f = fcComps.get(String(c.id)) || {};
    const st = c.status || f.status || {};
    const state = st.type?.state; // pre / in / post
    const note = f.note || '';
    const weightClass = f.type?.text || c.type?.abbreviation || '';
    const division = divisionKey(weightClass);
    const fcFighters = new Map((f.competitors || []).map(x => [String(x.id), x]));
    const fighters = [...(c.competitors || [])].sort((a, b) => (a.order || 0) - (b.order || 0)).map((x, i) => {
      const fx = fcFighters.get(String(x.id)) || {};
      const a = { ...(x.athlete || {}), ...(fx.athlete || {}) };
      const name = a.displayName || '';
      const parts = name.split(' ');
      const id = String(x.id || a.id || '');
      return {
        id, name,
        first: a.firstName || (parts.length > 1 ? parts.slice(0, -1).join(' ') : ''),
        last: a.lastName || parts.at(-1) || name,
        country: a.country || a.flag?.alt || '',
        record: fx.displayRecord || x.records?.[0]?.summary || '',
        winner: Boolean(x.winner ?? fx.winner),
        rank: rankLabel(name, division, byName),
        // Full-body photos (left fighter faces right, right fighter faces left); head-and-shoulders as a fallback.
        photos: id ? [
          ESPN_IMG(`/i/headshots/mma/players/stance/${i === 0 ? 'left' : 'right'}/${id}.png`, 360),
          ESPN_IMG(`/i/headshots/mma/players/stance/${i === 0 ? 'right' : 'left'}/${id}.png`, 360),
          ESPN_IMG(`/i/headshots/mma/players/full/${id}.png`, 500),
        ] : [],
        thumb: id ? ESPN_IMG(`/i/headshots/mma/players/full/${id}.png`, 160) : null,
      };
    });
    const status = state === 'in' ? 'live' : state === 'post' ? 'done' : 'upcoming';
    const notice = espnNotice(st.type?.name);
    // The clock. During a fight ESPN gives the seconds LEFT in the round (seen live, 22 Nov 2026), but
    // in bursts: 1:42 → 0:41 → 0:10 → 0:10 over half a minute. So we keep counting down ourselves
    // from the moment ESPN's number last changed and re-sync when a new one arrives; a number that
    // sits still is not a pause. Paused / end of round only when ESPN's status says so.
    // (A finished fight's clock is when it ended; if a live clock ever counts up, we notice and flip.)
    let clock = null;
    // Before the first round ESPN says e.g. STATUS_FIGHTERS_WALKING / "Walkouts" with round 0 and no clock.
    const walkout = status === 'live' && (!st.period || /WALK|INTRO|PRE_?FIGHT/i.test(st.type?.name || ''));
    if (walkout) clock = { round: 1, elapsed: 0, roundSeconds: ROUND_SECONDS, at: now, paused: true, between: false, stage: st.type?.detail || 'Walkouts' };
    else if (status === 'live') {
      const secs = Number(st.clock) || 0;
      const period = st.period || 1;
      const prev = ufcMemo.clocks.get(String(c.id));
      if (prev && prev.period === period && prev.secs !== secs) ufcMemo.countsDown = secs < prev.secs;
      const changed = !prev || prev.period !== period || prev.secs !== secs;
      const since = changed ? now : prev.since; // when ESPN last moved the clock
      ufcMemo.clocks.set(String(c.id), { period, secs, since });
      const elapsed = ufcMemo.countsDown ? ROUND_SECONDS - secs : secs;
      const between = /end|break|interval|halftime|delay/i.test(`${st.type?.name || ''} ${st.type?.detail || ''}`);
      clock = { round: period, elapsed: Math.max(0, Math.min(ROUND_SECONDS, elapsed)), roundSeconds: ROUND_SECONDS, at: since, paused: between, between };
    }
    if (status === 'done' && !ufcMemo.finishedAt.has(String(c.id))) ufcMemo.finishedAt.set(String(c.id), now);
    const result = status === 'done' ? {
      method: f.status?.result?.displayName || st.result?.displayName || '',
      detail: f.status?.result?.displayDescription || '',
      round: st.period || f.status?.period || null,
      time: st.displayClock || f.status?.displayClock || '',
    } : null;
    return {
      id: String(c.id), part: f.cardSegment?.description || partsByTime[starts.indexOf(c.date)] || '',
      weightClass: titleCase(division) || weightClass, lb: DIVISION_LB[division] || null,
      rounds: c.format?.regulation?.periods || (/main event|title/i.test(note) ? 5 : 3),
      mainEvent: /\bmain event\b/i.test(note) && !/co-main/i.test(note), coMain: /co-main/i.test(note), title: /title fight/i.test(note),
      red: fighters[0], blue: fighters[1], status, clock, result, notice,
      finishedAt: ufcMemo.finishedAt.get(String(c.id)) || null,
    };
  }).filter(b => b.red && b.blue);

  // What to feature: the fight that's on; a fight that just ended (for 8 minutes, to show who won);
  // otherwise the next one; once the night is over, the main event.
  const live = bouts.find(b => b.status === 'live');
  const justDone = bouts.filter(b => b.status === 'done' && b.finishedAt && now - b.finishedAt < 8 * 60000).at(-1);
  const upcoming = bouts.filter(b => b.status === 'upcoming');
  const allDone = bouts.length && bouts.every(b => b.status === 'done');
  const featured = live || justDone || upcoming[0] || bouts.find(b => b.mainEvent) || bouts.at(-1) || null;
  const next = upcoming.find(b => b !== featured) || null;
  const venue = fc?.venue || comps[0]?.venue || {};
  const number = /^UFC (\d+)/.exec(ev.name || '')?.[1] || null;
  return {
    sport: 'ufc', title: ev.name, number,
    subtitle: (ev.name || '').replace(/^UFC (Fight Night|\d+): /, ''),
    city: [venue.address?.city, venue.address?.country].filter(Boolean).join(', '), venue: venue.fullName || '',
    date: ev.date,
    status: allDone ? 'finished' : live ? 'running' : 'waiting',
    notice: espnNotice(ev.status?.type?.name), // the whole event delayed / postponed / cancelled
    session: featured?.part || 'Main Card',
    featured, next,
    results: bouts.filter(b => b.status === 'done' && b !== featured),
    bouts,
  };
}

// Test hook (UNION_LIVE_FIXTURE with a "ufc" entry: a saved scoreboard event + fight center for a
// finished card): replay the night fast, one fight every 40 s (rounds of 12 s with a short break,
// then 8 s between fights showing the result).
function ufcFixture(saved) {
  const t0 = Date.now() - (Number(process.env.UNION_LIVE_AHEAD) || 0) * 1000; // UNION_LIVE_AHEAD=300: start 5 min into the card
  return () => {
    const t = process.env.UNION_LIVE_SOON ? -1 : (Date.now() - t0) / 1000; // "starting soon": no fight has begun
    const k = Math.floor(t / 40), inBout = t % 40;
    const ev = JSON.parse(JSON.stringify(saved.event));
    const fc = JSON.parse(JSON.stringify(saved.fightcenter));
    const fcById = new Map(); for (const card of Object.values(fc.cards || {})) for (const c of card.competitions || []) fcById.set(String(c.id), c);
    const gap = inBout >= 32; // between fights: this one has ended, the next hasn't started
    ev.competitions.forEach((c, i) => {
      const f = fcById.get(String(c.id));
      if (i < k || (i === k && gap)) return; // finished, as it really ended
      const idle = { type: { state: i === k ? 'in' : 'pre', name: i === k ? 'STATUS_IN_PROGRESS' : 'STATUS_SCHEDULED', detail: '' } };
      for (const x of c.competitors) x.winner = false;
      if (f) { for (const x of f.competitors) x.winner = false; delete f.status.result; }
      if (i > k) { c.status = { ...idle, period: 0, clock: 0 }; return; }
      const round = Math.min(3, 1 + Math.floor(inBout / 12));
      const inRound = inBout % 12;
      const pausedNow = inRound >= 10; // a 2 s "break" at the end of each round
      c.status = { ...idle, period: round, clock: pausedNow ? 0 : 300 - Math.round(inRound * 30), displayClock: '' }; // counts down, like ESPN's live clock
      if (pausedNow) c.status.type = { state: 'in', name: 'STATUS_END_PERIOD', detail: `End of Round ${round}` };
    });
    return { ev, fc };
  };
}

function ufcLive() {
  let stopped = false, timer = null;
  let fc = null; // { id, at, data }
  const saved = process.env.UNION_LIVE_FIXTURE && JSON.parse(fs.readFileSync(process.env.UNION_LIVE_FIXTURE, 'utf8')).ufc;
  const replay = saved ? ufcFixture(saved) : null;
  async function tick() {
    if (stopped) return;
    try {
      const byName = ufcRankings();
      if (replay) {
        const { ev, fc: data } = replay();
        onUpdate({ ...ufcView(ev, data, byName), updatedAt: Date.now() });
      } else {
        const day = d => d.toISOString().slice(0, 10).replace(/-/g, '');
        const now = Date.now();
        const data = await getJson(`${ESPN_SCOREBOARD}?dates=${day(new Date(now - 86400000))}-${day(new Date(now + 86400000))}`);
        // The event that's on (or the nearest one): a card runs ~6 hours from its first bout.
        const ev = (data.events || []).sort((a, b) => Math.abs(new Date(a.date) - now) - Math.abs(new Date(b.date) - now))[0];
        if (ev && (!fc || fc.id !== ev.id || now - fc.at > 60000)) {
          try { fc = { id: ev.id, at: now, data: await getJson(ESPN_FIGHTCENTER(ev.id)) }; } catch (err) { console.warn('[live] UFC fight center:', err.message); }
        }
        onUpdate(ev ? { ...ufcView(ev, fc?.id === ev.id ? fc.data : null, byName), updatedAt: Date.now() } : { sport: 'ufc', error: 'No UFC event right now.' });
      }
    } catch (err) {
      console.warn('[live] UFC:', err.message);
      onUpdate({ sport: 'ufc', error: 'Couldn’t reach the UFC results. Retrying…' });
    }
    if (!stopped) timer = setTimeout(tick, replay ? 2000 : 10000);
  }
  tick();
  return { stop() { stopped = true; clearTimeout(timer); } };
}

// ---------- control ----------
// Several sports can be watched at once (the banner carousel shows each live one). Each keeps
// running while the UI keeps asking for it; no ask for 30 s = that feed stops.
const running = new Map(); // sport → { stop(), lastPing }
let watchdogTimer = null;
function stopSport(sport) {
  running.get(sport)?.stop();
  running.delete(sport);
  if (!running.size) { clearInterval(watchdogTimer); watchdogTimer = null; }
}
function stop(sport) {
  if (sport) return stopSport(sport);
  for (const k of [...running.keys()]) stopSport(k);
}

function watch(sport) {
  const sources = { f1: f1Live, motogp: motoLive, ufc: ufcLive };
  if (!sources[sport]) return false;
  const cur = running.get(sport);
  if (cur) { cur.lastPing = Date.now(); return true; }
  running.set(sport, { ...sources[sport](), lastPing: Date.now() });
  if (!watchdogTimer) watchdogTimer = setInterval(() => {
    for (const [k, v] of running) if (Date.now() - v.lastPing > 30000) stopSport(k);
  }, 5000);
  return true;
}

module.exports = { watch, unwatch: stop, setUpdateHandler: fn => { onUpdate = fn; }, motoEvents };
