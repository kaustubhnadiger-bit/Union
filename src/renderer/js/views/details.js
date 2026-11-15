Views.details = async function details(root, type, id) {
  const { h, img, flag, countryName, runtime, fmtDate } = U;
  root.replaceChildren(h('div.page', {}, h('div.detail-hero.skeleton')));

  let d, avail, order, signedIn;
  try {
    [d, avail, order, signedIn] = await Promise.all([union.title.details(type, id), union.title.availability(type, id), union.play.order().catch(() => ({ effective: [] })), union.services.status().catch(() => ({}))]);
  } catch (e) {
    root.replaceChildren(h('div.state', {}, h('h3', {}, 'Couldn’t load this title'), e.message));
    return;
  }
  const item = { ...d, avail };
  union.play.prefetch({ type, id, title: d.title }).catch(() => {}); // Play's lookups start now, in the background
  // JioHotstar listings are checked (JustWatch often has them wrong): what's already known is used
  // now; if it hasn't been checked yet, the check runs and the page redraws when it's done.
  const checks = await union.play.checkListings({ type, id, title: d.title }, { cachedOnly: true }).catch(() => ({}));
  if (avail.here.mine.includes('hotstar') && !checks.hotstar) {
    const here = location.hash;
    union.play.checkListings({ type, id, title: d.title }).then(res => {
      if (res.hotstar && res.hotstar !== 'ok' && location.hash === here && document.body.contains(root.firstChild)) Views.details(root, type, id);
    }).catch(() => {});
  }
  const region = avail.region;

  // ---------- header ----------
  const meta = [d.year, type === 'tv' ? `${d.numberOfSeasons} Season${d.numberOfSeasons === 1 ? '' : 's'}` : runtime(d.runtime), d.certification, d.rating ? `★ ${d.rating.toFixed(1)}` : '']
    .filter(Boolean).join(' · ');
  // Your services that have it here, in the order Play will actually try them: your Play order
  // (Settings → Play order), with services you're signed out of moved to the end (Play skips them).
  const rank = k => { const i = order.effective.indexOf(k); return (i === -1 ? 99 : i) + (signedIn[k] === false ? 100 : 0); };
  const myHere = [...avail.here.mine].filter(k => !checks[k] || checks[k] === 'ok').sort((a, b) => rank(a) - rank(b));
  const notThere = avail.here.mine.filter(k => checks[k] === 'missing'); // listed, but the service doesn't have it
  const needsPlan = avail.here.mine.filter(k => checks[k] === 'plan');   // there, but not on your plan
  const playable = avail.status === 'available' && myHere.length > 0;
  const streamingNow = !['none', 'rent'].includes(avail.status);
  const launch = d.launch;
  const launchAt = launch ? new Date(`${launch.date}T00:00:00+05:30`) : null; // TMDB gives a date; we count to midnight IST
  const launchDateText = launchAt ? launchAt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';

  // Live countdown panel for anything that launches in the future (premiere, new season, release).
  let launchPanel = null;
  if (launch) {
    const cells = ['days', 'hours', 'mins', 'secs'].map(u => h('div', {}, h('b', {}, '–'), h('small', {}, u)));
    const tick = () => {
      if (!document.body.contains(launchPanel)) return clearInterval(timer);
      const ms = Math.max(0, launchAt - Date.now());
      const parts = [Math.floor(ms / 86400000), Math.floor(ms / 3600000) % 24, Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
      parts.forEach((v, i) => { cells[i].firstChild.textContent = String(v).padStart(i ? 2 : 1, '0'); });
    };
    const whereEl = launch.service ? [C.logo(launch.service), C.provider(launch.service)?.name || launch.where] : [launch.where];
    launchPanel = h('div.launch-panel', {},
      h('div', {}, h('div.what', {}, `Coming soon · ${launch.label}`), h('div.when', {}, launchDateText), h('div.launch-where', {}, ...whereEl)),
      h('div.countdown', {}, cells));
    const timer = setInterval(tick, 1000);
    setTimeout(tick, 0);
  }
  // ＋ My List (watchlist) toggle.
  const listItem = { type, id, title: d.title, year: d.year, poster: d.poster, backdrop: d.backdrop, genreIds: d.genreIds };
  const listBtn = h('button.btn.btn-glass.list-btn', {});
  const setListBtn = inList => { listBtn.textContent = inList ? '✓ In My List' : '＋ My List'; listBtn.classList.toggle('in-list', inList); listBtn.dataset.inList = String(inList); };
  listBtn.addEventListener('click', async () => {
    const inList = listBtn.dataset.inList === 'true';
    if (inList) await union.watchlist.remove(type, id); else await union.watchlist.add(listItem);
    setListBtn(!inList);
    U.toast(inList ? `Removed ${d.title} from My List` : `Added ${d.title} to My List`, { ms: 2200 });
  });
  setListBtn(false);
  union.watchlist.has(type, id).then(setListBtn).catch(() => {});

  // Score chips in the header (IMDb · Rotten Tomatoes · Letterboxd), filled in when ratings load.
  const scoreChips = h('span.score-chips');

  const header = h('section.detail-hero', {},
    d.backdrop ? h('img', { src: img(d.backdrop, 'original'), alt: '' }) : null,
    h('div.detail-info', {},
      h('div.hero-kicker', {}, d.genres.map(g => g.name).join(' · ')),
      h('h1.hero-title', {}, d.title),
      h('div.hero-meta.page-badges', {}, !streamingNow && launch ? h('span.badge.soon', {}, `Coming ${launchAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`) : C.badge(avail, { long: true }), h('span', {}, meta), scoreChips),
      d.tagline ? h('div', { style: { fontStyle: 'italic', color: 'var(--text-2)', marginBottom: '10px' } }, d.tagline) : null,
      h('p.hero-overview', { style: { WebkitLineClamp: 4 } }, d.overview),
      h('div.actions', {},
        !streamingNow && launch
          ? h('button.btn.btn-primary', { disabled: true, title: 'Not out yet' }, `Coming ${launchAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`)
          : h('button.btn.btn-primary', { onclick: () => C.playTitle(item) }, playable ? `▶ Play on ${C.provider(myHere[0])?.name || myHere[0]}` : avail.status === 'vpn' ? '🌍 Play with VPN' : (notThere.length || needsPlan.length) && !myHere.length ? '▶ Try to play' : '▶ Play'),
        myHere.length > 1 ? myHere.slice(1).map(k => h('button.btn.btn-glass', { onclick: () => C.playTitle(item, { service: k }), title: signedIn[k] === false ? 'You’re signed out of this service' : '' }, `on ${C.provider(k)?.name}${signedIn[k] === false ? ' (sign in)' : ''}`)) : null,
        listBtn,
        avail.perCountry?.[region]?.link ? h('button.btn.btn-glass', { onclick: () => union.openExternal(avail.perCountry[region].link) }, 'Open in Browser ↗') : null),
      launchPanel));

  // Needs a VPN, but only in countries your VPN has no servers in (e.g. China) → big red notice.
  // Uses NordVPN's live country list; if that list isn't loaded, don't guess.
  const vpnCountriesSupported = (window.V?.status()?.countries || []).map(c => c.code);
  const unsupportedBar = avail.status === 'vpn' && vpnCountriesSupported.length && !avail.vpnCountries.some(c => vpnCountriesSupported.includes(c))
    ? h('div.vpn-unsupported', { role: 'alert' },
        h('div.vu-icon', {}, '!'),
        h('div', {},
          h('b', {}, 'Your VPN doesn’t support this region'),
          h('p', {}, `${d.title} is only available on your services in countries NordVPN has no servers in. You can still watch it by connecting another VPN app (e.g. Proton) to one of these countries; Union notices the new country:`),
          h('div.flags', {}, avail.vpnCountries.slice(0, 10).map(c => h('span.flag', { title: countryName(c) }, flag(c), c)))))
    : null;
  if (unsupportedBar) header.querySelector('.detail-info').append(unsupportedBar);

  // ---------- where to watch ----------
  const whereItems = [];
  for (const k of myHere) whereItems.push(h('div.where-item', {}, C.logo(k), h('div.grow', {}, h('b', {}, C.provider(k)?.name), h('small', {}, `✓ Included in your subscription · ${flag(region)} ${countryName(region)}`)),
    h('button.btn.btn-primary.btn-sm', { onclick: () => C.playTitle(item, { service: k }) }, '▶ Play')));
  for (const k of needsPlan) whereItems.push(h('div.where-item.dim', {}, C.logo(k), h('div.grow', {}, h('b', {}, C.provider(k)?.name), h('small', {}, `Needs a higher ${C.provider(k)?.name} plan (yours shows a paywall)`))));
  for (const k of notThere) whereItems.push(h('div.where-item.dim', {}, C.logo(k), h('div.grow', {}, h('b', {}, C.provider(k)?.name), h('small', {}, `Not on ${C.provider(k)?.name} right now. It’s listed by JustWatch, but ${C.provider(k)?.name} doesn’t have it.`))));
  for (const [k, cs] of Object.entries(avail.abroad)) {
    if (avail.here.mine.includes(k)) continue;
    whereItems.push(h('div.where-item', {}, C.logo(k), h('div.grow', {}, h('b', {}, C.provider(k)?.name), h('small', {}, `🌍 Needs VPN: available in ${cs.length} countr${cs.length === 1 ? 'y' : 'ies'}`),
      h('div.flags', {}, cs.slice(0, 12).map(c => h('span.flag', { title: countryName(c) }, flag(c), c)), cs.length > 12 ? h('span.flag', {}, `+${cs.length - 12}`) : null))));
  }
  for (const k of avail.here.others) {
    const name = C.provider(k)?.name || k;
    whereItems.push(h('div.where-item', {}, C.logo(k, name), h('div.grow', {}, h('b', {}, name), h('small', {}, `✕ Not one of your services · ${countryName(region)}`))));
  }
  if (avail.here.rentBuy.length) whereItems.push(h('div.where-item', {}, h('div.logo.text', { style: { background: '#8e6d00' } }, '₹'), h('div.grow', {}, h('b', {}, 'Rent or buy'), h('small', {}, avail.here.rentBuy.slice(0, 4).join(', ')))));
  // Not out yet: say where and when it launches instead of "not streaming anywhere".
  if (!streamingNow && launch) {
    const name = launch.service ? C.provider(launch.service)?.name : launch.where;
    whereItems.unshift(h('div.where-item', {}, launch.service ? C.logo(launch.service) : h('div.logo.text', { style: { background: '#8e6d00' } }, launch.kind === 'cinema' ? '🎬' : '⏳'),
      h('div.grow', {}, h('b', {}, `${launch.label}${name ? ` · ${name}` : ''}`), h('small', {}, `Launches ${launchDateText} (India time)${launch.service && !(U.state.settings?.myServices || []).includes(launch.service) ? ' · not one of your services' : ''}`))));
  }
  if (!whereItems.length) whereItems.push(h('div.where-item', {}, h('div.grow', {}, h('b', {}, 'Not streaming anywhere we know of'), h('small', {}, 'TMDB has no streaming data for this title.'))));

  const main = h('div', {},
    h('h2.section-title', {}, 'Where to Watch'),
    h('div.where', {}, whereItems),
    avail.status !== 'available' && avail.vpnCountries.length ? h('p', { style: { color: 'var(--text-2)', fontSize: '12.5px', marginTop: '10px' } },
      'Some subscriptions only work in their home country (for example JioHotstar is India-only), and services may block VPNs.') : null);

  // ---------- ratings & reviews (IMDb, Rotten Tomatoes, Letterboxd) ----------
  const ratingsBox = h('div.ratings', {}, h('div.rating-card.skeleton'), h('div.rating-card.skeleton'), h('div.rating-card.skeleton'));
  const reviewsBox = h('div.reviews');
  main.append(h('h2.section-title', {}, 'Ratings & Reviews'), ratingsBox, reviewsBox);
  const fmtVotes = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n || ''));
  const link = (label, url) => url ? h('a.rating-link', { href: '#', onclick: e => { e.preventDefault(); union.openExternal(url); } }, label) : null;
  union.title.ratings(type, id).then(r => {
    const cards = [];
    if (r.imdb) cards.push(h('div.rating-card.imdb', {},
      h('div.rc-brand', {}, 'IMDb'),
      h('div.rc-score', {}, r.imdb.score ? r.imdb.score.toFixed(1) : '—', h('small', {}, '/10')),
      h('div.rc-sub', {}, r.imdb.votes ? `${fmtVotes(r.imdb.votes)} ratings` : 'No rating yet'),
      link('Read IMDb reviews ↗', r.imdb.reviewsUrl)));
    if (r.rottenTomatoes) cards.push(h('div.rating-card.rt', {},
      h('div.rc-brand', {}, r.rottenTomatoes.score >= 60 ? '🍅 Rotten Tomatoes' : '🤢 Rotten Tomatoes'),
      h('div.rc-score', {}, `${r.rottenTomatoes.score}%`),
      h('div.rc-sub', {}, r.rottenTomatoes.certifiedFresh ? 'Certified Fresh · critics' : 'Tomatometer · critics')));
    if (r.letterboxd) cards.push(h('div.rating-card.lb', {},
      h('div.rc-brand', {}, h('span.lb-dots', {}, h('i'), h('i'), h('i')), 'Letterboxd'),
      h('div.rc-score', {}, r.letterboxd.rating ? r.letterboxd.rating.toFixed(1) : '—', h('small', {}, '/5')),
      h('div.rc-sub', {}, r.letterboxd.count ? `${fmtVotes(r.letterboxd.count)} ratings` : ''),
      link('Read Letterboxd reviews ↗', r.letterboxd.reviewsUrl)));
    ratingsBox.replaceChildren(...(cards.length ? cards : [h('div.row-empty', { style: { padding: 0 } }, 'No ratings found for this title.')]));
    // Small chips next to the year/rating in the header.
    scoreChips.replaceChildren(...[
      r.imdb?.score ? h('span.score-chip.imdb', {}, 'IMDb ', r.imdb.score.toFixed(1)) : null,
      r.rottenTomatoes ? h('span.score-chip.rt', {}, `🍅 ${r.rottenTomatoes.score}%`) : null,
      r.letterboxd?.rating ? h('span.score-chip.lb', {}, `Letterboxd ${r.letterboxd.rating.toFixed(1)}`) : null,
    ].filter(Boolean));
    const reviews = r.letterboxd?.reviews || [];
    reviewsBox.replaceChildren(...(reviews.length ? [
      h('div.reviews-head', {}, 'Popular reviews on Letterboxd'),
      ...reviews.map(rv => h('div.review', {},
        h('div.review-top', {}, h('b', {}, rv.author), rv.stars ? h('span.review-stars', {}, rv.stars) : null),
        h('p', {}, rv.text),
        link('Read on Letterboxd ↗', rv.url))),
    ] : r.letterboxdFilmsOnly ? [h('p.review-note', {}, 'Letterboxd covers films only; for shows, see the IMDb reviews.')] : []));
  }).catch(() => ratingsBox.replaceChildren(h('div.row-empty', { style: { padding: 0 } }, 'Couldn’t load ratings right now.')));

  // ---------- seasons + episodes ----------
  if (type === 'tv' && d.seasons.length) {
    const epList = h('div.episodes');
    const seasonBar = h('div.seasons');
    const loadSeason = async n => {
      [...seasonBar.children].forEach(b => b.classList.toggle('on', Number(b.dataset.n) === n));
      epList.replaceChildren(...Array.from({ length: 4 }, () => h('div.ep', {}, h('div.ep-still.skeleton'), h('div'))));
      try {
        const s = await union.title.season(id, n);
        epList.replaceChildren(...s.episodes.map(e => h('div.ep', { onclick: ev => { if (ev.target.closest('.ep-still')) return; ev.currentTarget.classList.toggle('expanded'); } },
          h('div.ep-still', { onclick: () => C.playTitle(item, { season: n, episode: e.number, episodeName: e.name }), title: `Play S${n} E${e.number}` },
            e.still ? h('img', { src: img(e.still, 'w300'), alt: '', loading: 'lazy' }) : null, h('div.ep-play', {}, h('span', {}, '▶'))),
          h('div', {},
            h('div.ep-num', {}, `Episode ${e.number}`),
            h('div.ep-name', {}, e.name),
            h('div.ep-desc', {}, e.overview || 'No description yet.'),
            h('div.ep-foot', {}, [fmtDate(e.airDate), runtime(e.runtime), e.rating ? `★ ${e.rating.toFixed(1)}` : ''].filter(Boolean).join(' · '))))));
        if (!s.episodes.length) epList.replaceChildren(h('div.row-empty', {}, 'No episodes listed.'));
      } catch (err) { epList.replaceChildren(h('div.row-empty', {}, `Couldn't load episodes: ${err.message}`)); }
    };
    d.seasons.forEach(s => seasonBar.append(h('button.chip', { 'data-n': s.number, onclick: () => loadSeason(s.number) }, s.name || `Season ${s.number}`)));
    main.append(h('h2.section-title', {}, 'Episodes'), seasonBar, epList);
    loadSeason(d.seasons[0].number);
  }

  // ---------- side column ----------
  const side = h('div', {},
    h('div.side-card', {}, h('h4', {}, 'About'),
      h('div.kv', {},
        h('span', {}, 'Type'), h('span', {}, type === 'tv' ? 'TV Show' : 'Movie'),
        h('span', {}, 'Released'), h('span', {}, d.year || '—'),
        h('span', {}, 'Genres'), h('span', {}, d.genres.map(g => g.name).join(', ') || '—'),
        h('span', {}, 'Your region'), h('span', {}, `${flag(region)} ${countryName(region)}`),
        streamingNow ? [h('span', {}, 'Streams in'), h('span', {}, `${avail.countryCount} countries`)] : launch ? [h('span', {}, 'Launches'), h('span', {}, launchDateText)] : [])),
    d.cast.length ? h('div.side-card', {}, h('h4', {}, 'Cast'),
      h('div.cast', {}, d.cast.map(c => h('div.cast-item', {}, c.photo ? h('img', { src: img(c.photo, 'w185'), alt: '', loading: 'lazy' }) : h('div.ph'), c.name, h('small', {}, c.character))))) : null);

  root.replaceChildren(h('div.page', {},
    h('button.icon-btn.back', { onclick: () => history.back() }, '‹ Back'),
    header, h('div.detail-body', {}, main, side)));
  window.scrollTo(0, 0);
};
