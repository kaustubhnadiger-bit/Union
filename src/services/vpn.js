// VPN switch. Only ever turns on the user's OWN VPN/proxy; never tries to hide it from services.
// Mode "manual": the user connects the NordVPN app; we just re-detect the country.
// Mode "proxy": only the player's session goes through a proxy the user configured.
//   Chromium can't send SOCKS5 usernames/passwords, so authenticated proxies must be HTTP(S)
//   (credentials are answered in app.on('login')). NordVPN's SOCKS5 needs a local bridge
//   (proxy-chain) — to be added once the owner provides service credentials.
const { app, session, shell } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const settings = require('./settings');
const region = require('./region');

const ses = () => session.fromPartition('persist:streaming');

function activeProxyEntry() {
  const s = settings.get();
  return s.vpnMode === 'proxy' && s.activeProxy ? s.proxies.find(p => p.country === s.activeProxy) : null;
}

app.on('login', (event, _webContents, _details, authInfo, callback) => {
  if (!authInfo.isProxy) return;
  const p = activeProxyEntry();
  if (p?.username) { event.preventDefault(); callback(p.username, p.password || ''); }
});

async function applyFromSettings() {
  const p = activeProxyEntry();
  if (p) await ses().setProxy({ proxyRules: p.url, proxyBypassRules: '<local>' });
  else await ses().setProxy({ mode: 'direct' });
  await ses().closeAllConnections?.();
}

async function turnOn(country) {
  const s = settings.get();
  if (!s.proxies.find(p => p.country === country)) throw new Error(`No proxy set up for ${country}. Add one in Settings → VPN.`);
  settings.update({ vpnMode: 'proxy', activeProxy: country });
  await applyFromSettings();
  return status(true);
}

async function turnOff() {
  settings.update({ activeProxy: null });
  await applyFromSettings();
  return status(true);
}

async function status(force = false) {
  const s = settings.get();
  const where = await region.detectCountry(force);
  return {
    mode: s.vpnMode,
    activeProxy: s.activeProxy,
    proxyCountries: s.proxies.map(p => p.country),
    detected: where,
    home: s.homeCountry,
    away: Boolean(where.country && where.country !== s.homeCountry),
  };
}

// Opens the NordVPN Mac app so the owner can connect (manual mode).
function openVpnApp() {
  const candidates = ['/Applications/NordVPN.app', '/Applications/NordVPN IKE.app'];
  const found = candidates.find(p => fs.existsSync(p));
  if (found) { shell.openPath(found); return true; }
  execFile('open', ['-a', 'NordVPN'], () => {});
  return false;
}

module.exports = { applyFromSettings, turnOn, turnOff, status, openVpnApp };
