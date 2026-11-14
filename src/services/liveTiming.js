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
// UFC: ESPN's public scoreboard (every bout, live round and clock, winners) every 10 s.
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');

const F1_HUB = 'https://livetiming.formula1.com/signalrcore';
const F1_TOPICS = ['SessionInfo', 'SessionStatus', 'TrackStatus', 'LapCount', 'ExtrapolatedClock', 'TimingData', 'TimingAppData', 'DriverList', 'RaceControlMessages', 'WeatherData'];
const MOTOGP_API = 'https://api.motogp.pulselive.com/motogp/v1';
const RS = '\x1e'; // SignalR message separator

let onUpdate = () => {};
let active = null; // { sport, stop() }
let lastPing = 0;
let watchdog = null;

const getJson = async url => {
  const res = await net.fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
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

async function f1Track(circuitKey) {
  const cache = trackCache();
  if (cache[`f1-${circuitKey}`] !== undefined) return cache[`f1-${circuitKey}`];
  let points = null;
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
    remaining: !st.LapCount && st.ExtrapolatedClock?.Remaining ? st.ExtrapolatedClock.Remaining.replace(/^00:/, '') : null,
    // Double yellow = race control's latest yellow is DOUBLE YELLOW (F1's track status says only "yellow").
    flag: flagKind ? { kind: flagKind, double: flagKind === 'yellow' && /DOUBLE/.test(msg?.Flag || ''), text: flagText(flagKind, msg) } : null,
    weather: w.AirTemp ? { air: Number(w.AirTemp), track: Number(w.TrackTemp), rain: w.Rainfall === '1' || Number(w.Rainfall) > 0, wind: Number(w.WindSpeed) } : null,
    rows,
  };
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
      if (view.circuitKey && view.circuitKey !== trackKey) { trackKey = view.circuitKey; track = undefined; f1Track(trackKey).then(t => { track = t; emit(); }); }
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
      ws.onclose = () => { clearInterval(pinger); if (!stopped) setTimeout(connect, Math.min(30000, 2000 * 2 ** retry++)); };
      ws.onerror = () => {}; // onclose follows and reconnects
    } catch (err) {
      console.warn('[live] F1:', err.message);
      onUpdate({ sport: 'f1', error: 'Couldn’t reach F1 live timing. Retrying…' });
      setTimeout(connect, Math.min(30000, 2000 * 2 ** retry++));
    }
  }
  connect();
  return { stop() { stopped = true; clearInterval(pinger); clearTimeout(timer); try { ws?.close(); } catch { /* gone */ } } };
}

// ---------- MotoGP ----------
let motoCalendar = { at: 0, events: [] };
async function motoEvents() {
  if (Date.now() - motoCalendar.at < 12 * 3600000 && motoCalendar.events.length) return motoCalendar.events;
  motoCalendar = { at: Date.now(), events: await getJson(`${MOTOGP_API}/events?seasonYear=${new Date().getUTCFullYear()}`) };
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
    remaining: !total && left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : null,
    flag: kind ? { kind, text: kind === 'red' ? 'Red Flag' : 'Chequered Flag' } : null,
    weather,
    rows,
    track: circuit?.track?.assets?.simple?.path ? { image: circuit.track.assets.simple.path } : null,
  };
}

function motoLive() {
  let stopped = false, timer = null, weather = null, weatherAt = 0, circuit = null;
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
      onUpdate({ ...motoView(lt, circuit, weather), updatedAt: Date.now() });
    } catch (err) {
      console.warn('[live] MotoGP:', err.message);
      onUpdate({ sport: 'motogp', error: 'Couldn’t reach MotoGP live timing. Retrying…' });
    }
    if (!stopped) timer = setTimeout(tick, 4000);
  }
  tick();
  return { stop() { stopped = true; clearTimeout(timer); } };
}

// ---------- UFC (ESPN's public scoreboard; the banner for it comes later) ----------
// Every bout of tonight's card: who, weight class, part of the card, live round and clock, winner.
function ufcView(ev) {
  const comps = ev.competitions || [];
  const starts = [...new Set(comps.map(c => c.date))].sort();
  const parts = ['Early Prelims', 'Prelims', 'Main Card'].slice(-starts.length);
  const fighter = x => ({ name: x.athlete?.displayName || '', short: x.athlete?.shortName || '', country: x.athlete?.flag?.alt || '', record: x.records?.[0]?.summary || '', winner: Boolean(x.winner) });
  const bouts = comps.map(c => {
    const st = c.status || {}, state = st.type?.state; // pre / in / post
    const [red, blue] = [...(c.competitors || [])].sort((a, b) => a.order - b.order).map(fighter);
    return {
      id: c.id, part: parts[starts.indexOf(c.date)] || '', weightClass: c.type?.abbreviation || '', rounds: c.format?.regulation?.periods || 3,
      red, blue, status: state === 'in' ? 'live' : state === 'post' ? 'done' : 'upcoming',
      round: st.period || null, clock: st.displayClock || null, result: st.type?.shortDetail || '',
    };
  });
  const live = bouts.find(b => b.status === 'live');
  const next = bouts.find(b => b.status === 'upcoming');
  const venue = comps[0]?.venue;
  return {
    sport: 'ufc', title: ev.name, session: (live || next)?.part || 'Main Card',
    circuit: [venue?.fullName, venue?.address?.city].filter(Boolean).join(', '),
    status: ev.status?.type?.state === 'post' ? 'finished' : live ? 'running' : 'waiting',
    current: live || next || null, bouts,
  };
}

function ufcLive() {
  let stopped = false, timer = null;
  async function tick() {
    if (stopped) return;
    try {
      const day = d => d.toISOString().slice(0, 10).replace(/-/g, '');
      const now = Date.now();
      const data = await getJson(`https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=${day(new Date(now - 86400000))}-${day(new Date(now + 86400000))}`);
      // The event that's on (or the nearest one): a card runs ~6 hours from its first bout.
      const ev = (data.events || []).sort((a, b) => Math.abs(new Date(a.date) - now) - Math.abs(new Date(b.date) - now))[0];
      onUpdate(ev ? { ...ufcView(ev), updatedAt: Date.now() } : { sport: 'ufc', error: 'No UFC event right now.' });
    } catch (err) {
      console.warn('[live] UFC:', err.message);
      onUpdate({ sport: 'ufc', error: 'Couldn’t reach the UFC results. Retrying…' });
    }
    if (!stopped) timer = setTimeout(tick, 10000);
  }
  tick();
  return { stop() { stopped = true; clearTimeout(timer); } };
}

// ---------- control ----------
function stop() {
  active?.stop();
  active = null;
  clearInterval(watchdog);
  watchdog = null;
}

// The banner asks for a sport and keeps asking while it's on screen.
function watch(sport) {
  lastPing = Date.now();
  if (active?.sport === sport) return true;
  stop();
  const sources = { f1: f1Live, motogp: motoLive, ufc: ufcLive };
  if (!sources[sport]) return false;
  active = { sport, ...sources[sport]() };
  watchdog = setInterval(() => { if (Date.now() - lastPing > 30000) stop(); }, 5000);
  return true;
}

module.exports = { watch, unwatch: stop, setUpdateHandler: fn => { onUpdate = fn; }, motoEvents };
