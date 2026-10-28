// Live sports. F1 schedule from the Jolpica-F1 API (Ergast successor, Apache-2.0, free, no key).
// "Live now" = the clock is inside a session's estimated window. The demo clock (Settings)
// lets us simulate a time during the next session, because nothing is live at demo time.
const settings = require('./settings');
const { byKey } = require('./providers');

const JOLPICA = 'https://api.jolpi.ca/ergast/f1/current.json';
const SESSION_KEYS = [
  ['FirstPractice', 'Practice 1', 60], ['SecondPractice', 'Practice 2', 60], ['ThirdPractice', 'Practice 3', 60],
  ['SprintQualifying', 'Sprint Qualifying', 45], ['SprintShootout', 'Sprint Shootout', 45], ['Sprint', 'Sprint', 60],
  ['Qualifying', 'Qualifying', 60],
];
const RACE_MINUTES = 120;
const BUFFER_MINUTES = 30;

let schedule = { at: 0, races: [] };

function getNow() {
  const d = settings.get().demoMode;
  if (d?.enabled && d.time) {
    // The demo clock keeps ticking from the moment it was set.
    const offset = Date.now() - (d.setAt || Date.now());
    return new Date(new Date(d.time).getTime() + offset);
  }
  return new Date();
}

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

async function list() {
  const now = getNow();
  const events = toEvents(await loadSchedule()).map(e => {
    const s = new Date(e.startUtc), en = new Date(e.endUtc);
    const status = now >= s && now <= en ? 'live' : now < s ? 'upcoming' : 'ended';
    return { ...e, status, elapsedMin: status === 'live' ? Math.floor((now - s) / 60000) : null, startsInMs: status === 'upcoming' ? s - now : null };
  });
  return {
    now: now.toISOString(),
    demo: Boolean(settings.get().demoMode?.enabled),
    live: events.filter(e => e.status === 'live'),
    upcoming: events.filter(e => e.status === 'upcoming').slice(0, 12),
    recent: events.filter(e => e.status === 'ended').slice(-3).reverse(),
  };
}

// Default demo time: 10 minutes into the next F1 session.
async function suggestedDemoTime() {
  const real = new Date();
  const next = toEvents(await loadSchedule()).find(e => new Date(e.startUtc) > real);
  return next ? new Date(new Date(next.startUtc).getTime() + 10 * 60000).toISOString() : real.toISOString();
}

module.exports = { list, getNow, suggestedDemoTime };
