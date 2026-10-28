// Prime Video recipe. JustWatch already gives us the exact season page (and often the episode),
// so we mostly need: login hand-over, profile pick, press Play, skip intro/recap.
// ⚠️ VERIFY selectors live; Prime A/B-tests its UI a lot, so we match by visible text too.
module.exports = function prime(c) {
  const { params, q, qa, byText, click, text, visible, tries, bodyText } = c;

  if (/\/ap\/signin|\/ap\/mfa|\/ap\/cvf/.test(location.pathname) || q('#ap_email, #ap_password, input[name="otpCode"]')) return { login: true };
  if (/sign in/i.test(text(q('h1'))) && q('input[type="email"], input[type="password"]')) return { login: true };

  const page = bodyText();
  if (/VPN or proxy|proxy service|unblocker/i.test(page)) return { error: 'vpn' };
  if (/Error Code:?\s*\d{4}|isn.t supported|not supported on this (device|browser)/i.test(page) && !c.isPlaying()) return { error: 'drm', detail: (page.match(/Error Code:?\s*\d+/i) || [''])[0] };

  // "Who's watching?"
  if (/who.?s watching/i.test(page)) {
    const want = (params.profile || '').toLowerCase();
    const opts = qa('[data-testid*="profile"] a, [data-testid*="profile"] button, a[href*="profile"], button[aria-label]').filter(visible);
    const pick = opts.find(o => text(o).toLowerCase() === want) || opts.find(o => text(o).toLowerCase().includes(want)) || opts[0];
    if (pick && tries('profile', 4)) click(pick);
    return {};
  }

  // Player open → skip intro / recap / "next up" countdown stays.
  const player = q('.atvwebplayersdk-overlays-container, .webPlayerSDKContainer, [class*="atvwebplayersdk"]');
  if (player) {
    if (params.autoSkip) {
      const skip = q('.atvwebplayersdk-skipelement-button') || byText(/^skip (intro|recap)/i);
      if (skip && visible(skip)) click(skip);
    }
    return {};
  }

  // Detail page: specific episode first, otherwise the main Play button.
  if (params.season && params.needsEpisodePick) {
    const re = new RegExp(`(S${params.season}\\s*E${params.episode}\\b|Episode ${params.episode}\\b|^${params.episode}\\.)`, 'i');
    const rows = qa('[data-testid="episode-list-item"], li[id^="av-ep-episodes"], [data-automation-id^="ep-"]');
    const row = rows.find(r => re.test(text(r)));
    const btn = row && (q('[data-testid="episodes-playbutton"], a[href*="autoplay"], [aria-label*="Play" i]', row) || row);
    if (btn && tries('episode', 3)) { click(btn); return {}; }
  }
  const play = q('[data-testid="play-button"], [data-automation-id="play-button"], a[data-testid="dv-action-play"], [data-testid="atf-play-button"]') ||
               byText(/^(resume|play|watch now|continue watching|play episode|watch with prime|watch for free)\b/i);
  if (play && tries('play', 3)) click(play);
  return {};
};
