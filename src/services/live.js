// Live sports. F1 schedule from the Jolpica-F1 API (Ergast successor, Apache-2.0, free, no key);
// MotoGP schedule from MotoGP's own calendar (api.motogp.pulselive.com, free, no key); UFC from
// ESPN's public scoreboard feed (site.api.espn.com, unofficial, free, no key).
// "Live now" = the clock is inside a session's estimated window. The schedule covers 8 weeks.
const { net } = require('electron');
const { byKey } = require('./providers');
const liveTiming = require('./liveTiming');

const WEEKS_AHEAD = 8;

const JOLPICA = 'https://api.jolpi.ca/ergast/f1/current.json';
const SESSION_KEYS = [
  ['FirstPractice', 'Practice 1', 60], ['SecondPractice', 'Practice 2', 60], ['ThirdPractice', 'Practice 3', 60],
  ['SprintQualifying', 'Sprint Qualifying', 45], ['SprintShootout', 'Sprint Shootout', 45], ['Sprint', 'Sprint', 60],
  ['Qualifying', 'Qualifying', 60],
];
const RACE_MINUTES = 120;
const BUFFER_MINUTES = 30;

let schedule = { at: 0, races: [] };

async function loadSchedule() {
  if (schedule.races.length && Date.now() - schedule.at < 6 * 3600 * 1000) return schedule.races;
  const res = await fetch(JOLPICA, { headers: { accept: 'application/json' } });
  if (res.status === 429) throw new Error('F1 schedule rate-limited, try again in a minute');
  if (!res.ok) throw new Error(`F1 schedule ${res.status}`);
  const races = (await res.json()).MRData.RaceTable.Races;
  schedule = { at: Date.now(), races };
  return races;
}

// F1 broadcasters (static; rights as of 2026): India → FanCode, USA → Apple TV.
function whereToWatch() {
  return [
    { country: 'IN', service: 'fancode', url: byKey.fancode.f1Url },
    { country: 'US', service: 'appletv', url: 'https://tv.apple.com/us' },
  ];
}

// Banner photo for each Grand Prix: Formula 1's own race-hub header image, found by name (e.g.
// "Las Vegas", "Qatar"). Unofficial; if a name isn't found the tile keeps its plain look.
const F1_IMG = name => `https://media.formula1.com/image/upload/f_auto,c_limit,w_960,q_auto/content/dam/fom-website/2018-redesign-assets/Racehub%20header%20images%2016x9/${encodeURIComponent(name)}`;
const f1Photos = new Map(); // race key → url | null
async function f1Photo(race) {
  const key = `${race.season}-${race.round}`;
  if (f1Photos.has(key)) return f1Photos.get(key);
  const loc = race.Circuit?.Location || {};
  const names = [...new Set([race.raceName.replace(/ Grand Prix$/i, ''), loc.locality, loc.country].filter(Boolean))];
  let url = null;
  for (const n of names) {
    try { if ((await net.fetch(F1_IMG(n), { method: 'HEAD' })).ok) { url = F1_IMG(n); break; } } catch { /* try the next name */ }
  }
  f1Photos.set(key, url);
  return url;
}

function toEvents(races) {
  const events = [];
  for (const race of races) {
    const sessions = SESSION_KEYS.filter(([k]) => race[k]).map(([k, name, mins]) => ({ ...race[k], name, mins }));
    sessions.push({ date: race.date, time: race.time, name: 'Race', mins: RACE_MINUTES });
    for (const s of sessions) {
      if (!s.date || !s.time) continue;
      const start = new Date(`${s.date}T${s.time}`);
      const end = new Date(start.getTime() + (s.mins + BUFFER_MINUTES) * 60000);
      events.push({
        id: `f1-${race.season}-${race.round}-${s.name.replace(/\s+/g, '').toLowerCase()}`,
        sport: 'f1',
        sportName: 'Formula 1',
        title: race.raceName,
        session: s.name,
        circuit: race.Circuit?.circuitName,
        location: [race.Circuit?.Location?.locality, race.Circuit?.Location?.country].filter(Boolean).join(', '),
        round: Number(race.round),
        race, // for the banner photo lookup in list(); removed before sending
        startUtc: start.toISOString(),
        endUtc: end.toISOString(),
        watch: whereToWatch(),
      });
    }
  }
  return events.sort((a, b) => a.startUtc.localeCompare(b.startUtc));
}

// Banner photo: the race-weekend picture from MotoGP's own calendar.
function motoPhoto(ev) {
  const bg = (ev.assets || []).find(a => /\/events\/background\//.test(a.path || ''))?.path;
  return bg ? { kind: 'photo', url: encodeURI(bg) } : null;
}

// "Delayed" / "Postponed" / "Cancelled" from a status word (MotoGP's calendar, ESPN's STATUS_* names).
const noticeFrom = v => (/POSTPON/i.test(v || '') ? 'Postponed' : /CANCEL/i.test(v || '') ? 'Cancelled' : /DELAY/i.test(v || '') ? 'Delayed' : null);

// MotoGP class sessions only (not Moto2/Moto3). The calendar gives start times; lengths are typical.
const MOTOGP_MINUTES = { FP1: 45, FP2: 45, PR: 60, Q1: 15, Q2: 15, SPR: 30, WUP: 10, RAC: 45 };
async function motogpEvents() {
  const out = [];
  for (const ev of await liveTiming.motoEvents()) {
    if (ev.kind !== 'GP' || !Array.isArray(ev.broadcasts)) continue;
    const mgp = ev.broadcasts.filter(b => b.type === 'SESSION' && b.category?.acronym === 'MGP');
    const q2 = mgp.find(b => b.shortname === 'Q2');
    for (const b of mgp) {
      if (!MOTOGP_MINUTES[b.shortname]) continue;
      // Q1 and Q2 run back to back and are shown as one programme: list a single "Qualifying"
      // from the start of Q1 to the end of Q2.
      if (b.shortname === 'Q2' && mgp.some(x => x.shortname === 'Q1')) continue;
      const start = new Date(b.date_start);
      const until = b.shortname === 'Q1' && q2 ? new Date(new Date(q2.date_start).getTime() + MOTOGP_MINUTES.Q2 * 60000) : new Date(start.getTime() + MOTOGP_MINUTES[b.shortname] * 60000);
      out.push({
        id: `motogp-${ev.id}-${b.shortname}`,
        notice: noticeFrom(b.status) || noticeFrom(ev.status), // MotoGP marks delayed / postponed / cancelled sessions
        sport: 'motogp',
        sportName: 'MotoGP',
        title: ev.name.replace(/\s+$/, '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/ Of /g, ' of '),
        session: b.shortname === 'RAC' ? 'Race' : b.shortname === 'SPR' ? 'Sprint' : b.shortname === 'Q1' && q2 ? 'Qualifying' : b.name.replace(/ Nr\. /, ' ').trim(),
        circuit: ev.circuit?.name,
        location: [ev.circuit?.city, ev.circuit?.country].filter(Boolean).join(', '),
        art: motoPhoto(ev),
        startUtc: start.toISOString(),
        endUtc: new Date(until.getTime() + BUFFER_MINUTES * 60000).toISOString(),
        watch: [{ country: 'IN', service: 'fancode', url: byKey.fancode.motogpUrl }], // FanCode has MotoGP in India to 2027
      });
    }
  }
  return out;
}

// UFC: one entry per part of the card (Early Prelims / Prelims / Main Card), from the bouts' start
// times. Streams on SonyLIV in India (Sony has UFC there until 2028).
let ufcCache = { at: 0, events: [] };
// Banner for a part of the card: its headline (last) fight, with ESPN's cut-out photos of both
// fighters. A missing photo just leaves that side empty.
const ESPN_PHOTO = id => `https://a.espncdn.com/combiner/i?img=/i/headshots/mma/players/full/${encodeURIComponent(id)}.png&w=500&h=363`;
function fightArt(bout) {
  const fighters = [...(bout?.competitors || [])].sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, 2)
    .map(c => ({ name: c.athlete?.displayName || '', img: c.id ? ESPN_PHOTO(c.id) : null }));
  return fighters.length === 2 ? { kind: 'fight', fighters } : null;
}
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');
async function ufcEvents() {
  if (ufcCache.events.length && Date.now() - ufcCache.at < 6 * 3600000) return ufcCache.events;
  const from = new Date(Date.now() - 2 * 86400000), to = new Date(Date.now() + WEEKS_AHEAD * 7 * 86400000);
  const res = await net.fetch(`https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=${ymd(from)}-${ymd(to)}&limit=100`);
  if (!res.ok) throw new Error(`UFC schedule ${res.status}`);
  const out = [];
  for (const ev of (await res.json()).events || []) {
    const starts = [...new Set((ev.competitions || []).map(c => c.date).filter(Boolean))].sort();
    const names = ['Early Prelims', 'Prelims', 'Main Card'].slice(-starts.length);
    const venue = ev.competitions?.[0]?.venue;
    starts.forEach((start, i) => {
      const end = starts[i + 1] || new Date(new Date(start).getTime() + 3 * 3600000).toISOString(); // main card ≈ 3 h
      out.push({
        id: `ufc-${ev.id}-${i}`,
        sport: 'ufc',
        sportName: 'UFC',
        title: ev.name,
        session: names[i] || 'Prelims',
        circuit: venue?.fullName || '',
        location: [venue?.address?.city, venue?.address?.country].filter(Boolean).join(', '),
        startUtc: new Date(start).toISOString(),
        endUtc: new Date(end).toISOString(),
        bouts: (ev.competitions || []).filter(c => c.date === start).length,
        notice: noticeFrom(ev.status?.type?.name) || noticeFrom((ev.competitions || []).filter(c => c.date === start).map(c => c.status?.type?.name).find(n => noticeFrom(n))),
        art: fightArt((ev.competitions || []).filter(c => c.date === start).at(-1)),
        watch: [{ country: 'IN', service: 'sonyliv', url: byKey.sonyliv.ufcUrl }],
      });
    });
  }
  ufcCache = { at: Date.now(), events: out };
  return out;
}

async function list() {
  const now = new Date();
  const quiet = what => err => { console.warn(`[live] ${what}:`, err.message); return []; }; // one sport down ≠ no schedule
  const [f1, moto, ufc] = await Promise.all([
    loadSchedule().then(toEvents).catch(quiet('F1 calendar')),
    motogpEvents().catch(quiet('MotoGP calendar')),
    ufcEvents().catch(quiet('UFC schedule')),
  ]);
  const horizon = now.getTime() + WEEKS_AHEAD * 7 * 86400000;
  const soon = e => new Date(e.startUtc).getTime() < horizon && new Date(e.endUtc) >= now;
  await Promise.all(f1.filter(soon).map(async e => { const url = await f1Photo(e.race); e.art = url ? { kind: 'photo', url } : null; }));
  for (const e of f1) delete e.race;
  const events = [...f1, ...moto, ...ufc].filter(e => new Date(e.startUtc).getTime() < horizon).sort((a, b) => a.startUtc.localeCompare(b.startUtc)).map(e => {
    const s = new Date(e.startUtc), en = new Date(e.endUtc);
    // A cancelled session never counts as live; it stays in the schedule, marked.
    const status = e.notice === 'Cancelled' ? (now < s ? 'upcoming' : 'ended') : now >= s && now <= en ? 'live' : now < s ? 'upcoming' : 'ended';
    return { ...e, status, elapsedMin: status === 'live' ? Math.floor((now - s) / 60000) : null, startsInMs: status === 'upcoming' ? s - now : null };
  });
  // Test hook (see liveTiming.js): pretend an F1 and a MotoGP session are live now. With
  // UNION_LIVE_SOON=1 they start in 5 minutes instead (to see the banner's countdown).
  if (process.env.UNION_LIVE_FIXTURE) {
    const soon = Boolean(process.env.UNION_LIVE_SOON);
    const at = soon ? +now + 300000 : now - 600000;
    const fake = (sport, sportName, title) => ({ id: `test-${sport}`, sport, sportName, title, session: 'Race', circuit: '', location: 'Test replay', startUtc: new Date(at).toISOString(), endUtc: new Date(at + 4200000).toISOString(), watch: [], status: soon ? 'upcoming' : 'live', elapsedMin: soon ? null : 10, startsInMs: soon ? at - now : null });
    events.unshift(fake('f1', 'Formula 1', 'F1 replay'), fake('motogp', 'MotoGP', 'MotoGP replay'));
    try { if (JSON.parse(require('fs').readFileSync(process.env.UNION_LIVE_FIXTURE, 'utf8')).ufc) events.unshift({ ...fake('ufc', 'UFC', 'UFC replay'), session: 'Main Card', watch: [{ country: 'IN', service: 'sonyliv', url: byKey.sonyliv.ufcUrl }] }); } catch { /* no UFC in this fixture */ }
  }
  return {
    now: now.toISOString(),
    live: events.filter(e => e.status === 'live'),
    upcoming: events.filter(e => e.status === 'upcoming'), // everything in the next 8 weeks
    recent: events.filter(e => e.status === 'ended').slice(-3).reverse(),
    // Ended in the last hour: the big banner stays up for these (final results, who won).
    justEnded: events.filter(e => e.status === 'ended' && now - new Date(e.endUtc) < 3600000),
    // Starting within 10 minutes: the big banner comes up early, counting down.
    startingSoon: events.filter(e => e.status === 'upcoming' && e.startsInMs <= 10 * 60000 && e.notice !== 'Cancelled'),
  };
}

module.exports = { list };
