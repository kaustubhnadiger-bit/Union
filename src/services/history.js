// Watch history for the "Continue Watching" row. One entry per show/movie (the latest episode
// you played), saved in ~/Library/Application Support/The Union/history.json so it survives restarts.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const MAX_ENTRIES = 40;
let cache = null;
const file = () => path.join(app.getPath('userData'), 'history.json');

function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { cache = []; }
  if (!Array.isArray(cache)) cache = [];
  return cache;
}

function save() {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cache, null, 2), { mode: 0o600 });
}

const keyOf = e => `${e.type}:${e.id}`;

// entry: { type, id, title, poster, backdrop, season, episode, episodeName, service, external }
function record(entry) {
  load();
  const key = keyOf(entry);
  const previous = cache.find(e => keyOf(e) === key);
  const next = {
    type: entry.type,
    id: Number(entry.id),
    title: entry.title,
    poster: entry.poster || previous?.poster || null,
    backdrop: entry.backdrop || previous?.backdrop || null,
    season: entry.season ? Number(entry.season) : null,
    episode: entry.episode ? Number(entry.episode) : null,
    episodeName: entry.episode ? (entry.episodeName || null) : null,
    service: entry.service,
    external: Boolean(entry.external),
    playedAt: new Date().toISOString(),
    plays: (previous?.plays || 0) + 1,
  };
  // Playing the whole show (no episode chosen) shouldn't forget which episode you were on.
  if (!next.season && previous?.season && entry.type === 'tv') {
    Object.assign(next, { season: previous.season, episode: previous.episode, episodeName: previous.episodeName });
  }
  // Same episode (or a movie) again: keep how far you got.
  if (previous && previous.season === next.season && previous.episode === next.episode) {
    Object.assign(next, { position: previous.position, duration: previous.duration, episodeDone: previous.episodeDone, progressAt: previous.progressAt });
  }
  cache = [next, ...cache.filter(e => keyOf(e) !== key)].slice(0, MAX_ENTRIES);
  save();
  return next;
}

function list() { return [...load()]; }

// Patch one entry in place (e.g. the episode the service actually started, or missing artwork).
function update(type, id, patch) {
  load();
  const e = cache.find(x => keyOf(x) === `${type}:${Number(id)}`);
  if (!e) return null;
  Object.assign(e, patch);
  save();
  return e;
}

function remove(type, id) {
  load();
  cache = cache.filter(e => keyOf(e) !== `${type}:${Number(id)}`);
  save();
  return list();
}

function clear() { cache = []; save(); return []; }

module.exports = { record, list, update, remove, clear };
