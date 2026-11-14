// Live sports: F1 and MotoGP sessions now and next (times in IST), with the live timing banner
// (liveBanner.js) on top while one is running. Refreshes every 60s while open.
Views.liveCard = function liveCard(ev) {
  const { h, fmtTime, fmtDay, countdown, flag } = U;
  const isLive = ev.status === 'live';
  const watchHere = ev.watch.map(w => h('span.flag', {}, flag(w.country), C.provider(w.service)?.name || w.service));
  return h('div.card.live-card', { onclick: () => playLive(ev), title: isLive ? 'Play live' : `Opens ${C.provider(ev.watch[0]?.service)?.name || 'FanCode'}` },
    h('div.card-img', { style: { aspectRatio: 'auto' } },
      h(`div.live-art${isLive ? '' : '.upcoming'}`, {},
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, h('span.sport', {}, (ev.sportName || 'Formula 1').toUpperCase()),
          isLive ? h('span.badge.live', {}, `LIVE · ${ev.elapsedMin}′`) : h('span.badge.other', {}, `in ${countdown(ev.startsInMs)}`)),
        h('div', {}, h('div.ev', {}, ev.title.replace(/ Grand Prix/i, ' GP')), h('div.sess', {}, `${ev.session} · ${fmtDay(ev.startUtc).split(',')[0]} ${fmtTime(ev.startUtc)} IST`)),
        h('div.stripe'))),
    h('div.card-meta', {}, h('span', {}, ev.location), h('span.flags', { style: { margin: 0 } }, watchHere)));
};

async function playLive(ev) {
  try {
    const r = await union.play.live(ev);
    if (r.ok) U.toast(`Opening ${C.provider(r.service)?.name || r.service}… Press Esc to come back.`);
    else if (r.reason === 'no-stream') U.toast(`No stream for ${ev.title} in ${U.countryName(U.state.region?.country || 'IN')}.`, { error: true });
    else U.toast(`${C.provider(r.service)?.name || r.service} isn't in your services.`, { error: true });
  } catch (e) { U.toast(e.message, { error: true }); }
}

Views.live = async function live(root) {
  const { h, fmtTime, fmtDay, countdown, flag, countryName } = U;
  const banner = Views.liveBanner();
  const body = h('div', {}, h('div.state', {}, h('div.spinner'), 'Loading the F1 and MotoGP calendars…'));
  root.replaceChildren(h('div.page', {},
    h('div.page-head', {}, h('div', {}, h('h1.page-title', {}, 'Live'), h('div.page-sub', {}, 'Formula 1 and MotoGP · times in India Standard Time · schedules from Jolpica-F1 and MotoGP'))),
    banner.el,
    body));

  async function refresh() {
    if (!document.body.contains(body)) return clearInterval(timer);
    try {
      const data = await union.live.list();
      banner.show(data.live.map(e => e.sport));
      const sections = [];
      sections.push(C.row(data.live.length ? '● Live Now' : 'Nothing live right now', () => data.live, { render: Views.liveCard, emptyText: data.upcoming[0] ? `Next: ${data.upcoming[0].title} · ${data.upcoming[0].session} in ${countdown(data.upcoming[0].startsInMs)}` : 'Season finished.' }));
      sections.push(C.row('Up Next', () => data.upcoming.slice(0, 8), { render: Views.liveCard }));

      const byDay = {};
      for (const ev of data.upcoming) (byDay[fmtDay(ev.startUtc)] ||= []).push(ev);
      const list = h('div.live-list', {}, h('h2.section-title', {}, 'Schedule'),
        Object.entries(byDay).slice(0, 6).map(([day, evs]) => h('div.day', {}, h('h3', {}, day), evs.map(ev =>
          h('div.event-row', {},
            h('div.t', {}, fmtTime(ev.startUtc)),
            h('div', {}, h('b', {}, `${ev.title} · ${ev.session}`), h('br'), h('small', {}, ev.circuit)),
            h('div.flags', { style: { margin: 0 } }, ev.watch.map(w => h('span.flag', { title: `${countryName(w.country)}: ${C.provider(w.service)?.name}` }, flag(w.country), C.provider(w.service)?.name || w.service,
              w.country === (U.state.region?.country || 'IN') ? (U.state.settings?.myServices.includes(w.service) ? ' ✓' : '') : ' 🌍'))),
            h('small', {}, `in ${countdown(ev.startsInMs)}`))))));
      body.replaceChildren(...sections, list);
    } catch (e) {
      body.replaceChildren(h('div.state', {}, h('h3', {}, 'Couldn’t load live data'), e.message));
    }
  }
  const timer = setInterval(refresh, 60000);
  refresh();
};
