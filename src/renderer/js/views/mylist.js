// My List: your watchlist, grouped by genre, platform, region, type or when you added it.
Views.mylist = async function mylist(root) {
  const { h, flag, countryName, state } = U;
  // TMDB genre ids → names (movie + TV lists; stable ids).
  const GENRES = { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family',
    14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Science Fiction', 10770: 'TV Movie',
    53: 'Thriller', 10752: 'War', 37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News', 10764: 'Reality',
    10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics' };
  const MODES = [['genre', 'Genre'], ['platform', 'Platform'], ['region', 'Region'], ['type', 'Type'], ['recent', 'Recently added']];
  let mode = (() => { try { return localStorage.getItem('mylist-group') || 'platform'; } catch { return 'platform'; } })();

  const body = h('div', {}, h('div.state', {}, h('div.spinner'), 'Loading your list…'));
  const segEl = h('div.seg.mylist-seg');
  root.replaceChildren(h('div.page', {},
    h('div.page-head', {}, h('div', {}, h('h1.page-title', {}, 'My List'), h('div.page-sub', {}, `Saved on this ${U.device}. Add titles with “＋ My List” on any details page.`)), segEl),
    body));

  let items = [];
  const here = () => U.state.region?.country || U.state.settings?.homeCountry || 'IN';
  const providerName = k => C.provider(k)?.name || k;

  function groupsFor(list) {
    const groups = new Map(); // title → { key, items, order }
    const put = (title, item, order = 50) => { if (!groups.has(title)) groups.set(title, { items: [], order }); groups.get(title).items.push(item); };
    for (const it of list) {
      const a = it.avail;
      if (mode === 'genre') {
        const names = (it.genreIds || []).map(g => GENRES[g]).filter(Boolean);
        (names.length ? names : ['Other']).forEach(n => put(n, it, n === 'Other' ? 99 : 10));
      } else if (mode === 'platform') {
        if (a?.status === 'available') a.here.mine.forEach(k => put(providerName(k), it, (state.settings?.myServices || []).indexOf(k)));
        else if (a?.status === 'vpn') put('🌍 Needs VPN', it, 80);
        else if (a?.status === 'other') put('Not on your services', it, 90);
        else put('Not streaming right now', it, 95);
      } else if (mode === 'region') {
        if (a?.status === 'available') put(`${flag(here())} Watch now in ${countryName(here())}`, it, 0);
        else if (a?.status === 'vpn' && a.vpnCountries?.[0]) put(`${flag(a.vpnCountries[0])} ${countryName(a.vpnCountries[0])} · needs VPN`, it, 20);
        else if (a?.status === 'other') put('Not on your services', it, 90);
        else put('Not streaming right now', it, 95);
      } else if (mode === 'type') {
        put(it.type === 'tv' ? 'TV Shows' : 'Movies', it, it.type === 'tv' ? 1 : 0);
      } else {
        put('Recently added', it, 0);
      }
    }
    return [...groups.entries()].sort((x, y) => x[1].order - y[1].order || x[0].localeCompare(y[0]));
  }

  function listCard(it) {
    const card = C.card(it, { variant: 'poster', listButton: false }) // ✕ in the corner instead;
    const remove = h('button.mini.list-remove', { title: 'Remove from My List', onclick: async e => {
      e.stopPropagation();
      await union.watchlist.remove(it.type, it.id);
      items = items.filter(x => !(x.type === it.type && x.id === it.id));
      U.toast(`Removed ${it.title} from My List`, { ms: 2000 });
      render();
    } }, '✕');
    card.querySelector('.card-img').append(remove);
    return card;
  }

  function render() {
    segEl.replaceChildren(...MODES.map(([v, l]) => h(`button${v === mode ? '.on' : ''}`, { onclick: () => { mode = v; try { localStorage.setItem('mylist-group', v); } catch { /* fine */ } render(); } }, l)));
    if (!items.length) {
      body.replaceChildren(h('div.state', {}, h('h3', {}, 'Your list is empty'), 'Open any show or movie and press “＋ My List”.'));
      return;
    }
    const sorted = [...items].sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
    body.replaceChildren(...groupsFor(sorted).map(([title, g]) =>
      C.row(title, () => g.items, { sub: `${g.items.length} title${g.items.length === 1 ? '' : 's'}`, render: listCard })));
  }

  try { items = await union.watchlist.list(); } catch (e) { body.replaceChildren(h('div.state', {}, h('h3', {}, 'Couldn’t load your list'), e.message)); return; }
  render();
};
