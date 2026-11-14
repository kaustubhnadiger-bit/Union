// Home rows, browse grid and filters. Combines TMDB discover with our region/VPN decision.
const tmdb = require('./tmdb');
const region = require('./region');
const settings = require('./settings');
const { byKey, PROVIDERS } = require('./providers');

// Fallback picks for the Home banner, used only if today's trending/new titles come up short.
const FEATURED = [
  { type: 'tv', id: 95396 },   // Severance (Apple TV)
  { type: 'tv', id: 1408 },    // House M.D. (Netflix, JioHotstar)
  { type: 'tv', id: 66732 },   // Stranger Things (Netflix)
  { type: 'tv', id: 94997 },   // House of the Dragon (JioHotstar)
  { type: 'tv', id: 76479 },   // The Boys (Prime Video)
  { type: 'movie', id: 37799 },// The Social Network (🌍 needs VPN)
];
const VPN_PICKS = [
  { type: 'movie', id: 37799 }, { type: 'tv', id: 66573 }, { type: 'movie', id: 496243 },
  { type: 'movie', id: 545611 }, { type: 'movie', id: 244786 }, { type: 'movie', id: 20352 },
  { type: 'tv', id: 1104 }, { type: 'tv', id: 61662 }, { type: 'movie', id: 58496 },
];
const VPN_SCAN_REGIONS = ['US', 'GB', 'CA', 'AU', 'JP'];

// TMDB uses different genre names for TV; map TV combos to the movie names shown as chips.
const TV_SPLITS = { 'Action & Adventure': ['Action', 'Adventure'], 'Sci-Fi & Fantasy': ['Science Fiction', 'Fantasy'], 'War & Politics': ['War'] };

let genreCache = null;
async function genreIndex() {
  if (genreCache) return genreCache;
  const g = await tmdb.genres();
  const names = new Set(g.movie.map(x => x.name));
  for (const t of g.tv) if (!TV_SPLITS[t.name]) names.add(t.name);
  const idsFor = name => ({
    movie: g.movie.filter(x => x.name === name).map(x => x.id),
    tv: g.tv.filter(x => x.name === name || (TV_SPLITS[x.name] || []).includes(name)).map(x => x.id),
  });
  const map = {};
  for (const n of names) map[n] = idsFor(n);
  genreCache = { chips: [...names].sort(), map };
  return genreCache;
}

async function cardsFor(refs) {
  const out = await Promise.all(refs.map(async r => {
    try {
      const { id, type, title, year, overview, poster, backdrop, rating, genreIds, popularity } = await tmdb.details(r.type, r.id);
      return { id, type, title, year, overview, poster, backdrop, rating, genreIds, popularity };
    } catch { return null; }
  }));
  return out.filter(Boolean);
}

function providerIds(keys) { return keys.flatMap(k => byKey[k]?.tmdbIds || []).join('|'); }
const mine = () => settings.get().myServices;

// ---------- filters ----------
const DEFAULT_FILTERS = { type: 'all', genres: [], services: [], onlyMine: false, vpn: 'all' };

function isKids(item) {
  const g = item.genreIds || [];
  return item.type === 'tv' ? (g.includes(10762) || g.includes(10751)) : g.includes(10751);
}

function servicePool(f) {
  const chosen = f.services.filter(k => mine().includes(k)); // switched-off services can't be chosen
  let pool = chosen.length ? chosen : null;
  if (f.onlyMine) pool = (pool || PROVIDERS.map(p => p.key)).filter(k => mine().includes(k));
  return pool; // null = any service
}

async function matches(item, f) {
  if (f.type === 'movie' && item.type !== 'movie') return false;
  if (f.type === 'tv' && item.type !== 'tv') return false;
  if (f.type === 'doc' && !(item.genreIds || []).includes(99)) return false;
  if (f.type === 'kids' && !isKids(item)) return false;
  if (f.genres.length) {
    const { map } = await genreIndex();
    const wanted = new Set(f.genres.flatMap(n => map[n]?.[item.type] || []));
    if (!(item.genreIds || []).some(id => wanted.has(id))) return false;
  }
  const pool = servicePool(f);
  const a = item.avail;
  if (!a && (pool || f.vpn !== 'all')) return false;
  if (!a) return true;
  const inPool = k => !pool || pool.includes(k);
  const hereKeys = [...a.here.mine, ...a.here.others];
  const abroadKeys = Object.keys(a.abroad || {});
  if (f.vpn === 'novpn') return a.status === 'available' && a.here.mine.some(inPool) || (!f.onlyMine && pool && hereKeys.some(inPool) && a.status !== 'vpn');
  if (f.vpn === 'vpn') return a.status === 'vpn' && abroadKeys.some(inPool);
  if (pool) return hereKeys.some(inPool) || abroadKeys.some(inPool) || (a.allServices || []).some(inPool);
  return true;
}

// Only titles Union can actually play: on one of your services here, or abroad through the VPN.
// Drops titles that are only on services Union doesn't support, rent/buy only, not streaming, or unknown.
const playable = c => ['available', 'vpn'].includes(c.avail?.status);

async function applyFilters(items, filters) {
  const f = { ...DEFAULT_FILTERS, ...filters };
  const keep = await Promise.all(items.map(i => matches(i, f)));
  return items.filter((_, i) => keep[i]);
}

// ---------- browse (Movies / TV / Kids / Docs pages + filter sheet) ----------
// opts.quick: for Home rows (20 cards) — one page per query and at most 40 titles checked,
// instead of two pages and every result (the full Browse page).
async function browse(filters, page = 1, { quick = false } = {}) {
  const f = { ...DEFAULT_FILTERS, ...filters };
  const kinds = f.type === 'movie' ? ['movie'] : f.type === 'tv' ? ['tv'] : ['movie', 'tv'];
  const pool = servicePool(f);
  const { map } = await genreIndex();
  const here = region.currentRegion();
  const regions = f.vpn === 'vpn' ? VPN_SCAN_REGIONS.filter(r => r !== here) : [here];
  const poolForQuery = f.vpn === 'vpn' ? (pool || mine()) : pool;

  const requests = [];
  for (const kind of kinds) {
    const params = {};
    if (f.type === 'doc') params.with_genres = '99';
    else if (f.type === 'kids') params.with_genres = kind === 'tv' ? '10762|10751' : '10751';
    else if (f.genres.length) params.with_genres = [...new Set(f.genres.flatMap(n => map[n]?.[kind] || []))].join('|');
    // Always ask for titles that are streaming (subscription/free/ads) in the region, so the
    // "streaming only" rule doesn't throw most results away (e.g. movies still in cinemas).
    for (const r of regions) {
      const p = { ...params, watch_region: r, with_watch_monetization_types: 'flatrate|free|ads' };
      const ids = poolForQuery ? providerIds(poolForQuery) : '';
      if (ids) p.with_watch_providers = ids;
      for (const pg of quick ? [page] : [page, page + 1]) requests.push(tmdb.discover(kind, { ...p, page: pg }).then(d => d.results).catch(() => []));
    }
  }
  const seen = new Set();
  const merged = (await Promise.all(requests)).flat()
    .filter(c => { const k = `${c.type}:${c.id}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.popularity - a.popularity);
  const annotated = await region.annotate(quick ? merged.slice(0, 40) : merged);
  return applyFilters(annotated.filter(playable), f);
}

async function search(query, filters) {
  // Two pages (40 titles), since titles Union can't play are dropped below.
  const [first, second] = await Promise.all([tmdb.search(query, 1), tmdb.search(query, 2).catch(() => [])]);
  const seen = new Set();
  const results = [...first, ...second].filter(c => { const k = `${c.type}:${c.id}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const annotated = await region.annotate(results.slice(0, 40));
  // Only what Union can play: watchable here first, then via VPN.
  const rank = { available: 0, vpn: 1 };
  const useful = annotated
    .filter(playable)
    .map((i, idx) => ({ i, idx }))
    .sort((a, b) => (rank[a.i.avail?.status] ?? 5) - (rank[b.i.avail?.status] ?? 5) || a.idx - b.idx)
    .map(x => x.i);
  return applyFilters(useful, filters || {});
}

// ---------- home ----------
const ROWS = [
  { id: 'featured', title: 'Featured' },
  { id: 'trending', title: 'Trending This Week' },
  { id: 'mine', title: 'On Your Services' },
  { id: 'vpn', title: 'Available Abroad · Needs VPN' },
  { id: 'netflix', title: 'Popular on Netflix' },
  { id: 'prime', title: 'Popular on Prime Video' },
  { id: 'hotstar', title: 'Popular on JioHotstar' },
  { id: 'appletv', title: 'Popular on Apple TV' },
  { id: 'sonyliv', title: 'Popular on SonyLIV' },
  { id: 'docs', title: 'Documentaries' },
  { id: 'kids', title: 'Kids & Cartoons' },
];

async function popularOn(keys, regionCode = region.currentRegion()) {
  const ids = providerIds(keys);
  const p = { watch_region: regionCode, with_watch_providers: ids, with_watch_monetization_types: 'flatrate|free|ads' };
  const [m, t] = await Promise.all([tmdb.discover('movie', p), tmdb.discover('tv', p)]);
  return interleave(t.results, m.results).slice(0, 20);
}
function interleave(a, b) { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) { if (a[i]) out.push(a[i]); if (b[i]) out.push(b[i]); } return out; }

async function row(id) {
  let cards;
  switch (id) {
    case 'featured': return featuredNow();
    case 'trending': cards = (await tmdb.trending(2)).slice(0, 40); break; // extra, since cinema-only titles get filtered out
    case 'mine': cards = await popularOn(mine().filter(k => byKey[k]?.tmdbIds.length)); break;
    case 'vpn': {
      const picks = await cardsFor(VPN_PICKS);
      const scanned = await browse({ vpn: 'vpn', onlyMine: true }, 1, { quick: true });
      const seen = new Set(picks.map(c => `${c.type}:${c.id}`));
      const annotatedPicks = await region.annotate(picks);
      return [...annotatedPicks.filter(c => c.avail?.status === 'vpn'), ...scanned.filter(c => !seen.has(`${c.type}:${c.id}`))].slice(0, 20);
    }
    case 'docs': return (await browse({ type: 'doc' }, 1, { quick: true })).slice(0, 20);
    case 'kids': return (await browse({ type: 'kids' }, 1, { quick: true })).slice(0, 20);
    default:
      if (byKey[id]) cards = await popularOn([id]);
      else throw new Error(`Unknown row ${id}`);
  }
  return (await region.annotate(cards)).filter(playable).slice(0, 20);
}

// Home banner: new releases on your services (a show that premiered or started a new season in the
// last 30 days, like a new Edgerunners season; new-to-streaming movies in the last 2 months), mixed
// with what's trending today. Only titles you can play right now without a VPN, so Play just works.
// Weekly episodes of long-running shows also have recent air dates; keep a show only if it
// premiered, or its current season started, since `since`.
async function newSeasonsOnly(shows, since) {
  const keep = await Promise.all(shows.map(s => tmdb.get(`/tv/${s.id}`, {}, { low: true }).then(d => {
    const n = d.last_episode_to_air?.season_number;
    const premiere = (d.seasons || []).find(x => x.season_number === n)?.air_date || d.first_air_date;
    return Boolean(premiere && premiere >= since);
  }).catch(() => false)));
  return shows.filter((_, i) => keep[i]);
}

async function featuredNow() {
  const day = 86400000, iso = t => new Date(t).toISOString().slice(0, 10), now = Date.now();
  const onMine = { watch_region: region.currentRegion(), with_watch_providers: providerIds(mine()), with_watch_monetization_types: 'flatrate|free|ads' };
  const [trendingToday, newShows, newMovies] = await Promise.all([
    tmdb.get('/trending/all/day').then(d => d.results.filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(r => tmdb.card(r))).catch(() => []),
    tmdb.discover('tv', { ...onMine, 'air_date.gte': iso(now - 30 * day), 'air_date.lte': iso(now) }).then(r => newSeasonsOnly(r.results.slice(0, 15), iso(now - 30 * day))).catch(() => []),
    tmdb.discover('movie', { ...onMine, 'primary_release_date.gte': iso(now - 60 * day), 'primary_release_date.lte': iso(now) }).then(r => r.results).catch(() => []),
  ]);
  // New seasons and releases change slowly and are mostly on your services, so they used to fill
  // every slot and the banner looked the same for weeks. Now: today's trending leads, and the new
  // titles take turns (the list starts at a different place each day).
  const today = Math.floor(now / day);
  const rotate = (list, by) => (list.length ? [...list.slice(by % list.length), ...list.slice(0, by % list.length)] : list);
  const fresh = interleave(rotate(newShows, today * 2), rotate(newMovies, today * 3));
  const seen = new Set();
  const candidates = interleave(trendingToday, fresh)
    .filter(c => c.backdrop && !seen.has(`${c.type}:${c.id}`) && seen.add(`${c.type}:${c.id}`))
    .slice(0, 40);
  let picks = (await region.annotate(candidates)).filter(c => c.avail?.status === 'available');
  picks = candidates.map(c => picks.find(p => p.type === c.type && p.id === c.id)).filter(Boolean).slice(0, 6); // keep the trending/new order
  if (picks.length < 3) picks = [...picks, ...(await region.annotate(await cardsFor(FEATURED))).filter(c => c.avail?.status === 'available' && !picks.some(p => p.id === c.id))].slice(0, 6);
  return picks;
}

async function filterOptions() {
  const { chips } = await genreIndex();
  return { genres: chips, defaults: DEFAULT_FILTERS };
}

module.exports = { ROWS, row, browse, search, applyFilters, filterOptions, FEATURED, DEFAULT_FILTERS };
