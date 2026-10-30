// Ratings & reviews for the details page.
// - IMDb + Rotten Tomatoes scores: from JustWatch's GraphQL `scoring` (same private API as our
//   deep links). IMDb itself blocks apps from reading its review pages, so we link to them.
// - Letterboxd (films only): letterboxd.com/tmdb/<id>/ redirects to the film page; its ld+json has
//   the average rating, and the page lists popular reviews (spoiler reviews skipped).
// Cached for 12h; small, on-demand requests only.
const tmdb = require('./tmdb');

const TTL = 12 * 3600 * 1000;
const cache = new Map();
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';

const SCORE_QUERY = `
query S($f: TitleFilter!, $country: Country!, $language: Language!) {
  popularTitles(country: $country, filter: $f, first: 6, sortBy: POPULAR, sortRandomSeed: 0) {
    edges { node { content(country: $country, language: $language) {
      externalIds { tmdbId imdbId }
      scoring { imdbScore imdbVotes tomatoMeter certifiedFresh }
    } } }
  }
}`;

async function justwatchScores(type, id, title) {
  const res = await fetch('https://apis.justwatch.com/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: SCORE_QUERY, variables: { f: { searchQuery: title, objectTypes: [type === 'tv' ? 'SHOW' : 'MOVIE'] }, country: 'US', language: 'en' } }),
  });
  if (!res.ok) return null;
  const nodes = (await res.json()).data?.popularTitles?.edges?.map(e => e.node.content) || [];
  return nodes.find(n => Number(n.externalIds?.tmdbId) === Number(id)) || null;
}

const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&#8217;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
const text = html => decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

async function letterboxd(id) {
  const res = await fetch(`https://letterboxd.com/tmdb/${id}/`, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow' });
  if (!res.ok) return null;
  const html = await res.text();
  const rating = Number((html.match(/"ratingValue":\s*([\d.]+)/) || [])[1]) || null;
  const count = Number((html.match(/"ratingCount":\s*(\d+)/) || [])[1]) || null;
  const reviews = [];
  for (const a of html.match(/<article class="production-viewing[\s\S]*?<\/article>/g) || []) {
    if (/contains-spoilers|-spoiler/i.test(a)) continue;
    const body = (a.match(/<div class="body-text[^"]*"[^>]*>([\s\S]*?)<\/div>/) || [])[1];
    const t = body ? text(body) : '';
    if (!t || t.length < 20) continue;
    reviews.push({
      author: decode((a.match(/class="displayname">([^<]+)</) || [])[1] || 'Letterboxd member'),
      stars: (a.match(/aria-label="([★½]+)"/) || [])[1] || '',
      text: t.length > 300 ? `${t.slice(0, 297).replace(/\s+\S*$/, '')}…` : t,
      url: `https://letterboxd.com${(a.match(/href="(\/[^"]+\/film\/[^"]+)"/) || [])[1] || ''}`,
    });
    if (reviews.length >= 3) break;
  }
  return { rating, count, url: res.url, reviewsUrl: `${res.url.replace(/\/$/, '')}/reviews/by/activity/`, reviews };
}

async function forTitle(type, id) {
  const key = `${type}:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  const d = await tmdb.details(type, id);
  const [jw, lb] = await Promise.all([
    justwatchScores(type, id, d.title).catch(() => null),
    type === 'movie' ? letterboxd(id).catch(() => null) : null,
  ]);
  const imdbId = d.imdbId || jw?.externalIds?.imdbId || null;
  const v = {
    imdb: jw?.scoring?.imdbScore ? { score: jw.scoring.imdbScore, votes: jw.scoring.imdbVotes, url: imdbId ? `https://www.imdb.com/title/${imdbId}/` : null, reviewsUrl: imdbId ? `https://www.imdb.com/title/${imdbId}/reviews/` : null } : (imdbId ? { score: null, url: `https://www.imdb.com/title/${imdbId}/`, reviewsUrl: `https://www.imdb.com/title/${imdbId}/reviews/` } : null),
    rottenTomatoes: jw?.scoring?.tomatoMeter != null ? { score: jw.scoring.tomatoMeter, certifiedFresh: Boolean(jw.scoring.certifiedFresh) } : null,
    letterboxd: lb && (lb.rating || lb.reviews.length) ? lb : null,
    letterboxdFilmsOnly: type === 'tv',
  };
  cache.set(key, { t: Date.now(), v });
  return v;
}

module.exports = { forTitle, clearCache: () => cache.clear() };
