// Runs before `npm run dist`: copies TMDB_READ_ACCESS_TOKEN from the private .env into
// src/services/bundled-key.json, so a fresh install of *your* signed build doesn't ask for it.
// The file is git-ignored. Anyone with a copy of the built app could read the key, so only
// bundle it into builds you keep for yourself. No .env token → no file (the setup asks instead).
// `--none` (npm run dist:dmg:public) always removes it: the public build that goes to GitHub.
// `--friends` (npm run dist:friends): a test build for people you trust, TMDB key built in so their
// setup skips that screen; the VPN page stays (they pick their own VPN).
// `--dad` (npm run dist:dad): the same, plus the NordVPN *service* login from the private .env.dad
// (NORD_SERVICE_USERNAME / NORD_SERVICE_PASSWORD), so the VPN works with no setup. Only --dad reads
// .env.dad, so that login can't end up in any other build. Anyone with the installer could dig out
// what's bundled: never share it (NordVPN service credentials can be regenerated at
// my.nordaccount.com any time).
const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, '..', 'src', 'services', 'bundled-key.json');
const dad = process.argv.includes('--dad');
const friends = dad || process.argv.includes('--friends');
const readEnv = name => {
  try {
    return Object.fromEntries(fs.readFileSync(path.join(__dirname, '..', name), 'utf8').split('\n')
      .map(l => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2].trim()]));
  } catch { return {}; }
};
const env = readEnv('.env');
const token = process.argv.includes('--none') ? '' : env.TMDB_READ_ACCESS_TOKEN || '';

if (friends) {
  if (!token) { console.error('[bundle-tmdb-key] friends build needs TMDB_READ_ACCESS_TOKEN in .env'); process.exit(1); }
  let nord;
  if (dad) {
    const d = readEnv('.env.dad');
    const filled = v => v && !/paste/i.test(v);
    if (!filled(d.NORD_SERVICE_USERNAME) || !filled(d.NORD_SERVICE_PASSWORD)) { console.error('[bundle-tmdb-key] dad build needs NORD_SERVICE_USERNAME and NORD_SERVICE_PASSWORD filled in in .env.dad'); process.exit(1); }
    nord = { username: d.NORD_SERVICE_USERNAME, password: d.NORD_SERVICE_PASSWORD };
  }
  fs.writeFileSync(out, JSON.stringify({ tmdbToken: token, nord, friends: true, dad: dad || undefined }), { mode: 0o600 });
  console.log(`[bundle-tmdb-key] ${dad ? 'dad build: TMDB key + NordVPN service login bundled' : 'friends build: TMDB key bundled (no NordVPN login: the VPN setup page stays)'}`);
} else if (token) {
  fs.writeFileSync(out, JSON.stringify({ tmdbToken: token }), { mode: 0o600 });
  console.log('[bundle-tmdb-key] TMDB key bundled into this build');
} else {
  fs.rmSync(out, { force: true });
  console.log(`[bundle-tmdb-key] ${process.argv.includes('--none') ? 'public build: no TMDB key bundled' : 'no TMDB key in .env'}: the app will ask for one at setup`);
}
