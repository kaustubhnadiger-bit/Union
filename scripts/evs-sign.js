// electron-builder afterPack hook: VMP-sign the app with castLabs EVS, then ad-hoc code-sign.
// Approach from hmmhmmhm/aka-browser (MIT): check Python + castlabs-evs + account, then
// `python3 -m castlabs_evs.vmp sign-pkg <dir containing the .app>`.
// macOS rule from the castLabs EVS wiki: VMP-sign BEFORE code-signing.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function run(cmd, args) {
  console.log(`[EVS] $ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  return r.status === 0;
}

function accountConfigured() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.config', 'evs', 'config.json'), 'utf8'));
    return Boolean(cfg.Auth?.AccountName || cfg.account_name);
  } catch { return false; }
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const { appOutDir } = context;

  if (!accountConfigured()) {
    console.warn('\n[EVS] ⚠️  No castLabs EVS login found, so the app is NOT VMP-signed.');
    console.warn('[EVS]    Netflix and Prime Video will refuse to play. Other services may still work.');
    console.warn('[EVS]    Fix: python3 -m castlabs_evs.account signup   (or: reauth), then run npm run dist again.\n');
  } else if (!run('python3', ['-m', 'castlabs_evs.vmp', 'sign-pkg', appOutDir])) {
    throw new Error('EVS VMP signing failed. Try: python3 -m castlabs_evs.account reauth');
  }

  // Apple Silicon needs at least an ad-hoc signature. Done AFTER VMP signing.
  const appName = fs.readdirSync(appOutDir).find(f => f.endsWith('.app'));
  if (appName) run('codesign', ['--force', '--deep', '--sign', '-', path.join(appOutDir, appName)]);
};
