// Smoke test for a built Union (used by the Windows build on GitHub's machines; works on Mac too):
// start the app on a throwaway profile, connect to its window, check it really loaded, save a
// screenshot, quit. Then start it again with TV mode on and drive it with the arrow keys.
// Can't test playback (no logins, no screen); that's for a real PC.
// usage: node scripts/ci-smoke.mjs <path to Union.exe or the app binary> <output folder>
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [exe, outDir = 'smoke'] = process.argv.slice(2);
if (!exe) { console.error('usage: node scripts/ci-smoke.mjs <app binary> [output folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9339;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const expectWin = process.platform === 'win32';
const failed = [];

// Start Union on a throwaway profile (optionally with saved settings) and connect to its window.
async function session(name, seedSettings, test) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `union-test-${name}-`));
  if (seedSettings) fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify(seedSettings));
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`], { env: { ...process.env, UNION_USER_DATA: profile }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  try {
    // The window loads (up to 90 s: first start on a cold machine is slow).
    let target;
    for (let i = 0; i < 180 && !target; i++) {
      try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page' && t.url.includes('index.html')); } catch { /* not up yet */ }
      if (!target) await sleep(500);
    }
    if (!target) throw new Error(`${name}: Union never opened its window`);

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map(); const errors = [];
    ws.onmessage = m => {
      const d = JSON.parse(m.data);
      if (pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); }
      if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.split('\n')[0]);
    };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
    const shot = async file => { const s = await send('Page.captureScreenshot', { format: 'png' }); if (s?.data) fs.writeFileSync(path.join(outDir, file), Buffer.from(s.data, 'base64')); };
    await send('Runtime.enable');
    await test({ ev, send, shot });
    if (errors.length) failed.push(`${name}: JavaScript errors: ${errors.join(' | ')}`);
    ws.close();
  } catch (e) {
    failed.push(e.message);
  } finally {
    try { expectWin ? execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' }) : child.kill(); } catch { /* already gone */ }
    fs.writeFileSync(path.join(outDir, `app-log-${name}.txt`), log);
    await sleep(2500);
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

// 1. Fresh profile → the splash, then the first-run setup appears.
await session('first-run', null, async ({ ev, shot }) => {
  let setupShown = false;
  for (let i = 0; i < 60 && !setupShown; i++) { setupShown = await ev(`!!document.querySelector('.setup-title')`); if (!setupShown) await sleep(500); }
  const facts = await ev(`(async () => ({
    platform: union.platform, bodyClass: document.body.className, title: document.title,
    setup: await union.app.setup(), setupTitle: document.querySelector('.setup-title')?.innerText,
    navPaddingRight: getComputedStyle(document.querySelector('.nav')).paddingRight,
  }))()`);
  await shot('first-run.png');
  console.log('First-run facts:', JSON.stringify(facts, null, 2));
  if (!setupShown) failed.push('first-run setup did not appear');
  if (facts?.setup?.needed !== true) failed.push('fresh profile was not treated as a fresh install');
  if (expectWin && facts?.platform !== 'win32') failed.push(`platform is ${facts?.platform}, expected win32`);
  if (expectWin && !/\bwin\b/.test(facts?.bodyClass || '')) failed.push('body is missing the "win" class');
});

// 2. TV mode (Settings → Appearance): full screen, zoomed, and the arrow keys move the focus.
await session('tv-mode', { setupDone: true, tvMode: true, theme: 'dark' }, async ({ ev, send, shot }) => {
  let tv = false;
  for (let i = 0; i < 60 && !tv; i++) { tv = await ev(`document.body.classList.contains('tv') && !document.querySelector('.splash')`); if (!tv) await sleep(500); }
  await sleep(4000); // window goes full screen, the page settles
  const codes = { ArrowRight: 39, ArrowDown: 40, Enter: 13 };
  const key = async k => {
    // Enter needs its typed character too, or a focused button isn't pressed.
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: codes[k], ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
    await sleep(600);
  };
  const focused = () => ev(`(document.activeElement.innerText || document.activeElement.className || document.activeElement.tagName).trim().split('\\n')[0].slice(0, 30)`);
  const steps = [];
  // Start on the top bar's first tab, then walk right along the tabs and open one with Enter.
  await ev(`document.querySelector('.tab').focus()`);
  steps.push(await focused());
  for (const k of ['ArrowRight', 'ArrowRight']) { await key(k); steps.push(await focused()); }
  await key('Enter'); await sleep(1500);
  const facts = (await ev(`({
    bodyClass: document.body.className, hash: location.hash, zoom: devicePixelRatio,
    fullScreen: Math.abs(outerWidth - screen.width) < 4 && Math.abs(outerHeight - screen.height) < 4,
    window: [outerWidth, outerHeight], screen: [screen.width, screen.height],
    windowButtonsVisible: navigator.windowControlsOverlay?.visible ?? null,
    navPadding: getComputedStyle(document.querySelector('.nav')).padding,
    focusRing: !!document.querySelector('.tv-focus'),
  })`)) || {};
  facts.steps = steps;
  await shot('tv-mode.png');
  console.log('TV mode facts:', JSON.stringify(facts, null, 2));
  if (!tv) failed.push('TV mode: body is missing the "tv" class');
  if (!facts.fullScreen) failed.push(`TV mode: window is not full screen (${facts.window} on ${facts.screen})`);
  if (new Set(steps).size < 3) failed.push(`TV mode: arrow keys didn't move the focus (${steps.join(' → ')})`);
  if (!facts.focusRing) failed.push('TV mode: no focus ring');
  if (facts.hash !== '#/browse/tv') failed.push(`TV mode: Enter on the third tab opened ${facts.hash || 'nothing'}, expected #/browse/tv`);
});

if (failed.length) { console.error('SMOKE TEST FAILED:\n - ' + failed.join('\n - ')); process.exit(1); }
console.log('SMOKE TEST PASSED');
