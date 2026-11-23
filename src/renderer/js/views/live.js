// Live sports: F1, MotoGP and UFC sessions now and over the next 8 weeks (times in this computer's
// own time zone), with the
// live timing banner (liveBanner.js) on top while one is running. Filter by sport; refreshes every
// 60s while open.

// Sport logo shown next to event names: the official F1 / MotoGP / UFC marks (assets/sports/*.svg),
// used as a mask so they take the surrounding text colour (F1 stays red).
const SPORT_NAMES = { f1: 'Formula 1', motogp: 'MotoGP', ufc: 'UFC' };
Views.sportBadge = sport => U.h(`span.sport-logo.${sport}`, { role: 'img', 'aria-label': SPORT_NAMES[sport] || sport, title: SPORT_NAMES[sport] || sport });

// Where to watch, as chips: a flag only when the stream is in another country (e.g. Apple TV 🇺🇸 for
// F1), with ✓ when it's one of your services here.
Views.watchChips = function watchChips(ev, { full = false } = {}) {
  const { h, flag, countryName } = U;
  const here = U.state.region?.country || 'IN';
  return ev.watch.map(w => {
    const abroad = w.country !== here;
    const name = C.provider(w.service)?.name || w.service;
    const mine = !abroad && U.state.settings?.myServices.includes(w.service);
    return h('span.flag', { title: abroad ? `${name} in ${countryName(w.country)} (needs a VPN from here)` : name }, abroad ? `${flag(w.country)} ` : '', name, full && mine ? ' ✓' : '');
  });
};

// Banner picture for a tile: the race photo (F1, MotoGP) or the headline fight's two fighters (UFC).
function tileArt(art) {
  const { h } = U;
  if (!art) return null;
  const hideOnError = e => { e.target.style.display = 'none'; };
  if (art.kind === 'photo') return h('div.art-bg.photo', {}, h('img', { src: art.url, alt: '', loading: 'lazy', decoding: 'async', onerror: e => e.target.closest('.live-art')?.classList.remove('has-art') }));
  if (art.kind === 'fight') return h('div.art-bg.fight', {}, h('div.fighters', {}, art.fighters.map((f, i) =>
    h(`img.fighter.f${i}`, { src: f.img, alt: f.name, title: f.name, loading: 'lazy', decoding: 'async', onerror: hideOnError }))));
  return null;
}

Views.liveCard = function liveCard(ev) {
  const { h, localTime, localDay, countdown, tzName } = U;
  const isLive = ev.status === 'live';
  const art = tileArt(ev.art);
  return h('div.card.live-card', { onclick: () => playLive(ev), title: isLive ? 'Play live' : ev.watch[0] ? `Opens ${C.provider(ev.watch[0].service)?.name}` : 'Not on your services' },
    h('div.card-img', { style: { aspectRatio: 'auto' } },
      h(`div.live-art${isLive ? '' : '.upcoming'}${art ? `.has-art.art-${ev.art.kind}` : ''}`, {},
        art,
        h('div.live-top', {}, h('span.sport', {}, Views.sportBadge(ev.sport)),
          ev.notice ? h('span.badge.notice', {}, ev.notice) : isLive ? h('span.badge.live', {}, `LIVE · ${ev.elapsedMin}′`) : h('span.badge.other', {}, `in ${countdown(ev.startsInMs)}`)),
        h('div.live-text', {}, h('div.ev', {}, ev.title.replace(/ Grand Prix/i, ' GP').replace(/^UFC Fight Night: /, 'UFC FN: ')), h('div.sess', {}, `${ev.session} · ${localDay(ev.startUtc).split(',')[0]} ${localTime(ev.startUtc)} ${tzName()}`)),
        art ? null : h('div.stripe'))),
    h('div.card-meta', {}, h('span', {}, ev.location), h('span.flags', { style: { margin: 0 } }, Views.watchChips(ev))));
};

Views.playLive = ev => playLive(ev); // the big banner opens streams too

async function playLive(ev) {
  try {
    const r = await union.play.live(ev);
    if (r.ok) U.toast(`Opening ${C.provider(r.service)?.name || r.service}… Press Esc to come back.`);
    else if (r.reason === 'signin') {
      const name = C.provider(r.service)?.name || r.service;
      U.modal({
        title: `Sign in to ${name} first`,
        body: `You're not signed in to ${name} inside Union, so this would just land on a login page. Log in once and it's remembered.`,
        actions: [{ label: 'Cancel' }, { label: `Log in to ${name}`, primary: true, onClick: () => union.services.login(r.service) }],
      });
    } else if (r.reason === 'no-stream') U.toast(`No stream for ${ev.title} in ${U.countryName(U.state.region?.country || 'IN')}.`, { error: true });
    else U.toast(`${C.provider(r.service)?.name || r.service} isn't in your services.`, { error: true });
  } catch (e) { U.toast(e.message, { error: true }); }
}

Views.live = async function live(root) {
  const { h, localTime, localDay, countdown, tzName } = U;
  const banner = Views.liveBanner();
  // Sport filter (remembered on this computer): All, F1, MotoGP or UFC.
  const SPORTS = [['all', 'All'], ['f1', 'F1'], ['motogp', 'MotoGP'], ['ufc', 'UFC']];
  let pick = 'all';
  try { pick = localStorage.getItem('live-sport') || 'all'; } catch { /* fine */ }
  let lastData = null;
  // Logo buttons; the picked one grows and glows in its sport's colour. Built once and updated in
  // place, so keyboard / TV-mode focus stays on the button you pressed.
  const filterBar = h('div.live-filter', { role: 'tablist', 'aria-label': 'Sport' },
    SPORTS.map(([v, l]) => h(`button.${v}`, {
      role: 'tab', 'data-sport': v, title: v === 'all' ? 'All sports' : SPORT_NAMES[v],
      onclick: () => { pick = v; try { localStorage.setItem('live-sport', v); } catch { /* fine */ } renderFilter(); if (lastData) render(lastData); },
    }, v === 'all' ? l : Views.sportBadge(v))));
  const renderFilter = () => filterBar.querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', b.dataset.sport === pick);
    b.setAttribute('aria-selected', String(b.dataset.sport === pick));
  });
  renderFilter();
  const body = h('div', {}, h('div.state', {}, h('div.spinner'), 'Loading the F1, MotoGP and UFC calendars…'));
  root.replaceChildren(h('div.page', {},
    h('div.page-head', {}, h('div', {}, h('h1.page-title', {}, 'Live'), h('div.page-sub', {}, 'Formula 1, MotoGP and UFC · schedules from Jolpica-F1 / OpenF1, MotoGP and ESPN'))),
    banner.el,
    filterBar,
    body));

  async function refresh() {
    if (!document.body.contains(body)) return clearInterval(timer);
    try {
      lastData = await union.live.list();
      banner.show([...lastData.live, ...(lastData.startingSoon || []), ...(lastData.justEnded || [])]); // up 10 min before the start, until an hour after the end
      render(lastData);
    } catch (e) {
      body.replaceChildren(h('div.state', {}, h('h3', {}, 'Couldn’t load live data'), e.message));
    }
  }

  function render(all) {
    const keep = ev => pick === 'all' || ev.sport === pick;
    const data = { live: all.live.filter(keep), upcoming: all.upcoming.filter(keep) };
    // A calendar that didn't load isn't an empty season: say so (it's retried every minute).
    const down = (all.unavailable || []).filter(s => pick === 'all' || s === pick).map(s => SPORTS.find(x => x[0] === s)?.[1] || s);
    const downText = down.length ? `Couldn’t reach the ${down.join(' and ')} calendar${down.length > 1 ? 's' : ''}. Trying again every minute.` : null;
    const sections = [];
    sections.push(C.row(data.live.length ? [C.liveDot(), 'Live Now'] : 'Nothing live right now', () => data.live, { render: Views.liveCard, emptyText: data.upcoming[0] ? `Next: ${data.upcoming[0].title} · ${data.upcoming[0].session} in ${countdown(data.upcoming[0].startsInMs)}` : downText || 'Season finished.' }));
    sections.push(C.row('Up Next', () => data.upcoming.slice(0, 8), { render: Views.liveCard }));

    const byDay = {};
    for (const ev of data.upcoming) (byDay[localDay(ev.startUtc)] ||= []).push(ev);
    const list = h('div.live-list', {}, h('h2.section-title', {}, 'Schedule'),
      down.length && Object.keys(byDay).length ? h('div.state', {}, downText) : null,
      Object.keys(byDay).length ? null : h('div.state', {}, downText || `Nothing on in the next 8 weeks${pick === 'all' ? '' : ` for ${SPORTS.find(x => x[0] === pick)[1]}`}.`),
      Object.entries(byDay).map(([day, evs]) => h('div.day', {}, h('h3', {}, day), evs.map(ev =>
        h('div.event-row', {},
          h('div.t', {}, localTime(ev.startUtc)),
          h('div', {}, h('b', {}, Views.sportBadge(ev.sport), `${ev.title} · ${ev.session}`), h('br'), h('small', {}, [ev.circuit, ev.bouts ? `${ev.bouts} fights` : null].filter(Boolean).join(' · '))),
          h('div.flags', { style: { margin: 0 } }, Views.watchChips(ev, { full: true })),
          ev.notice ? h('span.notice-chip', {}, ev.notice) : h('small', {}, `in ${countdown(ev.startsInMs)}`))))));
    body.replaceChildren(...sections, list);
  }
  const timer = setInterval(refresh, 60000);
  refresh();
};
