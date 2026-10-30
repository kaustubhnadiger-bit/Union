// JustWatch deep links, using JustWatch's private GraphQL API.
// Reverse-engineered by simple-justwatch-python-api (Electronic-Mango, MIT):
// we ported its GetSearchTitles / GetTitleNode queries to JavaScript and trimmed them
// to the fields we need: externalIds.tmdbId (exact match with TMDB) and offers[].standardWebURL.
// Unofficial API, so we keep requests low and cache everything.
const { keyForProviderId, byKey } = require('./providers');

const URL = 'https://apis.justwatch.com/graphql';
const TTL = 30 * 60 * 1000;
const cache = new Map();

const OFFER_FIELDS = 'monetizationType presentationType standardWebURL package { packageId clearName technicalName }';

const SEARCH_QUERY = `
query GetSearchTitles($filter: TitleFilter!, $country: Country!, $language: Language!) {
  popularTitles(country: $country, filter: $filter, first: 8, sortBy: POPULAR, sortRandomSeed: 0) {
    edges { node {
      id objectType
      content(country: $country, language: $language) { title originalReleaseYear externalIds { tmdbId imdbId } }
      offers(country: $country, platform: WEB, filter: { bestOnly: false }) { ${OFFER_FIELDS} }
    } }
  }
}`;

const EPISODES_QUERY = `
query GetEpisodes($nodeId: ID!, $country: Country!, $language: Language!) {
  node(id: $nodeId) {
    ... on Show {
      seasons(sortDirection: ASC) {
        content(country: $country, language: $language) { seasonNumber }
        episodes(sortDirection: ASC) {
          content(country: $country, language: $language) { episodeNumber seasonNumber }
          offers(country: $country, platform: WEB, filter: { bestOnly: false }) { ${OFFER_FIELDS} }
        }
      }
    }
  }
}`;

async function gql(query, variables) {
  const key = JSON.stringify([query.length, variables]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  const res = await fetch(URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`JustWatch ${res.status}`);
  const json = await res.json();
  if (json.errors) throw new Error(`JustWatch: ${json.errors[0]?.message}`);
  cache.set(key, { t: Date.now(), v: json.data });
  return json.data;
}

function toLinks(offers) {
  const links = {};
  for (const o of offers || []) {
    if (!['FLATRATE', 'FREE', 'ADS'].includes(o.monetizationType)) continue;
    const key = keyForProviderId(o.package?.packageId);
    if (!key || links[key]) continue;
    const fix = byKey[key].fixUrl;
    links[key] = fix ? fix(o.standardWebURL) : o.standardWebURL;
  }
  return links;
}

// Finds the JustWatch entry for a TMDB title in a country. Returns { nodeId, links: { netflix: url, ... } }.
async function findTitle({ title, type, tmdbId }, country) {
  const data = await gql(SEARCH_QUERY, {
    filter: { searchQuery: title, objectTypes: [type === 'tv' ? 'SHOW' : 'MOVIE'] },
    country, language: 'en',
  });
  const nodes = (data.popularTitles?.edges || []).map(e => e.node);
  const node = nodes.find(n => Number(n.content?.externalIds?.tmdbId) === Number(tmdbId));
  if (!node) return null;
  return { nodeId: node.id, links: toLinks(node.offers) };
}

// Per-episode links, when JustWatch has them (Apple TV and some others do).
async function episodeLinks(nodeId, country, seasonNumber, episodeNumber) {
  const data = await gql(EPISODES_QUERY, { nodeId, country, language: 'en' });
  const season = (data.node?.seasons || []).find(s => s.content?.seasonNumber === seasonNumber);
  const ep = (season?.episodes || []).find(e => e.content?.episodeNumber === episodeNumber);
  return ep ? toLinks(ep.offers) : {};
}

// Which episode is a service page? Match the ids in the page URL (e.g. a JioHotstar content id
// or a Prime "gti") against JustWatch's per-episode links for the show.
const urlIds = u => (String(u || '').match(/amzn1\.dv\.gti\.[\w-]+|\d{7,}/g) || []);
// showLinks: the show-level links (their ids also appear in episode page URLs, so they're ignored).
async function episodeFromUrl(nodeId, country, pageUrl, showLinks = {}) {
  const showIds = new Set(Object.values(showLinks).flatMap(urlIds));
  const candidates = urlIds(pageUrl).filter(id => !showIds.has(id)).reverse(); // the episode id comes last
  if (!candidates.length) return null;
  const data = await gql(EPISODES_QUERY, { nodeId, country, language: 'en' });
  const index = new Map(); // id → episode
  for (const season of data.node?.seasons || []) {
    for (const ep of season.episodes || []) {
      const where = { season: ep.content?.seasonNumber ?? season.content?.seasonNumber, episode: ep.content?.episodeNumber };
      for (const o of ep.offers || []) for (const id of urlIds(o.standardWebURL)) if (!showIds.has(id) && !index.has(id)) index.set(id, where);
    }
  }
  for (const id of candidates) if (index.has(id)) return index.get(id);
  return null;
}

module.exports = { clearCache: () => cache.clear(), findTitle, episodeLinks, episodeFromUrl };
