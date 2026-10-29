// VPN switch (NordVPN, in-app). Only the player's session goes through the VPN; the rest of the
// Mac is untouched. It only ever turns on the user's OWN NordVPN; it never hides the VPN from a
// service — if a service blocks it, the app says so.
//
// NordVPN offers SOCKS5 proxies that need the account's *service credentials*. Chromium can't
// send a SOCKS5 password, so a local bridge (socksBridge.js) does the login; the player uses
// http://127.0.0.1:<port>. Servers checked 29 Oct 2026: only US, NL and SE exist as proxies.
const { session, shell, safeStorage } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const settings = require('./settings');
const region = require('./region');
const bridge = require('./socksBridge');

const ses = () => session.fromPartition('persist:streaming');

const SERVERS = {
  US: [
    ['Auto (any US)', 'us.socks.nordhold.net'], ['New York', 'new-york.us.socks.nordhold.net'], ['Los Angeles', 'los-angeles.us.socks.nordhold.net'],
    ['Chicago', 'chicago.us.socks.nordhold.net'], ['Dallas', 'dallas.us.socks.nordhold.net'], ['Atlanta', 'atlanta.us.socks.nordhold.net'],
    ['San Francisco', 'san-francisco.us.socks.nordhold.net'], ['Phoenix', 'phoenix.us.socks.nordhold.net'],
  ],
  NL: [['Auto (any Netherlands)', 'nl.socks.nordhold.net'], ['Amsterdam', 'amsterdam.nl.socks.nordhold.net']],
  SE: [['Auto (any Sweden)', 'se.socks.nordhold.net'], ['Stockholm', 'stockholm.se.socks.nordhold.net']],
};
const COUNTRIES = Object.keys(SERVERS);
const PORT = 1080;
// For testing without real credentials: UNION_SOCKS_OVERRIDE=127.0.0.1:18080 sends every server there.
const OVERRIDE = process.env.UNION_SOCKS_OVERRIDE;

let active = null; // { country, host, label, bridge, auto }
let onChange = () => {};
const setChangeHandler = fn => { onChange = fn; };

// ---------- credentials (password encrypted with the macOS Keychain via safeStorage) ----------
function credentials() {
  const n = settings.get().nord || {};
  if (!n.username || !n.passwordEnc) return null;
  try {
    const password = safeStorage.decryptString(Buffer.from(n.passwordEnc, 'base64'));
    return { username: n.username, password };
  } catch { return null; }
}

function saveCredentials(username, password) {
  const n = settings.get().nord || {};
  const patch = { ...n, username: (username || '').trim() };
  if (password) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS Keychain encryption is not available');
    patch.passwordEnc = safeStorage.encryptString(password).toString('base64');
  }
  settings.update({ nord: patch });
}

function clearCredentials() { settings.update({ nord: { ...(settings.get().nord || {}), username: '', passwordEnc: '' } }); }

// ---------- servers ----------
function serverFor(country, host) {
  const list = SERVERS[country];
  if (!list) return null;
  const pick = list.find(([, h]) => h === host) || list[0];
  return { country, label: pick[0], host: pick[1] };
}

function upstreamFor(host) {
  const creds = credentials();
  if (!creds) throw Object.assign(new Error('Add your NordVPN service username and password in Settings → Region & VPN first.'), { code: 'NO_CREDS' });
  const [h, p] = OVERRIDE ? OVERRIDE.split(':') : [host, PORT];
  return { host: h, port: Number(p), ...creds };
}

// ---------- on / off ----------
async function turnOn(country, { host, auto = false } = {}) {
  const s = settings.get();
  const target = serverFor(country || s.vpnCountry || 'US', host || (country === s.vpnCountry ? s.vpnServer : null));
  if (!target) throw new Error(`NordVPN has no in-app servers in ${country}. Use the NordVPN app for that country.`);
  if (active && active.host === target.host) { active.auto = active.auto && auto; return status(); }
  await turnOff({ silent: true });
  const b = await bridge.start(upstreamFor(target.host));
  try { await b.test(); } catch (err) { await b.close(); throw err; } // wrong password / server down → stay off
  await ses().setProxy({ proxyRules: `http://127.0.0.1:${b.port}`, proxyBypassRules: '<local>' });
  await ses().closeAllConnections?.();
  active = { ...target, bridge: b, auto };
  settings.update({ vpnOn: true, vpnCountry: target.country, vpnServer: target.host });
  const st = await status(true);
  onChange(st);
  return st;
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
async function endAutoSession() {
  if (active?.auto) return turnOff();
  return null;
}

async function status(force = false) {
  const s = settings.get();
  const where = await region.detectCountry(force);
  return {
    on: Boolean(active),
    auto: Boolean(active?.auto),
    country: active?.country || s.vpnCountry || 'US',
    server: active ? { label: active.label, host: active.host } : serverFor(s.vpnCountry || 'US', s.vpnServer),
    mode: s.vpnMode === 'auto' ? 'auto' : 'manual',
    hasCredentials: Boolean(credentials()),
    username: s.nord?.username || '',
    servers: Object.fromEntries(COUNTRIES.map(c => [c, SERVERS[c].map(([label, host]) => ({ label, host }))])),
    detected: where,
    home: s.homeCountry,
    away: Boolean(where.country && where.country !== s.homeCountry),
  };
}

// Checks credentials against a server without changing anything.
async function testLogin(country = 'US') {
  const b = await bridge.start(upstreamFor(serverFor(country).host));
  try { await b.test(); return true; } finally { await b.close(); }
}

// Best NordVPN country for a title: one of the title's VPN countries that NordVPN covers,
// preferring countries where a service early in your Play order has it.
function bestCountry(abroad, order) {
  for (const service of order) for (const c of abroad[service] || []) if (COUNTRIES.includes(c)) return { country: c, service };
  return null;
}

// At startup: the VPN always starts OFF (a forgotten VPN would silently change every service's region).
async function applyFromSettings() {
  if (!active) { await ses().setProxy({ mode: 'direct' }); settings.update({ vpnOn: false }); }
}

// Opens the NordVPN Mac app (for countries the in-app servers don't cover).
function openVpnApp() {
  const found = ['/Applications/NordVPN.app', '/Applications/NordVPN IKE.app'].find(p => fs.existsSync(p));
  if (found) { shell.openPath(found); return true; }
  execFile('open', ['-a', 'NordVPN'], () => {});
  return false;
}

module.exports = { turnOn, turnOff, endAutoSession, status, testLogin, saveCredentials, clearCredentials, bestCountry, applyFromSettings, openVpnApp, setChangeHandler, COUNTRIES };
