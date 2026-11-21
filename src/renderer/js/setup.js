// First run only (fresh install): splash screen, then a short setup —
// TMDB (only if no token), your services, your country, sign-ins, VPN and the look.
window.Setup = (() => {
  const { h, flag, countryName, toast } = U;
  const COUNTRIES = ['IN', 'US', 'GB', 'CA', 'AU', 'DE', 'FR', 'JP', 'SG', 'AE', 'NL'];
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // The logo builds itself, then the name and tagline rise in.
  async function splash() {
    const el = h('div.splash', {}, h('div.splash-mark'), h('div.splash-word', {}, 'Union'), h('div.splash-tag', {}, 'All your streaming, in one app'));
    document.body.append(el);
    await wait(2600);
    el.classList.add('out');
    await wait(600);
    el.remove();
  }

  function run(info, { applyTheme }) {
    return new Promise(resolve => {
      const s = { ...U.state.settings };
      const choice = { myServices: [...s.myServices], homeCountry: s.homeCountry, theme: s.theme || 'system', vpnMode: s.vpnMode || 'manual', vpnProvider: s.vpnProvider === 'nord' ? 'nord' : 'app' };
      let tokenOk = info.hasToken;
      // Friends test build: TMDB and the NordVPN login come built in, so those screens are skipped.
      const steps = ['welcome', ...(info.hasToken ? [] : ['tmdb']), 'services', 'country', 'signin', ...(info.vpnBuiltIn ? [] : ['vpn']), 'look'];
      let i = 0;

      const card = h('div.setup-card');
      const dots = h('div.setup-dots');
      const page = h('div.setup', {}, h('div.setup-drag'), dots, card);
      document.body.append(page);

      const save = patch => union.settings.set(patch).then(next => { U.set({ settings: next }); return next; });
      const next = () => { i = Math.min(i + 1, steps.length - 1); render(); };
      const back = () => { i = Math.max(i - 1, 0); render(); };
      const foot = (primary, { skip, onSkip = next, disabled } = {}) => h('div.setup-foot', {},
        i > 0 ? h('button.btn.btn-glass', { onclick: back }, 'Back') : h('span'),
        h('div.grow'),
        skip ? h('button.btn.btn-glass', { onclick: onSkip }, skip) : null,
        h('button.btn.btn-primary', { disabled: Boolean(disabled), onclick: primary.onClick }, primary.label));
      const head = (title, sub) => [h('h1.setup-title', {}, title), h('p.setup-sub', {}, sub)];

      const views = {
        welcome: () => [
          h('div.setup-mark'),
          ...head('Welcome to Union', `One app for ${(names => `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)(U.state.providers.map(p => p.name))}. Find anything, see where it plays, and press Play.`),
          h('div.setup-logos', {}, U.state.providers.map(p => C.logo(p.key))),
          foot({ label: 'Get started', onClick: next }),
        ],
        tmdb: () => {
          const input = h('input.input.setup-input', { type: 'password', placeholder: 'Paste your TMDB API Read Access Token', spellcheck: 'false', autocomplete: 'off' });
          const line = h('div.setup-status', {}, tokenOk ? '✓ Connected' : '');
          const check = async () => {
            const v = input.value.trim();
            if (!v) return;
            // The short 32-character "API Key" is the wrong one; Union needs the long token (starts with "eyJ").
            if (/^[0-9a-f]{32}$/i.test(v)) { line.textContent = '✕ That’s the short “API Key”. Copy the long “API Read Access Token” (it starts with eyJ) instead.'; return; }
            line.textContent = 'Checking…';
            try {
              await save({ tmdbToken: input.value.trim() });
              await union.settings.testTmdb();
              tokenOk = true; input.value = ''; render();
            } catch (e) {
              line.textContent = /\b401\b/.test(e.message) ? '✕ TMDB didn’t accept that token. Copy the whole “API Read Access Token” again and paste it here.'
                : /fetch|network|ENOTFOUND|ECONN|timed? ?out/i.test(e.message) ? '✕ Couldn’t reach TMDB. Check your internet connection and try again.'
                : `✕ ${e.message}`;
            }
          };
          input.addEventListener('keydown', e => { if (e.key === 'Enter') check(); });
          const link = (label, url) => h('a.setup-link', { href: '#', onclick: e => { e.preventDefault(); union.openExternal(url); } }, label, ' ↗');
          return [
            ...head('Connect TMDB', 'Union gets posters, episodes and where-to-watch from TMDB, the free movie database. You need a free key once; it takes about two minutes.'),
            h('ol.setup-steps', {},
              h('li', {}, 'Create a free TMDB account: ', link('themoviedb.org/signup', 'https://www.themoviedb.org/signup'), ', then confirm your email.'),
              h('li', {}, 'Open your API settings: ', link('themoviedb.org/settings/api', 'https://www.themoviedb.org/settings/api'), '. If you have no key yet, click “Create”, choose “Developer”, accept the terms and fill in the short form (Application name: Union, Type: Personal / education).'),
              h('li', {}, 'On the same page, copy the long ', h('b', {}, 'API Read Access Token'), ' (it starts with ', h('code', {}, 'eyJ'), '), not the shorter “API Key”.'),
              h('li', {}, 'Paste it below and press ', h('b', {}, 'Check'), '.')),
            h('div.setup-row', {}, input, h('button.btn.btn-glass', { onclick: check }, 'Check')),
            line,
            foot({ label: 'Continue', onClick: next }, { disabled: !tokenOk }),
          ];
        },
        services: () => [
          ...head('Your services', 'Pick the ones you pay for. Union only shows titles these can play; you can change this any time in Settings.'),
          h('div.setup-tiles', {}, U.state.providers.map(p => {
            const on = choice.myServices.includes(p.key);
            return h(`button.setup-tile${on ? '.on' : ''}`, { onclick: () => { choice.myServices = on ? choice.myServices.filter(k => k !== p.key) : [...choice.myServices, p.key]; render(); } },
              C.logo(p.key), h('b', {}, p.name), h('span.setup-check', {}, on ? '✓' : ''));
          })),
          foot({ label: 'Continue', onClick: async () => { await save({ myServices: choice.myServices }); next(); } }, { disabled: !choice.myServices.length }),
        ],
        country: () => {
          const det = U.state.region?.country;
          const opts = [...new Set([choice.homeCountry, ...(det ? [det] : []), ...COUNTRIES])];
          return [
            ...head('Your country', det ? `You appear to be in ${flag(det)} ${countryName(det)}. Union shows what streams here, and what needs a VPN.` : 'Union shows what streams here, and what needs a VPN.'),
            h('select.input.setup-input', { onchange: e => { choice.homeCountry = e.target.value; } },
              opts.map(c => h('option', { value: c, selected: c === choice.homeCountry }, `${flag(c)} ${countryName(c)}`))),
            foot({ label: 'Continue', onClick: async () => { await save({ homeCountry: choice.homeCountry }); next(); } }),
          ];
        },
        signin: () => {
          const list = h('div.setup-list', {}, h('div.setup-status', {}, 'Checking…'));
          const fill = async () => {
            const st = await union.services.status().catch(() => ({}));
            list.replaceChildren(...choice.myServices.map(k => h('div.setup-item', {}, C.logo(k), h('b.grow', {}, C.provider(k)?.name),
              st[k] ? h('span.setup-ok', {}, '✓ Signed in') : h('button.btn.btn-glass.btn-sm', { onclick: () => union.services.login(k) }, 'Log in'))));
          };
          fill();
          const stop = union.play.onEvent(e => { if (e.type === 'logged-in' || e.type === 'signed-in' || e.type === 'closed') fill(); });
          const go = fn => () => { stop?.(); fn(); };
          return [
            ...head('Sign in', 'Log in once on each service’s own page; Union remembers it. You can skip this and log in later from Settings.'),
            list,
            h('div.setup-foot', {}, h('button.btn.btn-glass', { onclick: go(back) }, 'Back'), h('div.grow'), h('button.btn.btn-primary', { onclick: go(next) }, 'Continue')),
          ];
        },
        vpn: () => {
          // Two ways: a VPN app such as the free Proton VPN (default), or NordVPN built into Union.
          const tiles = h('div.setup-tiles', {}, [['app', 'Free: a VPN app', 'Proton VPN (free) or any VPN app'], ['nord', 'NordVPN built in', 'Paid · only Union’s player uses it']].map(([v, l, sub]) =>
            h(`button.setup-tile${choice.vpnProvider === v ? '.on' : ''}`, { onclick: () => { choice.vpnProvider = v; render(); } },
              h('div', {}, h('b', {}, l), h('div.setup-hint', {}, sub)), h('span.setup-check', {}, choice.vpnProvider === v ? '✓' : ''))));
          if (choice.vpnProvider !== 'nord') {
            return [
              ...head('VPN (optional)', 'For titles that only stream in other countries. The simplest free option is the Proton VPN app; Union notices your country by itself.'),
              tiles,
              V.appSteps(),
              foot({ label: 'Continue', onClick: async () => { await save({ vpnProvider: 'app' }); await window.V?.refresh(); next(); } }, { skip: 'Skip', onSkip: async () => { await save({ vpnProvider: 'app' }); next(); } }),
            ];
          }
          const user = h('input.input.setup-input', { placeholder: 'NordVPN service username', spellcheck: 'false', autocomplete: 'off' });
          const pass = h('input.input.setup-input', { type: 'password', placeholder: 'NordVPN service password', autocomplete: 'new-password' });
          const line = h('div.setup-status');
          const seg = h('div.seg', {}, [['manual', 'Manual'], ['auto', 'Automatic']].map(([v, l]) =>
            h(`button${choice.vpnMode === v ? '.on' : ''}`, { onclick: () => { choice.vpnMode = v; render(); } }, l)));
          const saveVpn = async () => {
            await save({ vpnMode: choice.vpnMode, vpnProvider: 'nord' });
            if (!user.value.trim()) return next();
            line.textContent = 'Checking with NordVPN…';
            try {
              await union.vpn.saveLogin(user.value.trim(), pass.value);
              await union.vpn.testLogin('US');
              window.V?.refresh(); next();
            } catch (e) { line.textContent = `✕ ${e.message}`; }
          };
          return [
            ...head('VPN (optional)', 'For titles that only stream abroad. Use your NordVPN service credentials (Nord Account → NordVPN → Set up NordVPN manually), not your Nord email. Only Union’s player uses the VPN.'),
            tiles,
            seg,
            h('p.setup-hint', {}, choice.vpnMode === 'auto' ? 'Automatic: Play picks the country, connects, and turns it off when you leave.' : 'Manual: you flip the VPN switch yourself.'),
            user, pass, line,
            foot({ label: 'Save & continue', onClick: saveVpn }, { skip: 'Skip', onSkip: async () => { await save({ vpnMode: choice.vpnMode, vpnProvider: 'nord' }); next(); } }),
          ];
        },
        look: () => [
          ...head('Pick a look', 'Change it any time in Settings → Appearance.'),
          h('div.setup-tiles.three', {}, [['dark', 'Dark'], ['light', 'Light'], ['system', `Match my ${U.device}`]].map(([v, l]) =>
            h(`button.setup-tile.theme-${v}${choice.theme === v ? '.on' : ''}`, { onclick: () => { choice.theme = v; applyTheme(v); render(); } }, h('span.theme-swatch'), h('b', {}, l)))),
          foot({ label: 'Start watching', onClick: finish }),
        ],
      };

      async function finish() {
        await save({ theme: choice.theme, setupDone: true });
        page.classList.add('out');
        await wait(450);
        page.remove();
        toast('All set. Enjoy!', { ms: 2500 });
        resolve();
      }

      function render() {
        dots.replaceChildren(...steps.map((_, k) => h(`span${k === i ? '.on' : k < i ? '.done' : ''}`)));
        card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
        card.replaceChildren(...views[steps[i]]().filter(Boolean));
      }
      render();
    });
  }

  return { splash, run };
})();
