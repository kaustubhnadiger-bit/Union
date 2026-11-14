// Live sports. F1 schedule from the Jolpica-F1 API (Ergast successor, Apache-2.0, free, no key);
// MotoGP schedule from MotoGP's own calendar (api.motogp.pulselive.com, free, no key).
// "Live now" = the clock is inside a session's estimated window.
const { byKey } = require('./providers');
const liveTiming = require('./liveTiming');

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
        startUtc: start.toISOString(),
        endUtc: end.toISOString(),
        watch: whereToWatch(),
      });
    }
  }
  return events.sort((a, b) => a.startUtc.localeCompare(b.startUtc));
}

// MotoGP class sessions only (not Moto2/Moto3). The calendar gives start times; lengths are typical.
const MOTOGP_MINUTES = { FP1: 45, FP2: 45, PR: 60, Q1: 15, Q2: 15, SPR: 30, WUP: 10, RAC: 45 };
async function motogpEvents() {
  const out = [];
  for (const ev of await liveTiming.motoEvents()) {
    if (ev.kind !== 'GP' || !Array.isArray(ev.broadcasts)) continue;
    for (const b of ev.broadcasts) {
      if (b.type !== 'SESSION' || b.category?.acronym !== 'MGP' || !MOTOGP_MINUTES[b.shortname]) continue;
      const start = new Date(b.date_start);
      out.push({
        id: `motogp-${ev.id}-${b.shortname}`,
        sport: 'motogp',
        sportName: 'MotoGP',
        title: ev.name.replace(/\s+$/, '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/ Of /g, ' of '),
        session: b.shortname === 'RAC' ? 'Race' : b.shortname === 'SPR' ? 'Sprint' : b.name.replace(/ Nr\. /, ' ').trim(),
        circuit: ev.circuit?.name,
        location: [ev.circuit?.city, ev.circuit?.country].filter(Boolean).join(', '),
        startUtc: start.toISOString(),
        endUtc: new Date(start.getTime() + (MOTOGP_MINUTES[b.shortname] + BUFFER_MINUTES) * 60000).toISOString(),
        watch: [{ country: 'IN', service: 'fancode', url: byKey.fancode.motogpUrl }], // FanCode has MotoGP in India to 2027
      });
    }
  }
  return out;
}

async function list() {
  const now = new Date();
  const [f1, moto] = await Promise.all([
    loadSchedule().then(toEvents),
    motogpEvents().catch(err => { console.warn('[live] MotoGP calendar:', err.message); return []; }),
  ]);
  const events = [...f1, ...moto].sort((a, b) => a.startUtc.localeCompare(b.startUtc)).map(e => {
    const s = new Date(e.startUtc), en = new Date(e.endUtc);
    const status = now >= s && now <= en ? 'live' : now < s ? 'upcoming' : 'ended';
    return { ...e, status, elapsedMin: status === 'live' ? Math.floor((now - s) / 60000) : null, startsInMs: status === 'upcoming' ? s - now : null };
  });
  // Test hook (see liveTiming.js): pretend an F1 and a MotoGP session are live now.
  if (process.env.UNION_LIVE_FIXTURE) {
    const fake = (sport, sportName, title) => ({ id: `test-${sport}`, sport, sportName, title, session: 'Race', circuit: '', location: 'Test replay', startUtc: new Date(now - 600000).toISOString(), endUtc: new Date(+now + 3600000).toISOString(), watch: [], status: 'live', elapsedMin: 10 });
    events.unshift(fake('f1', 'Formula 1', 'F1 replay'), fake('motogp', 'MotoGP', 'MotoGP replay'));
  }
  return {
    now: now.toISOString(),
    live: events.filter(e => e.status === 'live'),
    upcoming: events.filter(e => e.status === 'upcoming').slice(0, 12),
    recent: events.filter(e => e.status === 'ended').slice(-3).reverse(),
  };
}

module.exports = { list };
