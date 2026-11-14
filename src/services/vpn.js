// VPN switch (NordVPN, in-app). Only the player's session goes through the VPN; the rest of the
// Mac is untouched. It only ever turns on the user's OWN NordVPN; it never hides the VPN from a
// service — if a service blocks it, the app says so.
//
// Uses NordVPN's HTTPS proxies (technology "proxy_ssl", the ones its browser extension uses):
// <server>.proxy.nordvpn.com:89, TLS with a valid *.proxy.nordvpn.com certificate, login with the
// account's *service credentials*. Countries and the least-busy server come from NordVPN's public
// server API (api.nordvpn.com). Checked 29 Oct 2026: ~150 countries (no China: NordVPN has no
// servers there). A local bridge (proxyBridge.js) does the login so no prompt ever appears.
const { session, shell, safeStorage, net } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const settings = require('./settings');
const region = require('./region');
const bridge = require('./proxyBridge');

const ses = () => session.fromPartition('persist:streaming');
const API = 'https://api.nordvpn.com/v1';
const PROXY_PORT = 89;
// Shown first in the menu (common streaming regions), then everything else A–Z.
const POPULAR = ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'JP', 'SG', 'NL', 'SE', 'IE', 'NZ', 'IT', 'ES', 'AE', 'KR', 'BR', 'MX', 'CH', 'IN'];
// Tests only: UNION_PROXY_OVERRIDE=127.0.0.1:18443 UNION_PROXY_CA=/path/to/fake-ca.pem
const OVERRIDE = process.env.UNION_PROXY_OVERRIDE;
const TEST_CA = process.env.UNION_PROXY_CA ? fs.readFileSync(process.env.UNION_PROXY_CA) : null;

let active = null; // { country, host, city, load, bridge, auto }
let onChange = () => {};
const setChangeHandler = fn => { onChange = fn; };

// ---------- NordVPN server list ----------
// Fetched through Chromium's network stack (net.fetch), like a browser: it falls back from broken
// IPv6 and uses the system's certificates and proxy settings. Node's own fetch failed with a bare
// "fetch failed" on a home network where Safari loaded the same API fine.
async function nordApi(path) {
  let res;
  try { res = await net.fetch(`${API}${path}`, { headers: { accept: 'application/json' } }); }
  catch (e) { throw new Error(`Couldn’t reach NordVPN (${e.cause?.code || e.message}). Check the internet connection; some networks block VPN sites.`); }
  if (!res.ok) throw new Error(`NordVPN server list unavailable (${res.status})`);
  return res.json();
}

let countryCache = { at: 0, list: [] };
async function countries() {
  if (countryCache.list.length && Date.now() - countryCache.at < 24 * 3600 * 1000) return countryCache.list;
  const list = (await nordApi('/servers/countries')).filter(c => c.serverCount > 0).map(c => ({ id: c.id, code: c.code, name: c.name }));
  list.sort((a, b) => {
    const pa = POPULAR.indexOf(a.code), pb = POPULAR.indexOf(b.code);
    return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb) || a.name.localeCompare(b.name);
  });
  countryCache = { at: Date.now(), list };
  return list;
}

// Least-busy HTTPS-proxy servers in a country, best first.
async function serversIn(code) {
  const c = (await countries()).find(x => x.code === code);
  if (!c) throw new Error(`NordVPN has no servers in ${code}.`);
  const q = `filters[country_id]=${c.id}&filters[servers_technologies][identifier]=proxy_ssl&limit=5`;
  const list = (await nordApi(`/servers/recommendations?${q}`)).filter(s => s.status === 'online');
  if (!list.length) throw new Error(`NordVPN has no in-app servers in ${c.name} right now.`);
  return list.map(s => ({
    country: code,
    host: `${s.hostname.split('.')[0]}.proxy.nordvpn.com`, // the proxy's certificate is for *.proxy.nordvpn.com
    city: s.locations?.[0]?.country?.city?.name || c.name,
    load: s.load,
  }));
}

// ---------- credentials (password encrypted with the macOS Keychain via safeStorage) ----------
function credentials() {
  const n = settings.get().nord || {};
  if (!n.username || !n.passwordEnc) return settings.bundledNord(); // friends build: built-in login (or none)
  try { return { username: n.username, password: safeStorage.decryptString(Buffer.from(n.passwordEnc, 'base64')) }; }
  catch { return null; }
}

function saveCredentials(username, password) {
  const patch = { ...(settings.get().nord || {}), username: (username || '').trim() };
  if (password) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS Keychain encryption is not available');
    patch.passwordEnc = safeStorage.encryptString(password).toString('base64');
  }
  settings.update({ nord: patch });
}

function clearCredentials() { settings.update({ nord: { ...(settings.get().nord || {}), username: '', passwordEnc: '' } }); }

function upstreamFor(host) {
  const creds = credentials();
  if (!creds) throw Object.assign(new Error('Add your NordVPN service username and password in Settings → Region & VPN first.'), { code: 'NO_CREDS' });
  const [h, p] = OVERRIDE ? OVERRIDE.split(':') : [host, PROXY_PORT];
  return { host: h, port: Number(p), ...creds, ...(TEST_CA ? { ca: TEST_CA } : {}) };
}

// ---------- on / off ----------
async function turnOn(country, { auto = false } = {}) {
  const code = country || settings.get().vpnCountry || 'US';
  if (active?.country === code) { active.auto = active.auto && auto; return status(); }
  const candidates = OVERRIDE ? [{ country: code, host: 'test.proxy.nordvpn.com', city: 'Test', load: 0 }] : await serversIn(code);
  await turnOff({ silent: true });
  let lastErr;
  for (const server of candidates.slice(0, 3)) { // a busy/down server → try the next one
    const b = await bridge.start(upstreamFor(server.host));
    try {
      await b.test();
      await ses().setProxy({ proxyRules: `http://127.0.0.1:${b.port}`, proxyBypassRules: '<local>' });
      await ses().closeAllConnections?.();
      active = { ...server, bridge: b, auto };
      settings.update({ vpnOn: true, vpnCountry: code });
      const st = await status(true);
      onChange(st);
      return st;
    } catch (err) {
      await b.close();
      lastErr = err;
      if (err.code === 'AUTH') break; // wrong login: another server won't help
    }
  }
  throw lastErr || new Error('Could not connect to NordVPN');
}

async function turnOff({ silent = false } = {}) {
  const had = active;
  active = null;
  await ses().setProxy({ mode: 'direct' });
  await ses().closeAllConnections?.();
  if (had) await had.bridge.close().catch(() => {});
  settings.update({ vpnOn: false });
  if (silent) return null;
  const st = await status(true);
  onChange(st);
  return st;
}

// Turned on by Automatic mode for one playback? Then turn it off when that playback ends.
async function endAutoSession() { return active?.auto ? turnOff() : null; }

async function status(force = false) {
  const s = settings.get();
  const where = await region.detectCountry(force);
  const list = await countries().catch(() => []);
  return {
    on: Boolean(active),
    auto: Boolean(active?.auto),
    country: active?.country || s.vpnCountry || 'US',
    server: active ? { host: active.host, city: active.city, load: active.load } : null,
    provider: s.vpnProvider === 'nord' ? 'nord' : 'app',
    mode: s.vpnMode === 'auto' ? 'auto' : 'manual',
    hasCredentials: Boolean(credentials()),
    username: s.nord?.username || '',
    builtIn: Boolean(settings.bundledNord()) && !s.nord?.passwordEnc, // friends build: login comes with the app
    countries: list.map(c => ({ code: c.code, name: c.name })),
    popular: POPULAR,
    detected: where,
    home: s.homeCountry,
    away: Boolean(where.country && where.country !== s.homeCountry),
  };
}

// Checks the login against a server without changing anything.
async function testLogin(country = 'US') {
  const [server] = OVERRIDE ? [{ host: 'test.proxy.nordvpn.com' }] : await serversIn(country);
  const b = await bridge.start(upstreamFor(server.host));
  try { await b.test(); return true; } finally { await b.close(); }
}

// Best NordVPN country for a title: a country where a service early in your Play order has it,
// preferring common streaming regions (US, GB, CA…) among those.
async function bestCountry(abroad, order) {
  const have = new Set((await countries().catch(() => [])).map(c => c.code));
  const rank = c => { const i = POPULAR.indexOf(c); return i === -1 ? 999 : i; };
  for (const service of order) {
    const options = (abroad[service] || []).filter(c => have.has(c)).sort((a, b) => rank(a) - rank(b));
    if (options.length) return { country: options[0], service };
  }
  return null;
}

// At startup the VPN is always OFF (a forgotten VPN would silently change every service's region).
async function applyFromSettings() {
  if (!active) { await ses().setProxy({ mode: 'direct' }); settings.update({ vpnOn: false }); }
}

// "Your VPN app" mode: Proton VPN is the free option we guide people to (its own app; Proton offers
// no proxy logins Union could use). NordVPN mode opens the NordVPN app.
const PROTON_APPS = ['/Applications/Proton VPN.app', '/Applications/ProtonVPN.app'];
const PROTON_DOWNLOAD = 'https://protonvpn.com/download-macos';

// Opens the VPN app for the chosen provider, or its download page if it isn't installed.
function openVpnApp() {
  if (settings.get().vpnProvider !== 'nord') {
    const proton = PROTON_APPS.find(p => fs.existsSync(p));
    if (proton) { shell.openPath(proton); return true; }
    shell.openExternal(PROTON_DOWNLOAD);
    return false;
  }
  const found = ['/Applications/NordVPN.app', '/Applications/NordVPN IKE.app'].find(p => fs.existsSync(p));
  if (found) { shell.openPath(found); return true; }
  execFile('open', ['-a', 'NordVPN'], () => {});
  return false;
}

module.exports = { turnOn, turnOff, endAutoSession, status, testLogin, saveCredentials, clearCredentials, bestCountry, applyFromSettings, openVpnApp, setChangeHandler, countries };
