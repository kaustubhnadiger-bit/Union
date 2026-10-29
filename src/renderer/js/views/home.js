window.Views = window.Views || {};

Views.home = async function home(root) {
  const { h } = U;
  const page = h('div.page');
  root.replaceChildren(page);

  const heroSlot = h('div.hero.skeleton');
  const liveSlot = h('div');
  const continueSlot = h('div');
  page.append(heroSlot, continueSlot, liveSlot);

  // "Continue Watching": your recently played episodes/movies, newest first (saved on this Mac).
  const renderContinue = entries => {
    const remove = async entry => renderContinue(await union.history.remove(entry.type, entry.id));
    continueSlot.replaceChildren(...(entries.length ? [C.row('Continue Watching', () => entries, {
      sub: `${entries.length} recently played`,
      render: e => C.continueCard(e, { onRemove: remove }),
    })] : []));
  };
  union.history.list().then(renderContinue).catch(() => {});
  const stopWatching = union.history.onChange(entries => { if (page.isConnected) renderContinue(entries); else stopWatching(); });

  // "Live Now" row first, only when something is live.
  union.live.list().then(data => {
    if (!data.live.length) return;
    liveSlot.append(C.row('● Live Now', () => data.live, { sub: data.demo ? 'Demo time is on' : 'Live sports', render: Views.liveCard }));
  }).catch(() => {});

  const rows = await union.home.rows();
  for (const r of rows) {
    if (r.id === 'featured') continue;
    if (r.id === 'mine') page.append(C.row('Coming Soon', () => union.home.upcoming(), { sub: 'New shows, seasons and movies · dates in IST', render: C.comingCard, emptyText: 'Nothing announced yet.' }));
    if (r.id === 'docs') page.append(C.row('Up Next in Live Sports', async () => (await union.live.list()).upcoming.slice(0, 8), { render: Views.liveCard, emptyText: 'No upcoming events.' }));
    page.append(C.row(r.title, () => union.home.row(r.id), { sub: r.id === 'vpn' ? 'On your services in other countries' : undefined }));
  }

  try {
    let featured = (await union.home.row('featured')).filter(f => f.backdrop);
    // None of the featured picks streaming right now? Use trending titles so the banner is never empty.
    if (!featured.length) featured = (await union.home.row('trending')).filter(f => f.backdrop).slice(0, 6);
    if (featured.length) heroSlot.replaceWith(C.hero(featured));
    else heroSlot.remove();
  } catch (e) {
    heroSlot.replaceWith(h('div.state', {}, h('h3', {}, 'Couldn’t reach TMDB'), e.message, h('div', { style: { marginTop: '14px' } }, h('button.btn.btn-glass.btn-sm', { onclick: () => location.hash = '#/settings' }, 'Open Settings'))));
  }
};
