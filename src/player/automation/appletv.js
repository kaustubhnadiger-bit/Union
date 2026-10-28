// Apple TV (tv.apple.com) recipe. JustWatch hands us the exact episode URL, so we only press Play.
// Approach inspired by StreamDock (Apple TV support). ⚠️ VERIFY selectors live.
module.exports = function appletv(c) {
  const { params, q, byText, click, visible, tries, bodyText } = c;
  const page = bodyText();

  if (q('iframe[src*="idmsa.apple.com"], iframe[src*="appleid.apple.com"]') || /sign in with your apple (id|account)/i.test(page)) return { login: true };
  if (/not available in your (country|region)/i.test(page)) return { error: 'region' };
  if (/browser (isn.t|is not) supported|unsupported browser|playback error/i.test(page) && !c.isPlaying()) return { error: 'drm' };

  if (c.video() && c.isPlaying()) {
    if (params.autoSkip) { const s = byText(/^skip (intro|recap)/i); if (s && visible(s)) click(s); }
    return {};
  }

  // Logged out, Apple swaps the Play button for "Sign Up to Watch" / "Sign In".
  const play = q('[data-testid="play-button"], button.play-button, [data-metrics-click*="play"]') ||
               byText(/^(play|resume|play episode|play first episode|watch now|continue|play s\d+)\b/i);
  if (play && tries('play', 4)) { click(play); return {}; }
  if (!play && (byText(/^sign up to watch\b/i) || /\bSign Up to Watch\b/.test(page))) {
    const signIn = byText(/^sign in\b/i);
    if (signIn && tries('signin', 1)) click(signIn); // opens Apple's sign-in sheet for the user
    return { login: true };
  }
  return {};
};
