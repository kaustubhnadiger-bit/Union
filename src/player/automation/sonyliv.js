// SonyLIV recipe (shows, movies and live UFC). Best-effort, like FanCode's: SonyLIV's pages haven't
// been mapped yet. ⚠️ VERIFY selectors live on sonyliv.com (login is phone/email + OTP; UFC and
// most shows need a paid plan).
module.exports = function sonyliv(c) {
  const { params, qa, byText, click, text, visible, tries, bodyText } = c;
  const page = bodyText();
  // Signed in? SonyLIV keeps userState '0' for guests, higher once you've logged in.
  try { const st = localStorage.getItem('userState'); if (st && st !== '0') c.once('signed-in', () => c.report('signed-in')); } catch { /* storage blocked: ignore */ }

  if (/(enter|verify).{0,20}(otp|mobile|email)|sign ?in to continue|log ?in to watch/i.test(page) && !c.video()) return { login: true };
  if (/subscribe (now|to watch)|upgrade (your )?(plan|pack)|buy (a )?pack/i.test(page) && !c.video()) return { error: 'subscription' };
  if (/not available in your (region|country)/i.test(page)) return { error: 'region' };
  if (c.video()) return {};

  // Live (UFC): a card that's marked LIVE and mentions the event.
  if (params.mode === 'live' || /\/sports\//.test(location.pathname)) {
    const words = (params.title || '').split(/\s+/).filter(w => w.length > 3).slice(0, 3);
    const cards = qa('a[href*="/sports/"], a[href*="/live"], [class*="card"] a').filter(visible);
    const live = cards.find(a => /\blive\b/i.test(text(a)) && words.some(w => text(a).toLowerCase().includes(w.toLowerCase()))) ||
                 cards.find(a => /\blive\b/i.test(text(a)));
    if (live && tries('card', 2)) { click(live); return {}; }
  }

  const watch = byText(/^(watch now|watch live|play|resume|continue watching|watch)\b/i);
  if (watch && tries('watch', 4)) click(watch);
  return {};
};
