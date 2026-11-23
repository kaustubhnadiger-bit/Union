// Reusable UI pieces: service logos, availability badges, cards, rows, hero, and the Play flow.
window.C = (() => {
  const { h, img, flag, countryName, toast, modal, state } = U;

  const provider = key => state.providers.find(p => p.key === key);

  function logo(key, title) {
    const p = provider(key);
    if (!p) return h('div.logo.text', { title: title || key, style: { background: '#48484a' } }, String(key).slice(0, 2).toUpperCase());
    if (!p.logo) return h('div.logo.text', { title: p.name, style: { background: p.color } }, p.name.slice(0, 2).toUpperCase());
    const src = p.logo.startsWith('assets/') ? p.logo : img(p.logo, 'w92'); // our own file, or a TMDB logo path
    return h('div.logo', { title: p.name }, h('img', { src, alt: p.name, loading: 'lazy' }));
  }

  // 🌍 / ❌ / 💰 badge (nothing when you can just watch it) from the main process's availability decision.
  function badge(avail, { long = false } = {}) {
    if (!avail) return null;
    const here = U.countryName(avail.region || state.region?.country || state.settings?.homeCountry || 'IN');
    switch (avail.status) {
      case 'available': return null; // watchable here: no tag, the logos say where
      case 'vpn': {
        const cs = avail.vpnCountries || [];
        return h('span.badge.vpn', { title: `Not in ${here} on your services. Available in: ${cs.map(countryName).join(', ')}` }, `🌍 VPN · ${cs.slice(0, 2).join(', ')}${cs.length > 2 ? ` +${cs.length - 2}` : ''}`);
      }
      case 'other': return h('span.badge.other', { title: 'Only on services you don’t have' }, long ? '✕ Not on your services' : '✕ Not yours');
      case 'rent': return h('span.badge.rent', { title: 'Rent or buy only' }, '₹ Rent/Buy');
      default: return h('span.badge.none', {}, long ? 'Not streaming here' : '—');
    }
  }

  // ---------- ＋ My List corner button (bottom-right of every card) ----------
  // One cached set of saved titles, so each card knows ＋ or ✓ without asking the main process.
  const saved = new Set();
  const keyOf = (type, id) => `${type}:${Number(id)}`;
  const syncButtons = () => document.querySelectorAll('.list-add').forEach(b => setAdd(b, saved.has(b.dataset.key)));
  const fill = list => { saved.clear(); list.forEach(e => saved.add(keyOf(e.type, e.id))); syncButtons(); };
  union.watchlist.list().then(fill).catch(() => {});
  union.watchlist.onChange(fill);
  function setAdd(btn, on) {
    btn.textContent = on ? '✓' : '＋';
    btn.classList.toggle('on', on);
    btn.title = on ? 'In My List (click to remove)' : 'Add to My List';
  }
  function listAdd(item) {
    const key = keyOf(item.type, item.id);
    const btn = h('button.mini.list-add', { 'data-key': key, onclick: async e => {
      e.stopPropagation();
      const on = saved.has(key);
      on ? saved.delete(key) : saved.add(key); setAdd(btn, !on); // feels instant; onChange confirms
      try {
        if (on) await union.watchlist.remove(item.type, item.id);
        else await union.watchlist.add({ type: item.type, id: item.id, title: item.title, year: item.year, poster: item.poster, backdrop: item.backdrop, genreIds: item.genreIds });
        toast(on ? `Removed ${item.title} from My List` : `Added ${item.title} to My List`, { ms: 2000 });
      } catch (err) { toast(`My List: ${err.message}`, { error: true }); }
    } });
    setAdd(btn, saved.has(key));
    return btn;
  }

  // Logos to show on a card: my services here first, then my services abroad.
  function cardLogos(avail) {
    if (!avail) return [];
    const keys = avail.here.mine.length ? avail.here.mine : Object.keys(avail.abroad || {});
    return keys.slice(0, 3).map(k => logo(k));
  }

  function card(item, { variant = 'landscape', listButton = true } = {}) {
    const poster = variant === 'poster';
    const src = poster ? img(item.poster, 'w342') : img(item.backdrop || item.poster, 'w780');
    const top = h('div.card-top', {}, h('div.logos', {}, cardLogos(item.avail)), item.avail?.status === 'none' ? null : badge(item.avail));
    return h(`div.card${poster ? '.poster' : ''}`, { onclick: () => location.hash = `#/title/${item.type}/${item.id}`, title: item.title },
      h('div.card-img', {}, src ? h('img', { src, alt: '', loading: 'lazy' }) : h('div.skeleton', { style: { position: 'absolute', inset: 0 } }), top, h('div.card-title', {}, item.title), listButton ? listAdd(item) : null),
      h('div.card-meta', {}, h('span', {}, [item.type === 'tv' ? 'TV Show' : 'Movie', item.year].filter(Boolean).join(' · ')), item.rating ? h('span', {}, `★ ${item.rating.toFixed(1)}`) : null));
  }

  // Continue Watching card: click resumes the exact episode on the same service.
  function continueCard(entry, { onRemove } = {}) {
    const item = { type: entry.type, id: entry.id, title: entry.title, poster: entry.poster, backdrop: entry.backdrop };
    const where = entry.season ? `S${entry.season} E${entry.episode}${entry.episodeName ? ` · ${entry.episodeName}` : ''}` : (entry.type === 'movie' ? 'Movie' : 'TV Show');
    // How far in (tracked from the player, saved in history.json).
    const pct = entry.duration ? Math.min(100, Math.round((entry.position || 0) / entry.duration * 100)) : null;
    const minsLeft = entry.duration ? Math.max(0, Math.round((entry.duration - (entry.position || 0)) / 60)) : null;
    const progressText = entry.episodeDone ? 'Finished: next episode on Play' : minsLeft != null ? (minsLeft ? `${minsLeft} min left` : 'Almost done') : null;
    const resume = () => playTitle(item, { season: entry.season || undefined, episode: entry.episode || undefined, episodeName: entry.episodeName || undefined, service: entry.service });
    const src = img(entry.backdrop || entry.poster, 'w780');
    // TV mode opens the details page instead (data-details; see tv.js): no small buttons on a TV.
    return h('div.card.continue', { onclick: resume, title: `Resume ${entry.title} ${where}`, 'data-details': `#/title/${entry.type}/${entry.id}` },
      h('div.card-img', {},
        src ? h('img', { src, alt: '', loading: 'lazy' }) : null,
        h('div.card-top', {}, h('div.logos', {}, entry.service ? logo(entry.service) : null),
          h('div.card-actions', {},
            h('button.mini', { title: 'Details', onclick: e => { e.stopPropagation(); location.hash = `#/title/${entry.type}/${entry.id}`; } }, 'ⓘ'),
            h('button.mini', { title: 'Remove from Continue Watching', onclick: e => { e.stopPropagation(); onRemove?.(entry); } }, '✕'))),
        h('div.resume-icon', {}, h('span', {}, '▶')),
        h('div.card-title', {}, entry.title, h('div.card-sub', {}, where)),
        pct != null ? h('div.progress', {}, h('div', { style: { width: `${entry.episodeDone ? 100 : pct}%` } })) : null,
        listAdd(item)),
      h('div.card-meta', {}, h('span', {}, `${provider(entry.service)?.name || entry.service}${entry.external ? ' · TV app' : ''}`), h('span', {}, progressText || ''))); // no tracked progress (e.g. Apple TV app) → blank, never "… ago"
  }

  // Coming Soon card: just the date and where (the countdown lives on the details page).
  function comingCard(item) {
    const l = item.launch;
    const date = new Date(`${l.date}T00:00:00+05:30`);
    const dateText = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
    const src = img(item.backdrop || item.poster, 'w780');
    const where = l.service ? logo(l.service) : h('span.where-chip', {}, l.kind === 'cinema' ? '🎬 Cinemas' : item.type === 'tv' && l.where ? l.where : 'Streaming · TBA');
    return h('div.card.coming', { onclick: () => location.hash = `#/title/${item.type}/${item.id}`, title: `${item.title}: ${l.label}, ${dateText}` },
      h('div.card-img', {}, src ? h('img', { src, alt: '', loading: 'lazy' }) : null,
        h('div.card-top', {}, h('div.logos', {}, where), h('span.badge.soon', {}, dateText)),
        h('div.card-title', {}, item.title, h('div.card-sub', {}, l.label))),
      h('div.card-meta', {}, h('span', {}, l.service ? (provider(l.service)?.name || l.where) : (l.where || 'Streaming · TBA')), h('span', {}, item.type === 'tv' ? 'TV' : 'Movie')));
  }

  function skeletonCards(n = 6, poster = false) {
    return Array.from({ length: n }, () => h(`div.card${poster ? '.poster' : ''}`, {}, h('div.card-img.skeleton')));
  }

  // A horizontal row. loader() returns a promise of items.
  // The red "live" dot. Every one (the Live tab's, "Live Now" on Home and on the Live page) runs its
  // pulse on the same clock, so they all flash together.
  function syncPulse(el) { requestAnimationFrame(() => el.getAnimations?.().forEach(a => { a.startTime = 0; })); return el; }
  const liveDot = () => syncPulse(h('span.dot.live-dot'));

  function row(title, loader, { sub, variant, emptyText = 'Nothing here right now.', render } = {}) {
    const track = h('div.row-track', {}, skeletonCards(6, variant === 'poster'));
    const scroll = dir => track.scrollBy({ left: dir * track.clientWidth * 0.85 });
    const el = h('section.row', {},
      h('div.row-head', {}, h('h2.row-title', {}, title), sub ? h('span.row-sub', {}, sub) : null),
      h('div.row-wrap', {}, h('button.row-arrow', { onclick: () => scroll(-1) }, '‹'), track, h('button.row-arrow.right', { onclick: () => scroll(1) }, '›')));
    Promise.resolve(loader()).then(items => {
      track.replaceChildren(...(items.length ? items.map(i => (render ? render(i) : card(i, { variant }))) : [h('div.row-empty', {}, emptyText)]));
      if (!items.length && el.dataset.hideEmpty) el.remove();
    }).catch(err => track.replaceChildren(h('div.row-empty', {}, `Couldn't load: ${err.message}`)));
    return el;
  }

  function hero(items) {
    let i = 0, timer;
    const slides = items.map((it, idx) => h(`div.hero-slide${idx === 0 ? '.on' : ''}`, {}, h('img', { src: img(it.backdrop, 'original'), alt: '' })));
    const info = h('div.hero-info');
    const dots = h('div.hero-dots', {}, items.map((_, idx) => h(`button${idx === 0 ? '.on' : ''}`, { onclick: () => go(idx, true) })));
    function renderInfo(it) {
      // The slides change by themselves: keep the arrow-key focus (TV mode) on the same button.
      const had = [...info.querySelectorAll('button')].indexOf(document.activeElement);
      info.replaceChildren(
        h('div.hero-kicker', {}, it.type === 'tv' ? 'Featured Series' : 'Featured Film'),
        h('h1.hero-title', {}, it.title),
        h('div.hero-meta', {}, badge(it.avail, { long: true }), h('span', {}, [it.year, it.type === 'tv' ? 'TV' : 'Movie', it.rating ? `★ ${it.rating.toFixed(1)}` : ''].filter(Boolean).join(' · ')), h('div.logos', {}, cardLogos(it.avail))),
        h('p.hero-overview', {}, it.overview),
        h('div.actions', {},
          h('button.btn.btn-primary', { onclick: () => playTitle(it) }, '▶ Play'),
          h('button.btn.btn-glass', { onclick: () => location.hash = `#/title/${it.type}/${it.id}` }, 'ⓘ More Info')));
      if (had >= 0) info.querySelectorAll('button')[had]?.focus({ preventScroll: true });
    }
    function go(idx, user) {
      slides[i].classList.remove('on'); dots.children[i].classList.remove('on');
      i = (idx + items.length) % items.length;
      slides[i].classList.add('on'); dots.children[i].classList.add('on');
      renderInfo(items[i]);
      if (user) restart();
    }
    const restart = () => { clearInterval(timer); timer = setInterval(() => { if (!document.body.contains(el)) return clearInterval(timer); go(i + 1); }, 8000); };
    const el = h('section.hero', {}, slides, info, dots);
    renderInfo(items[0]); restart();
    return el;
  }

  // ---------- Play flow (shared by hero, details, episodes) ----------
  async function playTitle(item, { season, episode, service, episodeName } = {}) {
    toast(`Finding ${item.title}${season ? ` S${season} E${episode}` : ''}…`, { ms: 2200 });
    try {
      const r = await union.play.title({
        type: item.type, id: item.id, title: item.title, year: item.year, season, episode, service,
        episodeName, poster: item.poster, backdrop: item.backdrop, // saved for Continue Watching
      });
      if (r.ok && r.external) {
        toast(`Playing ${item.title}${season ? ` S${season} E${episode}` : ''} in ${U.appleTvTarget} (Apple only licenses its video to browsers and its own app).`, { ms: 6000 });
        return;
      }
      if (r.ok) {
        const p = provider(r.player.service);
        const skipped = (r.skippedSignedOut || []).map(k => provider(k)?.name || k);
        toast(`${skipped.length ? `Not signed in to ${skipped.join(', ')}, so using ` : 'Opening on '}${p?.name || r.player.service}${r.source === 'search' ? ' (via search)' : ''}. Press Esc to come back.`, { ms: 5000 });
        return;
      }
      if (r.reason === 'cancelled') return;
      if (r.reason === 'vpn-failed') { toast(`Couldn't connect NordVPN (${countryName(r.country)}): ${r.error}`, { error: true, ms: 7000 }); return; }
      if (r.reason === 'vpn') return vpnPrompt(item, r, { season, episode });
      if (r.reason === 'signin') {
        const names = r.services.map(k => provider(k)?.name || k);
        const alt = (r.alternatives || [])[0];
        return modal({
          title: `Sign in to ${names.join(' or ')} first`,
          body: `You're not signed in to ${names.join(' or ')} inside Union, so Play would just land on a login page. Log in once and it's remembered.`,
          actions: [
            { label: 'Cancel' },
            alt ? { label: `Play on ${provider(alt)?.name} instead`, onClick: () => playTitle(item, { season, episode, service: alt }) } : null,
            { label: `Log in to ${names[0]}`, primary: true, onClick: () => union.services.login(r.services[0]) },
          ].filter(Boolean),
        });
      }
      const others = (r.others || []).map(k => provider(k)?.name || k).join(', ');
      modal({
        title: 'Not on your services here',
        body: others ? `${item.title} is on ${others} in ${countryName(r.region)}, which isn't in your services.` : `${item.title} isn't streaming in ${countryName(r.region)} right now.`,
        actions: [{ label: 'OK', primary: true }],
      });
    } catch (e) { toast(`Couldn't start playback: ${e.message}`, { error: true }); }
  }

  function vpnPrompt(item, r, ep) {
    const vpnState = window.V?.status() || {};
    const nordMode = vpnState.provider === 'nord';
    // Countries NordVPN has servers in (from its live server list); unknown list → assume yes.
    const nordCodes = (vpnState.countries || []).map(c => c.code);
    const nordBest = (r.vpnCountries || []).find(c => !nordCodes.length || nordCodes.includes(c));
    const best = nordBest || r.vpnCountries[0];
    const where = Object.entries(r.abroad || {}).map(([k, cs]) => `${provider(k)?.name || k}: ${cs.slice(0, 6).map(c => `${flag(c)} ${c}`).join('  ')}`);
    const body = h('div', {},
      h('p', {}, `${item.title} isn't on your services in ${countryName(r.region)}. It's available abroad on:`),
      h('div.flags', {}, where.map(w => h('span.flag', {}, w))),
      !nordMode ? h('p', { style: { marginTop: '12px', fontSize: '12.5px' } }, 'Turn on your VPN app (for example Proton VPN) and connect to one of these countries, then come back: Union notices the new country. Proton’s free plan picks the country for you, so it may take a try or two; a paid plan lets you choose.')
        : !nordBest ? h('p', { style: { marginTop: '12px', fontSize: '12.5px' } }, 'NordVPN has no servers in these countries. Connect another VPN app (e.g. Proton) to one of them instead; Union notices the new country.') : null,
      h('p', { style: { marginTop: '14px', fontSize: '12.5px' } }, 'Heads-up: services can block VPNs, and some subscriptions only work in their home country. Union only switches on your own VPN; it never hides it.'));
    const actions = [{ label: 'Cancel' }];
    if (nordMode && nordBest && vpnState.hasCredentials) {
      actions.push({ label: 'Always do this automatically', onClick: async () => {
        await union.settings.set({ vpnMode: 'auto' }); await V.refresh(); toast('Automatic VPN on: Play will handle the region from now on');
        await playTitle(item, ep);
      } });
      actions.push({ label: `Switch to ${flag(best)} ${best} & Play`, primary: true, onClick: async () => {
        await V.setOn(true, best);
        if (V.status()?.on) await playTitle(item, ep);
      } });
    } else if (nordMode && nordBest) {
      actions.push({ label: 'Add NordVPN login', primary: true, onClick: () => App.openSettings('region') });
    } else {
      actions.push({ label: nordMode ? 'Open NordVPN' : 'Open VPN app', onClick: () => union.vpn.openApp() });
      actions.push({ label: 'I’ve connected — check again', primary: true, onClick: async () => {
        const st = await union.vpn.status(true);
        U.set({ region: st.detected });
        toast(`You appear to be in ${flag(st.detected.country)} ${countryName(st.detected.country)}`);
        if (st.detected.country && st.detected.country !== r.region) await playTitle(item, ep);
      } });
    }
    modal({ title: `🌍 Needs VPN · try ${flag(best)} ${countryName(best)}`, body, actions });
  }

  return { liveDot, syncPulse, logo, badge, card, listAdd, continueCard, comingCard, row, hero, playTitle, skeletonCards, provider };
})();
