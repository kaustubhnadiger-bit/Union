// JioHotstar recipe. JustWatch gives episode-level hotstar.com links, so usually we only
// need to press Play. Approach inspired by auto-skip-for-netflix-and-prime (Hotstar support).
// ⚠️ VERIFY selectors live.
module.exports = function hotstar(c) {
  const { params, q, byText, click, visible, tries, bodyText } = c;
  const page = bodyText();

  if (q('input[type="tel"]') && /log ?in|sign ?up|mobile number|otp/i.test(page)) return { login: true };
  // JioHotstar gives guests the same cookies as members, so auth.js can't tell; the site's own
  // localStorage flag can ({"value":"LOGGEDIN"}, checked 31 Oct on Windows). Value never leaves the page.
  try { if (JSON.parse(localStorage.getItem('loginState') || '{}').value === 'LOGGEDIN') c.once('signed-in', () => c.report('signed-in')); } catch { /* not JSON: ignore */ }
  if (/VPN|proxy/i.test(page) && /not available|detected|disable/i.test(page)) return { error: 'vpn' };
  // A plan that doesn't include it (Hollywood shows need JioHotstar Premium): the paywall page.
  if (/\/paywall\//.test(location.pathname) || (/upgrade (to|your)|subscribe to (watch|premium)|available (only )?on premium/i.test(page) && !c.video())) return { error: 'subscription', detail: 'not in your JioHotstar plan' };

  // Search results (Union searches when JustWatch's link is wrong or a paywall): open only the result
  // that is your title; none after the results load = JioHotstar doesn't have it.
  if (/\/explore/.test(location.pathname) && params.mode === 'play') {
    const tiles = c.qa('a[href*="/shows/"], a[href*="/movies/"]').filter(visible);
    const name = a => c.norm((c.q('img', a)?.alt || c.text(a)).split('\n')[0]);
    const exact = tiles.find(a => name(a) === c.wanted || name(a) === c.norm(params.title));
    const close = exact || tiles.find(a => c.elementIsTitle(a));
    if (close && tries('result', 2)) { click(close); return {}; }
    if (tiles.length && Date.now() - c.state.startedAt > 6000) return { error: 'not-found', detail: 'JioHotstar search has no match' };
    return {};
  }
  if (/not available in your (region|country)/i.test(page)) return { error: 'region' };
  if (/DRM|playback error|unable to play|device is not supported/i.test(page) && !c.isPlaying()) return { error: 'drm' };

  // Profile picker ("Who's watching?" / "Select profile"). Only ever clicks the name set in Settings.
  if (/who.?s watching|select (a )?profile|choose (a )?profile/i.test(page)) {
    c.pickProfile(c.qa('button, a, [role="button"], [tabindex="0"]'));
    return {};
  }

  if (c.video()) {
    if (params.autoSkip) { const s = byText(/^skip (intro|recap)/i); if (s && visible(s)) click(s); }
    return {};
  }

  if (params.season && params.needsEpisodePick) {
    const tab = byText(new RegExp(`^season ${params.season}$`, 'i'));
    if (tab && tries('season', 2)) click(tab);
    const ep = byText(new RegExp(`(^|\\b)(E|Episode\\s*)${params.episode}\\b`, 'i'));
    if (ep && tries('episode', 3)) { click(ep); return {}; }
  }
  const play = byText(/^(watch now|watch|resume|play|continue watching|watch first episode|watch latest episode)\b/i);
  if (play && tries('play', 4)) click(play);
  return {};
};
