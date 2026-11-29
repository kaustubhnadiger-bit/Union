// Settings live in a JSON file inside the app's private folder
// (~/Library/Application Support/The Union/settings.json). Never in git.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  tmdbToken: '',
  homeCountry: 'IN',
  myServices: ['netflix', 'prime', 'hotstar', 'appletv', 'fancode'],
  // Profile to pick on each service's "Who's watching?" screen. Empty = ask, never guess.
  profiles: { netflix: '', prime: '', hotstar: '' },
  knownProfiles: {}, // serviceKey -> names seen on its profile screen (offered in Settings)
  // Which service plays first when a title is on several. 'recommended' or 'custom'.
  playOrderMode: 'recommended',
  playOrder: ['netflix', 'prime', 'hotstar', 'appletv', 'fancode'],
  theme: 'system', // 'light' | 'dark' | 'system'
  tvMode: false, // full screen, bigger, arrow keys + Enter + Esc (for a computer plugged into a TV)
  sameWindow: false, // play inside Union's window, not a separate player window (Steam Deck Game Mode)
  // VPN (NordVPN, in-app). 'manual' = you flip the switch; 'auto' = Play turns it on (right
  // country), and it turns off when you cancel or leave the show.
  // Which VPN: 'app' = any VPN app on this computer (e.g. free Proton VPN); Union just notices the
  // country. 'nord' = NordVPN built into Union (player only, Manual/Automatic, needs a NordVPN login).
  vpnProvider: 'app',
  vpnMode: 'manual',
  vpnCountry: 'US', // NordVPN country used by the switch (any NordVPN country; least-busy server is picked)
  vpnOn: false, // always false at startup
  nord: { username: '', passwordEnc: '' }, // service credentials; password encrypted by the macOS Keychain
  autoSkip: true,
  signedIn: {}, // serviceKey -> true/false, as last seen by the player
  // Apple's key server refuses licenses to our (castLabs-signed) client: fpsRequest returns
  // status -1002. See docs/apple-tv-investigation.md. So Apple TV titles go to Apple's TV app.
  appleTvInTvApp: true,

};

let cache = null;
const file = () => path.join(app.getPath('userData'), 'settings.json');

// A NordVPN service login bundled into a friends test build (scripts/bundle-tmdb-key.js --friends).
function bundledNord() {
  try { const n = require('./bundled-key.json').nord; return n?.username && n?.password ? n : null; } catch { return null; }
}

// A friends & family test build (npm run dist:friends)?
function isFriendsBuild() {
  try { return Boolean(require('./bundled-key.json').friends); } catch { return false; }
}

// Where a missing TMDB token comes from: the key bundled into your own signed build
// (scripts/bundle-tmdb-key.js), else the project's .env (development).
function tokenFromEnvFile() {
  try { const t = require('./bundled-key.json').tmdbToken; if (t) return t; } catch { /* not bundled */ }
  const candidates = [path.join(__dirname, '..', '..', '.env'), path.join(process.cwd(), '.env')];
  for (const p of candidates) {
    try {
      const line = fs.readFileSync(p, 'utf8').split('\n').find(l => l.startsWith('TMDB_READ_ACCESS_TOKEN='));
      if (line) return line.split('=').slice(1).join('=').trim();
    } catch { /* no .env here */ }
  }
  return process.env.TMDB_READ_ACCESS_TOKEN || '';
}

function load() {
  if (cache) return cache;
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* first run */ }
  cache = { ...DEFAULTS, ...saved, profiles: { ...DEFAULTS.profiles, ...(saved.profiles || {}) } };
  // Older settings kept only a Netflix profile.
  if (saved.netflixProfile !== undefined && !saved.profiles) cache.profiles.netflix = saved.netflixProfile;
  delete cache.netflixProfile;
  delete cache.demoMode; // the demo clock was removed after the presentation
  // Installs from before the VPN choice existed that already use NordVPN keep it.
  if (saved.vpnProvider === undefined && saved.nord?.passwordEnc) cache.vpnProvider = 'nord';
  // Friends test build: NordVPN comes built in, so it's on by default (Automatic).
  if (bundledNord()) { if (saved.vpnProvider === undefined) cache.vpnProvider = 'nord'; if (saved.vpnMode === undefined) cache.vpnMode = 'auto'; }
  // Steam Deck in Game Mode: start in TV mode (made for the controller) until you turn it off.
  // ...and with "Same Window" on, since Game Mode shows one window at a time.
  if (saved.tvMode === undefined && require('../platform').steamGameMode) cache.tvMode = true;
  if (saved.sameWindow === undefined && require('../platform').steamGameMode) cache.sameWindow = true;
  if (!cache.tmdbToken) {
    cache.tmdbToken = tokenFromEnvFile();
    if (cache.tmdbToken) save();
  }
  return cache;
}

function save() {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cache, null, 2), { mode: 0o600 });
}

function get() { return load(); }

function update(patch) {
  load();
  cache = { ...cache, ...patch };
  save();
  return cache;
}

// What the UI is allowed to see: the token is masked, proxy passwords hidden.
function publicView() {
  const s = load();
  return {
    ...s,
    tmdbToken: undefined,
    hasToken: Boolean(s.tmdbToken),
    tokenPreview: s.tmdbToken ? `${s.tmdbToken.slice(0, 6)}…${s.tmdbToken.slice(-4)}` : '',
    proxies: undefined, activeProxy: undefined, // old custom-proxy settings (replaced by NordVPN)
    nord: { username: s.nord?.username || '', hasPassword: Boolean(s.nord?.passwordEnc), builtIn: Boolean(bundledNord()) && !s.nord?.passwordEnc }, // never the password
    appVersion: app.getVersion(),
    friendsBuild: isFriendsBuild(), // the caution-tape banner at the bottom of Settings
  };
}

module.exports = { get, update, publicView, DEFAULTS, bundledNord };
