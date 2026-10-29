Views.settings = async function settingsView(root) {
  const { h, toast, flag, countryName, state } = U;
  const s = await union.settings.get();
  U.set({ settings: s });
  const save = async patch => { const next = await union.settings.set(patch); U.set({ settings: next }); return next; };
  const COUNTRIES = ['IN', 'US', 'GB', 'CA', 'AU', 'DE', 'FR', 'JP', 'SG', 'AE', 'NL'];

  // ---- playback engine ----
  const engineBox = h('div');
  const renderEngine = async () => {
    const e = await union.engine.status();
    const comps = Object.entries(e.status || {});
    engineBox.replaceChildren(
      h('div.status-line', {}, h(`span.status-dot.${e.ready ? 'ok' : e.error ? 'bad' : ''}`), e.ready ? 'Widevine ready' : e.error ? `Not ready: ${e.error}` : 'Starting… (first launch downloads the Widevine CDM)'),
      ...comps.map(([k, v]) => h('div', { style: { color: 'var(--text-2)', fontSize: '12.5px' } }, `${v.title || k}: ${v.status}${v.version ? ` · v${v.version}` : ''}`)));
  };
  renderEngine();

  // ---- TMDB ----
  const tokenInput = h('input.input', { type: 'password', placeholder: s.hasToken ? `Saved (${s.tokenPreview}). Paste a new one to replace` : 'Paste your TMDB Read Access Token (eyJ…)' });
  const tmdbStatus = h('div.status-line', {}, h('span.status-dot'), 'Not tested');
  const testTmdb = async () => {
    try { await union.settings.testTmdb(); tmdbStatus.replaceChildren(h('span.status-dot.ok'), 'Connected to TMDB'); }
    catch (e) { tmdbStatus.replaceChildren(h('span.status-dot.bad'), e.message); }
  };

  // ---- services ----
  const signinLabel = {};
  union.services.status().then(st => {
    for (const [k, v] of Object.entries(st)) {
      const el = signinLabel[k];
      if (el) el.textContent = v === true ? '✓ Signed in' : v === false ? 'Not signed in' : 'Not checked yet';
      if (el) el.style.color = v === true ? 'var(--ok)' : 'var(--text-3)';
    }
  }).catch(() => {});
  const svcList = h('div.svc-list', {}, state.providers.map(p => h('div.svc', {}, C.logo(p.key),
    h('span.grow', {}, p.name, h('br'), signinLabel[p.key] = h('small', { style: { fontSize: '11.5px', color: 'var(--text-3)' } }, '…')),
    h('button.btn.btn-glass.btn-sm', { onclick: () => union.services.login(p.key) }, 'Log in'),
    h('label.switch', {}, h('input', { type: 'checkbox', checked: s.myServices.includes(p.key), onchange: async e => {
      const cur = new Set(U.state.settings.myServices);
      e.target.checked ? cur.add(p.key) : cur.delete(p.key);
      await save({ myServices: [...cur] }); toast('My services updated');
    } }), h('span')))));

  // ---- VPN ----
  const vpnStatus = h('div');
  const renderVpn = async force => {
    const st = await union.vpn.status(force);
    U.set({ region: st.detected });
    vpnStatus.replaceChildren(...[h('div.status-line', {}, h(`span.status-dot.${st.detected.country ? 'ok' : 'bad'}`),
      st.detected.country ? `You appear to be in ${flag(st.detected.country)} ${countryName(st.detected.country)}${st.detected.city ? ` (${st.detected.city})` : ''}${st.away ? ' · away from home' : ''}` : 'Couldn’t detect your country'),
      st.detected.org ? h('div', { style: { color: 'var(--text-2)', fontSize: '12.5px' } }, `Network: ${st.detected.org}`) : null,
      st.activeProxy ? h('div.status-line', {}, h('span.status-dot.ok'), `In-app VPN on: ${st.activeProxy}`, h('button.btn.btn-glass.btn-sm', { onclick: async () => { await union.vpn.off(); renderVpn(true); } }, 'Turn off')) : null].filter(Boolean));
  };
  renderVpn(false);
  const proxyRows = h('div');
  let proxies = s.proxies.map(p => ({ ...p }));
  const renderProxies = () => proxyRows.replaceChildren(...proxies.map((p, i) => h('div.proxy-row', {},
    h('select.input', { onchange: e => (p.country = e.target.value) }, COUNTRIES.map(c => h('option', { value: c, selected: c === p.country }, c))),
    h('input.input', { value: p.url || '', placeholder: 'http://host:port', oninput: e => (p.url = e.target.value) }),
    h('input.input', { value: p.username || '', placeholder: 'user', oninput: e => (p.username = e.target.value) }),
    h('input.input', { type: 'password', placeholder: p.hasPassword ? '••••' : 'pass', oninput: e => (p.password = e.target.value) }),
    h('button.icon-btn', { onclick: () => { proxies.splice(i, 1); renderProxies(); } }, '✕'))),
    h('div.actions', {}, h('button.btn.btn-glass.btn-sm', { onclick: () => { proxies.push({ country: 'US', url: '' }); renderProxies(); } }, '+ Add proxy'),
      h('button.btn.btn-primary.btn-sm', { onclick: async () => { await save({ proxies: proxies.filter(p => p.url) }); toast('Proxies saved'); } }, 'Save proxies'),
      ...proxies.filter(p => p.url).map(p => h('button.btn.btn-glass.btn-sm', { onclick: async () => { try { await union.vpn.on(p.country); renderVpn(true); } catch (e) { toast(e.message, { error: true }); } } }, `Turn on ${flag(p.country)} ${p.country}`))));
  renderProxies();

  // ---- demo clock ----
  const toLocalInput = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const demoTime = h('input.input', { type: 'datetime-local', value: s.demoMode.time ? toLocalInput(s.demoMode.time) : '' });
  if (!s.demoMode.time) union.live.demoTime().then(t => { demoTime.value = toLocalInput(t); }).catch(() => {});

  const seg = (opts, value, onPick) => h('div.seg', {}, opts.map(([v, l]) => h(`button${v === value ? '.on' : ''}`, { onclick: e => { [...e.target.parentNode.children].forEach(b => b.classList.remove('on')); e.target.classList.add('on'); onPick(v); } }, l)));

  root.replaceChildren(h('div.page', {},
    h('div.page-head', {}, h('div', {}, h('h1.page-title', {}, 'Settings'), h('div.page-sub', {}, 'Saved on this Mac only. Passwords for streaming services are never stored by The Union.'))),
    h('div.settings', {},
      h('section.panel', {}, h('h3', {}, 'Playback engine'), h('p.help', {}, 'castLabs Electron with Google’s Widevine CDM. Netflix and Prime Video only play in the signed build (npm run dist).'), engineBox),

      h('section.panel', {}, h('h3', {}, 'Your services'), h('p.help', {}, 'Switch on the ones you subscribe to. “Log in” opens the official sign-in page once; the app remembers it.'), svcList,
        h('div.field', { style: { marginTop: '14px' } }, h('label', {}, 'Netflix profile to pick automatically'),
          h('input.input', { value: s.netflixProfile, onchange: async e => { await save({ netflixProfile: e.target.value.trim() }); toast('Profile saved'); } })),
        h('div.toggle-row', {}, h('span', {}, 'Play Apple TV titles in Apple’s TV app', h('br'), h('small', { style: { color: 'var(--text-2)', fontSize: '12px' } }, 'Apple’s key server refuses to license the in-app player (error -1002), so Apple TV plays in Apple’s app.')),
          h('label.switch', {}, h('input', { type: 'checkbox', checked: s.appleTvInTvApp, onchange: e => save({ appleTvInTvApp: e.target.checked }) }), h('span'))),
        h('div.toggle-row', {}, h('span', {}, 'Auto-skip intros and recaps'), h('label.switch', {}, h('input', { type: 'checkbox', checked: s.autoSkip, onchange: e => save({ autoSkip: e.target.checked }) }), h('span'))),
        h('button.btn.btn-glass.btn-sm', { style: { marginRight: '8px' }, onclick: () => U.modal({ title: 'Clear Continue Watching?', body: 'This forgets every title you’ve played in The Union. Your progress on the services themselves isn’t affected.', actions: [{ label: 'Cancel' }, { label: 'Clear', primary: true, onClick: async () => { await union.history.clear(); toast('Continue Watching cleared'); } }] }) }, 'Clear watch history'),
        h('button.btn.btn-danger.btn-sm', { onclick: () => U.modal({ title: 'Sign out of all services?', body: 'This clears every login and cookie in the player.', actions: [{ label: 'Cancel' }, { label: 'Sign out', primary: true, onClick: async () => { await union.services.signOutAll(); toast('Signed out of all services'); } }] }) }, 'Sign out of all services')),

      h('section.panel', {}, h('h3', {}, 'Region & VPN'), h('p.help', {}, 'Manual: connect the NordVPN app yourself; The Union notices the new country. In-app: only the player goes through a proxy you add below (HTTP/HTTPS proxies with username/password, or SOCKS5 without).'),
        h('div.field', {}, h('label', {}, 'Home country'), h('select.input', { onchange: async e => { await save({ homeCountry: e.target.value }); toast('Home country saved'); } }, COUNTRIES.map(c => h('option', { value: c, selected: c === s.homeCountry }, `${flag(c)} ${countryName(c)}`)))),
        h('div.field', {}, h('label', {}, 'VPN mode'), seg([['manual', 'Manual (NordVPN app)'], ['proxy', 'In-app proxy'], ['off', 'Off']], s.vpnMode, v => save({ vpnMode: v }))),
        vpnStatus,
        h('div.actions', { style: { margin: '10px 0 16px' } }, h('button.btn.btn-glass.btn-sm', { onclick: () => renderVpn(true) }, 'Check my country'), h('button.btn.btn-glass.btn-sm', { onclick: () => union.vpn.openApp() }, 'Open NordVPN')),
        h('div.field', {}, h('label', {}, 'Proxies (in-app mode)'), proxyRows)),

      h('section.panel', {}, h('h3', {}, 'Appearance'), h('p.help', {}, 'Light, dark, or follow macOS.'),
        seg([['light', '☀︎ Light'], ['dark', '☾ Dark'], ['system', 'System']], s.theme, async v => { await save({ theme: v }); App.applyTheme(v); })),

      h('section.panel', {}, h('h3', {}, 'Demo mode: simulate time'), h('p.help', {}, 'Nothing in F1 is live at 1:45 PM on 30 Oct. Turn this on to pretend it’s during a session, so the Live section shows a LIVE event. Play still opens the real FanCode page. A “DEMO TIME” label shows while it’s on.'),
        h('div.field', {}, h('label', {}, 'Simulated time (your Mac’s clock zone)'), demoTime),
        h('div.actions', {},
          h('button.btn.btn-primary.btn-sm', { onclick: async () => { await save({ demoMode: { enabled: true, time: new Date(demoTime.value).toISOString() } }); App.refreshChrome(); toast('Demo time on'); } }, 'Turn on demo time'),
          h('button.btn.btn-glass.btn-sm', { onclick: async () => { const t = await union.live.demoTime(); demoTime.value = toLocalInput(t); } }, 'Next session +10 min'),
          h('button.btn.btn-glass.btn-sm', { onclick: async () => { await save({ demoMode: { enabled: false, time: null } }); App.refreshChrome(); toast('Demo time off'); } }, 'Use real time'))),

      h('section.panel', {}, h('h3', {}, 'TMDB data'), h('p.help', {}, 'Posters, descriptions, episodes and where-to-watch come from TMDB. Your token stays on this Mac.'),
        h('div.field', {}, h('label', {}, 'API Read Access Token'), tokenInput),
        h('div.actions', {}, h('button.btn.btn-primary.btn-sm', { onclick: async () => { if (tokenInput.value.trim()) { await save({ tmdbToken: tokenInput.value.trim() }); tokenInput.value = ''; } testTmdb(); } }, 'Save & test'), h('button.btn.btn-glass.btn-sm', { onclick: testTmdb }, 'Test connection')),
        tmdbStatus),

      h('section.panel', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'About The Union'),
        h('p.help', {}, 'A reverse-engineering prototype for “Reverse Engineering: Beyond the Original” (ACE, Dept. of CSE, Ramaiah Institute of Technology). Not affiliated with any streaming service or with Apple.'),
        h('img.tmdb-logo', { src: 'assets/tmdb.svg', alt: 'TMDB', onerror: e => e.target.remove() }),
        h('p', { style: { fontSize: '13px' } }, 'This product uses the TMDB API but is not endorsed or certified by TMDB. Where-to-watch data by JustWatch via TMDB.'),
        h('h4', {}, 'Built on the work of'),
        h('ul.credits', {},
          h('li', {}, h('b', {}, 'castlabs/electron-releases'), ' (MIT): Electron with Widevine CDM, the playback engine.'),
          h('li', {}, h('b', {}, 'hmmhmmhm/aka-browser'), ' (MIT): electron-builder + EVS VMP signing setup.'),
          h('li', {}, h('b', {}, 'Alex313031/StreamDock'), ' (MIT): streaming-site automation and auto-skip approach.'),
          h('li', {}, h('b', {}, 'Dreamlinerm/Netflix-Prime-Auto-Skip'), ' (GPL-3.0): Netflix data-uia button knowledge (re-implemented, no code copied).'),
          h('li', {}, h('b', {}, 'ferdium/ferdium-app'), ' (Apache-2.0): per-service “recipes”, persistent sessions, user-agent cleanup.'),
          h('li', {}, h('b', {}, 'efenow/watcharoo'), ' and ', h('b', {}, 'AlfreMK/watchwhere'), ' (MIT): TMDB per-country watch providers.'),
          h('li', {}, h('b', {}, 'Electronic-Mango/simple-justwatch-python-api'), ' (MIT): JustWatch private GraphQL queries, ported to JavaScript.'),
          h('li', {}, h('b', {}, 'jolpica/jolpica-f1'), ' (Apache-2.0): Formula 1 schedule API.'),
          h('li', {}, 'Full list with licenses: CREDITS.md'))))));
};
