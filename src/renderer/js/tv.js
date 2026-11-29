// TV mode (Settings → Appearance): bigger, full-screen Union you can drive with the arrow keys,
// Enter and Esc, e.g. from a keyboard or an air-mouse remote on a computer plugged into a TV.
// The main process does the full screen and zoom; this file does the arrow-key moving.
window.TV = (() => {
  const on = () => document.body.classList.contains('tv');

  // What the arrows can land on. Buttons inside a card are left out (the card itself opens the
  // title), and so are the row ‹ › arrows (moving along a row scrolls it anyway).
  const SELECTOR = 'button, a[href], input:not([type="checkbox"]), select, textarea, label.switch, .card, .ep, .ep-still, [tabindex]:not([tabindex="-1"])';
  const SKIP = '.card button, .row-arrow, .hero-dots button, [disabled], [aria-hidden="true"], .hidden';

  // Only the top layer can be reached: a dialog, the VPN menu, the filter sheet or the setup.
  function layer() {
    const modals = document.querySelectorAll('.modal-wrap');
    if (modals.length) return modals[modals.length - 1];
    const pop = document.getElementById('vpnPop');
    if (!pop.classList.contains('hidden')) return pop;
    const sheet = document.getElementById('filterSheet');
    if (sheet.classList.contains('on')) return sheet;
    return document.querySelector('.setup:not(.out)') || document.body;
  }

  function candidates() {
    return [...layer().querySelectorAll(SELECTOR)].filter(el => {
      if (el.matches(SKIP) || el.closest('.hidden, [aria-hidden="true"]')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });
  }

  // Where focus is (or last was, if that element was redrawn away).
  let lastRect = null;
  const current = () => {
    const el = document.activeElement;
    return el && el !== document.body && el.isConnected && layer().contains(el) ? el : null;
  };

  // Pick the nearest element in the arrow's direction. Straight-ahead distance counts, and being
  // off to the side counts three times as much, so ↓ goes to the row below, not a far corner.
  function nearest(from, dir) {
    const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of candidates()) {
      if (el === document.activeElement) continue;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      let ahead, side;
      if (dir === 'ArrowRight') { ahead = r.left - from.right + 1; side = Math.abs(y - cy); if (x <= cx) continue; }
      else if (dir === 'ArrowLeft') { ahead = from.left - r.right + 1; side = Math.abs(y - cy); if (x >= cx) continue; }
      else if (dir === 'ArrowDown') { ahead = r.top - from.bottom + 1; side = Math.abs(x - cx); if (y <= cy) continue; }
      else { ahead = from.top - r.bottom + 1; side = Math.abs(x - cx); if (y >= cy) continue; }
      const score = Math.max(0, ahead) + side * 3;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
  }

  // First thing worth pressing: the top-left of what's on screen, below the top bar.
  function first() {
    const navH = document.querySelector('.nav')?.offsetHeight || 0;
    const list = candidates();
    const onScreen = list.filter(el => { const r = el.getBoundingClientRect(); return r.top >= navH - 4 && r.top < innerHeight; });
    const inView = onScreen.filter(el => el.closest('#view'));
    const pool = layer() === document.body ? (inView.length ? inView : onScreen) : list;
    // A page's main button (Play on the banner or a title page) beats its top-left corner.
    const main = pool.find(el => el.matches('.btn-primary'));
    if (main) return main;
    return pool.sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); })[0];
  }

  function focus(el) {
    if (!el) return;
    el.focus({ preventScroll: true });
    // Keep the focused thing in view: its row scrolls sideways, the page scrolls up/down clear of
    // the top bar. (Done by hand: a smooth scrollIntoView left the page where it was.)
    const track = el.closest('.row-track, .cast');
    const behavior = document.hidden ? 'instant' : 'smooth'; // smooth scrolls never finish in a hidden window
    const r = el.getBoundingClientRect();
    if (track) {
      const t = track.getBoundingClientRect();
      if (r.left < t.left + 40) track.scrollBy({ left: r.left - t.left - 48, behavior });
      else if (r.right > t.right - 40) track.scrollBy({ left: r.right - t.right + 48, behavior });
    }
    if (layer() !== document.body) return el.scrollIntoView({ block: 'nearest' });
    if (el.closest('.nav')) return;
    const top = (document.querySelector('.nav')?.offsetHeight || 0) + 24, bottom = innerHeight - 40;
    if (r.top < top) window.scrollBy({ top: r.top - top, behavior });
    else if (r.bottom > bottom) window.scrollBy({ top: Math.min(r.bottom - bottom, r.top - top), behavior });
  }

  function back() {
    if (location.hash.startsWith('#/settings')) return document.getElementById('settingsBtn').click(); // back to where you were
    if (location.hash && !location.hash.startsWith('#/home')) history.back();
  }

  document.addEventListener('keydown', e => {
    if (!on() || e.metaKey || e.ctrlKey || e.altKey) return;
    const el = current();
    const typing = el && (el.matches('textarea, select') || (el.matches('input') && !['checkbox', 'radio', 'button'].includes(el.type)));
    if (e.key.startsWith('Arrow')) {
      if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || el.matches('select'))) return; // move the text cursor / change the choice
      e.preventDefault();
      if (!el && !lastRect) return focus(first());
      const next = nearest(el ? el.getBoundingClientRect() : lastRect, e.key);
      return focus(next || (el ? null : first()));
    }
    if (e.key === 'Enter' && el && !typing && !el.matches('button, a')) {
      // Cards, episodes and switches aren't buttons: Enter clicks them like a mouse would.
      e.preventDefault();
      (el.matches('label.switch') ? el.querySelector('input') : el).click();
      return;
    }
    if ((e.key === 'Escape' || (e.key === 'Backspace' && !typing))) {
      if (typing && e.key === 'Escape') return; // the search box empties itself first
      if (layer() !== document.body) {
        if (document.getElementById('filterSheet').classList.contains('on')) F.close();
        return; // dialogs and the VPN menu close themselves on Esc
      }
      e.preventDefault();
      back();
    }
  });

  // On a TV a tile just opens its details page: Continue Watching tiles too, which would
  // otherwise start playing (the ⓘ ✕ + buttons on tiles are hidden in TV mode, see app.css).
  document.addEventListener('click', e => {
    const tile = on() && e.target.closest('.card[data-details]');
    if (!tile) return;
    e.stopPropagation(); e.preventDefault();
    location.hash = tile.dataset.details;
  }, true);

  // A visible ring on whatever has focus (the mouse hover look doesn't help on a TV).
  document.addEventListener('focusin', e => {
    if (!on()) return;
    document.querySelectorAll('.tv-focus').forEach(x => x.classList.remove('tv-focus'));
    e.target.classList.add('tv-focus');
    lastRect = e.target.getBoundingClientRect();
  });
  document.addEventListener('focusout', e => { e.target.classList.remove('tv-focus'); });

  // Cards and episode rows are plain boxes: make them focusable while TV mode is on.
  const tag = () => document.querySelectorAll('.card:not([tabindex]), .ep:not([tabindex]), .ep-still:not([tabindex]), label.switch:not([tabindex])')
    .forEach(el => { if (!el.querySelector('.skeleton') || el.matches('.ep, .ep-still, label.switch')) el.tabIndex = 0; });
  const watcher = new MutationObserver(() => on() && tag());

  // A new page starts with nothing focused; the first arrow press picks its first item.
  window.addEventListener('hashchange', () => { lastRect = null; });

  function apply(enabled) {
    document.body.classList.toggle('tv', Boolean(enabled));
    if (enabled) {
      tag(); watcher.observe(document.body, { childList: true, subtree: true });
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.classList.add('tv-focus');
    }
    else { watcher.disconnect(); document.querySelectorAll('.tv-focus').forEach(x => x.classList.remove('tv-focus')); }
  }

  // A game controller (the Steam Deck's buttons): d-pad / left stick = arrows, A = Enter,
  // B = Esc (back), Y = search. Pressing one with TV mode off turns TV mode on, as that's what moves.
  window.UnionPad({ up: 'Up', down: 'Down', left: 'Left', right: 'Right', a: 'Enter', b: 'Escape', y: '/' }, key => {
    if (!on()) {
      apply(true);
      union.settings.set({ tvMode: true }).catch(() => {});
      U.toast('Controller found, so TV mode is on: the d-pad moves, A opens, B goes back, Y searches', { ms: 4500 });
      if (key === 'Enter' || key === 'Escape') return; // that first press only switched TV mode on
    }
    union.pad(key);
  });

  return { apply, on };
})();
