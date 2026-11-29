// Small helpers shared by every view. Plain JavaScript, no build step.
window.U = (() => {
  const IMG = 'https://image.tmdb.org/t/p/';
  const img = (path, size = 'w780') => (path ? `${IMG}${size}${path}` : '');

  // h('div.card', { onclick }, children...) → element
  function h(tag, attrs = {}, ...children) {
    const [name, ...classes] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (classes.length) el.className = classes.join(' ');
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className += ` ${v}`;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const countryName = code => { try { return regionNames.of(code) || code; } catch { return code; } };
  const flag = code => (code && code.length === 2 ? String.fromCodePoint(...[...code.toUpperCase()].map(c => 0x1f1a5 + c.charCodeAt(0))) : '🏳️');

  const IST = { timeZone: 'Asia/Kolkata' };
  const fmtTime = iso => new Date(iso).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: true });
  const fmtDay = iso => new Date(iso).toLocaleDateString('en-IN', { ...IST, weekday: 'long', day: 'numeric', month: 'short' });
  // The computer's own clock and time zone (Live page: in Saudi it shows Saudi time).
  const localTime = iso => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  const localDay = iso => new Date(iso).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
  const tzName = (style = 'short') => { try { return new Intl.DateTimeFormat('en-IN', { timeZoneName: style }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value || ''; } catch { return ''; } };
  const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  function countdown(ms) {
    if (ms <= 0) return 'now';
    const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), hrs = Math.floor((m % 1440) / 60), mins = m % 60;
    return d ? `${d}d ${hrs}h` : hrs ? `${hrs}h ${mins}m` : `${mins}m`;
  }
  function ago(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
  const runtime = m => (m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`) : '');
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  function toast(message, { error = false, ms = 4200 } = {}) {
    const el = h('div.toast' + (error ? '.err' : ''), {}, message);
    document.getElementById('toasts').append(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .4s'; setTimeout(() => el.remove(), 400); }, ms);
  }

  // modal({ title, body, actions: [{ label, primary, onClick }] }) → closes on action / Esc / backdrop.
  function modal({ title, body, actions = [] }) {
    const close = () => wrap.remove();
    const wrap = h('div.modal-wrap', { onclick: e => e.target === wrap && close() },
      h('div.modal', {}, h('h3', {}, title), typeof body === 'string' ? h('p', {}, body) : body,
        h('div.actions', {}, actions.map(a => h('button.btn.btn-sm' + (a.danger ? '.btn-danger' : a.primary ? '.btn-primary' : '.btn-glass'), { onclick: async () => { close(); await a.onClick?.(); } }, a.label)))));
    const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);
    document.body.append(wrap);
    return close;
  }

  // Tiny shared state with subscribers.
  const state = { settings: null, providers: [], region: null, filters: null, filterOptions: null, engine: null };
  const subs = new Set();
  const set = patch => { Object.assign(state, patch); subs.forEach(fn => fn(state)); };
  const subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };

  // Mac / Windows / Linux (Steam Deck) wording (src/platform.js has the main-process side).
  const isWin = window.union?.platform === 'win32';
  const isLinux = window.union?.platform === 'linux';
  const isMac = !isWin && !isLinux;
  const device = isWin ? 'PC' : isLinux ? 'Steam Deck' : 'Mac';
  const secretStore = isWin ? 'Windows' : isLinux ? 'Union' : 'the macOS Keychain';
  const appleTvTarget = window.union?.appleTvTarget || (isMac ? 'Apple’s TV app' : 'your browser');

  return { isWin, isLinux, isMac, device, secretStore, appleTvTarget, img, h, countryName, flag, fmtTime, fmtDay, localTime, localDay, tzName, fmtDate, countdown, ago, runtime, debounce, toast, modal, state, set, subscribe };
})();
