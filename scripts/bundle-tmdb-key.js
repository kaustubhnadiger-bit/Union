// Runs before `npm run dist`: copies TMDB_READ_ACCESS_TOKEN from the private .env into
// src/services/bundled-key.json, so a fresh install of *your* signed build doesn't ask for it.
// The file is git-ignored. Anyone with a copy of the built app could read the key, so only
// bundle it into builds you keep for yourself. No .env token → no file (the setup asks instead).
// `--none` (npm run dist:dmg:public) always removes it: the public build that goes to GitHub.
const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, '..', 'src', 'services', 'bundled-key.json');
let token = '';
if (!process.argv.includes('--none')) try {
  const line = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').find(l => l.startsWith('TMDB_READ_ACCESS_TOKEN='));
  if (line) token = line.split('=').slice(1).join('=').trim();
} catch { /* no .env */ }

if (token) {
  fs.writeFileSync(out, JSON.stringify({ tmdbToken: token }), { mode: 0o600 });
  console.log('[bundle-tmdb-key] TMDB key bundled into this build');
} else {
  fs.rmSync(out, { force: true });
  console.log(`[bundle-tmdb-key] ${process.argv.includes('--none') ? 'public build: no TMDB key bundled' : 'no TMDB key in .env'}: the app will ask for one at setup`);
}
