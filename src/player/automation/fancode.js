// FanCode recipe (live sports). Best-effort: find the live match/session and open it.
// ⚠️ VERIFY selectors live on fancode.com (login is phone + OTP; F1 needs an active pass).
module.exports = function fancode(c) {
  const { params, q, qa, byText, click, text, visible, tries, bodyText } = c;
  const page = bodyText();

  if (q('input[type="tel"]') && /otp|mobile|log ?in|sign ?in/i.test(page)) return { login: true };
  if (/buy (pass|tour pass|subscription)|subscribe to watch/i.test(page) && !c.video()) return { error: 'subscription' };
  if (/not available in your (region|country)/i.test(page)) return { error: 'region' };

  if (c.video()) return {};

  // Prefer a card that mentions the event and is marked LIVE.
  const words = (params.title || '').split(/\s+/).filter(w => w.length > 3).slice(0, 2);
  const cards = qa('a[href*="/live"], a[href*="/match"], a[href*="formula"], [class*="card"] a').filter(visible);
  const liveCard = cards.find(a => /live/i.test(text(a)) && words.some(w => text(a).toLowerCase().includes(w.toLowerCase()))) ||
                   cards.find(a => /\blive\b/i.test(text(a)));
  if (liveCard && tries('card', 2)) { click(liveCard); return {}; }

  const watch = byText(/^(watch live|watch now|watch|live now)\b/i);
  if (watch && tries('watch', 4)) click(watch);
  return {};
};
