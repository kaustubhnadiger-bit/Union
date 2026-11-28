// Live banner on the Live tab: one slide per sport that's live, starting within 10 minutes (with a
// countdown) or ended within the last hour, rotating like the Home carousel when there's more than
// one. Click a slide to start that stream.
// - F1 / MotoGP: the track, lap count, the top 10 (gaps, tyres, fastest laps, places gained), the
//   track weather, and a bright strip along the bottom for flags.
// - UFC: the fight that's on (or just ended, or next): both fighters, rank, weight class, round and
//   a ticking clock, PAUSED between rounds, the winner and how; finished fights tucked along the
//   bottom and the next fight on the far right.
// Data comes from the main process (src/services/liveTiming.js); each slide is built once and then
// updated in place, so overtakes slide and changes flash.
Views.liveBanner = function liveBanner() {
  const { h } = U;
  const ROTATE_MS = 12000;
  const el = h('section.live-banner.hidden', { 'aria-label': 'Live now' });
  const slidesEl = h('div.lb-slides');
  const dotsEl = h('div.lb-dots', { role: 'tablist' });
  el.append(slidesEl, dotsEl);

  const slides = new Map(); // sport → slide
  let order = [];           // sports in the carousel
  let current = null;       // sport on screen
  let events = {};          // sport → the event to open on click
  let rotateAt = 0;
  let hovering = false;
  let pinger = null;
  // F1 / MotoGP time left: counts down from the last value the feed sent ("44:36", "1:02:10").
  const timeLeft = c => {
    const s = Math.max(0, Math.round(c.seconds - (c.running ? (Date.now() - c.at) / 1000 : 0)));
    const hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
    return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
  };

  const stopOff = union.live.onTiming(v => { const s = v && slides.get(v.sport); if (s) s.update(v); });
  el.addEventListener('mouseenter', () => { hovering = true; });
  el.addEventListener('mouseleave', () => { hovering = false; rotateAt = Date.now() + ROTATE_MS; });

  // Keep each feed running while its slide is in the carousel (the main process stops a feed 30 s
  // after the last ask); every second: clocks, "updated 3s ago", and the carousel turn.
  let lastAsk = 0;
  function ping() {
    if (!document.body.contains(el)) { clearInterval(pinger); stopOff(); union.live.unwatch(); return; }
    if (Date.now() - lastAsk > 10000) { lastAsk = Date.now(); for (const s of order) union.live.watch(s).catch(() => {}); }
    for (const s of slides.values()) s.tick();
    const focusInside = el.contains(document.activeElement);
    if (order.length > 1 && !hovering && !focusInside && Date.now() > rotateAt) go(order[(order.indexOf(current) + 1) % order.length]);
  }

  // liveEvents: events live now or ended within the hour (from union.live.list()).
  function show(liveEvents) {
    events = {};
    const rank = e => ({ live: 0, upcoming: 1, ended: 2 }[e.status] ?? 3); // the part that's on, else the one about to start
    for (const ev of liveEvents) if (!events[ev.sport] || rank(ev) < rank(events[ev.sport])) events[ev.sport] = ev;
    const next = ['f1', 'motogp', 'ufc'].filter(s => events[s]);
    if (next.join() !== order.join()) {
      for (const s of order) if (!next.includes(s)) { slides.get(s)?.el.remove(); slides.delete(s); union.live.unwatch(s).catch(() => {}); }
      order = next;
      for (const s of order) if (!slides.has(s)) { const slide = s === 'ufc' ? ufcSlide() : racingSlide(s); slides.set(s, slide); slidesEl.append(slide.el); union.live.watch(s).catch(() => {}); }
      lastAsk = Date.now();
      dotsEl.replaceChildren(...order.map(s => h('button', { role: 'tab', title: { f1: 'Formula 1', motogp: 'MotoGP', ufc: 'UFC' }[s], 'data-sport': s, onclick: e => { e.stopPropagation(); go(s); } })));
      dotsEl.classList.toggle('hidden', order.length < 2);
    }
    for (const s of order) slides.get(s).setEvent(events[s]);
    if (!order.length) { el.classList.add('hidden'); current = null; return; }
    if (!order.includes(current)) go(order[0], { instant: true });
    el.classList.remove('hidden');
    if (!pinger) pinger = setInterval(ping, 1000);
  }

  function go(sport, { instant = false } = {}) {
    const prev = current;
    current = sport;
    rotateAt = Date.now() + ROTATE_MS;
    for (const [s, slide] of slides) slide.el.classList.toggle('on', s === sport);
    for (const b of dotsEl.children) { const on = b.dataset.sport === sport; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    const shown = slides.get(sport)?.el;
    if (shown && prev && prev !== sport && !instant) shown.animate([{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  // A slide is one big button (click anywhere, or Enter in TV mode) → open the stream for its
  // event. Once the event is over it just says so and opens nothing.
  function slideShell(cls, isOver = () => false) {
    let ev = null;
    const open = () => {
      if (!ev) return;
      if (ev.status === 'ended' || isOver()) { U.toast(`${ev.title} is over.`, { ms: 2500 }); return; }
      Views.playLive(ev);
    };
    const node = h(`div.lb-slide.${cls}`, {
      role: 'button', tabindex: '0',
      onclick: open,
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); open(); } },
    });
    return {
      node,
      event: () => ev,
      setEvent(e) {
        ev = e;
        const name = e?.watch?.[0] ? C.provider(e.watch[0].service)?.name || e.watch[0].service : null;
        node.title = e?.status === 'ended' || isOver() ? 'Event over' : name ? `Watch ${e.title} on ${name}` : e?.title || '';
        node.classList.toggle('ended', e?.status === 'ended' || isOver());
      },
    };
  }

  // Starting within 10 minutes: "Starts in 8:42" (null once it's on).
  const startsIn = ev => {
    if (ev?.status !== 'upcoming') return null;
    const s = Math.max(0, (new Date(ev.startUtc) - Date.now()) / 1000);
    return s < 1 ? 'Starting…' : `Starts in ${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };
  // "START DELAYED · New start 15:32 track time" (the feed's own time, not converted).
  const delayNote = d => h('span.lb-delay', {}, h('b', {}, d.kind === 'Suspended' ? 'SUSPENDED' : `${d.kind === 'Delayed' ? 'START ' : ''}${d.kind.toUpperCase()}`),
    d.at ? h('em', {}, ` · ${d.kind === 'Suspended' ? 'resumes' : 'new start'} ${d.at} track time`) : null);
  const soonBadge = badge => { badge.textContent = 'STARTING SOON'; badge.classList.add('soon'); badge.classList.remove('done'); };

  // Under the LIVE badge: nothing while the data flows; only a problem gets a line ("Couldn’t reach
  // the UFC results. Retrying…", or "Reconnecting…" when nothing has arrived for a minute).
  function freshText(view) {
    const age = view?.updatedAt ? Math.round((Date.now() - view.updatedAt) / 1000) : null;
    return { text: view?.error ? view.error : age != null && age >= 60 ? 'Reconnecting…' : '', stale: Boolean(view?.error) || (age != null && age >= 60) };
  }
  // Set a cell's text; if it changed, flash it.
  const set = (node, text) => {
    if (node.textContent === text) return;
    const first = !node.dataset.seen;
    node.dataset.seen = '1';
    node.textContent = text;
    if (!first) node.animate([{ background: 'rgba(255,255,255,.28)' }, { background: 'transparent' }], { duration: 900 });
  };

  // ======================= F1 / MotoGP =======================
  function racingSlide(sport) {
    const TYRES = { SOFT: ['S', '#ff3b30'], MEDIUM: ['M', '#ffd60a'], HARD: ['H', '#f2f2f2'], INTERMEDIATE: ['I', '#30d158'], WET: ['W', '#0a84ff'] };
    // Flag strip: a waving flag and a label. Chequered: thin columns of squares that rise and fall
    // one after another (a travelling wave) and catch the light, so it ripples like cloth. Plain
    // flags: folds of light and shade sliding across. Double yellow = two flags; safety car = yellow
    // with the marshals' SC / VSC board. See .lb-cloth in app.css.
    const BOARD = { sc: 'SC', vsc: 'VSC' };
    const COLUMNS = 90;
    const waveFlag = art => (art !== 'chequered'
      ? h(`div.lb-cloth.solid.${art}`, {}, art === 'double' ? [h('i'), h('i')] : h('i'))
      : h('div.lb-cloth.chequered', {}, Array.from({ length: COLUMNS }, (_, i) => h('span', { style: { animationDelay: `${(-i * 0.07).toFixed(2)}s`, backgroundPositionX: `${-i * 28}px` } }))));
    let view = null;
    const shell = slideShell(sport === 'f1' ? 'f1' : 'moto', () => view?.status === 'finished');
    const rowEls = new Map();
    const ui = {
      badge: h('span.lb-live', {}, 'LIVE'), fresh: h('span.lb-fresh'),
      title: h('div.lb-title'), session: h('div.lb-session'),
      track: h('div.lb-track'), weather: h('div.lb-weather'),
      lap: h('div.lb-lap'), progress: h('div.lb-progress', {}, h('div')),
      table: h('div.lb-table'), flag: h('div.lb-flag-slot'),
    };
    const head = h('div.lb-row.lb-head', {}, h('span.lb-pos', {}, 'Pos'), h('span'), h('span.lb-name', {}, sport === 'f1' ? 'Driver' : 'Rider'),
      h('span.lb-time', {}, 'Last lap'), h('span.lb-gap', {}, 'Gap'), h('span.lb-int', {}, 'Interval'), h('span.lb-tyre-cell', {}, sport === 'f1' ? 'Tyre' : ''));
    shell.node.append(
      h('div.lb-main', {},
        h('div.lb-left', {},
          h('div.lb-top', {}, ui.badge, ui.fresh),
          h('div.lb-sport', {}, Views.sportBadge(sport)),
          ui.title, ui.session, ui.track, ui.weather),
        h('div.lb-right', {}, h('div.lb-lapbox', {}, ui.lap, ui.progress), head, ui.table)),
      ui.flag);

    const tyre = r => {
      if (!r.tyre) return h('span.lb-tyre.none');
      const [letter, colour] = TYRES[r.tyre] || ['?', '#8e8e93'];
      return h('span.lb-tyre-wrap', { title: `${r.tyre[0]}${r.tyre.slice(1).toLowerCase()}${r.tyreLaps != null ? ` · ${r.tyreLaps} laps old` : ''}${r.stops ? ` · ${r.stops} stop${r.stops > 1 ? 's' : ''}` : ''}` },
        h('span.lb-tyre', { style: { borderColor: colour, color: colour } }, letter), r.tyreLaps != null ? h('small', {}, String(r.tyreLaps)) : null);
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
    function tick() {
      const soon = startsIn(shell.event());
      if (soon) { ui.fresh.textContent = ''; ui.lap.replaceChildren(view?.delay ? delayNote(view.delay) : h('span.lb-countdown', {}, soon.toUpperCase())); return; }
      const f = freshText(view);
      ui.fresh.textContent = f.text;
      ui.fresh.classList.toggle('stale', f.stale);
      const clockEl = ui.lap.querySelector('.lb-clock');
      if (clockEl && view?.clock) clockEl.textContent = timeLeft(view.clock);
    }
    // Before the start: the event's own name and session, the track and weather, a countdown;
    // the timing table waits (the feed still has the previous session in it).
    function soonView(ev) {
      soonBadge(ui.badge);
      ui.title.textContent = ev.title;
      ui.session.textContent = [ev.session, ev.circuit].filter(Boolean).join(' · ');
      if (view && !view.error) { trackArt(); ui.track.className = 'lb-track'; renderWeather(); }
      ui.progress.classList.add('hidden');
      if (!ui.table.querySelector('.lb-wait.soon')) { rowEls.clear(); ui.table.replaceChildren(h('div.lb-wait.soon', {}, `${ev.session} hasn’t started yet. Positions appear here once it does.`)); }
      ui.flag.dataset.key = ''; ui.flag.replaceChildren();
      tick();
    }
    function update(v) {
      if (v) view = v;
      const ev = shell.event();
      if (ev?.status === 'upcoming') return soonView(ev);
      ui.badge.classList.remove('soon');
      tick();
      if (!view || view.error) { ui.session.textContent = view?.error || ''; return; }
      const finished = view.status === 'finished';
      ui.badge.textContent = finished ? 'ENDED' : view.delay ? view.delay.kind.toUpperCase() : 'LIVE';
      ui.badge.classList.toggle('done', finished);
      ui.badge.classList.toggle('soon', !finished && Boolean(view.delay)); // amber for delays
      ui.title.textContent = view.title;
      ui.session.textContent = [view.session, view.circuit].filter(Boolean).join(' · ');
      trackArt();
      ui.track.className = `lb-track${view.flag ? ` flag-${view.flag.kind}` : ''}`;
      renderWeather();
      updateRest();
    }
    function renderWeather() {
      const w = view?.weather;
      ui.weather.replaceChildren(...(w ? [
        h('span', { title: 'Air temperature' }, h('i', {}, '🌡'), `${Math.round(w.air)}° air`),
        w.track != null && Number.isFinite(w.track) ? h('span', { title: 'Track temperature' }, h('i', {}, '🛣'), `${Math.round(w.track)}° track`) : null,
        h(`span${w.rain ? '.rain' : ''}`, {}, h('i', {}, w.rain ? '🌧' : '☀︎'), w.rain ? 'Rain' : 'Dry'),
        w.wind ? h('span', { title: 'Wind' }, h('i', {}, '💨'), `${w.wind} m/s`) : null,
      ].filter(Boolean) : []));
    }
    function updateRest() {
      const finished = view.status === 'finished';
      ui.lap.replaceChildren(finished ? h('span', {}, 'FINISHED')
        : view.delay ? delayNote(view.delay)
        : view.lap ? h('span', {}, 'LAP ', h('b', {}, String(view.lap.now ?? '–')), h('em', {}, ` / ${view.lap.total ?? '–'}`))
        : view.clock ? h('span', {}, h('b.lb-clock', {}, timeLeft(view.clock)), h('em', {}, ' left'))
        : h('span', {}, view.status === 'waiting' ? 'STARTING SOON' : view.status === 'stopped' ? 'STOPPED' : ''));
      const pct = finished ? 100 : view.lap?.total ? Math.min(100, (view.lap.now / view.lap.total) * 100) : 0;
      ui.progress.firstChild.style.width = `${pct}%`;
      ui.progress.classList.toggle('hidden', !pct);
      const rows = (view.rows || []).slice(0, 10).map(rowFor);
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
    return { el: shell.node, setEvent: e => { shell.setEvent(e); update(); }, update, tick };
  }

  // ======================= UFC =======================
  function ufcSlide() {
    let view = null;
    const shell = slideShell('ufc', () => view?.status === 'finished');
    const ui = {
      badge: h('span.lb-live', {}, 'LIVE'), fresh: h('span.lb-fresh'),
      number: h('span.uf-number'), tagline: h('span.uf-tagline'), where: h('span.uf-where'),
      sideA: h('div.uf-side.a'), sideB: h('div.uf-side.b'),
      weight: h('div.uf-weight'), limits: h('div.uf-limits'),
      center: h('div.uf-center'),
      results: h('div.uf-results'), next: h('div.uf-next'), toMain: h('div.uf-tomain'),
    };
    shell.node.append(
      h('div.uf-head', {},
        h('span.uf-brand', {}, Views.sportBadge('ufc'), ui.number),
        ui.tagline, h('div.grow'), ui.where),
      h('div.uf-body', {}, ui.sideA, ui.center, ui.sideB),
      h('div.uf-foot', {}, h('div.uf-status', {}, ui.badge, ui.fresh), ui.results, ui.next),
      ui.toMain);

    // One fighter's half: first name small, LAST NAME big, rank / country / record, and the photo.
    const photoFallback = e => {
      const img = e.target;
      const rest = (img.dataset.fallbacks || '').split('|').filter(Boolean);
      if (rest.length) { img.dataset.fallbacks = rest.slice(1).join('|'); img.src = rest[0]; } else img.style.visibility = 'hidden';
    };
    function sideFor(node, f, { won, lost, extra }) {
      const key = `${f.id}|${f.rank}|${won}|${lost}`;
      if (node.dataset.key !== key) {
        node.dataset.key = key;
        const [first, ...fallbacks] = f.photos || [];
        node.replaceChildren(
          h('div.uf-text', {},
            extra,
            h('div.uf-first', {}, f.first || ''),
            h('div.uf-last', { 'data-len': (n => (n > 12 ? 'xlong' : n > 9 ? 'long' : ''))((f.last || f.name || '').length) }, f.last || f.name),
            h('div.uf-tags', {},
              won ? h('span.uf-chip.win', {}, 'WINNER') : null,
              f.rank ? h(`span.uf-chip${f.rank === 'Champion' ? '.champ' : ''}`, {}, f.rank.toUpperCase()) : null,
              f.country ? h('span', {}, f.country.toUpperCase()) : null,
              f.record ? h('span.uf-record', {}, f.record) : null)),
          h('div.uf-photo', {}, first ? h('img', { src: first, alt: f.name, 'data-fallbacks': fallbacks.join('|'), onerror: photoFallback }) : null));
      } else if (extra) node.firstChild.firstChild.replaceWith(extra);
      node.classList.toggle('won', won);
      node.classList.toggle('lost', lost);
    }
    const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const clockNow = c => Math.max(0, c.roundSeconds - (c.elapsed + (c.paused ? 0 : (Date.now() - c.at) / 1000)));
    const lastName = f => f?.last || f?.name || '';
    function tick() {
      const f = freshText(view);
      ui.fresh.textContent = f.text;
      ui.fresh.classList.toggle('stale', f.stale);
      const c = view?.featured?.status === 'live' ? view.featured.clock : null;
      const clockEl = ui.center.querySelector('.uf-clock');
      if (c && clockEl) clockEl.textContent = mmss(clockNow(c));
      ui.resultsEdges?.();
      const soon = startsIn(shell.event());
      const soonEl = ui.center.querySelector('.uf-upnext');
      if (soonEl) soonEl.textContent = soon || 'Up next';
      if (soon) { soonBadge(ui.badge); ui.fresh.textContent = ''; } else ui.badge.classList.remove('soon');
    }
    function update(v) {
      if (v) view = v;
      if (!view || view.error) { tick(); ui.tagline.textContent = view?.error || ''; return; }
      const b = view.featured;
      ui.number.textContent = view.number || 'FIGHT NIGHT';
      ui.number.classList.toggle('words', !view.number);
      ui.where.textContent = [view.city, view.date ? new Date(view.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : ''].filter(Boolean).join('  /  ').toUpperCase();
      const finished = view.status === 'finished';
      ui.badge.textContent = finished ? 'ENDED' : 'LIVE';
      ui.badge.classList.toggle('done', finished);
      if (!b) { ui.tagline.textContent = view.title; tick(); return; }
      if (shell.event()?.status === 'upcoming') ui.center.dataset.key = ''; // keep the countdown fresh
      ui.tagline.textContent = `${b.mainEvent ? 'The Main Event' : b.coMain ? 'Co-Main Event' : b.part}${view.notice ? ` · ${view.notice}` : ''}`.toUpperCase();
      const done = b.status === 'done';
      const weight = h('div.uf-weight', {}, `${b.weightClass}${b.title ? ' Title Fight' : ''}`.toUpperCase());
      const limits = h('div.uf-limits', {}, [b.lb ? `${b.lb} LB` : null, `${b.rounds} ROUNDS`].filter(Boolean).join('  /  '));
      sideFor(ui.sideA, b.red, { won: done && b.red.winner, lost: done && b.blue.winner, extra: weight });
      sideFor(ui.sideB, b.blue, { won: done && b.blue.winner, lost: done && b.red.winner, extra: limits });

      // Centre: VS, then the round and clock (live), how it ended (done), or "Up next".
      const c = b.clock;
      const centerKey = `${b.id}|${b.status}|${c?.round}|${c?.paused}|${c?.between}|${c?.stage}|${b.result?.method}`;
      if (ui.center.dataset.key !== centerKey) {
        ui.center.dataset.key = centerKey;
        ui.center.replaceChildren(h('div.uf-vs', {}, 'VS'), b.status === 'live' && c?.stage
          ? h('div.uf-timer', {}, h('div.uf-upnext', {}, c.stage)) // "Walkouts": the fight hasn't started yet
          : b.status === 'live'
          ? h('div.uf-timer', {},
            h('div.uf-round', {}, `Round ${c.round}`, h('small', {}, ` of ${b.rounds}`)),
            h('div.uf-clock'),
            c.paused ? h('div.uf-paused', {}, c.between ? `End of round ${c.round}` : 'Paused') : null)
          : done ? h('div.uf-timer', {},
            h('div.uf-method', {}, b.result?.method || 'Final'),
            b.result?.detail ? h('div.uf-detail', {}, b.result.detail) : null,
            b.result?.round ? h('div.uf-detail', {}, `Round ${b.result.round}${b.result.time ? ` · ${b.result.time}` : ''}`) : null)
          : h('div.uf-timer', {}, h('div.uf-upnext', {}, 'Up next'), b.notice || view.notice ? h('div.uf-paused', {}, b.notice || view.notice) : null));
      }
      ui.center.classList.toggle('paused', Boolean(c?.paused));

      // Bottom: every finished fight (latest first) in a row you can scroll sideways (trackpad swipe or
      // mouse wheel), the next fight on the far right. Only rebuilt when a result changes, so the row
      // keeps its scroll position between updates.
      const res = (view.results || []).slice().reverse();
      const resKey = res.map(r => `${r.id}:${r.result?.method || ''}`).join('|');
      if (ui.results.dataset.key !== resKey) {
        ui.results.dataset.key = resKey;
        const keepLeft = ui.resultsTrack?.scrollLeft || 0;
        ui.resultsTrack = h('div.uf-results-track', {}, res.map(r => {
          const winner = r.red.winner ? r.red : r.blue.winner ? r.blue : null;
          const loser = winner === r.red ? r.blue : r.red;
          return h('div.uf-result', { title: `${r.red.name} vs ${r.blue.name} · ${r.weightClass}${r.result?.method ? ` · ${r.result.method}${r.result.round ? ` R${r.result.round}` : ''}` : ''}` },
            winner?.thumb ? h('img', { src: winner.thumb, alt: '', loading: 'lazy', onerror: e => { e.target.style.visibility = 'hidden'; } }) : h('span.uf-noimg'),
            h('div', {}, winner ? h('b', {}, lastName(winner)) : h('b', {}, 'Draw / NC'), winner ? h('small', {}, ` def. ${lastName(loser)}`) : null,
              h('br'), h('small.uf-how', {}, [r.result?.method, r.result?.round ? `R${r.result.round}` : null].filter(Boolean).join(' · '))));
        }));
        // A mouse wheel scrolls the row sideways (trackpads already swipe sideways). At either end the
        // page scrolls as usual.
        const track = ui.resultsTrack;
        track.addEventListener('wheel', e => {
          if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || track.scrollWidth <= track.clientWidth) return;
          const atStart = track.scrollLeft <= 0 && e.deltaY < 0;
          const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1 && e.deltaY > 0;
          if (atStart || atEnd) return;
          e.preventDefault();
          track.scrollBy({ left: e.deltaY, behavior: 'instant' });
        }, { passive: false });
        const edges = () => {
          ui.results.classList.toggle('more-left', track.scrollLeft > 4);
          ui.results.classList.toggle('more-right', track.scrollLeft + track.clientWidth < track.scrollWidth - 4);
        };
        track.addEventListener('scroll', edges, { passive: true });
        ui.resultsEdges = edges; // also re-checked every second (the slide may have been hidden when built)
        ui.results.replaceChildren(...(res.length ? [h('span.uf-label', {}, 'Results'), track] : []));
        track.scrollLeft = keepLeft;
        requestAnimationFrame(edges);
      }
      // Fights left before the main event (the one in progress counts), centred under the bar.
      const bouts = view.bouts || [];
      let mi = bouts.findIndex(x => x.mainEvent); if (mi < 0) mi = bouts.length - 1;
      const main = bouts[mi];
      const left = bouts.slice(0, mi).filter(x => x.status !== 'done').length;
      ui.toMain.textContent = !main || main.status === 'done' ? '' // over: nothing to count
        : left ? `${left} fight${left > 1 ? 's' : ''} until the main event` : 'The Main Event'; // next or on now
      const n = view.next;
      ui.next.replaceChildren(...(n ? [
        h('span.uf-label', {}, `Next · ${n.mainEvent ? 'Main Event' : n.coMain ? 'Co-Main' : n.part}`),
        h('div.uf-nextpair', {},
          n.red.thumb ? h('img', { src: n.red.thumb, alt: '', loading: 'lazy' }) : null,
          h('b', {}, `${lastName(n.red)} vs ${lastName(n.blue)}`),
          n.blue.thumb ? h('img', { src: n.blue.thumb, alt: '', loading: 'lazy' }) : null),
        h('small', {}, n.weightClass),
      ] : []));
      tick();
    }
    return { el: shell.node, setEvent: e => { shell.setEvent(e); tick(); }, update, tick };
  }

  return { el, show };
};
