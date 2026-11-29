// Settings, laid out like macOS System Settings (same layout on Windows): a section list on the left, grouped cards on the right.
Views.settings = async function settingsView(root) {
  const { h, toast, flag, countryName, state } = U;
  const s = await union.settings.get();
  U.set({ settings: s });
  const save = async patch => { const next = await union.settings.set(patch); U.set({ settings: next }); return next; };
  const COUNTRIES = ['IN', 'US', 'GB', 'CA', 'AU', 'DE', 'FR', 'JP', 'SG', 'AE', 'NL'];

  // ---------- small building blocks ----------
  // One row of a grouped card: label (+ hint) on the left, control(s) on the right.
  const row = (label, hint, ...controls) => h('div.set-row', {},
    h('div.set-label', {}, label, hint ? h('small', {}, hint) : null),
    h('div.set-control', {}, ...controls));
  const toggle = (checked, onChange) => h('label.switch', {}, h('input', { type: 'checkbox', checked, onchange: e => onChange(e.target.checked) }), h('span'));
  const seg = (opts, value, onPick) => h('div.seg', {}, opts.map(([v, l]) => h(`button${v === value ? '.on' : ''}`, {
    onclick: e => { [...e.currentTarget.parentNode.children].forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); onPick(v); },
  }, l)));
  const section = (id, title, intro, ...cards) => h('section.set-section', { id: `set-${id}` },
    h('h2.set-title', {}, title), intro ? h('p.set-intro', {}, intro) : null, ...cards);
  const card = (...rows) => h('div.set-card', {}, ...rows);
  // Puts a small button at the right end of a section's title.
  const withAction = (sec, btn) => { const t = sec.querySelector('.set-title'); t.classList.add('with-action'); t.append(btn); return sec; };

  // ---------- Services ----------
  const signinLabel = {};
  const showStatus = st => {
    for (const [k, v] of Object.entries(st)) {
      const el = signinLabel[k];
      if (!el) continue;
      el.textContent = v === true ? '✓ Signed in' : v === false ? 'Not signed in' : 'Not checked yet';
      el.style.color = v === true ? 'var(--ok)' : 'var(--text-3)';
    }
  };
  union.services.status().then(showStatus).catch(() => {});
  // A "Log in" window was just closed and checked again (main.js): show the new state.
  const offChanged = union.services.onChanged(() => {
    if (!document.body.contains(servicesCard)) return offChanged();
    union.services.status().then(showStatus).catch(() => {});
  });
  // Refresh: look at each turned-on service again now (opens its page out of sight; ~5–10s each).
  const refreshBtn = h('button.btn.btn-glass.btn-sm.refresh-btn', {
    title: 'Check again whether you’re signed in to each service',
    onclick: async () => {
      if (refreshBtn.disabled) return;
      refreshBtn.disabled = true; refreshBtn.classList.add('spinning');
      for (const k of U.state.settings.myServices) if (signinLabel[k]) { signinLabel[k].textContent = 'Checking…'; signinLabel[k].style.color = 'var(--text-3)'; }
      try { showStatus(await union.services.refresh()); toast('Sign-in status updated', { ms: 1800 }); }
      catch (e) { toast(e.message, { error: true }); union.services.status().then(showStatus).catch(() => {}); }
      finally { refreshBtn.disabled = false; refreshBtn.classList.remove('spinning'); }
    },
  }, h('span.refresh-icon', { 'aria-hidden': 'true' }, '↻'), 'Refresh');
  const PROFILE_SERVICES = ['netflix', 'prime', 'hotstar']; // services with a "Who's watching?" screen
  const profileInput = key => [
    h('input.input.profile-input', {
      value: s.profiles?.[key] || '', placeholder: 'Profile', list: `profiles-${key}`,
      title: 'Picked automatically on “Who’s watching?”. Leave empty to choose yourself.',
      onchange: async e => {
        const profiles = { ...U.state.settings.profiles, [key]: e.target.value.trim() };
        await save({ profiles });
        toast(`${C.provider(key)?.name} profile ${profiles[key] ? `set to “${profiles[key]}”` : 'cleared: you’ll choose it'}`);
      },
    }),
    h('datalist', { id: `profiles-${key}` }, (s.knownProfiles?.[key] || []).map(n => h('option', { value: n }))),
  ];
  const servicesCard = card(...state.providers.map(p => h('div.set-row.svc-row', {},
    h('div.set-label.with-logo', {}, C.logo(p.key), h('div', {}, p.name, signinLabel[p.key] = h('small', {}, '…'))),
    h('div.set-control', {},
      PROFILE_SERVICES.includes(p.key) ? profileInput(p.key) : h('span.no-profile', {}, 'No profiles'),
      h('button.btn.btn-glass.btn-sm', { onclick: () => union.services.login(p.key) }, 'Log in'),
      toggle(s.myServices.includes(p.key), async on => {
        const cur = new Set(U.state.settings.myServices);
        on ? cur.add(p.key) : cur.delete(p.key);
        await save({ myServices: [...cur] });
        renderOrder(); // the Play order list only shows switched-on services
        toast(`${p.name} ${on ? 'added to' : 'removed from'} your services`);
      })))));

  // ---------- Play order ----------
  const orderInfo = await union.play.order().catch(() => ({ recommended: [], effective: [] }));
  const recKeys = orderInfo.recommended.map(r => r.key);
  let mode = s.playOrderMode === 'custom' ? 'custom' : 'recommended';
  let custom = [...(s.playOrder || []).filter(k => recKeys.includes(k)), ...recKeys.filter(k => !(s.playOrder || []).includes(k))];
  const orderBox = h('div.order-tiles');
  const useMode = async (which, msg = true) => {
    mode = which;
    await save({ playOrderMode: which, ...(which === 'custom' ? { playOrder: custom } : {}) });
    if (msg) toast(which === 'custom' ? 'Play uses your order' : 'Play uses the recommended order', { ms: 2000 });
    renderOrder();
  };

  // Drag to reorder (pointer-based: the row follows the pointer, the others slide out of the way).
  function sortable(list, onDrop) {
    list.addEventListener('pointerdown', e => {
      const item = e.target.closest('.drag-row');
      if (!item || e.button !== 0) return;
      e.preventDefault();
      const rows = [...list.children];
      const from = rows.indexOf(item);
      const step = item.offsetHeight + parseFloat(getComputedStyle(list).rowGap || 6);
      const startY = e.clientY;
      let to = from;
      item.setPointerCapture(e.pointerId);
      item.classList.add('lifting');
      list.classList.add('sorting');
      const onMove = ev => {
        const dy = ev.clientY - startY;
        item.style.transform = `translateY(${dy}px) scale(1.02)`;
        to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / step)));
        rows.forEach((r, i) => {
          if (r === item) return;
          const shift = from < to && i > from && i <= to ? -step : from > to && i < from && i >= to ? step : 0;
          r.style.transform = shift ? `translateY(${shift}px)` : '';
        });
      };
      const onUp = () => {
        item.removeEventListener('pointermove', onMove);
        item.removeEventListener('pointerup', onUp);
        item.removeEventListener('pointercancel', onUp);
        list.classList.remove('sorting');
        rows.forEach(r => { r.style.transform = ''; r.classList.remove('lifting'); });
        if (to !== from) onDrop(from, to);
      };
      item.addEventListener('pointermove', onMove);
      item.addEventListener('pointerup', onUp);
      item.addEventListener('pointercancel', onUp);
    });
  }

  function renderOrder() {
    const tile = (which, title, sub, body) => h(`div.order-tile${mode === which ? '.on' : ''}`, {},
      h('div.order-head', {},
        h('div', {}, h('b', {}, title), h('div.order-sub', {}, sub)),
        mode === which ? h('span.badge.in-use', {}, '✓ In use') : h('button.btn.btn-glass.btn-sm', { onclick: () => useMode(which) }, 'Use this')),
      body);
    const on = k => (U.state.settings?.myServices || []).includes(k);
    const shown = custom.filter(on); // switched-off services keep their place but aren't listed
    const recList = h('ol.order-list', {}, orderInfo.recommended.filter(r => on(r.key)).map((r, i) => h('li.order-row', {},
      h('span.order-num', {}, i + 1), C.logo(r.key), h('div.grow', {}, h('b', {}, C.provider(r.key)?.name), h('small', {}, r.reason)))));
    const customList = h('ol.order-list', {}, shown.map((k, i) => h('li.order-row.drag-row', { title: 'Drag to reorder' },
      h('span.order-num', {}, i + 1), C.logo(k), h('div.grow', {}, h('b', {}, C.provider(k)?.name)), h('span.grip', {}, '⠿'))));
    sortable(customList, (from, to) => {
      const k = shown[from], target = shown[to];
      custom.splice(custom.indexOf(k), 1);
      custom.splice(custom.indexOf(target) + (to > from ? 1 : 0), 0, k);
      useMode('custom', false).then(() => toast(`${C.provider(k)?.name} moved to #${to + 1}. Play uses your order`, { ms: 2200 }));
    });
    orderBox.replaceChildren(
      tile('recommended', '★ Recommended', 'Plays inside Union first; Apple TV last since it opens Apple’s app.', recList),
      tile('custom', 'My order', 'Drag the rows. The top one plays first.', customList));
  }
  renderOrder();

  // ---------- Playback ----------
  const engineLine = h('span.status-line', {}, h('span.status-dot'), 'Checking…');
  union.engine.status().then(e => {
    const cdm = Object.values(e.status || {})[0];
    engineLine.replaceChildren(h(`span.status-dot.${e.ready ? 'ok' : e.error ? 'bad' : ''}`),
      e.ready ? `Widevine ready${cdm?.version ? ` · v${cdm.version}` : ''}` : e.error ? `Not ready: ${e.error}` : 'Starting…');
  }).catch(() => {});

  // ---------- Region & VPN ----------
  const whereLine = h('span.status-line', {}, h('span.status-dot'), 'Checking…');
  let vst = await union.vpn.status().catch(() => null);
  const renderWhere = async force => {
    vst = await union.vpn.status(force);
    U.set({ region: vst.detected });
    const c = vst.detected.country;
    whereLine.replaceChildren(h(`span.status-dot.${c ? 'ok' : 'bad'}`),
      c ? `${flag(c)} ${countryName(c)}${vst.detected.city ? ` · ${vst.detected.city}` : ''}${vst.on ? ` · via NordVPN (${vst.server?.label})` : vst.away ? ' · away from home' : ''}` : 'Couldn’t detect');
  };
  renderWhere(false);

  // NordVPN service credentials: typed here by you, password encrypted by the OS (Keychain / DPAPI).
  const nordUser = h('input.input', { value: s.nord?.username || '', placeholder: 'Service username', autocomplete: 'off', spellcheck: 'false' });
  const nordPass = h('input.input', { type: 'password', placeholder: s.nord?.hasPassword ? 'Saved (encrypted). Type to replace' : 'Service password', autocomplete: 'new-password' });
  const nordLine = h('span.status-line', {}, h(`span.status-dot${s.nord?.hasPassword ? '.ok' : ''}`), s.nord?.hasPassword ? 'Login saved' : 'Not set up');
  const saveNord = async () => {
    try {
      if (!nordUser.value.trim()) throw new Error('Enter the service username');
      if (!nordPass.value && !s.nord?.hasPassword) throw new Error('Enter the service password');
      await union.vpn.saveLogin(nordUser.value.trim(), nordPass.value);
      nordPass.value = ''; nordPass.placeholder = 'Saved (encrypted). Type to replace';
      nordLine.replaceChildren(h('span.status-dot'), 'Checking with NordVPN…');
      await union.vpn.testLogin(vst?.country || 'US');
      nordLine.replaceChildren(h('span.status-dot.ok'), 'Login works ✓');
      toast('NordVPN login saved and working');
      V.refresh();
    } catch (e) {
      nordLine.replaceChildren(h('span.status-dot.bad'), e.message);
    }
  };
  const vpnCountries = vst?.countries || [];
  const popularSet = new Set(vst?.popular || []);
  const serverSelect = h('select.input', {
    onchange: async e => { await save({ vpnCountry: e.target.value }); V.refresh(); toast(`VPN country: ${e.target.selectedOptions[0].textContent}`, { ms: 2000 }); },
  },
    h('optgroup', { label: 'Popular for streaming' }, vpnCountries.filter(c => popularSet.has(c.code)).map(c => h('option', { value: c.code, selected: c.code === vst?.country }, `${flag(c.code)} ${c.name}`))),
    h('optgroup', { label: 'All countries' }, vpnCountries.filter(c => !popularSet.has(c.code)).sort((a, b) => a.name.localeCompare(b.name)).map(c => h('option', { value: c.code, selected: c.code === vst?.country }, `${flag(c.code)} ${c.name}`))));

  // ---------- Data & privacy ----------
  const tokenInput = h('input.input', { type: 'password', placeholder: s.hasToken ? `Saved (${s.tokenPreview})` : 'eyJ…' });
  const tmdbLine = h('span.status-line', {}, h('span.status-dot'), 'Not tested');
  const testTmdb = async () => {
    try { await union.settings.testTmdb(); tmdbLine.replaceChildren(h('span.status-dot.ok'), 'Connected'); }
    catch (e) { tmdbLine.replaceChildren(h('span.status-dot.bad'), e.message); }
  };
  // ---------- cache and "Delete Union completely" ----------
  const mb = n => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`;
  const cacheHint = h('span', {}, 'Posters, search results, ratings and web caches. Logins, settings and lists are kept.');
  const showCacheSize = () => union.app.cacheSize().then(n => cacheHint.textContent = `Posters, search results, ratings and web caches (${mb(n)}). Logins, settings and lists are kept.`).catch(() => {});
  showCacheSize();
  const clearCache = async () => {
    try { const r = await union.app.clearCache(); toast(`Cache cleared · ${mb(r.freed)} freed`); showCacheSize(); }
    catch (e) { toast(`Couldn’t clear the cache: ${e.message}`, { error: true }); }
  };
  const deleteAll = async () => {
    const info = await union.app.setup().catch(() => ({}));
    U.modal({
      title: 'Delete Union completely?',
      body: h('div', {},
        h('p', {}, 'This can’t be undone. Union will:'),
        h('ul.delete-list', {},
          h('li', {}, 'Sign you out of every streaming service'),
          h('li', {}, !U.isMac ? 'Remove your NordVPN login' : 'Remove your NordVPN login (and its Keychain entry)'),
          h('li', {}, 'Delete your settings, Continue Watching, My List and all caches'),
          h('li', {}, info.packaged ? (U.isWin ? 'Uninstall Union, then quit' : U.isLinux ? 'Delete the Union app file, then quit (remove it from your Steam library yourself)' : 'Move Union to the Trash, then quit') : 'Quit (this is a development build, so the app files stay)'))),
      actions: [{ label: 'Cancel' }, { label: 'Delete everything', danger: true, onClick: async () => {
        document.body.append(h('div.goodbye', {}, h('div.splash-mark'), h('div', {}, 'Removing Union…')));
        try { await union.app.uninstall(); } catch (e) { document.querySelector('.goodbye')?.remove(); toast(`Couldn’t delete: ${e.message}`, { error: true }); }
      } }],
    });
  };
  const confirm = (title, body, label, run) => U.modal({ title, body, actions: [{ label: 'Cancel' }, { label, primary: true, onClick: run }] });

  // ---------- credits: what each project did, and what we built on top ----------
  const CREDITS = [
    ['castlabs/electron-releases', 'MIT', 'Electron with Google’s Widevine DRM built in.', 'Our playback engine, signed with castLabs EVS so Netflix plays.'],
    ['hmmhmmhm/aka-browser', 'MIT', 'Netflix/Prime side-browser on castLabs Electron.', 'We copied its packaging + EVS signing approach.'],
    ['Alex313031/StreamDock', 'MIT', 'Streaming viewer with auto-skip and binge mode.', 'We automate the whole start: profile, episode, play, skip.'],
    ['Dreamlinerm/Netflix-Prime-Auto-Skip', 'GPL-3.0', 'Extension that finds Netflix/Prime player buttons.', 'We reused its button knowledge (re-written, no code copied).'],
    ['ferdium/ferdium-app', 'Apache-2.0', 'Many web services in one window, with saved logins.', 'We use per-service “recipes”, one saved session, clean user agent.'],
    ['efenow/watcharoo', 'no license', 'Where-to-watch per country from TMDB.', 'We turn it into a decision: watch now / needs VPN / not yours.'],
    ['AlfreMK/watchwhere', 'MIT', 'Change country, see which platform has a show.', 'We detect your real country automatically, even through a VPN.'],
    ['Electronic-Mango/simple-justwatch-python-api', 'MIT', 'Reverse-engineered JustWatch’s private GraphQL API.', 'We ported its queries to JavaScript for exact title/episode links.'],
    ['jolpica/jolpica-f1', 'Apache-2.0', 'Free Formula 1 schedule API (Ergast successor).', 'Powers Live Now and Up Next countdowns.'],
    ['br-g/openf1', 'CC BY-NC-SA 4.0', 'Free Formula 1 data API, including where each car was on track.', 'One lap of it draws each circuit in the Live banner.'],
  ];
  const creditsRow = h('div.set-row.stacked', {},
    h('div.set-label', {}, 'Built on these open-source projects', h('small', {}, 'What each one did → what Union adds on top. Full licenses in CREDITS.md.')),
    h('div.credit-list', {}, CREDITS.map(([repo, license, theirs, ours]) => h('div.credit', {},
      h('a.credit-repo', { href: '#', title: `https://github.com/${repo}`, onclick: e => { e.preventDefault(); union.openExternal(`https://github.com/${repo}`); } }, repo, h('span.credit-lic', {}, license)),
      h('div.credit-text', {}, h('span', {}, theirs), h('span.credit-ours', {}, `→ ${ours}`))))));

  // ---------- page ----------
  const SECTIONS = [
    ['services', 'Services'], ['order', 'Play order'], ['playback', 'Playback'], ['region', 'Region & VPN'],
    ['appearance', 'Appearance'], ['data', 'Data & privacy'], ['about', 'About'],
  ];
  const nav = h('nav.set-nav', {}, SECTIONS.map(([id, label]) => h('button.set-nav-item', {
    'data-target': id, onclick: () => document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  }, label)));

  const content = h('div.set-content', {},
    withAction(section('services', 'Services', 'Turn on the services you pay for. “Log in” opens each one’s official sign-in page once and the app remembers it (press Refresh if a sign-in doesn’t show). Profile = the name picked on “Who’s watching?”; leave it empty to choose yourself.', servicesCard), refreshBtn),

    section('order', 'Play order', 'When a title is on more than one of your services (like House on Netflix and JioHotstar), Play uses the first service in this order that has it. Services you’re signed out of are skipped.', orderBox),

    section('playback', 'Playback', null, card(
      row('Playback engine', 'castLabs Electron with Google’s Widevine. Netflix & Prime need the signed build.', engineLine),
      row(`Open Apple TV titles in ${U.appleTvTarget}`, U.appleTvTarget === 'your browser' ? 'Apple refuses to license the in-app player (error -1002), so Apple TV plays on tv.apple.com in your browser. Install Apple TV from the Microsoft Store to play in its app.' : 'Apple refuses to license the in-app player (error -1002), so Apple TV plays in its own app.', toggle(s.appleTvInTvApp, v => save({ appleTvInTvApp: v }))),
      row('Skip intros and recaps', 'Presses the service’s own “Skip” button for you.', toggle(s.autoSkip, v => save({ autoSkip: v }))),
      row('Same Window', 'Shows play inside Union’s own window instead of opening a separate player window. Close it (✕ or Esc) and you’re back where you were. Turn it on where only one window can show at a time, like a Steam Deck in Game Mode. Applies the next time something starts playing.',
        toggle(Boolean(s.sameWindow), v => save({ sameWindow: v }))))),

    section('region', 'Region & VPN', s.vpnProvider === 'nord' ? `Union uses NordVPN for the player only; the rest of your ${U.device} is untouched. The VPN switch is in the top bar.` : 'Use any VPN app (for example the free Proton VPN). Union notices your country by itself; the VPN switch in the top bar lights up while you appear to be abroad.', card(
      row('You appear to be in', null, whereLine, h('button.btn.btn-glass.btn-sm', { onclick: () => renderWhere(true) }, 'Check again')),
      row('Home country', 'Availability is judged against this when no VPN is on.', h('select.input', { onchange: async e => { await save({ homeCountry: e.target.value }); toast('Home country saved'); } }, COUNTRIES.map(c => h('option', { value: c, selected: c === s.homeCountry }, `${flag(c)} ${countryName(c)}`)))),
      row('Which VPN', s.vpnProvider === 'nord' ? 'NordVPN built into Union: only the player uses it; Manual or Automatic.' : 'Your own VPN app, on the whole computer (e.g. the free Proton VPN).',
        seg([['app', 'Your VPN app'], ['nord', 'NordVPN built in']], s.vpnProvider === 'nord' ? 'nord' : 'app', async v => { await save({ vpnProvider: v }); if (v === 'app') await union.vpn.off().catch(() => {}); await V.refresh(); App.route(); toast(v === 'nord' ? 'Using NordVPN built in' : 'Using your VPN app', { ms: 1800 }); })),
      ...(s.vpnProvider === 'nord' ? [
        row('VPN mode', s.vpnMode === 'auto' ? 'Automatic: Play picks the region, connects and plays; Cancel or leaving the show turns it off.' : 'Manual: you flip the VPN switch in the top bar.',
          seg([['manual', 'Manual'], ['auto', 'Automatic']], s.vpnMode === 'auto' ? 'auto' : 'manual', async v => { await save({ vpnMode: v }); V.refresh(); toast(v === 'auto' ? 'Automatic VPN' : 'Manual VPN', { ms: 1800 }); })),
        row('VPN country', `Used by the switch (${vpnCountries.length || 'all'} NordVPN countries; NordVPN picks its least-busy server). Automatic mode picks the country per title.`, serverSelect)] : [])),
      s.vpnProvider === 'nord' ? card(
        s.nord?.builtIn ? h('div.set-row.stacked', {}, h('div.set-label', {}, 'NordVPN login', h('small', {}, 'Built into this test build: nothing to set up.'))) : h('div.set-row.stacked', {},
          h('div.set-label', {}, 'NordVPN login',
            h('small', {}, `Use your NordVPN service credentials, not your normal Nord email and password: Nord Account (my.nordaccount.com) → NordVPN → “Set up NordVPN manually”. Stored only on this ${U.device}; ${U.isLinux ? 'the password is scrambled by Union (SteamOS has no keychain in Game Mode)' : `the password is encrypted by ${U.secretStore}`}.`)),
          h('div.nord-form', {}, nordUser, nordPass,
            h('button.btn.btn-primary.btn-sm', { onclick: saveNord }, 'Save & test'),
            s.nord?.hasPassword ? h('button.btn.btn-glass.btn-sm', { onclick: () => U.modal({ title: 'Remove NordVPN login?', body: 'The VPN switch will stop working until you add it again.', actions: [{ label: 'Cancel' }, { label: 'Remove', primary: true, onClick: async () => { await union.vpn.clearLogin(); toast('NordVPN login removed'); V.refresh(); App.route(); } }] }) }, 'Remove') : null),
          nordLine),
        row('Countries NordVPN doesn’t cover', 'NordVPN has no servers in a few countries (such as China). For those, connect another VPN app (e.g. Proton) and Union notices the new country.', h('button.btn.btn-glass.btn-sm', { onclick: () => union.vpn.openApp() }, 'Open NordVPN app')))
        : card(h('div.set-row.stacked', {}, h('div.set-label', {}, 'Free VPN: Proton VPN, step by step'), V.appSteps(),
            h('div.nord-form', {}, h('button.btn.btn-glass.btn-sm', { onclick: () => union.vpn.openApp() }, 'Open VPN app'))))),

    section('appearance', 'Appearance', null, card(
      row('Theme', null, (() => {
        const el = seg([['light', '☀︎ Light'], ['dark', '☾ Dark'], ['system', 'System']], s.theme, async v => { await save({ theme: v }); App.applyTheme(v); });
        [...el.children].forEach((b, i) => { b.dataset.themeChoice = ['light', 'dark', 'system'][i]; }); // lets the ◐ button keep this in step
        return el;
      })()),
      row('TV mode', 'For a computer plugged into a TV: full screen, everything bigger, and you move around with the arrow keys. Enter opens, Esc goes back.',
        toggle(Boolean(s.tvMode), async v => {
          await save({ tvMode: v });
          TV.apply(v);
          toast(v ? 'TV mode on: arrow keys to move, Enter to open, Esc to go back' : 'TV mode off', { ms: 3500 });
        })))),

    section('data', 'Data & privacy', `Everything is stored on this ${U.device} only. Union never stores your streaming passwords.`, card(
      row('TMDB access token', 'Used for posters, episodes and where-to-watch.', tokenInput,
        h('button.btn.btn-glass.btn-sm', { onclick: async () => { if (tokenInput.value.trim()) { await save({ tmdbToken: tokenInput.value.trim() }); tokenInput.value = ''; } testTmdb(); } }, 'Save & test'), tmdbLine),
      row('Continue Watching history', 'Forget everything you’ve played in Union.', h('button.btn.btn-glass.btn-sm', { onclick: () => confirm('Clear Continue Watching?', 'Your progress on the services themselves isn’t affected.', 'Clear', async () => { await union.history.clear(); toast('Watch history cleared'); }) }, 'Clear…')),
      row('Sign out of all services', 'Clears every login and cookie in the player.', h('button.btn.btn-danger.btn-sm', { onclick: () => confirm('Sign out of all services?', 'You’ll need to log in to each service again.', 'Sign out', async () => { await union.services.signOutAll(); toast('Signed out of all services'); }) }, 'Sign out…')),
      row('Cache', cacheHint, h('button.btn.btn-glass.btn-sm', { onclick: clearCache }, 'Clear cache')),
      row('Delete Union completely', 'Signs you out of everything, then removes every file Union created and the app itself.', h('button.btn.btn-danger.btn-sm', { onclick: deleteAll }, 'Delete Union…')))),

    section('about', 'About Union', 'A reverse-engineering prototype for “Reverse Engineering: Beyond the Original” (ACE, Dept. of CSE, Ramaiah Institute of Technology). Not affiliated with any streaming service or with Apple.', card(
      row('Version', s.friendsBuild ? 'Friends & family build.' : null,
        h('span.set-version', {}, `${s.appVersion || '?'}${/-(alpha|beta|rc)/i.test(s.appVersion || '') ? ' · Beta' : ''}`)),
      h('div.set-row.stacked', {},
        h('img.tmdb-logo', { src: 'assets/tmdb.svg', alt: 'TMDB', onerror: e => e.target.remove() }),
        h('small', { style: { color: 'var(--text-2)' } }, 'This product uses the TMDB API but is not endorsed or certified by TMDB. Where-to-watch data by JustWatch via TMDB.')),
      creditsRow)));

  // Beta builds (every kind: Mac, Windows, public, friends) and friends & family builds: one strip of
  // caution tape across the bottom of Settings, with the version.
  const v = s.appVersion || '';
  const beta = /-(alpha|beta|rc)/i.test(v);
  const tape = () => {
    const kind = beta ? 'BETA' : 'FULL RELEASE';
    const words = s.friendsBuild ? `CAUTION!  FRIENDS & FAMILY BUILD  ·  ${kind}  ·  v${v}  ·  ` : `CAUTION!  BETA BUILD  ·  v${v}  ·  `;
    const strip = cls => h(`div.ff-tape.${cls}`, { 'aria-hidden': 'true' }, h('div.ff-tape-text', {}, words.repeat(12)));
    return h('div.ff-tapes', { role: 'note', 'aria-label': `${s.friendsBuild ? 'Friends and family build, ' : ''}${beta ? 'beta' : 'full release'}, version ${v}` }, strip('a'));
  };

  root.replaceChildren(h('div.page', {},
    h('div.page-head', {}, h('div', {}, h('h1.page-title', {}, 'Settings'), h('div.page-sub', {}, `Saved on this ${U.device} only.`))),
    h('div.set-layout', {}, nav, content),
    s.friendsBuild || beta ? tape() : null));

  // Highlight the section you're looking at in the left list.
  const spy = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) {
      nav.querySelectorAll('.set-nav-item').forEach(b => b.classList.toggle('on', b.dataset.target === en.target.id.replace('set-', '')));
    }
  }, { rootMargin: '-30% 0px -60% 0px' });
  content.querySelectorAll('.set-section').forEach(sec => spy.observe(sec));
};
