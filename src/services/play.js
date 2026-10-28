// Decides WHERE to play a title: which of your services, which exact URL (JustWatch deep link,
// episode link if available, else the service's search page), and whether a VPN is needed first.
const region = require('./region');
const justwatch = require('./justwatch');
const settings = require('./settings');
const { byKey } = require('./providers');

const PREFERENCE = ['netflix', 'prime', 'hotstar', 'appletv'];

async function resolve({ type, id, title, season, episode, service }) {
  const s = settings.get();
  const avail = await region.forTitle(type, id);
  const here = avail.region;
  const candidates = [...new Set([service, ...PREFERENCE])].filter(k => k && avail.here.mine.includes(k));

  if (!candidates.length) {
    return { ok: false, reason: avail.status, region: here, vpnCountries: avail.vpnCountries.slice(0, 8), abroad: avail.abroad, others: avail.here.others };
  }

  let jw = null;
  try { jw = await justwatch.findTitle({ title, type, tmdbId: id }, here); } catch (e) { console.warn('[play] JustWatch lookup failed:', e.message); }
  const chosen = candidates.find(k => jw?.links?.[k]) || candidates[0];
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

  const titleId = chosen === 'netflix' ? (url.match(/netflix\.com\/(?:title|watch)\/(\d+)/) || [])[1] : undefined;
  return {
    ok: true,
    player: {
      service: chosen, url, title, season: season ? Number(season) : null, episode: episode ? Number(episode) : null,
      needsEpisodePick, titleId, profile: s.netflixProfile, autoSkip: s.autoSkip, mode: 'play',
    },
    source, region: here, alternatives: candidates.filter(k => k !== chosen),
  };
}

module.exports = { resolve };
