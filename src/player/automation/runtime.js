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
          border:0;background:rgba(30,30,32,.72);color:#fff;font:600 20px/38px -apple-system,system-ui;cursor:pointer;
          backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 18px rgba(0,0,0,.35);transition:opacity .4s}
        #__union_close:hover{background:rgba(60,60,64,.9)}
        #__union_close.__idle{opacity:0}
        #__union_veil{position:fixed;inset:0;z-index:2147483646;background:#000;display:flex;flex-direction:column;align-items:center;pointer-events:none;
          justify-content:center;gap:18px;color:#f5f5f7;font:500 17px -apple-system,system-ui;transition:opacity .5s}
        #__union_veil.__gone{opacity:0;pointer-events:none}
        #__union_veil .__spin{width:44px;height:44px;border-radius:50%;border:3px solid rgba(255,255,255,.18);border-top-color:#fff;animation:__uspin 1s linear infinite}
        #__union_veil small{color:#a1a1a6;font-size:13px}
        @keyframes __uspin{to{transform:rotate(360deg)}}`;
      document.documentElement.appendChild(style);
      const btn = document.createElement('button');
      btn.id = '__union_close'; btn.textContent = '✕'; btn.title = 'Back to The Union (Esc)';
      btn.addEventListener('click', e => { e.stopPropagation(); report('close'); }, true);
      document.body.appendChild(btn);
      let idle;
      const wake = () => { btn.classList.remove('__idle'); clearTimeout(idle); idle = setTimeout(() => btn.classList.add('__idle'), 2500); };
      document.addEventListener('mousemove', wake, true); wake();
    }
    if (params.mode !== 'login' && !state.veilDone && !document.getElementById('__union_veil')) {
      const veil = document.createElement('div');
      veil.id = '__union_veil';
      veil.innerHTML = `<div class="__spin"></div><div>Starting ${params.title ? params.title.replace(/</g, '&lt;') : 'playback'}${params.season ? ` · S${params.season} E${params.episode}` : ''}…</div><small>${params.serviceName || ''}</small>`;
      document.body.appendChild(veil);
    }
  }
  function lift(reason) {
    state.veilDone = true;
    const v = document.getElementById('__union_veil');
    if (v) { v.classList.add('__gone'); setTimeout(() => v.remove(), 600); }
    if (reason) report('veil', { reason });
  }

  const ctx = { params, state, report, once, tries, navTries, press, q, qa, visible, text, label, byText, click, bodyText, video, isPlaying, lift, location: window.location };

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
        return;
      }
      // Some players load paused (autoplay rules); nudge them once the video is ready.
      const v = video();
      if (v && v.paused && v.readyState >= 2 && params.mode !== 'login' && tries('nudge', 6)) v.play?.().catch(() => {});
      if (!state.veilDone && Date.now() - state.startedAt > 30000) { lift('timeout'); once('timeout', () => report('timeout')); }
    } catch (e) { once('crash:' + e.message, () => report('debug', { message: String(e && e.message) })); }
  }

  state.timer = setInterval(tick, 700);
  tick();
};
