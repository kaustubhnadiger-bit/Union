// Region + VPN awareness ("beyond the original": Watcharoo shows per-country lists;
// we turn them into a decision: ✅ watch now / 🌍 needs VPN to X / ❌ not on your services).
const { session } = require('electron');
const settings = require('./settings');
const tmdb = require('./tmdb');
const { keyForProviderId, PROVIDERS } = require('./providers');

// Countries we suggest first when a VPN is needed (common VPN/proxy locations).
const PREFERRED = ['US', 'GB', 'CA', 'AU', 'DE', 'FR', 'JP', 'SG', 'NL', 'AE', 'CH', 'IE', 'NZ', 'ES', 'IT', 'SE', 'KR', 'BR', 'MX'];
const STREAM_KINDS = ['flatrate', 'free', 'ads'];

let detected = { country: null, ip: null, city: null, org: null, at: 0 };

// Asks an IP-location service which country we appear to be in, going through the
// *streaming* session, so it sees the same VPN/proxy that the player uses.
async function detectCountry(force = false) {
  if (!force && detected.country && Date.now() - detected.at < 60 * 1000) return detected;
  const ses = session.fromPartition('persist:streaming');
  const sources = [
    ['https://ipapi.co/json/', j => ({ country: j.country_code, ip: j.ip, city: j.city, org: j.org })],
    ['https://ipinfo.io/json', j => ({ country: j.country, ip: j.ip, city: j.city, org: j.org })],
    ['https://api.country.is/', j => ({ country: j.country, ip: j.ip })],
  ];
  for (const [url, pick] of sources) {
    try {
      const res = await ses.fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) continue;
      const info = pick(await res.json());
      if (info.country) { detected = { ...info, at: Date.now() }; return detected; }
    } catch { /* try next source */ }
  }
  return detected.country ? detected : { country: null, at: Date.now() };
}

// The region we judge availability against: what the IP says, falling back to home.
function currentRegion() { return detected.country || settings.get().homeCountry; }

// Turns TMDB's { IN: {flatrate:[...]}, US: {...} } into a decision for this user.
function availability(results, { region = currentRegion(), myServices = settings.get().myServices } = {}) {
  const mine = new Set(myServices);
  // Services you switched off in Settings are left out completely, including their add-on
  // channels and stores (e.g. Prime off → no "Sony Pictures Amazon Channel", no "Amazon Video").
  const off = PROVIDERS.filter(p => !mine.has(p.key));
  const hidden = name => off.some(p => p.brand.test(name || ''));
  const perCountry = {}; // country -> { mine: [keys], others: [names], rentBuy: [names] }
  for (const [country, r] of Object.entries(results || {})) {
    const entry = { mine: new Set(), others: new Set(), rentBuy: new Set() };
    for (const kind of STREAM_KINDS) {
      for (const p of r[kind] || []) {
        const key = keyForProviderId(p.provider_id);
        if (key && mine.has(key)) entry.mine.add(key);
        else if (!key && !hidden(p.provider_name)) entry.others.add(p.provider_name);
      }
    }
    for (const p of [...(r.rent || []), ...(r.buy || [])]) if (!hidden(p.provider_name)) entry.rentBuy.add(p.provider_name);
    perCountry[country] = { mine: [...entry.mine], others: [...entry.others], rentBuy: [...entry.rentBuy], link: r.link };
  }

  const here = perCountry[region] || { mine: [], others: [], rentBuy: [] };
  // Which of my services carry it abroad, and where.
  const abroad = {}; // serviceKey -> [countries]
  for (const [country, e] of Object.entries(perCountry)) {
    if (country === region) continue;
    for (const k of e.mine) (abroad[k] ||= []).push(country);
  }
  const rank = c => { const i = PREFERRED.indexOf(c); return i === -1 ? 99 : i; };
  for (const k of Object.keys(abroad)) abroad[k].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const vpnCountries = [...new Set(Object.values(abroad).flat())].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

  let status;
  if (here.mine.length) status = 'available';
  else if (vpnCountries.length) status = 'vpn';
  else if (here.others.length) status = 'other';
  else if (here.rentBuy.length) status = 'rent';
  else status = 'none';

  // Every service anywhere (mine or not), for the service filter.
  const allServices = new Set();
  for (const e of Object.values(perCountry)) for (const k of [...e.mine, ...e.others]) allServices.add(k);

  return {
    status, region,
    here: { mine: here.mine, others: here.others, rentBuy: here.rentBuy },
    abroad, vpnCountries,
    servicesHere: [...here.mine, ...here.others],
    allServices: [...allServices],
    countryCount: Object.keys(perCountry).length,
    perCountry,
  };
}

async function forTitle(type, id, opts, { low = false } = {}) {
  return availability(await tmdb.watchProviders(type, id, { low }), opts);
}

// Annotate many cards at once (8 requests at a time; TMDB allows ~50/s).
async function annotate(cards, opts) {
  const out = [];
  let i = 0;
  async function worker() {
    while (i < cards.length) {
      const c = cards[i++];
      try {
        const a = await forTitle(c.type, c.id, opts, { low: true });
        out.push({ ...c, avail: { status: a.status, here: a.here, vpnCountries: a.vpnCountries.slice(0, 6), abroad: a.abroad, allServices: a.allServices } });
      } catch { out.push({ ...c, avail: null }); }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  const order = new Map(cards.map((c, idx) => [`${c.type}:${c.id}`, idx]));
  return out.sort((a, b) => order.get(`${a.type}:${a.id}`) - order.get(`${b.type}:${b.id}`));
}

module.exports = { detectCountry, currentRegion, availability, forTitle, annotate, PREFERRED };
