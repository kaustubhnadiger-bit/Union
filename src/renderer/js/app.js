// App shell: router, theme, top-nav state, search box, player events.
window.App = (() => {
  const { h, toast, flag, countryName, state } = U;
  const view = document.getElementById('view');

  // ---------- theme ----------
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme(choice = state.settings?.theme || 'system') {
    const mode = choice === 'system' ? (media.matches ? 'dark' : 'light') : choice;
    document.documentElement.dataset.theme = mode;
  }
  media.addEventListener('change', () => applyTheme()); // theme is chosen in Settings → Appearance

  // ---------- nav chrome ----------
  // The country pill only shows while a VPN is on (Union's switch, or a VPN app that moved you
  // abroad); it pops out of the VPN switch. See .vpn-group.show-country in app.css.
  function renderRegion() {
    const pill = document.getElementById('regionPill');
    const vpnState = window.V?.status();
    const home = state.settings?.homeCountry;
    const detected = state.region?.country;
    const c = vpnState?.on ? vpnState.country : detected;
    const show = Boolean(vpnState?.on || (detected && home && detected !== home));
    pill.replaceChildren(...(c ? [flag(c), h('span.pill-name', {}, countryName(c)), h('span.pill-code', {}, c)] : []));
    pill.title = c ? `You appear to be in ${countryName(c)}${state.region?.city ? ` (${state.region.city})` : ''}. Click to re-check.` : '';
    pill.setAttribute('aria-hidden', String(!show));
    document.getElementById('vpnGroup').classList.toggle('show-country', show);
  }
  document.getElementById('regionPill').addEventListener('click', async () => {
    const r = await union.region.detect(true);
    U.set({ region: r }); toast(r.country ? `You appear to be in ${flag(r.country)} ${countryName(r.country)}` : 'Couldn’t detect your country');
  });

  async function refreshChrome() {
    const s = await union.settings.get();
    U.set({ settings: s });
    try {
      const live = await union.live.list();
      const liveTab = document.getElementById('liveTab');
      const hadDot = Boolean(liveTab.querySelector('.dot'));
      if (live.live.length && !hadDot) liveTab.replaceChildren(C.liveDot(), 'Live'); // same pulse clock as "Live Now"
      else if (!live.live.length && hadDot) liveTab.replaceChildren('Live');
    } catch { /* offline */ }
  }

  // ⚙︎ opens Settings; pressing it again goes back to the page you were on.
  let lastPage = '#/home';
  let pendingSection = null;
  function openSettings(section) {
    pendingSection = section || null;
    if (location.hash.startsWith('#/settings')) { if (section) scrollToSection(); return; }
    location.hash = '#/settings';
  }
  function scrollToSection() {
    if (!pendingSection) return;
    const el = document.getElementById(`set-${pendingSection}`);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); pendingSection = null; }
  }
  document.getElementById('settingsBtn').addEventListener('click', () => {
    if (location.hash.startsWith('#/settings')) location.hash = lastPage;
    else openSettings();
  });

  function markTab(hash) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', hash.startsWith(t.dataset.route)));
  }

  // ---------- router ----------
  async function route() {
    const hash = location.hash || '#/home';
    const [, name, a, b] = hash.split('?')[0].split('/');
    markTab(hash);
    document.getElementById('settingsBtn').classList.toggle('active', name === 'settings');
    if (name !== 'settings') lastPage = hash;
    // Leaving search (but not to a title opened from it) empties the box, so it never shows a stale query.
    if (name !== 'search' && name !== 'title') document.getElementById('searchInput').value = '';
    window.scrollTo(0, 0);
    try {
      if (name === 'home') await Views.home(view);
      else if (name === 'browse') await Views.browse(view, a || 'all');
      else if (name === 'search') {
        const q = new URLSearchParams(hash.split('?')[1]).get('q') || '';
        await Views.search(view, q);
      } else if (name === 'title') await Views.details(view, a, Number(b));
      else if (name === 'live') await Views.live(view);
      else if (name === 'list') await Views.mylist(view);
      else if (name === 'settings') { await Views.settings(view); setTimeout(scrollToSection, 50); }
      else location.hash = '#/home';
    } catch (e) {
      view.replaceChildren(h('div.state', {}, h('h3', {}, 'Something went wrong'), e.message));
    }
  }
  window.addEventListener('hashchange', route);
  document.addEventListener('click', e => {
    const r = e.target.closest('[data-route]');
    if (!r) return;
    // Pressing the tab you're already on scrolls back to the top (a new tab starts at the top anyway).
    if (location.hash === r.dataset.route) window.scrollTo({ top: 0, behavior: 'smooth' });
    else location.hash = r.dataset.route;
  });

  // ---------- search ----------
  const input = document.getElementById('searchInput');
  const go = U.debounce(() => {
    const q = input.value.trim();
    if (q.length >= 2) location.hash = `#/search?q=${encodeURIComponent(q)}`;
  }, 300);
  input.addEventListener('input', go);
  input.addEventListener('keydown', e => { if (e.key === 'Escape') { input.value = ''; input.blur(); } });
  document.body.classList.add(U.isMac ? 'mac' : 'win'); // CSS: where the window buttons sit (Linux = like Windows)
  // ⌘F on Mac, Ctrl+F on Windows and Linux (and / anywhere) focuses search.
  document.addEventListener('keydown', e => { if (((U.isMac ? e.metaKey : e.ctrlKey) && e.key === 'f') || (e.key === '/' && document.activeElement !== input)) { e.preventDefault(); input.focus(); } });

  // ---------- filters ----------
  document.getElementById('filterBtn').addEventListener('click', F.open);
  document.getElementById('scrim').addEventListener('click', F.close);

  // ---------- player events ----------
  union.play.onEvent(evt => {
    const name = C.provider(evt.service)?.name || evt.service;
    switch (evt.type) {
      case 'login': toast(`Log in to ${name} once in the player window. Union will remember it.`, { ms: 7000 }); break;
      case 'logged-in': toast(`Signed in to ${name} ✓`); break;
      case 'checking-signin': toast(`Checking you're signed in to ${name}…`, { ms: 4000 }); break;
      case 'google-signin': toast(`Google doesn’t allow signing in inside apps. Log in to ${name} with your phone number or email instead${evt.service === 'fancode' ? ' (FanCode sends you an OTP)' : ''}.`, { ms: 9000 }); break;
      case 'finished-title': toast(`You finished ${evt.title}. Removed from Continue Watching.`, { ms: 5000 }); break;
      case 'profile-needed': toast(evt.wanted
        ? `No ${name} profile called “${evt.wanted}”. Pick yours on screen, then fix it in Settings → Services.`
        : `Pick your ${name} profile on screen. Set it in Settings → Services and it'll be picked automatically next time.`, { ms: 8000 }); break;
      case 'playing': toast(`Playing on ${name}. Esc or ✕ brings you back.`, { ms: 3000 }); break;
      case 'timeout': toast(`${name} didn't start by itself. Press Play on the page; you're still in Union.`, { ms: 7000 }); break;
      case 'switched': toast(`${evt.title} ${evt.why === 'subscription' ? 'isn’t in your' : 'isn’t on'} ${C.provider(evt.from)?.name || evt.from}${evt.why === 'subscription' ? ' plan' : ' right now'}. Opening ${name}…`, { ms: 6000 }); break;
      case 'not-anywhere': U.modal({ title: `Couldn’t find ${evt.title}`, body: `${C.provider(evt.service)?.name || evt.service} ${evt.why === 'subscription' ? 'has' : 'doesn’t have'} ${evt.title}${evt.why === 'subscription' ? ' only on a higher plan' : ' right now'}${evt.reason === 'signin' ? ', and you’re not signed in to the other services that list it.' : ', and none of your other services list it.'}`, actions: [{ label: 'OK', primary: true }] }); break;
      case 'error': {
        if (evt.kind === 'not-found') break; // Union moves on to your next service (see 'switched')
        const msgs = {
          vpn: `${name} blocked playback because it detected a VPN/proxy. Turn the VPN off or try another service.`,
          drm: `${name} refused this app's video player. Netflix, Prime Video and Apple TV only play in the castLabs-signed build (npm run dist after the EVS signup).`,
          playback: `${name} couldn't start the video${evt.detail ? ` ("${evt.detail}")` : ''}. Netflix, Prime Video and Apple TV need the castLabs-signed build (npm run dist after the EVS signup).`,
          region: `${name} says this isn't available in your current country.`,
          subscription: `${name} needs a subscription or pass for this.`,
          network: `Couldn't load ${name}: ${evt.detail}`,
          crash: `The player crashed (${evt.detail}).`,
        };
        U.modal({ title: 'Playback problem', body: msgs[evt.kind] || `${name}: ${evt.detail || 'Something went wrong.'}`, actions: [{ label: 'OK', primary: true }] });
        break;
      }
      case 'closed': refreshChrome(); break;
      case 'debug': console.debug('[player]', evt); break;
    }
  });

  // ---------- boot ----------
  // ---------- no internet ----------
  // Everything is replaced by a grey "Not connected to the internet" and a Refresh button. Checked
  // when the system says the connection dropped, at launch, and every 5 s while offline; back online
  // = the page reloads itself.
  const offlineEl = h('div.offline', { role: 'alert', 'aria-live': 'assertive' },
    h('div.offline-drag'),
    h('div.offline-mark', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2 8.5a15 15 0 0 1 20 0"/><path d="M5.5 12a10 10 0 0 1 13 0"/><path d="M9 15.5a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r=".9" fill="currentColor"/><path d="M3 3l18 18"/></svg>' }),
    h('div.offline-text', {}, 'Not connected to the internet'),
    h('div.offline-hint', {}, 'Union needs the internet to find shows and play them.'),
    h('button.btn.btn-primary.offline-refresh', { onclick: () => checkOnline(true) }, 'Refresh'));
  let offline = false, offlineTimer = null;
  function showOffline(on) {
    if (on === offline) return;
    offline = on;
    if (on) { document.body.append(offlineEl); document.body.classList.add('is-offline'); offlineTimer = setInterval(() => checkOnline(false), 5000); }
    else { clearInterval(offlineTimer); offlineEl.remove(); document.body.classList.remove('is-offline'); union.health.reset().catch(() => {}); route(); } // fresh content; forget the failures from while offline
  }
  async function checkOnline(fromButton) {
    const btn = offlineEl.querySelector('.offline-refresh');
    if (fromButton) { btn.disabled = true; btn.textContent = 'Checking…'; }
    const ok = navigator.onLine && await union.app.online().catch(() => false);
    if (fromButton) { btn.disabled = false; btn.textContent = 'Refresh'; if (!ok) offlineEl.querySelector('.offline-text').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }], { duration: 300 }); }
    showOffline(!ok);
    return ok;
  }
  window.addEventListener('offline', () => showOffline(true));
  window.addEventListener('online', () => checkOnline(false));
  checkOnline(false);

  // ---------- service down ----------
  // A strip of caution tape along the bottom while a service Union relies on is down (calendars,
  // live data, the movie and show catalogue), naming it and what Union is doing about it. Gone
  // as soon as the service answers again.
  const tapeEl = h('div.svc-tape', { role: 'status', 'aria-live': 'polite' }, h('div.svc-tape-text', { 'aria-hidden': 'true' }));
  function showServiceTape(list) {
    if (!list?.length) { tapeEl.remove(); document.body.classList.remove('has-svc-tape'); return; }
    const parts = list.map(x => `${x.label} is down${x.detail ? ` — ${x.detail}` : ''}`);
    const words = `CAUTION!  ${parts.join('  ·  ')}  ·  `;
    tapeEl.firstChild.textContent = words.repeat(Math.max(4, Math.ceil(240 / words.length)) * 2); // twice over: the scroll loops at 50 %
    tapeEl.setAttribute('aria-label', `Service problem: ${parts.join('. ')}.`);
    tapeEl.title = parts.join('\n');
    if (!tapeEl.isConnected) document.body.append(tapeEl);
    document.body.classList.add('has-svc-tape');
  }
  union.health.onChanged(showServiceTape);
  union.health.get().then(showServiceTape).catch(() => {});

  async function boot() {
    const [settings, providers, filterOptions] = await Promise.all([union.settings.get(), union.providers(), union.catalog.filters().catch(() => ({ genres: [] }))]);
    U.set({ settings, providers, filterOptions, filters: { ...F.DEFAULT } });
    applyTheme(settings.theme);
    TV.apply(settings.tvMode);
    // Fresh install: splash screen, then the setup (services, country, sign-ins, VPN, look).
    const setup = await union.app.setup().catch(() => ({ needed: false }));
    if (setup.needed) {
      document.body.classList.add('first-run');
      union.region.detect(false).then(r => U.set({ region: r })).catch(() => {});
      await Setup.splash();
      await Setup.run(setup, { applyTheme });
      document.body.classList.remove('first-run');
      U.set({ settings: await union.settings.get() });
    }
    U.subscribe(renderRegion);
    renderRegion();
    union.region.onChange(r => U.set({ region: r }));
    union.region.detect(false).then(r => U.set({ region: r })).catch(() => {});
    union.engine.onChange(e => { U.set({ engine: e }); if (!e.ready) toast(`Playback engine problem: ${e.error || 'Widevine not ready'}`, { error: true }); });
    refreshChrome();
    setInterval(refreshChrome, 60000);
    F.updateCount();
    route();
  }
  boot();

  return { applyTheme, refreshChrome, route, openSettings, renderRegion };
})();
