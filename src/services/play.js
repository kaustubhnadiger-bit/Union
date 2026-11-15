// Decides WHERE to play a title: which of your services, which exact URL (JustWatch deep link,
// episode link if available, else the service's search page), and whether a VPN is needed first.
const region = require('./region');
const justwatch = require('./justwatch');
const settings = require('./settings');
const auth = require('./auth');
const { byKey } = require('./providers');

// Recommended order when a title is on several of your services: prefer services that play
// inside Union and can open the exact episode; Apple TV last since it leaves the app.
const RECOMMENDED = [
  { key: 'netflix', reason: 'Plays inside Union, picks your profile and the exact episode.' },
  { key: 'hotstar', reason: 'Plays inside Union with exact-episode links.' },
  { key: 'prime', reason: 'Plays inside Union (signed build).' },
  { key: 'sonyliv', reason: 'Plays inside Union (opens the title; you may need to press Play).' },
  { key: 'appletv', reason: `Plays in ${require('../platform').appleTvTarget()}, so you leave Union.` },
  { key: 'fancode', reason: 'Live sports only.' },
];

// The order Play uses right now: the recommended one, or the user's own (Settings → Play order).
function playOrder() {
  const s = settings.get();
  const rec = RECOMMENDED.map(r => r.key);
  if (s.playOrderMode !== 'custom') return rec;
  const custom = (s.playOrder || []).filter(k => rec.includes(k));
  return [...custom, ...rec.filter(k => !custom.includes(k))]; // services added later go to the end
}

// `region` (optional): judge availability for this country — used right after the VPN connects,
// before the IP-country check has caught up.
// onChecking(key): called when we have to look at a service's page to see if you're signed in.
async function resolve({ type, id, title, season, episode, service, region: regionOverride }, { onChecking } = {}) {
  const s = settings.get();
  const avail = await region.forTitle(type, id, regionOverride ? { region: regionOverride } : undefined);
  const here = avail.region;
  const candidates = [...new Set([service, ...playOrder()])].filter(k => k && avail.here.mine.includes(k));

  if (!candidates.length) {
    return { ok: false, reason: avail.status, region: here, vpnCountries: avail.vpnCountries.slice(0, 8), abroad: avail.abroad, others: avail.here.others };
  }

  // Never open a service we know you're signed out of: prefer signed-in, then "don't know yet".
  const signin = {};
  for (const k of candidates) signin[k] = await auth.isSignedIn(k);
  // None known to be signed in: check now (the one you picked first, then your Play order), so Play
  // never opens a service just to land on its login page. Stops at the first signed-in one.
  if (!candidates.some(k => signin[k] === true)) {
    for (const k of (service ? [service] : candidates)) {
      if (signin[k] !== null) continue;
      onChecking?.(k);
      signin[k] = await auth.refresh(k);
      if (signin[k] === true) break;
    }
  }
  const usable = candidates.filter(k => signin[k] !== false);
  if (service && signin[service] === false) {
    return { ok: false, reason: 'signin', region: here, services: [service], alternatives: usable };
  }
  if (!usable.length) {
    return { ok: false, reason: 'signin', region: here, services: candidates };
  }
  usable.sort((a, b) => (signin[b] === true) - (signin[a] === true)); // stable: keeps preference order within groups

  let jw = null;
  try { jw = await justwatch.findTitle({ title, type, tmdbId: id }, here); } catch (e) { console.warn('[play] JustWatch lookup failed:', e.message); }
  const chosen = (service && usable.includes(service) ? service : null) || usable.find(k => jw?.links?.[k]) || usable[0];
  const provider = byKey[chosen];
  let url = jw?.links?.[chosen] || null;
  let needsEpisodePick = Boolean(season);
  let source = url ? 'justwatch' : 'search';

  if (season && jw?.nodeId) {
    try {
      const ep = await justwatch.episodeLinks(jw.nodeId, here, Number(season), Number(episode));
      if (ep[chosen] && ep[chosen] !== url) { url = ep[chosen]; needsEpisodePick = false; source = 'justwatch-episode'; }
    } catch (e) { console.warn('[play] episode links failed:', e.message); }
  }
  if (!url) url = provider.searchUrl(title);

  // Apple TV fallback: open the exact title/episode in Apple's TV app (see settings.appleTvInTvApp).
  if (chosen === 'appletv' && s.appleTvInTvApp && provider.nativeUrl && /tv\.apple\.com/.test(url)) {
    return { ok: true, external: true, service: chosen, url: provider.nativeUrl(url), source, region: here, skippedSignedOut: candidates.filter(k => signin[k] === false) };
  }

  const titleId = chosen === 'netflix' ? (url.match(/netflix\.com\/(?:title|watch)\/(\d+)/) || [])[1] : undefined;
  return {
    ok: true,
    player: {
      service: chosen, url, title, season: season ? Number(season) : null, episode: episode ? Number(episode) : null,
      needsEpisodePick, titleId, profile: s.profiles?.[chosen] || '', autoSkip: s.autoSkip, mode: 'play',
      tmdb: { type, id: Number(id) }, // lets the player report the real episode back to Continue Watching
    },
    source, region: here, alternatives: usable.filter(k => k !== chosen),
    skippedSignedOut: candidates.filter(k => signin[k] === false),
  };
}

// ---------- getting a head start ----------
// Opening the connection to a service's servers before Play (DNS, TLS) saves a second or so when
// its page loads. At most once a minute per service.
const warmed = new Map();
function warm(keys) {
  const { session } = require('electron');
  const ses = session.fromPartition('persist:streaming');
  for (const k of new Set(keys)) {
    const p = byKey[k];
    if (!p?.homeUrl || Date.now() - (warmed.get(k) || 0) < 60000) continue;
    warmed.set(k, Date.now());
    try { ses.preconnect({ url: p.homeUrl, numSockets: 2 }); } catch { /* not supported: fine */ }
  }
}

// A title's page is open: do Play's slow lookups now (JustWatch's link is cached for 30 minutes)
// and warm up your services that have it, so pressing Play starts straight away.
async function prefetch({ type, id, title }) {
  const avail = await region.forTitle(type, id).catch(() => null);
  const mine = avail?.here?.mine || [];
  if (!mine.length) return false;
  warm(mine);
  await justwatch.findTitle({ title, type, tmdbId: id }, avail.region).catch(() => {});
  return true;
}

module.exports = { resolve, playOrder, RECOMMENDED, prefetch, warm };
