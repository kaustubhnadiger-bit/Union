// Live banner on the Live tab: the F1 or MotoGP session that's running, with the track, lap count,
// the top 10 (gaps, tyres, fastest laps, places gained), the track weather, and a bright strip along
// the bottom for flags. Data comes from the main process (src/services/liveTiming.js) about once a
// second; the banner is built once and then updated in place, so overtakes slide and changes flash.
Views.liveBanner = function liveBanner() {
  const { h } = U;
  const TYRES = { SOFT: ['S', '#ff3b30'], MEDIUM: ['M', '#ffd60a'], HARD: ['H', '#f2f2f2'], INTERMEDIATE: ['I', '#30d158'], WET: ['W', '#0a84ff'] };
  // Flag strip: a waving flag and a label. Chequered: thin columns of squares that rise and fall one
  // after another (a travelling wave) and catch the light, so it ripples like cloth. Plain flags:
  // folds of light and shade sliding across. Double yellow = two flags; safety car = yellow with
  // the marshals' SC / VSC board. See .lb-cloth in app.css.
  const BOARD = { sc: 'SC', vsc: 'VSC' };
  const COLUMNS = 90;
  function waveFlag(art) {
    if (art !== 'chequered') return h(`div.lb-cloth.solid.${art}`, {}, art === 'double' ? [h('i'), h('i')] : h('i'));
    return h('div.lb-cloth.chequered', {}, Array.from({ length: COLUMNS }, (_, i) => h('span', {
      style: { animationDelay: `${(-i * 0.07).toFixed(2)}s`, backgroundPositionX: `${-i * 28}px` },
    })));
  }
  const el = h('section.live-banner.hidden');
  let sports = [];   // sports live right now, e.g. ['f1', 'motogp']
  let sport = null;  // the one shown
  let view = null;
  let pinger = null;
  let ui = null;     // the banner's parts, built once per sport
  const rowEls = new Map(); // driver/rider → row element (kept, so rows can slide)

  const stopOff = union.live.onTiming(v => { if (v?.sport === sport) { view = v; update(); } });

  // Keep the feed running while the banner is on screen (the main process stops it 30 s after the
  // last ask); stop as soon as the banner is gone.
  let lastAsk = 0;
  function ping() {
    if (!document.body.contains(el)) { clearInterval(pinger); stopOff(); union.live.unwatch(); return; }
    if (sport && Date.now() - lastAsk > 10000) { lastAsk = Date.now(); union.live.watch(sport).catch(() => {}); }
    tick();
  }

  function show(liveSports) {
    const next = [...new Set(liveSports.filter(s => s === 'f1' || s === 'motogp'))];
    const changed = next.join() !== sports.join();
    sports = next;
    if (!sports.length) { el.classList.add('hidden'); if (sport) union.live.unwatch(); sport = null; return; }
    if (!sports.includes(sport)) pick(sports[0]);
    else if (changed) build(); // only to add or drop the F1 / MotoGP switch
    el.classList.remove('hidden');
    if (!pinger) pinger = setInterval(ping, 1000);
  }
  function pick(s) { sport = s; view = null; rowEls.clear(); lastAsk = Date.now(); union.live.watch(s).catch(() => {}); build(); }

  // ---------- the parts that don't change every second ----------
  function build() {
    if (!sport) return;
    const switcher = sports.length > 1 ? h('div.lb-switch', {}, sports.map(s => h(`button${s === sport ? '.on' : ''}`, { onclick: () => pick(s) }, s === 'f1' ? 'F1' : 'MotoGP'))) : null;
    ui = {
      badge: h('span.lb-live', {}, 'LIVE'),
      fresh: h('span.lb-fresh', {}, 'Connecting…'),
      title: h('div.lb-title'), session: h('div.lb-session'),
      track: h('div.lb-track'), weather: h('div.lb-weather'),
      lap: h('div.lb-lap'), progress: h('div.lb-progress', {}, h('div')),
      table: h('div.lb-table'), flag: h('div.lb-flag-slot'),
    };
    const head = h('div.lb-row.lb-head', {}, h('span.lb-pos', {}, 'Pos'), h('span'), h('span.lb-name', {}, sport === 'f1' ? 'Driver' : 'Rider'),
      h('span.lb-time', {}, 'Last lap'), h('span.lb-gap', {}, 'Gap'), h('span.lb-int', {}, 'Interval'), h('span.lb-tyre-cell', {}, sport === 'f1' ? 'Tyre' : ''));
    el.classList.toggle('moto', sport === 'motogp');
    el.replaceChildren(
      h('div.lb-main', {},
        h('div.lb-left', {},
          h('div.lb-top', {}, ui.badge, ui.fresh, h('div.grow'), switcher),
          h('div.lb-sport', {}, sport === 'f1' ? 'FORMULA 1' : 'MOTOGP'),
          ui.title, ui.session, ui.track, ui.weather),
        h('div.lb-right', {}, h('div.lb-lapbox', {}, ui.lap, ui.progress), head, ui.table)),
      ui.flag);
    update();
  }

  // "Updated 2s ago": shows it's live data, and warns if the feed goes quiet.
  function tick() {
    if (!ui) return;
    const age = view?.updatedAt ? Math.round((Date.now() - view.updatedAt) / 1000) : null;
    ui.fresh.textContent = view?.error ? view.error : age == null ? 'Connecting…' : age < 3 ? 'Updated just now' : age < 60 ? `Updated ${age}s ago` : 'Waiting for data…';
    ui.fresh.classList.toggle('stale', age != null && age > 20);
  }

  const tyre = r => {
    if (!r.tyre) return h('span.lb-tyre.none');
    const [letter, colour] = TYRES[r.tyre] || ['?', '#8e8e93'];
    return h('span.lb-tyre-wrap', { title: `${r.tyre[0]}${r.tyre.slice(1).toLowerCase()}${r.tyreLaps != null ? ` · ${r.tyreLaps} laps old` : ''}${r.stops ? ` · ${r.stops} stop${r.stops > 1 ? 's' : ''}` : ''}` },
      h('span.lb-tyre', { style: { borderColor: colour, color: colour } }, letter), r.tyreLaps != null ? h('small', {}, String(r.tyreLaps)) : null);
  };
  // Set a cell's text; if it changed, flash it.
  const set = (node, text) => {
    if (node.textContent === text) return;
    const first = !node.dataset.seen;
    node.dataset.seen = '1';
    node.textContent = text;
    if (!first) node.animate([{ background: 'rgba(255,255,255,.28)' }, { background: 'transparent' }], { duration: 900 });
  };

  // One row per driver/rider, kept between updates.
  function rowFor(r) {
    let row = rowEls.get(r.code);
    if (!row) {
      const face = r.photo ? h('span.lb-face', { style: { background: r.colour || '#3a3a3c' } }, h('img', { src: r.photo, alt: '', loading: 'lazy' }))
        : h('span.lb-face.num', { style: { background: r.colour || '#3a3a3c', color: r.ink || '#fff', textShadow: r.ink && r.ink !== '#ffffff' ? 'none' : '' } }, r.number || ''); // MotoGP gives each rider's text colour
      row = h('div.lb-row', {},
        h('span.lb-pos'), h('span.lb-bar', { style: { background: r.colour || 'var(--text-3)' } }),
        h('span.lb-name', {}, face, h('span.lb-who', {}, h('b'), h('small'))),
        h('span.lb-time'), h('span.lb-gap'), h('span.lb-int'), h('span.lb-tyre-cell'));
      rowEls.set(r.code, row);
    }
    const [pos, , name, time, gap, int, tyreCell] = row.children;
    pos.replaceChildren(...[r.pos ? String(r.pos) : 'OUT',
      r.gained ? h(`small.lb-gain.${r.gained > 0 ? 'up' : 'down'}`, { title: `${Math.abs(r.gained)} place${Math.abs(r.gained) > 1 ? 's' : ''} ${r.gained > 0 ? 'gained' : 'lost'} since the start` }, `${r.gained > 0 ? '▲' : '▼'}${Math.abs(r.gained)}`) : null].filter(Boolean));
    name.querySelector('b').textContent = r.name;
    const sub = name.querySelector('small');
    sub.textContent = r.pit ? 'IN PIT' : r.team;
    sub.classList.toggle('pit', r.pit);
    set(time, r.lastLap);
    time.className = `lb-time${r.fastest ? ` ${r.fastest}` : ''}`; // purple = fastest of all, green = personal best
    set(gap, r.pos === 1 ? 'Leader' : r.gap);
    set(int, r.pos === 1 ? '' : r.interval);
    tyreCell.replaceChildren(sport === 'f1' ? tyre(r) : '');
    row.classList.toggle('out', r.out);
    return row;
  }

  // Put rows in the new order and slide each from where it was, so an overtake is visible.
  function placeRows(rows) {
    const before = new Map([...ui.table.children].map(n => [n, n.getBoundingClientRect().top]));
    ui.table.replaceChildren(...rows);
    for (const n of rows) {
      const was = before.get(n);
      if (was === undefined) continue;
      const dy = was - n.getBoundingClientRect().top;
      if (!dy) continue;
      n.animate([{ transform: `translateY(${dy}px)`, background: dy > 0 ? 'rgba(48,209,88,.28)' : 'rgba(255,69,58,.22)' }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }

  function trackArt() {
    const key = view?.track?.path || view?.track?.image || '';
    if (ui.track.dataset.key === key) return;
    ui.track.dataset.key = key;
    if (view?.track?.path) {
      // Drawn once (it draws itself in); its colour follows the flag (.lb-track.flag-* in app.css).
      const start = /^M(-?\d+) (-?\d+)/.exec(view.track.path);
      ui.track.innerHTML = `<svg viewBox="-60 -60 1120 1120" aria-hidden="true"><path d="${view.track.path}" class="edge"/><path d="${view.track.path}" class="road" pathLength="1000"/>${start ? `<circle cx="${start[1]}" cy="${start[2]}" r="24" class="start"/>` : ''}</svg>`;
    } else if (view?.track?.image) ui.track.replaceChildren(h('img', { src: view.track.image, alt: '' }));
    else ui.track.replaceChildren();
  }

  // ---------- every update ----------
  function update() {
    if (!ui) return;
    tick();
    if (!view || view.error) { ui.session.textContent = view?.error || ''; return; }
    const finished = view.status === 'finished';
    ui.badge.textContent = finished ? 'ENDED' : 'LIVE';
    ui.badge.classList.toggle('done', finished);
    ui.title.textContent = view.title;
    ui.session.textContent = [view.session, view.circuit].filter(Boolean).join(' · ');
    trackArt();
    ui.track.className = `lb-track${view.flag ? ` flag-${view.flag.kind}` : ''}`;

    const w = view.weather;
    ui.weather.replaceChildren(...(w ? [
      h('span', { title: 'Air temperature' }, h('i', {}, '🌡'), `${Math.round(w.air)}° air`),
      w.track != null && Number.isFinite(w.track) ? h('span', { title: 'Track temperature' }, h('i', {}, '🛣'), `${Math.round(w.track)}° track`) : null,
      h(`span${w.rain ? '.rain' : ''}`, {}, h('i', {}, w.rain ? '🌧' : '☀︎'), w.rain ? 'Rain' : 'Dry'),
      w.wind ? h('span', { title: 'Wind' }, h('i', {}, '💨'), `${w.wind} m/s`) : null,
    ].filter(Boolean) : []));

    ui.lap.replaceChildren(finished ? h('span', {}, 'FINISHED')
      : view.lap ? h('span', {}, 'LAP ', h('b', {}, String(view.lap.now ?? '–')), h('em', {}, ` / ${view.lap.total ?? '–'}`))
      : view.remaining ? h('span', {}, h('b', {}, view.remaining), h('em', {}, ' left'))
      : h('span', {}, view.status === 'waiting' ? 'STARTING SOON' : view.status === 'stopped' ? 'STOPPED' : ''));
    const pct = finished ? 100 : view.lap?.total ? Math.min(100, (view.lap.now / view.lap.total) * 100) : 0;
    ui.progress.firstChild.style.width = `${pct}%`;
    ui.progress.classList.toggle('hidden', !pct);

    const rows = view.rows.slice(0, 10).map(rowFor);
    if (rows.length) placeRows(rows); else ui.table.replaceChildren(h('div.lb-wait', {}, 'No times yet.'));

    const f = view.flag, key = f ? `${f.kind}|${f.text}` : '';
    if (ui.flag.dataset.key !== key) {
      ui.flag.dataset.key = key;
      const art = f?.double ? 'double' : f?.kind === 'red' || f?.kind === 'chequered' ? f.kind : 'yellow';
      ui.flag.replaceChildren(f ? h(`div.lb-flag.${f.kind}`, { role: 'status' },
        waveFlag(art),
        h('span.lb-flag-label', {}, BOARD[f.kind] ? h('i.lb-board', {}, BOARD[f.kind]) : null, f.text)) : '');
    }
  }

  return { el, show };
};
