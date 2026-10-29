// Settings live in a JSON file inside the app's private folder
// (~/Library/Application Support/The Union/settings.json). Never in git.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  tmdbToken: '',
  homeCountry: 'IN',
  myServices: ['netflix', 'prime', 'hotstar', 'appletv', 'fancode'],
  netflixProfile: 'fouzan',
  theme: 'system', // 'light' | 'dark' | 'system'
  vpnMode: 'manual', // 'off' | 'manual' | 'proxy'
  proxies: [], // [{ country: 'US', url: 'http://host:port', username, password }]
  activeProxy: null, // country code of the proxy that is switched on
  autoSkip: true,
  signedIn: {}, // serviceKey -> true/false, as last seen by the player
  // Apple TV streams use "cbcs" encryption, which this castLabs engine build can't decode
  // (Chromium: kUnsupportedEncryptionMode → CdmContextRef error). Until that's fixed,
  // hand Apple TV titles to Apple's own TV app.
  appleTvInTvApp: true,

  demoMode: { enabled: false, time: null }, // time = ISO string
};

let cache = null;
const file = () => path.join(app.getPath('userData'), 'settings.json');

// Reads TMDB_READ_ACCESS_TOKEN from the project's .env (development only),
// so the owner never has to paste it into the app by hand.
function tokenFromEnvFile() {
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
  cache = { ...DEFAULTS, ...saved, demoMode: { ...DEFAULTS.demoMode, ...(saved.demoMode || {}) } };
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
    proxies: s.proxies.map(p => ({ ...p, password: undefined, hasPassword: Boolean(p.password) })),
  };
}

module.exports = { get, update, publicView, DEFAULTS };
