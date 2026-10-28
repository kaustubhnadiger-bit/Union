Views.search = async function search(root, query) {
  const { h } = U;
  const grid = h('div.grid', {}, C.skeletonCards(12, true));
  root.replaceChildren(h('div.page', {},
    h('div.page-head', {},
      h('div', {}, h('h1.page-title', {}, `“${query}”`), h('div.page-sub', {}, 'Search results from TMDB, with where-to-watch')),
      F.chips()),
    grid));

  try {
    const items = await union.catalog.search(query, F.current());
    if (document.getElementById('searchInput').value.trim() !== query && location.hash.includes('search')) return; // a newer search is running
    grid.replaceChildren(...(items.length ? items.map(i => C.card(i, { variant: 'poster' })) :
      [h('div.state', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'No results'), `Nothing matched “${query}”${F.chips().children.length ? ' with these filters' : ''}.`)]));
  } catch (e) {
    grid.replaceChildren(h('div.state', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'Search failed'), e.message));
  }
};
