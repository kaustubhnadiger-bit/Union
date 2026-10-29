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
  let popCountry = null; // country whose servers the menu is showing

  function render() {
    const on = Boolean(st?.on);
    ctl.classList.toggle('on', on);
    ctl.classList.toggle('busy', busy);
    toggleBtn.setAttribute('aria-checked', String(on));
    toggleBtn.title = on ? `VPN on: ${countryName(st.country)} · ${st.server?.label || ''}. Click to turn off.` : st?.hasCredentials
      ? `VPN off. Click to connect to ${countryName(st.country)} (${st.server?.label || 'auto'}).` : 'VPN off. Add your NordVPN login in Settings first.';
    if (!pop.classList.contains('hidden')) renderPop();
  }

  async function refresh() { try { st = await union.vpn.status(); } catch { /* keep last */ } render(); }

  const needLogin = () => U.modal({
    title: 'Connect NordVPN first',
    body: 'Add your NordVPN service username and password in Settings → Region & VPN. They’re different from your normal Nord login (Nord Account → NordVPN → Set up NordVPN manually).',
    actions: [{ label: 'Later' }, { label: 'Open Settings', primary: true, onClick: () => App.openSettings('region') }],
  });

  async function setOn(on, country, host) {
    if (busy) return;
    if (on && !st?.hasCredentials) return needLogin();
    busy = true; render();
    try {
      st = on ? await union.vpn.on(country || st.country, host || st.server?.host) : await union.vpn.off();
      U.set({ region: st.detected });
      toast(on ? `VPN on · ${flag(st.country)} ${countryName(st.country)}${st.detected?.country ? ` · you appear to be in ${countryName(st.detected.country)}` : ''}` : 'VPN off', { ms: 3000 });
    } catch (e) {
      toast(`VPN: ${e.message}`, { error: true, ms: 6000 });
    } finally { busy = false; render(); }
  }

  // ---- gear popover ----
  function renderPop() {
    const seg = h('div.seg', {}, [['manual', 'Manual'], ['auto', 'Automatic']].map(([v, l]) => h(`button${st.mode === v ? '.on' : ''}`, {
      onclick: async () => { await union.settings.set({ vpnMode: v }); st = { ...st, mode: v }; renderPop(); toast(v === 'auto' ? 'Automatic: Play turns the VPN on when a title needs it' : 'Manual: you flip the switch', { ms: 2500 }); },
    }, l)));
    // Countries first (big choices), then the cities of the chosen country.
    const countries = Object.keys(st.servers || {});
    const shownCountry = popCountry && countries.includes(popCountry) ? popCountry : st.country;
    const servers = (st.servers?.[shownCountry] || []).map(s => ({ ...s, country: shownCountry }));
    const current = st.server?.host;
    const countryPicker = h('div.country-picker', {}, countries.map(c => h(`button.country-chip${c === shownCountry ? '.on' : ''}`, {
      onclick: () => { popCountry = c; renderPop(); },
    }, h('span.cc-flag', {}, flag(c)), h('span', {}, countryName(c)))));
    pop.replaceChildren(
      h('h4', {}, 'VPN · NordVPN'),
      h('p.pop-help', {}, st.mode === 'auto'
        ? 'Automatic: when a title needs another country, Play picks the region, connects and plays. Cancel or leaving the show turns it off.'
        : 'Manual: flip the switch yourself. Only Union’s player goes through the VPN.'),
      seg,
      h('div.pop-label', {}, 'Country'),
      countryPicker,
      h('div.pop-label', {}, `Server in ${countryName(shownCountry)}`),
      h('div.server-list', {}, servers.map(s => h(`button.server${s.host === current ? '.on' : ''}`, {
        onclick: async () => {
          await union.settings.set({ vpnCountry: s.country, vpnServer: s.host });
          if (st.on) await setOn(true, s.country, s.host); else { st = { ...st, country: s.country, server: { label: s.label, host: s.host } }; renderPop(); render(); }
        },
      }, h('span', {}, flag(s.country)), h('span', {}, s.label), h('small', {}, s.country)))),
      h('p.pop-help', { style: { marginTop: '10px' } }, 'These are the only countries NordVPN offers for in-app use. For any other country, connect the NordVPN app and Union notices it.'),
      h('div.pop-foot', {},
        h('button.btn.btn-glass.btn-sm', { onclick: () => { closePop(); App.openSettings('region'); } }, st.hasCredentials ? 'NordVPN login…' : 'Add NordVPN login…'),
        h('button.btn.btn-glass.btn-sm', { onclick: () => union.vpn.openApp() }, 'Open NordVPN app')));
    const r = document.getElementById('vpnGear').getBoundingClientRect();
    pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 392, r.right - 380))}px`;
  }
  const gear = document.getElementById('vpnGear');
  function openPop() { popCountry = null; renderPop(); pop.classList.remove('hidden'); gear.setAttribute('aria-expanded', 'true'); }
  function closePop() { pop.classList.add('hidden'); gear.setAttribute('aria-expanded', 'false'); }

  toggleBtn.addEventListener('click', () => setOn(!st?.on));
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
  return { refresh, setOn, status: () => st, needLogin };
})();
