// Shared runtime injected into the streaming page (runs in the page, NOT in Node).
// It draws our overlay (close button + "Starting…" spinner), then runs the service recipe
// in a gentle loop: detect login → pick profile → open the episode → press Play → skip intros.
// It talks back to the app by printing "__UNION__{json}" to the console, which main.js listens for.
// This function is stringified, so it must not use anything from outside its own body.
module.exports = function unionRuntime(params, recipe) {
  if (window.__union && window.__union.version === params.version) { window.__union.params = params; return; }
  if (window.__union && window.__union.timer) clearInterval(window.__union.timer);

  const state = { version: params.version, params, reported: {}, attempts: {}, startedAt: Date.now(), playingSince: 0, timer: null };
  window.__union = state;

  // Messages go out as console lines. Some sites (SonyLIV) replace console.log with an empty
  // function, so log through a hidden blank iframe's own, untouched console instead.
  let channel = null;
  const sendLine = line => {
    try {
      if (!channel || !channel.frame.isConnected) {
        const frame = document.createElement('iframe');
        frame.id = '__union_log'; frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
        frame.style.cssText = 'display:none!important';
        document.documentElement.appendChild(frame);
        const c = frame.contentWindow.console;
        channel = { frame, log: c.log.bind(c) };
      }
      channel.log(line);
    } catch { console.log(line); }
  };
  const report = (type, data = {}) => sendLine('__UNION__' + JSON.stringify({ type, ...data }));
  const once = (key, fn) => { if (!state.reported[key]) { state.reported[key] = true; fn(); } };
  const tries = (key, max) => { state.attempts[key] = (state.attempts[key] || 0) + 1; return state.attempts[key] <= max; };
  // Like tries(), but survives page reloads (for steps that navigate), so a site that keeps
  // bouncing us can never cause an endless reload loop.
  const navTries = (key, max) => {
    const k = `__union_nav_${params.version}_${key}`;
    let n = 0; try { n = Number(sessionStorage.getItem(k) || 0) + 1; sessionStorage.setItem(k, String(n)); } catch { n = max + 1; }
    return n <= max;
  };
  const q = (sel, root = document) => { try { return root.querySelector(sel); } catch { return null; } };
  const qa = (sel, root = document) => { try { return [...root.querySelectorAll(sel)]; } catch { return []; } };
  const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const text = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const label = el => [el?.getAttribute?.('aria-label'), el?.getAttribute?.('title'), el?.getAttribute?.('data-testid'), text(el)].filter(Boolean).join(' ');
  const CLICKABLE = 'button, a, [role="button"], [role="link"], [tabindex="0"], [data-testid], [data-uia]';
  const byText = (re, root = document, sel = CLICKABLE) => qa(sel, root).filter(el => visible(el) && re.test(label(el))).sort((a, b) => text(a).length - text(b).length)[0] || null;
  // ---------- never play the wrong thing ----------
  // A service's link can be stale: the site then lands on its home page, whose banner has its own
  // "Watch now". So we only click when the page is the title you picked: its name (page title,
  // headings, address), or the exact page we opened (JustWatch's link), or after a click of ours
  // on such a page. Once you click or type on the page yourself, we stop clicking altogether.
  const flagKey = k => `__union_${params.version}_${k}`;
  const getFlag = k => { try { return sessionStorage.getItem(flagKey(k)) === '1'; } catch { return false; } };
  const setFlag = k => { try { sessionStorage.setItem(flagKey(k), '1'); } catch { /* storage blocked */ } };
  // "Chicago P.D." = "Chicago PD", "Grey's" = "Greys", "Pokémon" = "Pokemon", "&" = "and".
  const norm = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const has = (hay, w) => ` ${hay} `.includes(` ${w} `) || (w.length >= 6 && hay.replace(/ /g, '').includes(w.replace(/ /g, '')));
  const wanted = norm(params.mode === 'play' ? params.title : '').replace(/^(the|a|an) /, '');
  const titleOnPage = () => {
    if (!wanted) return true;
    const metas = ['og:title', 'twitter:title'].map(n => q(`meta[property="${n}"], meta[name="${n}"]`)?.content);
    let path = location.pathname; try { path = decodeURIComponent(path); } catch { /* keep raw */ }
    const hay = [document.title, ...metas, ...qa('h1, h2').slice(0, 6).map(text), path.replace(/[-_/.]+/g, ' ')].map(norm).join(' | ');
    return has(hay, wanted);
  };
  const strip = u => { try { const x = new URL(u, location.href); return x.origin + x.pathname.replace(/\/$/, ''); } catch { return u; } };
  const onOpenedPage = () => !params.fromSearch && params.url && strip(location.href) === strip(params.url);
  const looksMissing = () => /no longer available|not available (right now|any ?more)|content (is )?(currently )?unavailable|page (could not be|not) found|this title is not available|we can.t find (that|this) page/i.test(document.body?.innerText?.slice(0, 4000) || '');
  const tookOver = () => getFlag('takeover');
  const allowed = () => {
    if (params.mode !== 'play') return params.mode !== 'login';
    if (tookOver()) return false;
    if (getFlag('trusted') || titleOnPage()) return true;
    return onOpenedPage() && !looksMissing();
  };
  // You clicked or typed on the page (not us): it's yours now.
  if (!window.__unionTakeoverHooked) {
    window.__unionTakeoverHooked = true;
    const ours = () => Date.now() - (window.__unionTapAt || 0) < 1500; // the app's own "real" click
    const mine = e => {
      if (!e.isTrusted || ours() || (e.type === 'keydown' && e.key === 'Escape')) return;
      if (!tookOver()) { setFlag('takeover'); report('debug', { message: 'you took over: no more automatic clicks' }); }
    };
    document.addEventListener('pointerdown', mine, true);
    document.addEventListener('keydown', mine, true);
  }

  const rawClick = el => {
    if (!el || params.mode === 'login') return false; // "Log in" mode: watch only, never click

    el.scrollIntoView?.({ block: 'center' });
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    el.click();
    return true;
  };
  // The thing being clicked is itself your title (a search result tile, its link or poster).
  const elementIsTitle = el => {
    if (!wanted || !el) return false;
    const box = el.closest?.('a, [role="link"], li, article, [class*="card" i], [class*="tile" i]') || el;
    const bits = [label(el), label(box), box.getAttribute?.('href'), ...qa('img', box).slice(0, 2).map(i => i.alt)];
    return has(norm(bits.join(' ')), wanted);
  };
  const click = el => {
    if (!el || !(allowed() || (!tookOver() && elementIsTitle(el)))) return false;
    if (params.mode === 'play') setFlag('trusted'); // we clicked on the right page: what follows is ours
    return rawClick(el);
  };
  // press(): a REAL mouse click. Some players (Apple TV) ignore script clicks for Play,
  // so we tell the app where the button is and it sends genuine mouse input there.
  const rawPress = el => {
    if (!el || params.mode === 'login') return false;
    el.scrollIntoView?.({ block: 'center' });
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return rawClick(el);
    window.__unionTapAt = Date.now();
    report('tap', { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
    return true;
  };
  const press = el => {
    if (!el || !(allowed() || (!tookOver() && elementIsTitle(el)))) return false;
    if (params.mode === 'play') setFlag('trusted');
    return rawPress(el);
  };
  const bodyText = () => (document.body?.innerText || '').slice(0, 20000);
  const video = () => qa('video').filter(v => v.readyState > 0 || v.currentTime > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight))[0] || qa('video')[0] || null;
  const isPlaying = () => { const v = video(); return Boolean(v && !v.paused && v.currentTime > 0.5 && v.readyState >= 2); };

  // ---------- overlay ----------
  function overlay() {
    if (!document.body) return;
    // The "Starting…" screen, Cancel and ✕ are drawn by the app over the page (playerWindow.js);
    // here we only tell it when the mouse moves, so the ✕ shows up again.
    if (!window.__unionWakeHooked) {
      window.__unionWakeHooked = true;
      let lastWake = 0;
      document.addEventListener('mousemove', () => { const now = Date.now(); if (now - lastWake > 700) { lastWake = now; report('wake'); } }, true);
    }
  }
  // "Stop covering the page": the video plays, or the page needs you (sign-in, profile, an error).
  function lift(reason) {
    state.veilDone = true;
    if (reason) once('veil:' + reason, () => report('veil', { reason }));
  }

  // Reads "S2:E3", "Season 1, Ep. 3", "Season 1 Episode 1"… → { season, episode, name }.
  const parseEpisode = (textIn) => {
    const t = (textIn || '').replace(/\s+/g, ' ');
    const m = t.match(/\bS(?:eason)?\s*(\d{1,2})\s*[:,·.\-]?\s*E(?:p(?:isode)?\.?)?\s*(\d{1,3})\b\s*[:·\-–]?\s*(.*)/i) ||
              t.match(/\bSeason\s*(\d{1,2})\D{1,12}Episode\s*(\d{1,3})\b\s*[:·\-–]?\s*(.*)/i);
    if (!m) return null;
    let name = (m[3] || '').split(/\s[|–-]\s|\n/)[0].trim().slice(0, 80);
    if (/^(netflix|prime video|amazon|jiohotstar|hotstar|disney\+?( hotstar)?|apple tv\+?|watch( now)?)$/i.test(name)) name = ''; // page-title suffixes, not episode names
    return { season: Number(m[1]), episode: Number(m[2]), name: name || null };
  };
  // Watch progress for Continue Watching: every 10s while playing (and once when it ends), report
  // which episode is on + position. The recipe may set state.nowPlaying from the service's own data
  // (Netflix); otherwise we read the episode from the page.
  const findEpisodeOnPage = () => parseEpisode(document.title) || parseEpisode(q('meta[property="og:title"]')?.content) ||
    parseEpisode(qa('[class*="title" i], [data-testid*="title" i], h1, h2, h3, h4').filter(visible).map(text).join(' | '));
  const trackProgress = (ended = false) => {
    if (params.mode === 'login' || !params.tmdb || !state.playingSince) return;
    if (!ended && Date.now() - (state.lastProgress || 0) < 10000) return;
    let ep = state.nowPlaying;
    if (!ep && params.tmdb.type === 'tv') {
      ep = findEpisodeOnPage();
      if (ep) state.nowPlaying = ep;
      // Some players only show the episode title with their controls: nudge the mouse at ~3s, 9s, 15s.
      const since = Date.now() - state.playingSince, slot = Math.floor(since / 6000);
      if (!ep && since > 2500 && slot < 3 && state.lastHoverSlot !== slot) {
        state.lastHoverSlot = slot;
        report('hover', { x: Math.round(innerWidth / 2 + (slot % 2 ? 40 : -40)), y: Math.round(innerHeight / 2) });
        return; // try again on the next tick, after the controls appear
      }
    }
    const v = video();
    const pb = state.playback || (v && Number.isFinite(v.duration) && v.duration > 0 ? { t: v.currentTime, d: v.duration } : null);
    state.lastProgress = Date.now();
    report('progress', { ...(ep || {}), t: pb ? Math.round(pb.t) : null, d: pb ? Math.round(pb.d) : null, ended, url: location.href });
  };

  // "Who's watching?" — pick the profile set in Settings for this service. Never guesses:
  // with no name set (or no match) it clicks nothing and asks the user. Never touches
  // add/new/create/edit/manage tiles (picking "Add profile" once created a new JioHotstar user).
  const NOT_A_PROFILE = /\b(add|new|create|edit|manage|delete|remove|settings|account|sign ?out|log ?out|help|switch)\b|\+/i;
  const pickProfile = (els) => {
    state.profileAt = Date.now();
    const options = els.filter(e => visible(e) && !e.closest('[id^="__union"]') && !NOT_A_PROFILE.test(label(e)) && /\w/.test(text(e)) && text(e).length <= 30);
    const names = [...new Set(options.map(text))];
    if (names.length) once('profiles:' + names.join('|'), () => report('profiles', { names }));
    const want = (params.profile || '').trim().toLowerCase();
    const match = want && (options.find(e => text(e).toLowerCase() === want) || options.find(e => text(e).toLowerCase().startsWith(want)));
    if (!match) {
      lift('profile');
      once('profile-needed', () => report('profile-needed', { names, wanted: params.profile || null }));
      return false;
    }
    state.profileAt = Date.now(); // a profile screen isn't the title page: don't count it as "not found"
    if (!tookOver() && tries('profile', 3)) rawPress(match);
    return true;
  };

  const ctx = { params, state, report, once, tries, navTries, press, parseEpisode, pickProfile, q, qa, visible, text, label, byText, click, bodyText, video, isPlaying, lift, location: window.location,
    trust: () => setFlag('trusted'), tookOver, titleOnPage, elementIsTitle, norm, wanted };

  function tick() {
    try {
      overlay();
      const r = recipe(ctx) || {};
      if (r.login) { state.sawLogin = true; lift('login'); once('login:' + location.pathname, () => report('login')); return; }
      if (state.sawLogin && document.readyState === 'complete') once('logged-in', () => report('logged-in'));
      if (r.error) { lift('error'); once('error:' + r.error, () => report('error', { kind: r.error, detail: r.detail || '' })); return; }
      // Not your title? Something else playing (a home-page banner), the page says it's gone, or
      // 12 s on pages that aren't it: stop and tell the app, which tries your next service.
      if (params.mode === 'play' && !tookOver()) {
        const ours = getFlag('trusted') || titleOnPage() || onOpenedPage();
        const profile = Date.now() - (state.profileAt || 0) < 15000;
        if (!ours && !profile) state.offSince = state.offSince || Date.now(); else state.offSince = 0;
        const wrongVideo = isPlaying() && !state.playingSince && !ours;
        const gone = looksMissing() && Date.now() - state.startedAt > 3000;
        // Sent to another show's or film's own page (e.g. The Mentalist's link → an "Adhu Idhu Yedhu"
        // episode): that's clearly not it, so 3 s is enough. Other pages get 12 s to show the title.
        const otherTitlePage = /\/(shows?|movies?|series|title|detail|watch)\//i.test(location.pathname) && document.title.length > 3;
        const offFor = state.offSince ? Date.now() - state.offSince : 0;
        if (wrongVideo || gone || offFor > (otherTitlePage ? 3000 : 12000)) {
          if (wrongVideo) { try { video()?.pause(); } catch { /* fine */ } }
          lift('error');
          once('not-found', () => report('error', { kind: 'not-found', detail: wrongVideo ? 'something else started playing' : gone ? 'the page says it isn’t available' : 'the title’s page never came up', url: location.href }));
          return;
        }
      }
      if (isPlaying()) {
        if (!state.playingSince) state.playingSince = Date.now();
        lift();
        once('playing', () => report('playing', { url: location.href }));
        trackProgress();
        return;
      }
      const v = video();
      // Finished an episode/movie: one final report so the app can move on (or drop a finished show).
      if (v && v.ended && state.playingSince) once(`ended:${state.nowPlaying?.season}x${state.nowPlaying?.episode}`, () => trackProgress(true));
      // Some players load paused (autoplay rules); nudge them once the video is ready. Only before
      // playback has ever started: after that, a paused video means *you* paused it, so leave it alone.
      if (v && v.paused && v.readyState >= 2 && !state.playingSince && params.mode !== 'login' && allowed() && tries('nudge', 6)) v.play?.().catch(() => {}); // only on your title's page
      if (!state.veilDone && Date.now() - state.startedAt > 30000) { lift('timeout'); once('timeout', () => report('timeout')); }
    } catch (e) { once('crash:' + e.message, () => report('debug', { message: String(e && e.message) })); }
  }

  state.timer = setInterval(tick, 700);
  tick();
};
