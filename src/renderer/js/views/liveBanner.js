// Live banner on the Live tab: the F1 or MotoGP session that's running, with the track, lap count,
// the top 10 (gaps, tyres), the track weather, and a bright strip along the bottom for flags.
// Data comes from the main process (src/services/liveTiming.js) about once a second.
Views.liveBanner = function liveBanner() {
  const { h } = U;
  const TYRES = { SOFT: ['S', '#ff3b30'], MEDIUM: ['M', '#ffd60a'], HARD: ['H', '#f2f2f2'], INTERMEDIATE: ['I', '#30d158'], WET: ['W', '#0a84ff'] };
  const el = h('section.live-banner.hidden');
  let sports = [];   // sports live right now, e.g. ['f1', 'motogp']
  let sport = null;  // the one shown
  let view = null;
  let pinger = null;

  const stopOff = union.live.onTiming(v => { if (v?.sport === sport) { view = v; render(); } });

  // Keep the feed running while the banner is on screen; stop it once it's gone.
  function ping() {
    if (!document.body.contains(el)) { clearInterval(pinger); stopOff(); union.live.unwatch(); return; }
    if (sport) union.live.watch(sport).catch(() => {});
  }

  function show(liveSports) {
    sports = [...new Set(liveSports.filter(s => s === 'f1' || s === 'motogp'))];
    if (!sports.length) { el.classList.add('hidden'); if (sport) union.live.unwatch(); sport = null; return; }
    if (!sports.includes(sport)) pick(sports[0]);
    el.classList.remove('hidden');
    if (!pinger) pinger = setInterval(ping, 10000);
    render();
  }
  function pick(s) { sport = s; view = null; ping(); render(); }

  const tyre = r => {
    if (!r.tyre) return h('span.lb-tyre.none');
    const [letter, colour] = TYRES[r.tyre] || ['?', '#8e8e93'];
    return h('span.lb-tyre', { title: `${r.tyre[0]}${r.tyre.slice(1).toLowerCase()}${r.tyreLaps != null ? ` · ${r.tyreLaps} laps` : ''}`, style: { borderColor: colour, color: colour } }, letter);
  };

  function trackArt() {
    if (view?.track?.path) {
      return h('div.lb-track', { html: `<svg viewBox="-60 -60 1120 1120" aria-hidden="true"><path d="${view.track.path}" class="edge"/><path d="${view.track.path}" class="road"/></svg>` });
    }
    if (view?.track?.image) return h('div.lb-track', {}, h('img', { src: view.track.image, alt: '' }));
    return h('div.lb-track.empty');
  }

  function render() {
    if (!sport) return;
    const name = sport === 'f1' ? 'FORMULA 1' : 'MOTOGP';
    const switcher = sports.length > 1 ? h('div.lb-switch', {}, sports.map(s => h(`button${s === sport ? '.on' : ''}`, { onclick: () => pick(s) }, s === 'f1' ? 'F1' : 'MotoGP'))) : null;
    if (!view || view.error) {
      el.replaceChildren(h('div.lb-main', {}, h('div.lb-left', {}, h('span.lb-live', {}, 'LIVE'), h('div.lb-sport', {}, name), switcher),
        h('div.lb-wait', {}, view?.error || 'Connecting to live timing…')));
      return;
    }
    const w = view.weather;
    const counter = view.status === 'finished' ? 'FINISHED'
      : view.lap ? h('span', {}, 'LAP ', h('b', {}, String(view.lap.now ?? '–')), ` / ${view.lap.total ?? '–'}`)
      : view.remaining ? h('span', {}, h('b', {}, view.remaining), ' left')
      : view.status === 'waiting' ? 'STARTING SOON' : view.status === 'stopped' ? 'STOPPED' : '';
    const rows = view.rows.slice(0, 10);
    el.replaceChildren(
      h('div.lb-main', {},
        h('div.lb-left', {},
          h('div.lb-top', {}, view.status === 'finished' ? h('span.lb-live.done', {}, 'ENDED') : h('span.lb-live', {}, 'LIVE'), switcher),
          h('div.lb-sport', {}, name),
          h('div.lb-title', {}, view.title),
          h('div.lb-session', {}, [view.session, view.circuit].filter(Boolean).join(' · ')),
          trackArt(),
          w ? h('div.lb-weather', {},
            h('span', { title: 'Air temperature' }, `🌡 ${Math.round(w.air)}°C air`),
            w.track != null ? h('span', { title: 'Track temperature' }, `${Math.round(w.track)}°C track`) : null,
            h('span', {}, w.rain ? '🌧 Rain' : '☀︎ Dry'),
            w.wind ? h('span', { title: 'Wind' }, `💨 ${w.wind} m/s`) : null) : null),
        h('div.lb-right', {},
          h('div.lb-lap', {}, counter),
          h('div.lb-table', {}, rows.length ? rows.map(r => h(`div.lb-row${r.out ? '.out' : ''}${r.pit ? '.pit' : ''}`, {},
            h('span.lb-pos', {}, r.pos ? String(r.pos) : 'OUT'),
            h('span.lb-bar', { style: { background: r.colour || 'var(--text-3)' } }),
            h('span.lb-name', {}, r.name, r.pit ? h('small', {}, ' PIT') : null),
            h('span.lb-time', {}, r.lastLap),
            h('span.lb-gap', {}, r.pos === 1 ? 'Leader' : r.gap),
            h('span.lb-int', {}, r.pos === 1 ? '' : r.interval),
            sport === 'f1' ? tyre(r) : null)) : h('div.lb-wait', {}, 'No times yet.')))),
      view.flag ? h(`div.lb-flag.${view.flag.kind}`, { role: 'status' }, h('span', {}, view.flag.text)) : null);
  }

  return { el, show };
};
