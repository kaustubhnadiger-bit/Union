// "Coming Soon": what launches next, when, and where.
// - New shows: TMDB discover by TV network (a show's network is its streaming home).
// - New seasons: next_episode_to_air of shows you've watched / featured shows.
// - Movies: upcoming digital releases (release type 4) and cinema releases in your region.
const tmdb = require('./tmdb');
const settings = require('./settings');
const history = require('./history');
const region = require('./region');

// TMDB network id → our service key (checked 29 Oct 2026 via /network/{id}).
const NETWORKS = { 213: 'netflix', 1024: 'prime', 2552: 'appletv', 3919: 'hotstar' };
const DAY = 86400000;
const WINDOW_DAYS = 180;
const iso = d => d.toISOString().slice(0, 10);

// Launch info for one title's details (used by the details page countdown too).
function launchFor(d) {
  const today = iso(new Date());
  const service = (d.networks || []).map(n => NETWORKS[n.id]).find(Boolean) || null;
  const network = (d.networks || [])[0]?.name || null;
  if (d.type === 'tv') {
    if (d.firstAirDate && d.firstAirDate > today) return { date: d.firstAirDate, kind: 'premiere', label: 'Series premiere', service, where: network };
    if (d.nextEpisode?.airDate && d.nextEpisode.airDate >= today) {
      const ep = d.nextEpisode;
      const label = ep.episode === 1 ? (ep.season === 1 ? 'Series premiere' : `Season ${ep.season} premiere`)
        : `S${ep.season} E${ep.episode}${ep.name && !/^Episode \d+$/.test(ep.name) ? ` · ${ep.name}` : ''}`;
      return { date: ep.airDate, kind: ep.episode === 1 ? 'season' : 'episode', label, service, where: network };
    }
    return null;
  }
  // Movies: prefer a digital (4) or TV (6) release in India, else theatrical (2/3), else the main date.
  const rel = (d.releaseDatesIN || []).map(r => ({ date: (r.release_date || '').slice(0, 10), type: r.type })).filter(r => r.date > today).sort((a, b) => a.date.localeCompare(b.date));
  const digital = rel.find(r => r.type === 4 || r.type === 6);
  const cinema = rel.find(r => r.type === 2 || r.type === 3);
  if (digital) return { date: digital.date, kind: 'digital', label: 'Streaming release', service: null, where: 'Streaming · platform TBA' };
  if (cinema) return { date: cinema.date, kind: 'cinema', label: 'In cinemas', service: null, where: 'Cinemas' };
  if (d.releaseDate && d.releaseDate > today) return { date: d.releaseDate, kind: 'cinema', label: 'Release', service: null, where: 'Release' };
  return null;
}

const toCard = (d, launch) => ({ id: d.id, type: d.type, title: d.title, year: d.year, overview: d.overview, poster: d.poster, backdrop: d.backdrop, genreIds: d.genreIds, popularity: d.popularity, launch });

let cache = { at: 0, items: [] };

async function list() {
  if (cache.items.length && Date.now() - cache.at < 30 * 60 * 1000) return cache.items;
  const now = new Date();
  const from = iso(now), to = iso(new Date(now.getTime() + WINDOW_DAYS * DAY));
  const mine = new Set(settings.get().myServices);
  const region = settings.get().homeCountry;

  // 1. New shows per network (one query each, so we know where each one launches).
  const showQueries = Object.entries(NETWORKS).filter(([, key]) => mine.has(key)).map(([net, key]) =>
    tmdb.discover('tv', { with_networks: net, 'first_air_date.gte': from, 'first_air_date.lte': to, sort_by: 'popularity.desc' })
      .then(r => r.results.slice(0, 6).map(c => ({ ...c, launch: { service: key } }))) // exact date comes from details below
      .catch(() => []));

  // 2. New seasons / episodes of shows you watched + the featured shows.
  // A show made by a TV channel (e.g. Grey's Anatomy on ABC) still streams on one of your
  // services: use the service you watch it on, else the one carrying it in your region.
  const watchedOn = Object.fromEntries(history.list().filter(e => e.type === 'tv').map(e => [e.id, e.service]));
  const followIds = [...new Set([...Object.keys(watchedOn).map(Number), 95396, 1408, 66732, 94997, 76479, 125988, 95480])].slice(0, 20);
  const seasonQueries = followIds.map(id => tmdb.details('tv', id, { low: true }).then(async d => {
    const l = launchFor(d);
    if (!l) return [];
    if (!l.service) {
      l.service = watchedOn[id] || (await region.forTitle('tv', id, undefined, { low: true }).catch(() => null))?.here.mine[0] || null;
      if (l.service) l.where = null;
    }
    return [toCard(d, l)];
  }).catch(() => []));

  // 3. Movies coming to streaming (digital releases) in your region. Cinema releases are left out:
  //    Coming Soon only shows what will land on your services.
  const movieQueries = [
    tmdb.discover('movie', { region, with_release_type: '4|6', 'release_date.gte': from, 'release_date.lte': to, sort_by: 'popularity.desc' }).then(r => r.results.slice(0, 8)).catch(() => []),
  ];

  const [shows, seasons, movies] = await Promise.all([
    Promise.all(showQueries).then(x => x.flat()),
    Promise.all(seasonQueries).then(x => x.flat()),
    Promise.all(movieQueries).then(x => x.flat()),
  ]);

  // Shows and movies need full details for an exact date and place.
  const detailed = await Promise.all([...shows, ...movies].map(c => tmdb.details(c.type, c.id, { low: true })
    .then(d => { const l = launchFor(d); if (!l) return null; if (c.launch?.service && !l.service) l.service = c.launch.service; return toCard(d, l); })
    .catch(() => null)));

  const seen = new Set();
  const items = [...seasons, ...detailed.filter(Boolean)]
    .filter(c => c.launch?.date && c.launch.date >= from && c.launch.service && mine.has(c.launch.service))
    .filter(c => { const k = `${c.type}:${c.id}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.launch.date.localeCompare(b.launch.date) || (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 24);
  cache = { at: Date.now(), items };
  return items;
}

module.exports = { list, launchFor, clearCache: () => { cache = { at: 0, items: [] }; } };
