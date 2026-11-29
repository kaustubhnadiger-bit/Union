// VPN control in the top bar: the switch (word "VPN" glows red when on), the gear popover
// (Manual/Automatic, country + server), and the "Connecting…" screen used by Automatic mode.
window.V = (() => {
  const { h, toast, flag, countryName } = U;
  const ctl = document.getElementById('vpnCtl');
  const toggleBtn = document.getElementById('vpnToggle');
  const pop = document.getElementById('vpnPop');
  const veil = document.getElementById('connectVeil');
  let st = null;
  let busy = false;
  let popSearch = ''; // text typed in the menu's country search

  // "Your VPN app" mode (e.g. the free Proton VPN): Union doesn't switch anything, it notices your
  // country. The switch lights up while you appear to be abroad.
  const appMode = () => st?.provider === 'app';

  // Step-by-step for the free Proton VPN (shared by the first-run setup and Settings).
  function appSteps() {
    const link = (label, url) => h('a.setup-link', { href: '#', onclick: e => { e.preventDefault(); union.openExternal(url); } }, label, ' ↗');
    const win = window.union?.platform === 'win32', linux = window.union?.platform === 'linux';
    const dl = linux ? ['your Steam Deck (Desktop Mode)', 'protonvpn.com/download-linux', 'https://protonvpn.com/download-linux']
      : win ? ['your PC', 'protonvpn.com/download-windows', 'https://protonvpn.com/download-windows'] : ['your Mac', 'protonvpn.com/download-macos', 'https://protonvpn.com/download-macos'];
    return h('div', {},
      h('ol.setup-steps', {},
        h('li', {}, 'Create a free Proton account: ', link('account.protonvpn.com/signup', 'https://account.protonvpn.com/signup?plan=free'), '.'),
        h('li', {}, `Download Proton VPN for ${dl[0]}: `, link(dl[1], dl[2]), ', install it and sign in.'),
        h('li', {}, 'Click ', h('b', {}, 'Quick Connect'), '. The free plan picks one of its 10 countries for you; a paid plan lets you choose the country.'),
        h('li', {}, 'That’s it: Union notices your new country by itself and the VPN switch lights up. Disconnect in Proton to come back home.')),
      h('p.setup-hint', { style: { marginTop: '10px' } }, 'Proton covers your whole computer, not just Union. Streaming services can block free VPNs; Proton only guarantees streaming on its paid plans.'));
  }

  function render() {
    const on = appMode() ? Boolean(st?.away) : Boolean(st?.on);
    ctl.classList.toggle('on', on);
    ctl.classList.toggle('busy', busy);
    toggleBtn.setAttribute('aria-checked', String(on));
    window.App?.renderRegion?.(); // country pill pops out / tucks back in with the switch
    if (appMode()) {
      toggleBtn.title = on ? `Your VPN app is on: you appear to be in ${countryName(st.detected?.country)}.` : 'No VPN detected. Turn on your VPN app (e.g. Proton VPN); Union notices by itself.';
      if (!pop.classList.contains('hidden')) renderPop();
      return;
    }
    toggleBtn.title = on ? `VPN on: ${countryName(st.country)}${st.server ? ` · ${st.server.city}` : ''}. Click to turn off.` : st?.hasCredentials
      ? `VPN off. Click to connect to ${countryName(st.country)}.` : 'VPN off. Add your NordVPN login in Settings first.';
    if (!pop.classList.contains('hidden')) renderPop();
  }

  async function refresh() { try { st = await union.vpn.status(); } catch { /* keep last */ } render(); }

  const needLogin = () => U.modal({
    title: 'Connect NordVPN first',
    body: 'Add your NordVPN service username and password in Settings → Region & VPN. They’re different from your normal Nord login (Nord Account → NordVPN → Set up NordVPN manually).',
    actions: [{ label: 'Later' }, { label: 'Open Settings', primary: true, onClick: () => App.openSettings('region') }],
  });

  async function setOn(on, country) {
    if (busy) return;
    if (on && !st?.hasCredentials) return needLogin();
    busy = true; render();
    try {
      st = on ? await union.vpn.on(country || st.country) : await union.vpn.off();
      U.set({ region: st.detected });
      toast(on ? `VPN on · ${flag(st.country)} ${countryName(st.country)}${st.detected?.country ? ` · you appear to be in ${countryName(st.detected.country)}` : ''}` : 'VPN off', { ms: 3000 });
    } catch (e) {
      toast(`VPN: ${e.message}`, { error: true, ms: 6000 });
    } finally { busy = false; render(); }
  }

  // ---- gear popover ----
  function renderPop() {
    if (appMode()) return renderAppPop();
    const seg = h('div.seg', {}, [['manual', 'Manual'], ['auto', 'Automatic']].map(([v, l]) => h(`button${st.mode === v ? '.on' : ''}`, {
      onclick: async () => { await union.settings.set({ vpnMode: v }); st = { ...st, mode: v }; renderPop(); toast(v === 'auto' ? 'Automatic: Play turns the VPN on when a title needs it' : 'Manual: you flip the switch', { ms: 2500 }); },
    }, l)));
    // All NordVPN countries: popular streaming regions first, then A–Z; a search box filters them.
    // NordVPN picks the least-busy server in the chosen country when connecting.
    const all = st.countries || [];
    const q = (popSearch || '').trim().toLowerCase();
    const matches = c => !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q;
    const popular = all.filter(c => (st.popular || []).includes(c.code) && matches(c));
    const others = all.filter(c => !(st.popular || []).includes(c.code) && matches(c)).sort((a, b) => a.name.localeCompare(b.name));
    const item = c => h(`button.server${c.code === st.country ? '.on' : ''}`, {
      onclick: async () => {
        await union.settings.set({ vpnCountry: c.code });
        if (st.on) await setOn(true, c.code); else { st = { ...st, country: c.code }; renderPop(); render(); }
      },
    }, h('span', {}, flag(c.code)), h('span', {}, c.name), h('small', {}, c.code === st.country && st.on && st.server ? `${st.server.city} · ${st.server.load}% busy` : c.code));
    const search = h('input.input.pop-search', { type: 'search', placeholder: `Search ${all.length || ''} countries…`, value: popSearch || '', spellcheck: 'false',
      oninput: e => { popSearch = e.target.value; renderPop(); const s = pop.querySelector('.pop-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); } });
    pop.replaceChildren(
      h('h4', {}, 'VPN · NordVPN'),
      h('p.pop-help', {}, st.mode === 'auto'
        ? 'Automatic: when a title needs another country, Play picks the region, connects and plays. Cancel or leaving the show turns it off.'
        : 'Manual: flip the switch yourself. Only Union’s player goes through the VPN.'),
      seg,
      h('div.pop-label', {}, st.on ? `Connected · ${flag(st.country)} ${countryName(st.country)}` : 'Country'),
      search,
      h('div.server-list', {},
        popular.length ? h('div.list-head', {}, 'Popular for streaming') : null, popular.map(item),
        others.length ? h('div.list-head', {}, q ? 'More matches' : 'All countries') : null, others.map(item),
        !popular.length && !others.length ? h('div.pop-help', { style: { padding: '10px' } }, all.length ? `No NordVPN country matches “${popSearch}”.` : 'Loading NordVPN’s country list…') : null),
      h('p.pop-help', { style: { marginTop: '10px' } }, 'NordVPN picks its least-busy server in the country you choose. (NordVPN has no servers in a few countries, such as China.)'),
      h('div.pop-foot', {},
        h('button.btn.btn-glass.btn-sm', { onclick: () => { closePop(); App.openSettings('region'); } }, st.hasCredentials ? 'NordVPN login…' : 'Add NordVPN login…'),
        h('button.btn.btn-glass.btn-sm', { onclick: () => union.vpn.openApp() }, 'Open NordVPN app')));
    const r = document.getElementById('vpnGear').getBoundingClientRect();
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 392, r.right - 380))}px`;
  }
  function renderAppPop() {
    const d = st.detected?.country;
    pop.replaceChildren(
      h('h4', {}, 'VPN · Your VPN app'),
      h('p.pop-help', {}, 'Union uses whichever VPN app you turn on (for example the free Proton VPN) and notices your country by itself.'),
      h('div.pop-label', {}, d ? `You appear to be in ${flag(d)} ${countryName(d)}${st.away ? ' · VPN on' : ''}` : 'Checking your country…'),
      h('div.pop-foot', {},
        h('button.btn.btn-glass.btn-sm', { onclick: () => recheck(true) }, 'Check again'),
        h('button.btn.btn-glass.btn-sm', { onclick: () => union.vpn.openApp() }, 'Open VPN app')),
      h('p.pop-help', { style: { marginTop: '10px' } }, h('a.setup-link', { href: '#', onclick: e => { e.preventDefault(); closePop(); App.openSettings('region'); } }, 'Set up a VPN, or use NordVPN built in…')));
    const r = document.getElementById('vpnGear').getBoundingClientRect();
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 392, r.right - 380))}px`;
  }

  // In "Your VPN app" mode, look again when you come back to Union (e.g. after connecting Proton)
  // and every few minutes; the country services (ipapi etc.) have daily limits, so not more often.
  let lastCheck = 0;
  async function recheck(force = false) {
    if (!force && (!appMode() || Date.now() - lastCheck < 20000)) return;
    lastCheck = Date.now();
    try { st = await union.vpn.status(true); U.set({ region: st.detected }); } catch { /* offline */ }
    render();
  }
  window.addEventListener('focus', () => recheck());
  setInterval(() => recheck(), 180000);

  const gear = document.getElementById('vpnGear');
  function openPop() { popSearch = ''; renderPop(); pop.classList.remove('hidden'); gear.setAttribute('aria-expanded', 'true'); }
  function closePop() { pop.classList.add('hidden'); gear.setAttribute('aria-expanded', 'false'); }

  toggleBtn.addEventListener('click', e => {
    if (!appMode()) return setOn(!st?.on);
    e.stopPropagation(); // the VPN app does the switching: show what Union sees instead
    pop.classList.contains('hidden') ? openPop() : closePop();
  });
  document.getElementById('vpnGear').addEventListener('click', e => { e.stopPropagation(); pop.classList.contains('hidden') ? openPop() : closePop(); });
  // Clicks inside the menu never count as "outside" (the menu redraws on click, which detaches the
  // clicked button, so a contains() check afterwards would wrongly close it).
  pop.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', e => { if (!e.target.closest('#vpnGear')) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });

  // ---- Automatic mode: "Connecting…" with Cancel ----
  union.vpn.onConnecting(info => {
    if (!info) { veil.classList.add('hidden'); veil.replaceChildren(); busy = false; refresh(); return; }
    veil.replaceChildren(
      h('div.spinner'),
      h('div.cv-title', {}, `Connecting to NordVPN · ${flag(info.country)} ${countryName(info.country)}`),
      h('div.cv-sub', {}, info.title ? `So ${info.title} can play. Union picked the region for you.` : 'Union picked the region for you.'),
      h('button.btn-cancel', { onclick: async () => { veil.classList.add('hidden'); await union.play.cancel(); toast('Cancelled. VPN off.'); } }, 'Cancel'));
    veil.classList.remove('hidden');
    busy = true; render();
  });
  union.vpn.onChange(s => { st = s; busy = false; render(); });

  refresh();
  return { refresh, setOn, status: () => st, needLogin, appSteps, recheck };
})();
