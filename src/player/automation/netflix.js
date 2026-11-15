// Netflix recipe. Netflix tags its UI with data-uia attributes; the skip-button names
// (player-skip-intro / -recap / -preplay) were learned from Netflix-Prime-Auto-Skip (GPL-3.0),
// re-implemented here from scratch. ⚠️ VERIFY selectors live: Netflix changes its DOM often.
module.exports = function netflix(c) {
  const { params, q, qa, byText, click, text, visible, tries, navTries, bodyText } = c;
  const path = location.pathname;

  // 1. Login page, or the public (signed-out) site → hand over to the user (the only interaction, once).
  if (path.startsWith('/login') || q('input[name="userLoginId"]') || q('[data-uia="login-page-container"]')) return { login: true };
  const signedOutHeader = q('[data-uia="header-signin-link"], [data-uia="header-login-link"], a[href="/login"], a[href^="/login?"]');
  if (signedOutHeader && visible(signedOutHeader) && !path.startsWith('/watch')) return { login: true };
  if (/^\/(in|[a-z]{2}(-[a-z]{2})?)?\/?$/.test(path) && /get started|join now|ready to watch/i.test(bodyText().slice(0, 3000))) return { login: true };

  // 2. Errors: proxy/VPN block, DRM/VMP (unsigned app) or generic.
  const err = q('[data-uia="error-page"], .nf-error, .error-page, [data-uia="player-error"]');
  if (err && visible(err)) {
    const t = text(err);
    if (/proxy|unblocker|vpn/i.test(t)) return { error: 'vpn', detail: t.slice(0, 200) };
    if (/M7\d{3}|F7\d{3}|widevine|drm|not supported|unsupported/i.test(t)) return { error: 'drm', detail: t.slice(0, 200) };
    return { error: 'generic', detail: t.slice(0, 200) };
  }

  // 3. "Who's watching?" → pick the profile from Settings (fallback: first profile).
  // Newer layout (seen 31 Oct): <button data-uia="profile-selector+tile-<id>">Name</button>.
  const profiles = qa('[data-uia^="profile-selector+tile"], [data-uia="profile-link"], .profile-link, .list-profiles a');
  if (profiles.length && /who.?s watching/i.test(bodyText())) {
    c.pickProfile(profiles);
    return {};
  }

  // 4. On the player: auto-skip intro/recap/"previously on", and track which episode is on.
  if (path.startsWith('/watch')) {
    // Netflix's own player keeps the whole show's episode list (reverse-engineered 29 Oct 2026):
    //   netflix.appContext.state.playerApp.getState().videoPlayer.videoMetadata[id]._metadataObject.video
    //     → { title, type:'show', seasons:[{ seq, episodes:[{ id, seq, title, runtime, creditsOffset }] }] }
    //   playerApp.getAPI().videoPlayer.getVideoPlayerBySessionId(sid) → getMovieId(), getCurrentTime(), getDuration() (ms)
    // Reading it gives the exact season/episode, even after Netflix auto-plays the next one.
    try {
      const pa = window.netflix?.appContext?.state?.playerApp;
      const api = pa?.getAPI?.()?.videoPlayer;
      const sid = api?.getAllPlayerSessionIds?.()?.[0];
      const player = sid ? api.getVideoPlayerBySessionId(sid) : null;
      const id = Number(player?.getMovieId?.() || path.split('/')[2]);
      const video = Object.values(pa?.getState?.()?.videoPlayer?.videoMetadata || {}).map(m => m?._metadataObject?.video).find(v => v?.seasons?.length);
      if (video) {
        const eps = video.seasons.flatMap(s => (s.episodes || []).map(e => ({ season: s.seq, episode: e.seq, name: e.title, id: Number(e.id ?? e.episodeId), creditsAt: e.creditsOffset })));
        const cur = eps.find(e => e.id === id);
        if (cur) c.state.nowPlaying = { season: cur.season, episode: cur.episode, name: cur.name, creditsAt: cur.creditsAt || null, isLast: cur.id === eps[eps.length - 1].id };
      }
      if (player?.getDuration?.()) c.state.playback = { t: player.getCurrentTime() / 1000, d: player.getDuration() / 1000 };
    } catch { /* player not ready yet; next tick */ }
    // Fallback: the title bar shown with the controls (<span>S2:E3</span><span>Humpty Dumpty</span>).
    const vt = q('[data-uia="video-title"]');
    if (vt && !c.state.nowPlaying) {
      const parts = [...vt.querySelectorAll('span')].map(s => text(s)).filter(Boolean);
      const ep = c.parseEpisode(parts.join(' ')) || c.parseEpisode(text(vt));
      if (ep) c.state.nowPlaying = { ...ep, name: parts.find(p => !/^S\d+\s*:?\s*E\d+$/i.test(p)) || ep.name };
    }
    if (params.autoSkip) {
      for (const uia of ['player-skip-intro', 'player-skip-recap', 'player-skip-preplay']) {
        const b = q(`[data-uia="${uia}"]`);
        if (b && visible(b)) click(b);
      }
    }
    return {};
  }

  // 5. Title page or the "jbv" details modal.
  const titleId = (path.match(/\/title\/(\d+)/) || [])[1] || new URLSearchParams(location.search).get('jbv');
  if (!titleId) {
    // Netflix sometimes lands on /browse first; open the title again.
    if (params.titleId && navTries('reopen', 1)) { c.trust(); location.href = `/title/${params.titleId}`; }
    return {};
  }
  c.state.titleId = titleId;
  if (params.titleId && titleId === String(params.titleId)) c.trust(); // the exact title we opened

  if (!params.season) {
    // Show/movie: /watch/<titleId> starts (or resumes) it directly.
    if (navTries('watch', 1)) location.href = `/watch/${titleId}`;
    return {};
  }

  // Specific episode: open the season picker, choose the season, click episode N.
  const selector = q('.episodeSelector, [data-uia="episode-selector"]');
  if (!selector) { // modal may need scrolling to render the episode list
    const modal = q('[data-uia="previewModal--container"], .previewModal--container');
    if (modal && tries('scroll', 6)) modal.scrollBy?.(0, 600);
    if (tries('episodeWait', 25)) return {};
    if (navTries('fallbackWatch', 1)) location.href = `/watch/${titleId}`;
    return {};
  }
  // Read the toggle button only: .episodeSelector-dropdown also wraps the open menu, whose text
  // ("Season 1 … Season 2 …") made every season look already selected.
  const currentSeason = text(q('[data-uia="dropdown-toggle"]', selector) || q('.episodeSelector-dropdown', selector));
  const seasonRe = new RegExp(`(Season|Series|Part|Volume)\\s*${params.season}\\b`, 'i');
  if (!seasonRe.test(currentSeason) && (c.state.attempts.seasonOpen || 0) < 4) {
    // The season menu ignores script clicks (seen 31 Oct), so use real clicks. A real click lands
    // a tick or two later, so wait 2 s after each press: pressing again sooner would close the menu.
    if (Date.now() - (c.state.seasonPressAt || 0) < 2000) return {};
    const toggle = q('[data-uia="dropdown-toggle"]', selector) || byText(/season/i, selector);
    const item = qa('[data-uia="dropdown-menu-item"], .dropdown-menu li, [role="option"], [role="menuitem"]').find(el => seasonRe.test(text(el)) && visible(el));
    if (item && tries('seasonPick', 3)) { c.press(item); c.state.seasonPressAt = Date.now(); return {}; }
    if (toggle && toggle.getAttribute('aria-expanded') !== 'true' && tries('seasonOpen', 4)) { c.press(toggle); c.state.seasonPressAt = Date.now(); return {}; }
    if (tries('seasonWait', 10)) return {}; // menu open but no match yet; then give up and pick from this season
  }
  const cards = qa('[data-uia="titleCard--container"], .titleCardList--container', selector);
  const target = cards.find(card => text(q('.titleCard-title_index', card) || { innerText: '' }) === String(params.episode)) || cards[params.episode - 1];
  if (target && tries('episodeClick', 3)) click(q('.titleCard-imageWrapper, [data-uia="titleCard-playIcon"]', target) || target);
  return {};
};
