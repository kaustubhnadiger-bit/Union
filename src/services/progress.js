// Turns the player's "progress" reports into Continue Watching state, saved in history.json:
// which episode you're on, how far in, and — once you finish the show's last episode (or a
// movie) — removes it from Continue Watching.
const history = require('./history');
const tmdb = require('./tmdb');
const justwatch = require('./justwatch');
const region = require('./region');

// Finished = the service's end-credits mark, 95% of the way through, or the video ended.
function finished({ t, d, creditsAt, ended }) {
  if (ended) return true;
  if (!t || !d) return false;
  if (creditsAt && creditsAt > 60 && t >= creditsAt - 5) return true;
  return t / d >= 0.95;
}

// Is this the last episode available? Netflix tells us directly; otherwise TMDB's last aired episode.
async function isLastEpisode(id, season, episode, hint) {
  if (typeof hint === 'boolean') return hint;
  try {
    const d = await tmdb.details('tv', id);
    const last = d.lastAired;
    return Boolean(last && season === last.season && episode === last.episode && !d.nextEpisode);
  } catch { return false; }
}

// Page didn't say which episode (JioHotstar, Prime…)? Look its URL up in JustWatch's per-episode
// links, then take the episode name from TMDB. Cached per URL.
const urlCache = new Map();
async function episodeForUrl(ref, title, url) {
  if (!url) return null;
  if (urlCache.has(url)) return urlCache.get(url);
  let found = null;
  try {
    const jw = await justwatch.findTitle({ title, type: 'tv', tmdbId: ref.id }, region.currentRegion());
    const ep = jw && await justwatch.episodeFromUrl(jw.nodeId, region.currentRegion(), url, jw.links);
    if (ep?.season && ep?.episode) {
      const s = await tmdb.season(ref.id, ep.season).catch(() => null);
      found = { ...ep, name: s?.episodes.find(e => e.number === ep.episode)?.name || null };
    }
  } catch { /* unknown episode: keep what we had */ }
  urlCache.set(url, found);
  return found;
}

// TMDB's name for an episode (page titles give junk like "on JioHotstar"). Cached.
const nameCache = new Map();
async function tmdbEpisodeName(id, season, episode) {
  const key = `${id}:${season}`;
  if (!nameCache.has(key)) nameCache.set(key, tmdb.season(id, season).catch(() => null));
  const s = await nameCache.get(key);
  return s?.episodes.find(e => e.number === episode)?.name || null;
}

// Clips shorter than this are ads, intros or previews, not the episode itself.
const MIN_REAL_DURATION = 120;

// Reports are handled strictly one after another: a slow lookup for an older report must never
// overwrite a newer one (that once saved an ad's 12/20s over the real episode's position).
let queue = Promise.resolve();
function onProgress(evt) {
  const run = queue.then(() => handle(evt));
  queue = run.catch(() => {});
  return run;
}

// Returns { changed, removed, entry }.
async function handle(evt) {
  const { tmdb: ref } = evt;
  if (!ref) return { changed: false };
  const entry = history.list().find(e => e.type === ref.type && e.id === Number(ref.id));
  if (!entry) return { changed: false };
  if (ref.type === 'tv' && !evt.season) Object.assign(evt, await episodeForUrl(ref, evt.title || entry.title, evt.url) || {});
  // Netflix gives real episode titles; for others use TMDB's.
  if (ref.type === 'tv' && evt.season && evt.episode && evt.service !== 'netflix') {
    evt.name = await tmdbEpisodeName(ref.id, evt.season, evt.episode) || null;
  }
  if (evt.d && evt.d < MIN_REAL_DURATION) { evt.t = null; evt.d = null; evt.ended = false; }

  const patch = { progressAt: new Date().toISOString() };
  if (evt.t != null && evt.d) { patch.position = evt.t; patch.duration = evt.d; }
  if (ref.type === 'tv' && evt.season && evt.episode) {
    const newEpisode = entry.season !== evt.season || entry.episode !== evt.episode;
    Object.assign(patch, { season: evt.season, episode: evt.episode, episodeName: evt.name || (newEpisode ? null : entry.episodeName) });
  }

  if (finished(evt)) {
    const done = ref.type === 'movie' || (evt.season && evt.episode && await isLastEpisode(ref.id, evt.season, evt.episode, evt.isLast));
    if (done) {
      history.remove(ref.type, ref.id);
      return { changed: true, removed: true, entry };
    }
    patch.episodeDone = true; // finished this episode; the next play continues with the next one
  } else if (patch.position != null) {
    patch.episodeDone = false;
  }
  return { changed: true, entry: history.update(ref.type, ref.id, patch) };
}

module.exports = { onProgress, finished };
