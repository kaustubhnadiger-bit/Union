// Provider registry: every streaming service the app knows how to open.
// TMDB provider ids were checked live on 28 Oct 2026 (/watch/providers/*?watch_region=IN and US).
// JustWatch uses the same numeric ids for its "packageId", so one list serves both.
// Add-on channels (e.g. "Apple TV Amazon Channel", id 2243) are deliberately NOT listed:
// they need a separate subscription, so they must not count as the real service.

const PROVIDERS = [
  {
    key: 'netflix',
    brand: /netflix/i, // its add-on channels and stores count as this service
    name: 'Netflix',
    color: '#e50914',
    tmdbIds: [8, 175, 1796], // Netflix, Netflix Kids, Netflix Standard with Ads
    logo: '/rK1KljqmbvO9HQa1PBFLILWah72.png',
    domains: ['netflix.com', 'nflxext.com', 'nflxvideo.net', 'nflximg.net', 'nflxso.net'],
    loginUrl: 'https://www.netflix.com/login',
    homeUrl: 'https://www.netflix.com/browse',
    searchUrl: q => `https://www.netflix.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    key: 'prime',
    brand: /\bamazon\b|prime video/i, // its add-on channels and stores count as this service
    name: 'Prime Video',
    color: '#00a8e1',
    tmdbIds: [119, 9, 2100], // Amazon Prime Video (IN), Amazon Prime Video (US/others), with Ads
    logo: '/gMZdpavHmxFNnLpMHwVxfqeux2g.png',
    domains: ['primevideo.com', 'amazon.com', 'amazon.in', 'amazon.co.uk', 'media-amazon.com', 'amazonvideo.com', 'aiv-cdn.net', 'aiv-delivery.net'],
    loginUrl: 'https://www.primevideo.com/auth-redirect',
    homeUrl: 'https://www.primevideo.com/',
    searchUrl: q => `https://www.primevideo.com/search/ref=atv_nb_sug?phrase=${encodeURIComponent(q)}`,
    // JustWatch hands out app.primevideo.com / watch.amazon.com links; the website form is primevideo.com/detail/...
    fixUrl: u => u.replace(/^https:\/\/(app\.primevideo\.com|watch\.amazon\.com)\/detail\?gti=/, 'https://www.primevideo.com/detail/'),
  },
  {
    key: 'hotstar',
    brand: /hotstar/i, // its add-on channels and stores count as this service
    name: 'JioHotstar',
    color: '#1f80e0',
    tmdbIds: [2336, 122], // JioHotstar, old "Hotstar" id
    logo: '/ledoS6EgdjTNq8F1e6wubUQer18.png',
    domains: ['hotstar.com', 'jiohotstar.com', 'hotstarext.com', 'akamaized.net'],
    loginUrl: 'https://www.hotstar.com/in/mypage',
    homeUrl: 'https://www.hotstar.com/in/home',
    searchUrl: q => `https://www.hotstar.com/in/explore?search_query=${encodeURIComponent(q)}`,
  },
  {
    key: 'appletv',
    brand: /apple tv/i, // its add-on channels and stores count as this service
    name: 'Apple TV',
    color: '#8e8e93',
    tmdbIds: [350], // subscription only; 2 = "Apple TV Store" is rent/buy
    logo: '/9icYBfYFcwgCbky5VdGUIKJ4C5i.png',
    domains: ['apple.com', 'tv.apple.com', 'mzstatic.com', 'icloud.com'],
    loginUrl: 'https://tv.apple.com/in',
    homeUrl: 'https://tv.apple.com/in',
    searchUrl: q => `https://tv.apple.com/in/search?term=${encodeURIComponent(q)}`,
    // Apple's TV app on macOS registers the "videos://" scheme (checked in TV.app's Info.plist).
    // Same path as the web link; affiliate/tracking params dropped, showId/playableId kept.
    // action=play makes the TV app start playback straight away (tested on macOS 27, 29 Oct).
    nativeUrl: u => {
      const url = new URL(u);
      for (const p of [...url.searchParams.keys()]) if (!['showId', 'playableId'].includes(p)) url.searchParams.delete(p);
      url.searchParams.set('action', 'play');
      return `videos://${url.host}${url.pathname}${url.search}`;
    },
  },
  {
    key: 'sonyliv',
    brand: /sony ?liv/i,
    name: 'SonyLIV',
    color: '#f0b400',
    tmdbIds: [237], // Sony Liv (IN). 2792 = "Sonyliv Amazon Channel" is an add-on, not listed
    logo: '/coM4QWbmIOa0xJ5cGR9BRmoV25B.png',
    domains: ['sonyliv.com', 'sportz.io'],
    loginUrl: 'https://www.sonyliv.com/signin',
    homeUrl: 'https://www.sonyliv.com/',
    searchUrl: q => `https://www.sonyliv.com/search?searchTerm=${encodeURIComponent(q)}`,
    // UFC in India until 2028 (Sony Pictures Networks). ⚠️ VERIFY: the site answers any path.
    ufcUrl: 'https://www.sonyliv.com/sports/fight-sports-ufc-1700000192',
  },
  {
    key: 'fancode',
    brand: /fancode/i, // its add-on channels and stores count as this service
    name: 'FanCode',
    color: '#ff5722',
    tmdbIds: [], // live sports only, not in TMDB
    logo: 'assets/services/fancode.png', // FanCode's own app icon (its App Store listing); TMDB has none
    domains: ['fancode.com', 'dreamsports.group'],
    loginUrl: 'https://www.fancode.com/',
    homeUrl: 'https://www.fancode.com/',
    // ⚠️ VERIFY: the F1 landing page path on FanCode.
    f1Url: 'https://www.fancode.com/formula1',
    motogpUrl: 'https://www.fancode.com/motogp', // answers (checked 14 Nov 2026)
    searchUrl: () => 'https://www.fancode.com/',
  },
];

const byKey = Object.fromEntries(PROVIDERS.map(p => [p.key, p]));
const byTmdbId = new Map();
for (const p of PROVIDERS) for (const id of p.tmdbIds) byTmdbId.set(id, p.key);

// TMDB/JustWatch provider id -> our service key (or null if it's a service we don't model).
function keyForProviderId(id) { return byTmdbId.get(Number(id)) || null; }

function publicList() {
  return PROVIDERS.map(({ key, name, color, logo, tmdbIds }) => ({ key, name, color, logo, tmdbIds }));
}

module.exports = { PROVIDERS, byKey, keyForProviderId, publicList };
