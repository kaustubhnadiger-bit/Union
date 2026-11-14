// "Am I signed in to this service?" — checked BEFORE opening a player, so we never land on a
// service that just bounces to its login page. Two sources:
// 1. Cookies in the player's session that only exist when logged in (names only, values never read).
// 2. What the player last saw for that service (login page → signed out, video playing → signed in).
const { session } = require('electron');
const settings = require('./settings');

// Cookie names seen on real logged-in sessions. ⚠️ VERIFY if a service changes them.
// Netflix has no rule: it sets NetflixId/SecureNetflixId for signed-out visitors too (checked 29 Oct),
// so Netflix relies on what the player last saw.
const COOKIE_RULES = {
  prime: { domain: /(^|\.)(amazon\.[a-z.]+|primevideo\.com)$/, name: /^(sess-)?at-(main|acb[a-z]+)/ },
  appletv: { domain: /(^|\.)apple\.com$/, name: /^media-user-token$/ },
};

async function cookieSaysSignedIn(key) {
  const rule = COOKIE_RULES[key];
  if (!rule) return null; // no rule → unknown
  const cookies = await session.fromPartition('persist:streaming').cookies.get({});
  const now = Date.now() / 1000;
  return cookies.some(c => rule.domain.test(c.domain.replace(/^\./, '')) && rule.name.test(c.name) && (!c.expirationDate || c.expirationDate > now));
}

// Returns true (signed in), false (signed out) or null (don't know yet).
async function isSignedIn(key) {
  try {
    const fromCookie = await cookieSaysSignedIn(key);
    if (fromCookie !== null) return fromCookie;
  } catch { /* fall back to memory */ }
  const remembered = settings.get().signedIn?.[key];
  return typeof remembered === 'boolean' ? remembered : null;
}

function record(key, signedIn) {
  if (!key) return;
  const current = settings.get().signedIn || {};
  if (current[key] === signedIn) return;
  settings.update({ signedIn: { ...current, [key]: signedIn } });
}

async function statusAll(keys) {
  const out = {};
  for (const k of keys) out[k] = await isSignedIn(k);
  return out;
}

function forgetAll() { settings.update({ signedIn: {} }); }

// ---------- "Refresh": look again, right now ----------
// For services with no tell-tale cookie (Netflix, JioHotstar, SonyLIV, FanCode), open the service's
// own home page in a hidden window (same saved session as the player), let it render, then look for
// a "Sign in" / "Log in" button near the top. Reads the page only; never clicks, types or keeps anything.
const PROBE_URL = { netflix: 'https://www.netflix.com/browse' };
// Runs inside the page: true = signed in, false = signed out, null = couldn't tell.
const PROBE = `(() => {
  const host = location.hostname;
  // JioHotstar keeps { value: 'LOGGEDIN' } in localStorage when signed in.
  if (/(^|\\.)hotstar\\.com$/.test(host)) { try { return JSON.parse(localStorage.getItem('loginState') || '{}').value === 'LOGGEDIN'; } catch { return false; } }
  // SonyLIV: userState is '0' for a guest and higher once signed in ('2' seen on 14 Nov 2026).
  if (/(^|\\.)sonyliv\\.com$/.test(host)) { const v = localStorage.getItem('userState'); if (v !== null) return v !== '0'; }
  if (/\\/(login|signin|sign-in|log-in)(\\/|$)/i.test(location.pathname)) return false;
  // Otherwise: a visible "Sign in" / "Log in" / "Login or sign up" button near the top = signed out.
  const shown = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && r.top < 260 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const words = el => ((el.innerText || '').trim() || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim();
  const SIGN_IN = /^(sign ?in|log ?in|login|(sign ?in|log ?in|login) ?(\\/|or|&) ?(sign ?up|register|join))$/i;
  if ([...document.querySelectorAll('a, button, [role="button"]')].some(el => SIGN_IN.test(words(el)) && shown(el))) return false;
  return (document.body?.innerText || '').trim().length > 300 ? true : null; // a mostly empty page tells us nothing
})()`;

function probePage(key) {
  const { BrowserWindow } = require('electron');
  const p = require('./providers').byKey[key];
  const url = PROBE_URL[key] || p?.homeUrl;
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { partition: 'persist:streaming', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    win.webContents.setAudioMuted(true);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    let done = false;
    const finish = v => { if (done) return; done = true; clearTimeout(giveUp); if (!win.isDestroyed()) win.destroy(); resolve(v); };
    const giveUp = setTimeout(() => finish(null), 25000);
    const look = async () => {
      // Pages fill in their header after load; look a few times.
      for (let i = 0; i < 4 && !done; i++) {
        await new Promise(r => setTimeout(r, 2500));
        if (done || win.isDestroyed()) return;
        const v = await win.webContents.executeJavaScript(PROBE, true).catch(() => null);
        if (v === false || (v === true && i >= 1)) return finish(v);
      }
      finish(null);
    };
    win.webContents.once('did-finish-load', look);
    win.webContents.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) finish(null); });
    win.loadURL(url).catch(() => {});
  });
}

// Check one service again (cookies first, then the page) and remember the answer.
async function refresh(key) {
  let v = null;
  try { v = await cookieSaysSignedIn(key); } catch { /* fall through */ }
  if (v === null) { // no tell-tale cookie for this service: look at its page
    const seen = await probePage(key);
    if (seen !== null) v = seen;
  }
  if (typeof v === 'boolean') record(key, v);
  return isSignedIn(key);
}

module.exports = { isSignedIn, record, statusAll, forgetAll, refresh };
