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

module.exports = { isSignedIn, record, statusAll, forgetAll };
