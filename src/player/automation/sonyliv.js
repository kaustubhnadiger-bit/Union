// SonyLIV recipe (shows, movies and live UFC). Best-effort, like FanCode's: SonyLIV's pages haven't
// been mapped yet. ⚠️ VERIFY selectors live on sonyliv.com (login is phone/email + OTP; UFC and
// most shows need a paid plan).
module.exports = function sonyliv(c) {
  const { params, state, qa, byText, click, tries, navTries, bodyText } = c;
  const page = bodyText();
  // Signed in? SonyLIV keeps userState '0' for guests, higher once you've logged in.
  try { const st = localStorage.getItem('userState'); if (st && st !== '0') c.once('signed-in', () => c.report('signed-in')); } catch { /* storage blocked: ignore */ }

  // Live (UFC): SonyLIV gives each live event its own page (/live-sport/<event>/<fight>?watch=true).
  // Find the link whose address best matches the event's name ("UFC 334: Gane vs. Hokit") and go
  // straight there. Not on this page? SonyLIV's home page lists what's live ("Trending in Sports").
  // Runs before the video check: the home page plays a trailer, which isn't the fight.
  if (params.mode === 'live' && !c.tookOver() && !/\/live-sport\//.test(location.pathname)) {
    const plain = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = [...new Set(plain(params.title).match(/[a-z0-9]{3,}/g) || [])].filter(w => !['main', 'card', 'prelims', 'early', 'the'].includes(w));
    const score = a => words.filter(w => plain((() => { try { return decodeURIComponent(a.getAttribute('href') || ''); } catch { return a.getAttribute('href') || ''; } })()).includes(w)).length;
    const links = qa('a[href*="/live-sport/"]').map(a => [a, score(a)]).sort((x, y) => y[1] - x[1]);
    const [best, points] = links[0] || [];
    if (best && points >= Math.min(2, words.length) && navTries('live-link', 2)) { c.report('live-link', { url: best.href }); location.href = best.href; return {}; } // remembered: next time straight there
    if (Date.now() - state.startedAt > 9000 && location.pathname !== '/' && navTries('live-home', 1)) { location.href = 'https://www.sonyliv.com/'; return {}; }
    return {};
  }

  if (/(enter|verify).{0,20}(otp|mobile|email)|sign ?in to continue|log ?in to watch/i.test(page) && !c.video()) return { login: true };
  if (/subscribe (now|to watch)|upgrade (your )?(plan|pack)|buy (a )?pack/i.test(page) && !c.video()) return { error: 'subscription' };
  if (/not available in your (region|country)/i.test(page)) return { error: 'region' };
  if (c.video()) return {};

  const watch = byText(/^(watch now|watch live|play|resume|continue watching|watch)\b/i);
  if (watch && tries('watch', 4)) click(watch);
  return {};
};
