// "My List": titles you want to watch, saved in the app's data folder (watchlist.json).
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let cache = null;
const file = () => path.join(app.getPath('userData'), 'watchlist.json');
const keyOf = e => `${e.type}:${Number(e.id)}`;

function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { cache = []; }
  if (!Array.isArray(cache)) cache = [];
  return cache;
}
function save() { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(cache, null, 2), { mode: 0o600 }); }

function list() { return [...load()]; }
function has(type, id) { return load().some(e => keyOf(e) === `${type}:${Number(id)}`); }

// item: { type, id, title, year, poster, backdrop, genreIds }
function add(item) {
  load();
  if (!has(item.type, item.id)) {
    cache.unshift({
      type: item.type, id: Number(item.id), title: item.title, year: item.year || '',
      poster: item.poster || null, backdrop: item.backdrop || null, genreIds: item.genreIds || [],
      addedAt: new Date().toISOString(),
    });
    save();
  }
  return list();
}

function remove(type, id) { load(); cache = cache.filter(e => keyOf(e) !== `${type}:${Number(id)}`); save(); return list(); }

module.exports = { list, has, add, remove };
