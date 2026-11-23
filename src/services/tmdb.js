// TMDB client (runs in the main process so the token never reaches the UI).
// Approach learned from Watcharoo / watchwhere: per-country availability comes from
// GET /{movie|tv}/{id}/watch/providers, which returns results keyed by country code.
const settings = require('./settings');
const health = require('./health');

const fs = require('fs');
const path = require('path');

// api.tmdb.org is TMDB's official alternate host for the same API. Some Indian ISPs (Jio)
// block or throttle api.themoviedb.org: on 29 Oct 7 of 10 connections failed there while
// api.tmdb.org answered 15 of 15. Try it first, fall back to the main host.
const HOSTS = ['https://api.tmdb.org/3', 'https://api.themoviedb.org/3'];
let preferred = 0; // index into HOSTS; switches if the other one starts working better
// Lists (trending, discover, search) change during the day; details, seasons and
// where-to-watch barely do. Both are kept on disk so a relaunch doesn't re-download everything.
const TTL_LIST = 30 * 60 * 1000;
const TTL_STABLE = 6 * 3600 * 1000;
// Where-to-watch changes as titles come and go: fetched fresh every launch (never read back from
// disk), and at most an hour old while Union is open.
const isWhereToWatch = url => /\/watch\/providers/.test(url);
const ttlFor = url => (isWhereToWatch(url) ? 3600 * 1000 : /\/(trending|discover|search)\//.test(url) || /\/movie\/upcoming/.test(url) ? TTL_LIST : TTL_STABLE);
const cache = new Map();
const inflight = new Map();

// ---- disk cache (tmdb-cache.json in the app's data folder) ----
// Worked out on first use, not when this file loads: main.js pins the data folder after the
// requires, and resolving it earlier put the cache in a separate "Union" folder.
let diskFile;
function diskPath() {
  if (diskFile === undefined) {
    try { diskFile = path.join(require('electron').app.getPath('userData'), 'tmdb-cache.json'); } catch { diskFile = null; /* tests: memory only */ }
  }
  return diskFile;
}
let diskLoaded = false;
function loadDisk() {
  if (diskLoaded || !diskPath()) return;
  diskLoaded = true;
  try {
    const saved = JSON.parse(fs.readFileSync(diskPath(), 'utf8'));
    for (const [url, entry] of Object.entries(saved)) if (!isWhereToWatch(url) && Date.now() - entry.t < ttlFor(url)) cache.set(url, entry);
  } catch { /* first run */ }
}
let saveTimer = null;
function saveDiskSoon() {
  if (!diskPath() || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const keep = {};
    for (const [url, entry] of cache) if (Date.now() - entry.t < ttlFor(url)) keep[url] = entry;
    fs.writeFile(diskPath(), JSON.stringify(keep), () => {});
  }, 5000);
}
function clearCache() {
  cache.clear();
  clearTimeout(saveTimer); saveTimer = null;
  if (diskPath()) fs.rmSync(diskPath(), { force: true });
}

// The home page asks for a few hundred things at once; TMDB resets connections if we
// open them all together, so requests queue up and run at most MAX_PARALLEL at a time.
// Background work (badges for whole rows, Coming Soon) goes in the low queue, so what you
// look at first isn't stuck behind it.
const MAX_PARALLEL = 10;
let running = 0;
const queues = { high: [], low: [] };
function limited(fn, low) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      running++;
      try { resolve(await fn()); } catch (e) { reject(e); } finally { running--; (queues.high.shift() || queues.low.shift())?.(); }
    };
    running < MAX_PARALLEL ? run() : queues[low ? 'low' : 'high'].push(run);
  });
}

// rel = "/tv/1408?…". Retries network failures, alternating hosts; HTTP errors (401/404) are final.
async function fetchJson(rel, path, token) {
  for (let attempt = 0; ; attempt++) {
    const host = (preferred + attempt) % HOSTS.length;
    try {
      const res = await fetch(HOSTS[host] + rel, { headers: { Authorization: `Bearer ${token}`, accept: 'application/json' } });
      if (res.status === 429 && attempt < 3) { await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); continue; }
      // 5xx = TMDB itself is having trouble (retry); 401/404 are answers (TMDB is up).
      if (res.status >= 500 && attempt < 3) throw new Error(`TMDB ${res.status}`);
      if (res.status >= 500) throw Object.assign(new Error(`TMDB ${res.status} on ${path}`), { final: true, outage: true });
      health.report('tmdb', true);
      if (!res.ok) throw Object.assign(new Error(`TMDB ${res.status} on ${path}`), { final: true });
      preferred = host;
      return await res.json();
    } catch (e) {
      if (e.outage || (!e.final && attempt >= 3)) health.report('tmdb', false, { detail: 'movies and shows may not load' }); // still failing after 4 tries
      if (e.final || attempt >= 3) throw e;
      await new Promise(r => setTimeout(r, 300 * (attempt + 1))); // network blip: retry on the other host
    }
  }
}

async function get(path, params = {}, { low = false } = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const url = `${path}${qs.toString() ? `?${qs}` : ''}`; // cache key + relative URL (host-independent)
  loadDisk();
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < ttlFor(url)) return hit.v;
  if (inflight.has(url)) return inflight.get(url);
  const token = settings.get().tmdbToken;
  if (!token) throw new Error('No TMDB token set. Add it in Settings.');
  const p = limited(() => fetchJson(url, path, token), low)
    .then(v => { cache.set(url, { t: Date.now(), v }); saveDiskSoon(); return v; })
    .finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

// Normalises movie/tv results into one card shape the UI understands.
function card(r, forcedType) {
  const type = forcedType || r.media_type;
  return {
    id: r.id,
    type,
    title: r.title || r.name,
    year: (r.release_date || r.first_air_date || '').slice(0, 4),
    overview: r.overview,
    poster: r.poster_path,
    backdrop: r.backdrop_path,
    rating: r.vote_average,
    genreIds: r.genre_ids || (r.genres || []).map(g => g.id),
    popularity: r.popularity,
  };
}

const testConnection = () => get('/authentication');
async function trending(pages = 2) {
  const all = await Promise.all(Array.from({ length: pages }, (_, i) => get('/trending/all/week', { page: i + 1 }).then(d => d.results).catch(() => [])));
  return all.flat().filter(r => r.media_type !== 'person').map(r => card(r));
}

async function search(query, page = 1) {
  const data = await get('/search/multi', { query, page, include_adult: false });
  return data.results.filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(r => card(r));
}

async function details(type, id, opts) {
  const d = await get(`/${type}/${id}`, { append_to_response: 'credits,content_ratings,release_dates,external_ids' }, opts);
  const base = card(d, type);
  let cert = '';
  if (type === 'tv') cert = (d.content_ratings?.results || []).find(r => r.iso_3166_1 === 'IN' || r.iso_3166_1 === 'US')?.rating || '';
  else cert = (d.release_dates?.results || []).find(r => r.iso_3166_1 === 'IN' || r.iso_3166_1 === 'US')?.release_dates?.[0]?.certification || '';
  return {
    ...base,
    genres: d.genres || [],
    runtime: d.runtime || d.episode_run_time?.[0] || null,
    tagline: d.tagline,
    certification: cert,
    cast: (d.credits?.cast || []).slice(0, 10).map(c => ({ name: c.name, character: c.character, photo: c.profile_path })),
    seasons: (d.seasons || []).filter(s => s.season_number > 0).map(s => ({
      number: s.season_number, name: s.name, episodeCount: s.episode_count, poster: s.poster_path, airDate: s.air_date,
    })),
    numberOfSeasons: d.number_of_seasons,
    imdbId: d.external_ids?.imdb_id || d.imdb_id,
    // For "Coming Soon": release dates, the TV network (its streaming home) and the next episode.
    status: d.status,
    releaseDate: d.release_date || null,
    firstAirDate: d.first_air_date || null,
    networks: (d.networks || []).map(n => ({ id: n.id, name: n.name })),
    lastAired: d.last_episode_to_air ? { season: d.last_episode_to_air.season_number, episode: d.last_episode_to_air.episode_number } : null,
    nextEpisode: d.next_episode_to_air ? {
      airDate: d.next_episode_to_air.air_date, season: d.next_episode_to_air.season_number,
      episode: d.next_episode_to_air.episode_number, name: d.next_episode_to_air.name,
    } : null,
    releaseDatesIN: type === 'movie' ? (d.release_dates?.results || []).find(r => r.iso_3166_1 === 'IN')?.release_dates || [] : [],
  };
}

async function season(tvId, number) {
  const s = await get(`/tv/${tvId}/season/${number}`);
  return {
    number: s.season_number,
    name: s.name,
    overview: s.overview,
    episodes: (s.episodes || []).map(e => ({
      number: e.episode_number, season: e.season_number, name: e.name, overview: e.overview,
      still: e.still_path, airDate: e.air_date, runtime: e.runtime, rating: e.vote_average,
    })),
  };
}

const watchProviders = async (type, id, opts) => (await get(`/${type}/${id}/watch/providers`, {}, opts)).results || {};

async function genres() {
  const [m, t] = await Promise.all([get('/genre/movie/list'), get('/genre/tv/list')]);
  return { movie: m.genres, tv: t.genres };
}

async function discover(type, params, opts) {
  const data = await get(`/discover/${type}`, { sort_by: 'popularity.desc', include_adult: false, ...params }, opts);
  return { results: data.results.map(r => card(r, type)), totalPages: data.total_pages };
}

module.exports = { clearCache, get, testConnection, trending, search, details, season, watchProviders, genres, discover, card };
