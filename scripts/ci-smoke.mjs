// Smoke test for a built Union (used by the Windows build on GitHub's machines; works on Mac too):
// start the app on a throwaway profile, connect to its window, check it really loaded, save a
// screenshot, quit. Can't test playback (no logins, no screen); that's for a real PC.
// usage: node scripts/ci-smoke.mjs <path to Union.exe or the app binary> <output folder>
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [exe, outDir = 'smoke'] = process.argv.slice(2);
if (!exe) { console.error('usage: node scripts/ci-smoke.mjs <app binary> [output folder]'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'union-test-smoke-'));
const PORT = 9339;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const child = spawn(exe, [`--remote-debugging-port=${PORT}`], { env: { ...process.env, UNION_USER_DATA: profile }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', d => { log += d; });
child.stderr.on('data', d => { log += d; });

function quit() {
  try { process.platform === 'win32' ? execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' }) : child.kill(); } catch { /* already gone */ }
}

let failed = [];
try {
  // 1. The window loads (up to 90 s: first start on a cold machine is slow).
  let target;
  for (let i = 0; i < 180 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page' && t.url.includes('index.html')); } catch { /* not up yet */ }
    if (!target) await sleep(500);
  }
  if (!target) throw new Error('Union never opened its window');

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
  await send('Runtime.enable');

  // 2. Fresh profile → the splash, then the first-run setup appears.
  let setupShown = false;
  for (let i = 0; i < 60 && !setupShown; i++) { setupShown = await ev(`!!document.querySelector('.setup-title')`); if (!setupShown) await sleep(500); }
  const facts = await ev(`(async () => ({
    platform: union.platform, bodyClass: document.body.className, title: document.title,
    setup: await union.app.setup(), setupTitle: document.querySelector('.setup-title')?.innerText,
    navPaddingRight: getComputedStyle(document.querySelector('.nav')).paddingRight,
  }))()`);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  if (shot?.data) fs.writeFileSync(path.join(outDir, 'first-run.png'), Buffer.from(shot.data, 'base64'));
  console.log('Smoke test facts:', JSON.stringify(facts, null, 2));

  const expectWin = process.platform === 'win32';
  if (!setupShown) failed.push('first-run setup did not appear');
  if (facts?.setup?.needed !== true) failed.push('fresh profile was not treated as a fresh install');
  if (expectWin && facts?.platform !== 'win32') failed.push(`platform is ${facts?.platform}, expected win32`);
  if (expectWin && !/\bwin\b/.test(facts?.bodyClass || '')) failed.push('body is missing the "win" class');
  if (errors.length) failed.push(`JavaScript errors: ${errors.join(' | ')}`);
  ws.close();
} catch (e) {
  failed.push(e.message);
} finally {
  quit();
  fs.writeFileSync(path.join(outDir, 'app-log.txt'), log);
  await sleep(1500);
  fs.rmSync(profile, { recursive: true, force: true });
}

if (failed.length) { console.error('SMOKE TEST FAILED:\n - ' + failed.join('\n - ')); process.exit(1); }
console.log('SMOKE TEST PASSED');
