// Everything that differs between macOS and Windows lives here, so the rest of Union stays
// one codebase. See docs/windows-port-plan.md. Rule: the Mac behaviour must not change.
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
// Linux = the Steam Deck build (an AppImage). It looks and behaves like the Windows version
// (window buttons top-right, Ctrl shortcuts). No castLabs VMP on Linux: Widevine runs at L3, so
// Netflix tops out around 720p and Prime Video may be SD.
const isLinux = process.platform === 'linux';
// Launched from Steam's Game Mode (gamescope): start in TV mode, made for a controller.
const steamGameMode = isLinux && (process.env.SteamGamepadUI === '1' || Boolean(process.env.GAMESCOPE_WAYLAND_DISPLAY));
// Game Mode shows one window at a time: the player opens inside Union's window there
// (src/player/inWindow.js). UNION_PLAYER_IN_WINDOW=1 forces it, for testing on a Mac.
const playerInWindow = steamGameMode || process.env.UNION_PLAYER_IN_WINDOW === '1';

const NAV_HEIGHT = 64; // keep in step with --nav-h in tokens.css

// Windows draws its own — ☐ ✕ buttons over the right end of our top bar; they need to
// match the theme (light or dark) the window is showing.
const titleBarOverlay = dark => ({ color: '#00000000', symbolColor: dark ? '#f5f5f7' : '#1d1d1f', height: NAV_HEIGHT });

// Main window frame: Mac puts the traffic lights inside our top bar (top-left).
function mainWindowChrome({ dark = true } = {}) {
  return isWin || isLinux
    ? { titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay(dark) }
    : { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 20 } };
}

// Player window: fullscreen while playing; the login window is a normal window, which on
// Windows only has close/minimise buttons if we ask for the overlay.
function playerWindowChrome() {
  return isWin || isLinux ? { titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay(true) } : { titleBarStyle: 'hidden' };
}

// Keep the Windows buttons readable after a light/dark switch. Nothing to do on Mac.
function updateTitleBar(win, dark) {
  if ((isWin || isLinux) && win && !win.isDestroyed()) win.setTitleBarOverlay(titleBarOverlay(dark));
}

// Where the NordVPN app is installed ("Open NordVPN app" button).
// (Linux: NordVPN only has a command-line app there; Union's own VPN switch is the way.)
const nordVpnApps = isLinux ? [] : isWin
  ? ['C:\\Program Files\\NordVPN\\NordVPN.exe', 'C:\\Program Files (x86)\\NordVPN\\NordVPN.exe']
  : ['/Applications/NordVPN.app', '/Applications/NordVPN IKE.app'];

// "Your VPN app" mode: Proton VPN is the free option we guide people to (its own app; Proton
// offers no proxy logins Union could use). Windows path unconfirmed: check on a real PC.
const otherVpnApps = isLinux ? [] : isWin
  ? ['C:\\Program Files\\Proton\\VPN\\ProtonVPN.Launcher.exe']
  : ['/Applications/Proton VPN.app', '/Applications/ProtonVPN.app'];
const protonDownload = isLinux ? 'https://protonvpn.com/download-linux' : isWin ? 'https://protonvpn.com/download-windows' : 'https://protonvpn.com/download-macos';

// Apple TV hand-off (Apple refuses third-party players, error -1002): Apple's TV app via its
// videos:// link. Apple TV for Windows (Microsoft Store) registers the same scheme (its
// AppxManifest.xml, checked 31 Oct); without it, Windows opens tv.apple.com in the browser.
const hasTvApp = () => isMac || Boolean(require('electron').app.getApplicationNameForProtocol('videos://'));
const appleTvTarget = () => (hasTvApp() ? 'Apple’s TV app' : 'your browser');
function appleTvLink(webUrl) {
  const url = new URL(webUrl);
  for (const p of [...url.searchParams.keys()]) if (!['showId', 'playableId'].includes(p)) url.searchParams.delete(p);
  if (!hasTvApp()) return url.toString();
  url.searchParams.set('action', 'play'); // makes the TV app start playback straight away
  return `videos://${url.host}${url.pathname}${url.search}`;
}

// Close the player: ⌘W on Mac, Ctrl+W on Windows (Esc on both).
const isCloseShortcut = input => (isMac ? input.meta : input.control) && input.key.toLowerCase() === 'w';

// What encrypts the NordVPN password (Electron's safeStorage): Keychain on Mac, DPAPI on Windows.
// Linux: Union's own store (see useOwnSecretStore), because the Deck's Game Mode has no keyring.
const secretStore = isLinux ? 'Union' : isWin ? 'Windows' : 'the macOS Keychain';

// Linux only, before the app is ready: always use Chromium's built-in password store. SteamOS has
// a keyring (KWallet) in Desktop Mode but none in Game Mode, and Chromium picks per launch; logins
// and cookies saved under one would be unreadable under the other (you'd be signed out of every
// service each time you switch). The cost: on Linux they're only scrambled, not truly locked.
function useOwnSecretStore(app) {
  if (isLinux) app.commandLine.appendSwitch('password-store', 'basic');
}
// ...and after it's ready, let safeStorage (the NordVPN password) use that same store.
function allowOwnSecretStore(safeStorage) {
  if (isLinux && typeof safeStorage.setUsePlainTextEncryption === 'function') safeStorage.setUsePlainTextEncryption(true);
}

module.exports = { isWin, isMac, isLinux, steamGameMode, playerInWindow, useOwnSecretStore, allowOwnSecretStore, platform: process.platform, mainWindowChrome, playerWindowChrome, updateTitleBar, nordVpnApps, secretStore, appleTvTarget, appleTvLink, isCloseShortcut, otherVpnApps, protonDownload };
