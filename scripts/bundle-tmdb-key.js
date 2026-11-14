// Runs before `npm run dist`: copies TMDB_READ_ACCESS_TOKEN from the private .env into
// src/services/bundled-key.json, so a fresh install of *your* signed build doesn't ask for it.
// The file is git-ignored. Anyone with a copy of the built app could read the key, so only
// bundle it into builds you keep for yourself. No .env token → no file (the setup asks instead).
// `--none` (npm run dist:dmg:public) always removes it: the public build that goes to GitHub.
// `--friends` (npm run dist:friends): a test build for people you trust. Also bundles your NordVPN
// *service* login (NORD_SERVICE_USERNAME / NORD_SERVICE_PASSWORD in .env), so their setup skips the
// TMDB and VPN login screens. Anyone with the installer could dig both out: share it privately, and
// you can regenerate the NordVPN service credentials at my.nordaccount.com any time.
const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, '..', 'src', 'services', 'bundled-key.json');
const friends = process.argv.includes('--friends');
let env = {};
try {
  env = Object.fromEntries(fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n')
    .map(l => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2].trim()]));
} catch { /* no .env */ }
const token = process.argv.includes('--none') ? '' : env.TMDB_READ_ACCESS_TOKEN || '';

if (friends) {
  if (!token || !env.NORD_SERVICE_USERNAME || !env.NORD_SERVICE_PASSWORD) {
    console.error('[bundle-tmdb-key] friends build needs TMDB_READ_ACCESS_TOKEN, NORD_SERVICE_USERNAME and NORD_SERVICE_PASSWORD in .env');
    process.exit(1);
  }
  fs.writeFileSync(out, JSON.stringify({ tmdbToken: token, nord: { username: env.NORD_SERVICE_USERNAME, password: env.NORD_SERVICE_PASSWORD }, friends: true }), { mode: 0o600 });
  console.log('[bundle-tmdb-key] friends build: TMDB key and NordVPN service login bundled');
} else if (token) {
  fs.writeFileSync(out, JSON.stringify({ tmdbToken: token }), { mode: 0o600 });
  console.log('[bundle-tmdb-key] TMDB key bundled into this build');
} else {
  fs.rmSync(out, { force: true });
  console.log(`[bundle-tmdb-key] ${process.argv.includes('--none') ? 'public build: no TMDB key bundled' : 'no TMDB key in .env'}: the app will ask for one at setup`);
}
