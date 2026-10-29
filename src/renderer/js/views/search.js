let latestSearch = 0; // each search gets a number; only the newest one may draw results

Views.search = async function search(root, query) {
  const { h } = U;
  const mine = ++latestSearch;
  const box = document.getElementById('searchInput');
  if (box.value.trim() !== query && document.activeElement !== box) box.value = query; // e.g. arrived via Back
  const grid = h('div.grid', {}, C.skeletonCards(12, true));
  root.replaceChildren(h('div.page', {},
    h('div.page-head', {},
      h('div', {}, h('h1.page-title', {}, `“${query}”`), h('div.page-sub', {}, 'Search results from TMDB, with where-to-watch')),
      F.chips()),
    grid));

  try {
    const items = await union.catalog.search(query, F.current());
    if (mine !== latestSearch) return; // a newer search has started; let it draw
    grid.replaceChildren(...(items.length ? items.map(i => C.card(i, { variant: 'poster' })) :
      [h('div.state', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'No results'), `Nothing matched “${query}”${F.chips().children.length ? ' with these filters' : ''}.`)]));
  } catch (e) {
    grid.replaceChildren(h('div.state', { style: { gridColumn: '1 / -1' } }, h('h3', {}, 'Search failed'), e.message));
  }
};
