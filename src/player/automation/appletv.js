// Apple TV (tv.apple.com) recipe. JustWatch hands us the exact episode URL, so we only press Play.
// Approach inspired by StreamDock (Apple TV support). ⚠️ VERIFY selectors live.
module.exports = function appletv(c) {
  const { params, q, byText, click, press, visible, tries, bodyText } = c;
  const page = bodyText();

  if (q('iframe[src*="idmsa.apple.com"], iframe[src*="appleid.apple.com"]') || /sign in with your apple (id|account)/i.test(page)) return { login: true };
  if (/not available in your (country|region)/i.test(page)) return { error: 'region' };
  if (/browser (isn.t|is not) supported|unsupported browser|playback error/i.test(page) && !c.isPlaying()) return { error: 'drm' };
  // Apple's generic error sheet. Seen when Widevine refuses an unsigned (development) app.
  const sheet = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog, .modal, [class*="error"]')]
    .find(el => visible(el) && /an error occurred/i.test(el.innerText || ''));
  if (sheet || (/\bAn Error Occurred\b/.test(page) && !c.isPlaying())) return { error: 'playback', detail: 'An Error Occurred' };

  if (c.video() && c.isPlaying()) {
    if (params.autoSkip) { const s = byText(/^skip (intro|recap)/i); if (s && visible(s)) click(s); }
    return {};
  }

  // Logged out, Apple swaps the Play button for "Sign Up to Watch" / "Sign In".
  // "How to watch" card: <button data-testid="how-to-watch-card" aria-label="Resume Subscribed"> (seen 29 Oct).
  const card = [...document.querySelectorAll('button[data-testid="how-to-watch-card"]')].find(b => visible(b) && /^(play|resume|watch)/i.test(b.getAttribute('aria-label') || b.innerText || ''));
  const play = card || q('[data-testid="play-button"], button.play-button') ||
               byText(/^(play|resume|play episode|play first episode|watch now|continue|play s\d+)\b/i, document, 'button, a, [role="button"]');
  // One real click, then give the player ~6s to appear before trying again (max 3).
  if (play && Date.now() - (c.state.lastPress || 0) > 6000 && tries('play', 3)) { c.state.lastPress = Date.now(); press(play); return {}; }
  if (!play && (byText(/^sign up to watch\b/i) || /\bSign Up to Watch\b/.test(page))) {
    const signIn = byText(/^sign in\b/i);
    if (signIn && tries('signin', 1)) click(signIn); // opens Apple's sign-in sheet for the user
    return { login: true };
  }
  return {};
};
