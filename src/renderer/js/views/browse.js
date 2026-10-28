Views.browse = async function browse(root, type = 'all') {
  const { h } = U;
  const titles = { all: 'Browse', movie: 'Movies', tv: 'TV Shows', kids: 'Kids & Cartoons', doc: 'Documentaries' };
  if (type !== 'all' && F.current().type !== type) F.setType(type);
  const filters = F.current();

  const grid = h('div.grid', {}, C.skeletonCards(18, true));
  root.replaceChildren(h('div.page', {},
    h('div.page-head', {},
      h('div', {}, h('h1.page-title', {}, titles[type] || 'Browse'), h('div.page-sub', {}, 'Popular now · badges show whether you can watch here or need a VPN')),
      h('div', {}, F.chips(), h('button.btn.btn-glass.btn-sm', { style: { marginTop: '8px' }, onclick: F.open }, '☰ Filters'))),
    grid));

  try {
    const items = await union.catalog.browse(filters);
    grid.replaceChildren(...(items.length ? items.map(i => C.card(i, { variant: 'poster' })) :
      [h('div.state', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'No matches'), 'Try removing a filter.')]));
  } catch (e) {
    grid.replaceChildren(h('div.state', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'Couldn’t load'), e.message));
  }
};
