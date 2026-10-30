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

  const report = (type, data = {}) => console.log('__UNION__' + JSON.stringify({ type, ...data }));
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
  const click = el => {
    if (!el || params.mode === 'login') return false; // "Log in" mode: watch only, never click

    el.scrollIntoView?.({ block: 'center' });
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    el.click();
    return true;
  };
  // press(): a REAL mouse click. Some players (Apple TV) ignore script clicks for Play,
  // so we tell the app where the button is and it sends genuine mouse input there.
  const press = el => {
    if (!el || params.mode === 'login') return false;
    el.scrollIntoView?.({ block: 'center' });
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return click(el);
    report('tap', { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
    return true;
  };
  const bodyText = () => (document.body?.innerText || '').slice(0, 20000);
  const video = () => qa('video').filter(v => v.readyState > 0 || v.currentTime > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight))[0] || qa('video')[0] || null;
  const isPlaying = () => { const v = video(); return Boolean(v && !v.paused && v.currentTime > 0.5 && v.readyState >= 2); };

  // ---------- overlay ----------
  function overlay() {
    if (!document.body) return;
    if (!document.getElementById('__union_close')) {
      const style = document.createElement('style');
      style.id = '__union_style';
      style.textContent = `
        #__union_close{position:fixed;top:18px;left:18px;z-index:2147483647;width:38px;height:38px;border-radius:50%;
          border:0;background:rgba(30,30,32,.72);color:#fff;font:600 20px/38px -apple-system,"Segoe UI",system-ui;cursor:pointer;
          backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 18px rgba(0,0,0,.35);transition:opacity .4s}
        #__union_close:hover{background:rgba(60,60,64,.9)}
        #__union_close.__idle{opacity:0}
        #__union_veil{position:fixed;inset:0;z-index:2147483646;background:#000;display:flex;flex-direction:column;align-items:center;pointer-events:none;
          justify-content:center;gap:18px;color:#f5f5f7;font:500 17px -apple-system,"Segoe UI",system-ui;transition:opacity .5s}
        #__union_veil.__gone{opacity:0;pointer-events:none}
        #__union_veil .__spin{width:44px;height:44px;border-radius:50%;border:3px solid rgba(255,255,255,.18);border-top-color:#fff;animation:__uspin 1s linear infinite}
        #__union_veil small{color:#a1a1a6;font-size:13px}
        #__union_cancel{pointer-events:auto;margin-top:8px;height:40px;padding:0 28px;border:0;border-radius:999px;background:#fff;color:#000;
          font:600 15px -apple-system,"Segoe UI",system-ui;cursor:pointer;transition:transform .15s}
        #__union_cancel:hover{transform:scale(1.04)}
        #__union_cancel:active{transform:scale(.97)}
        @keyframes __uspin{to{transform:rotate(360deg)}}`;
      document.documentElement.appendChild(style);
      const btn = document.createElement('button');
      btn.id = '__union_close'; btn.textContent = '✕'; btn.title = 'Back to Union (Esc)';
      btn.addEventListener('click', e => { e.stopPropagation(); report('close'); }, true);
      document.body.appendChild(btn);
      let idle;
      const wake = () => { btn.classList.remove('__idle'); clearTimeout(idle); idle = setTimeout(() => btn.classList.add('__idle'), 2500); };
      document.addEventListener('mousemove', wake, true); wake();
    }
    if (params.mode !== 'login' && !state.veilDone && !document.getElementById('__union_veil')) {
      const veil = document.createElement('div');
      veil.id = '__union_veil';
      const vpnLine = params.vpnCountry ? ` · via NordVPN (${params.vpnCountry})` : '';
      veil.innerHTML = `<div class="__spin"></div><div>Starting ${params.title ? params.title.replace(/</g, '&lt;') : 'playback'}${params.season ? ` · S${params.season} E${params.episode}` : ''}…</div><small>${params.serviceName || ''}${vpnLine}</small><button id="__union_cancel">Cancel</button>`;
      document.body.appendChild(veil);
      // Cancel: stop loading and go back to Union (Automatic VPN turns itself off too).
      veil.querySelector('#__union_cancel').addEventListener('click', e => { e.stopPropagation(); report('cancel'); }, true);
    }
  }
  function lift(reason) {
    state.veilDone = true;
    const v = document.getElementById('__union_veil');
    if (v) { v.classList.add('__gone'); setTimeout(() => v.remove(), 600); }
    if (reason) report('veil', { reason });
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
    if (tries('profile', 3)) press(match);
    return true;
  };

  const ctx = { params, state, report, once, tries, navTries, press, parseEpisode, pickProfile, q, qa, visible, text, label, byText, click, bodyText, video, isPlaying, lift, location: window.location };

  function tick() {
    try {
      overlay();
      const r = recipe(ctx) || {};
      if (r.login) { state.sawLogin = true; lift('login'); once('login:' + location.pathname, () => report('login')); return; }
      if (state.sawLogin && document.readyState === 'complete') once('logged-in', () => report('logged-in'));
      if (r.error) { lift('error'); once('error:' + r.error, () => report('error', { kind: r.error, detail: r.detail || '' })); return; }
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
      if (v && v.paused && v.readyState >= 2 && !state.playingSince && params.mode !== 'login' && tries('nudge', 6)) v.play?.().catch(() => {});
      if (!state.veilDone && Date.now() - state.startedAt > 30000) { lift('timeout'); once('timeout', () => report('timeout')); }
    } catch (e) { once('crash:' + e.message, () => report('debug', { message: String(e && e.message) })); }
  }

  state.timer = setInterval(tick, 700);
  tick();
};
