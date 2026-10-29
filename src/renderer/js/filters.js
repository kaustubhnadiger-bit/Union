// Filter sheet: Type · Genre · Streaming service · Only my services · VPN.
window.F = (() => {
  const { h, state, set } = U;
  const DEFAULT = { type: 'all', genres: [], services: [], onlyMine: false, vpn: 'all' };
  let draft = null;
  const sheet = () => document.getElementById('filterSheet');
  const scrim = () => document.getElementById('scrim');

  const current = () => state.filters || { ...DEFAULT };
  const activeCount = f => (f.type !== 'all') + f.genres.length + f.services.length + f.onlyMine + (f.vpn !== 'all');

  function updateCount() {
    const n = activeCount(current());
    const el = document.getElementById('filterCount');
    el.textContent = n; el.classList.toggle('hidden', !n);
  }

  function seg(options, value, onPick) {
    return h('div.seg', {}, options.map(([v, label]) => h(`button${v === value ? '.on' : ''}`, { onclick: () => onPick(v) }, label)));
  }

  function render() {
    const f = draft;
    const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]);
    const rerender = patch => { Object.assign(draft, patch); render(); };
    sheet().replaceChildren(
      h('h2', {}, 'Filters'),
      h('div', { style: { color: 'var(--text-2)', fontSize: '13px' } }, 'Applies to browsing and search results.'),
      h('h5', {}, 'Type'),
      seg([['all', 'All'], ['movie', 'Movies'], ['tv', 'TV Shows'], ['doc', 'Docs'], ['kids', 'Kids']], f.type, v => rerender({ type: v })),
      h('h5', {}, 'Watch'),
      seg([['all', 'Everything'], ['novpn', 'Without VPN'], ['vpn', 'Needs VPN']], f.vpn, v => rerender({ vpn: v })),
      h('div.toggle-row', {}, h('div', {}, h('b', {}, 'Only my services'), h('div', { style: { color: 'var(--text-2)', fontSize: '12.5px' } }, (state.settings?.myServices || []).map(k => C.provider(k)?.name || k).join(', '))),
        h('label.switch', {}, h('input', { type: 'checkbox', checked: f.onlyMine, onchange: e => rerender({ onlyMine: e.target.checked }) }), h('span'))),
      h('h5', {}, 'Streaming service'),
      h('div.chips', {}, state.providers.filter(p => p.tmdbIds.length).map(p =>
        h(`button.chip.logo-chip${f.services.includes(p.key) ? '.on' : ''}`, { onclick: () => rerender({ services: toggleIn(f.services, p.key) }) }, C.logo(p.key), p.name))),
      h('h5', {}, 'Genre'),
      h('div.chips', {}, (state.filterOptions?.genres || []).map(g =>
        h(`button.chip${f.genres.includes(g) ? '.on' : ''}`, { onclick: () => rerender({ genres: toggleIn(f.genres, g) }) }, g))),
      h('div.sheet-foot', {},
        h('button.btn.btn-glass', { onclick: () => { draft = { ...DEFAULT }; render(); } }, 'Reset'),
        h('button.btn.btn-primary', { style: { flex: 1, justifyContent: 'center' }, onclick: apply }, 'Show results')));
  }

  async function open() {
    draft = JSON.parse(JSON.stringify(current()));
    // Genre list failed to load at startup (offline blip)? Try again now.
    if (!state.filterOptions?.genres?.length) {
      try { set({ filterOptions: await union.catalog.filters() }); } catch { /* still offline: sheet works without genres */ }
    }
    render();
    sheet().classList.add('on'); scrim().classList.add('on');
  }
  function close() { sheet().classList.remove('on'); scrim().classList.remove('on'); }

  function apply() {
    set({ filters: { ...draft } });
    updateCount();
    close();
    const r = location.hash;
    if (r.startsWith('#/search') || r.startsWith('#/browse')) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = '#/browse/all';
  }


  function chips() {
    const f = current();
    const names = [];
    if (f.type !== 'all') names.push({ movie: 'Movies', tv: 'TV Shows', doc: 'Documentaries', kids: 'Kids & Cartoons' }[f.type]);
    if (f.vpn !== 'all') names.push(f.vpn === 'vpn' ? '🌍 Needs VPN' : '✓ Without VPN');
    if (f.onlyMine) names.push('Only my services');
    f.services.forEach(k => names.push(C.provider(k)?.name || k));
    f.genres.forEach(g => names.push(g));
    return h('div.active-filters', {}, names.map(n => h('span.chip.on', {}, n)),
      names.length ? h('button.chip', { onclick: () => { set({ filters: { ...DEFAULT } }); updateCount(); window.dispatchEvent(new HashChangeEvent('hashchange')); } }, 'Clear') : null);
  }

  return { open, close, current, updateCount, chips, DEFAULT };
})();
