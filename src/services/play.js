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
// JustWatch links that can't be right (checked 15 Nov 2026 on 45 shows listed on 2+ services):
// - a page for a different show: The Mentalist's JioHotstar link was an "Adhu Idhu Yedhu" episode;
// - a subscription page: JioHotstar links for Hollywood shows are /paywall/... (an episode behind the
//   Premium plan, saved by JustWatch's signed-out crawler), not the show.
// For those, the player searches the service and opens only the result that is your title.
const plainWords = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
function linkLooksWrong(url, title) {
  let u; try { u = new URL(url); } catch { return true; }
  if (/\/paywall\//.test(u.pathname)) return true;
  // The address names a show/film ("/shows/the-office/123"): it must be this one.
  const m = /\/(shows?|movies?|series|detail|title)\/([a-z0-9][a-z0-9-]*[a-z][a-z0-9-]*)(\/|$)/i.exec(u.pathname);
  // Just an ID (Netflix /title/8000…, Prime /detail/0QSX8…): can't tell, trust it. Names are lowercase words.
  if (!m || /^\d+$/.test(m[2]) || !(/-/.test(m[2]) || /^[a-z]+$/.test(m[2]))) return false;
  const slug = ` ${plainWords(m[2].replace(/-/g, ' '))} `;
  const words = plainWords(title).split(' ').filter(w => w.length > 2 && !['the', 'and'].includes(w));
  return words.length > 0 && !words.every(w => slug.includes(` ${w} `) || slug.replace(/ /g, '').includes(w));
}

// onChecking(key): called when we have to look at a service's page to see if you're signed in.
// exclude: services that turned out not to have this title after all (this session).
async function resolve({ type, id, title, season, episode, service, region: regionOverride, exclude = [] }, { onChecking } = {}) {
  const s = settings.get();
  const avail = await region.forTitle(type, id, regionOverride ? { region: regionOverride } : undefined);
  const here = avail.region;
  const candidates = [...new Set([service, ...playOrder()])].filter(k => k && avail.here.mine.includes(k) && !exclude.includes(k));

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
  if (url && linkLooksWrong(url, title)) { console.warn(`[play] ${chosen} link for "${title}" looks wrong, searching instead: ${url}`); url = null; }
  let needsEpisodePick = Boolean(season);
  let source = url ? 'justwatch' : 'search';

  if (season && jw?.nodeId) {
    try {
      const ep = await justwatch.episodeLinks(jw.nodeId, here, Number(season), Number(episode));
      if (ep[chosen] && ep[chosen] !== url && !linkLooksWrong(ep[chosen], title)) { url = ep[chosen]; needsEpisodePick = false; source = 'justwatch-episode'; }
    } catch (e) { console.warn('[play] episode links failed:', e.message); }
  }
  // The check found the service has it, but JustWatch's link goes elsewhere: go through its search.
  if (verdicts.get(vKey(chosen, type, id))?.v === 'search') url = null;
  if (!url) { url = provider.searchUrl(title); source = 'search'; }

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
      fromSearch: source === 'search', // a search page, not the title's own page: the player must find the title itself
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

// ---------- checking listings that are often wrong ----------
// JustWatch's JioHotstar data is unreliable (15 Nov 2026: of 31 JioHotstar listings for popular
// shows, 24 were Premium-plan paywalls and some aren't on JioHotstar at all, e.g. The Mentalist).
// So when a title's page opens, its JioHotstar listing is checked in a hidden window using YOUR
// JioHotstar session (so the plan you have counts): 'ok', 'missing' (not there) or 'plan' (needs a
// higher plan), or 'search' (it's there, but only reachable through its search). Remembered for
// 12 hours; never played, nothing clicked.
const VERIFY = ['hotstar'];
const verdicts = new Map(); // `${service}|${type}|${id}` → { v, at }
const vKey = (k, type, id) => `${k}|${type}|${id}`;
const LOOK = title => `(() => {
  const norm = t => (t || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const has = (hay, w) => (' ' + hay + ' ').includes(' ' + w + ' ') || (w.length >= 6 && hay.replace(/ /g, '').includes(w.replace(/ /g, '')));
  const wanted = norm(${JSON.stringify(title)}).replace(/^(the|a|an) /, '');
  const q = s => document.querySelector(s);
  let p = location.pathname; try { p = decodeURIComponent(p); } catch {}
  const metas = ['og:title', 'twitter:title'].map(n => (q('meta[property="' + n + '"], meta[name="' + n + '"]') || {}).content);
  const hay = [document.title, ...metas, ...[...document.querySelectorAll('h1, h2')].slice(0, 6).map(e => e.innerText || ''), p.replace(/[-_/.]+/g, ' ')].map(norm).join(' | ');
  const tiles = [...document.querySelectorAll('a[href*="/shows/"], a[href*="/movies/"]')];
  const name = a => norm(((a.querySelector('img') || {}).alt || a.innerText || '').split('\\n')[0]);
  const tile = tiles.some(a => name(a) === wanted || name(a) === norm(${JSON.stringify(title)}));
  return { match: has(hay, wanted), paywall: /\\/paywall\\//.test(location.pathname), tiles: tiles.length, tile, ready: document.readyState };
})()`;
function inspect(url, title, viaSearch) {
  const { BrowserWindow } = require('electron');
  return new Promise(resolve => {
    const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { partition: 'persist:streaming', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    win.webContents.setAudioMuted(true);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    let done = false;
    const finish = v => { if (done) return; done = true; clearTimeout(giveUp); if (!win.isDestroyed()) win.destroy(); resolve(v); };
    const giveUp = setTimeout(() => finish(null), 25000);
    win.webContents.once('did-finish-load', async () => {
      for (let i = 0; i < 4 && !done; i++) { // the site's app renders after load: look a few times
        await new Promise(r => setTimeout(r, 2000));
        if (done || win.isDestroyed()) return;
        const r = await win.webContents.executeJavaScript(LOOK(title), true).catch(() => null);
        if (!r) continue;
        if (viaSearch) { if (r.tile) return finish('ok'); if (r.tiles && i >= 2) return finish('missing'); continue; }
        if (r.paywall) return finish('plan');
        if (r.match) return finish('ok');
        if (i >= 2) return finish('missing');
      }
      finish(null); // couldn't tell: say nothing
    });
    win.loadURL(url).catch(() => {});
  });
}
async function checkListings({ type, id, title }, { cachedOnly = false } = {}) {
  const avail = await region.forTitle(type, id).catch(() => null);
  const out = {};
  for (const k of (avail?.here?.mine || []).filter(x => VERIFY.includes(x))) {
    const hit = verdicts.get(vKey(k, type, id));
    if (hit && Date.now() - hit.at < 12 * 3600000) { out[k] = hit.v; continue; }
    if (cachedOnly) continue;
    let url = null;
    try { url = (await justwatch.findTitle({ title, type, tmdbId: id }, avail.region))?.links?.[k] || null; } catch { /* search instead */ }
    const viaSearch = !url || linkLooksWrong(url, title);
    let v = await inspect(viaSearch ? byKey[k].searchUrl(title) : url, title, viaSearch);
    // JustWatch's link went somewhere else: before saying "not there", search the service itself
    // (15 Nov: The Office's JioHotstar link misled, but JioHotstar's search has it). Found → 'search':
    // it's listed, and Play opens it through the search.
    if (!viaSearch && v !== 'ok' && v !== 'plan') { const found = await inspect(byKey[k].searchUrl(title), title, true); if (found === 'ok') v = 'search'; else if (found) v = found; }
    if (v) { verdicts.set(vKey(k, type, id), { v, at: Date.now() }); out[k] = v; }
  }
  return out;
}
// What Play learned the hard way (the player found it wasn't there / needed a higher plan).
function noteVerdict(k, type, id, v) { verdicts.set(vKey(k, type, id), { v, at: Date.now() }); }
const knownUnavailable = (type, id) => [...verdicts].filter(([key, x]) => key.endsWith(`|${type}|${id}`) && ['missing', 'plan'].includes(x.v) && Date.now() - x.at < 12 * 3600000).map(([key]) => key.split('|')[0]);

module.exports = { resolve, playOrder, RECOMMENDED, prefetch, warm, linkLooksWrong, checkListings, noteVerdict, knownUnavailable };
