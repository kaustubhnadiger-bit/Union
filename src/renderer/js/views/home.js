window.Views = window.Views || {};

Views.home = async function home(root) {
  const { h } = U;
  const page = h('div.page');
  root.replaceChildren(page);

  const heroSlot = h('div.hero.skeleton');
  const liveSlot = h('div');
  page.append(heroSlot, liveSlot);

  // "Live Now" row first, only when something is live.
  union.live.list().then(data => {
    if (!data.live.length) return;
    liveSlot.append(C.row('● Live Now', () => data.live, { sub: data.demo ? 'Demo time is on' : 'Live sports', render: Views.liveCard }));
  }).catch(() => {});

  const rows = await union.home.rows();
  for (const r of rows) {
    if (r.id === 'featured') continue;
    if (r.id === 'docs') page.append(C.row('Up Next in Live Sports', async () => (await union.live.list()).upcoming.slice(0, 8), { render: Views.liveCard, emptyText: 'No upcoming events.' }));
    page.append(C.row(r.title, () => union.home.row(r.id), { sub: r.id === 'vpn' ? 'On your services in other countries' : undefined }));
  }

  try {
    const featured = await union.home.row('featured');
    heroSlot.replaceWith(C.hero(featured.filter(f => f.backdrop)));
  } catch (e) {
    heroSlot.replaceWith(h('div.state', {}, h('h3', {}, 'Couldn’t reach TMDB'), e.message, h('div', { style: { marginTop: '14px' } }, h('button.btn.btn-glass.btn-sm', { onclick: () => location.hash = '#/settings' }, 'Open Settings'))));
  }
};
