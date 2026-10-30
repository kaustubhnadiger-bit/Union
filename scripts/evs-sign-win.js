// electron-builder afterSign hook (Windows): VMP-sign the app with castLabs EVS.
// castLabs EVS wiki: "on Windows the VMP-signing needs to take place AFTER the code-signing,
// or things will break" (the opposite of macOS, see evs-sign.js). afterSign runs after
// electron-builder's code-signing step (skipped while there's no certificate) and before the
// installer is made. sign-pkg takes the folder that contains Union.exe.
// Login: locally `python -m castlabs_evs.account reauth`; in CI the workflow logs in with secrets.
const { spawnSync } = require('child_process');

module.exports = async function afterSign(context) {
  if (context.electronPlatformName !== 'win32') return;
  const python = process.platform === 'win32' ? 'python' : 'python3';
  console.log(`[EVS] $ ${python} -m castlabs_evs.vmp sign-pkg ${context.appOutDir}`);
  const r = spawnSync(python, ['-m', 'castlabs_evs.vmp', 'sign-pkg', context.appOutDir], { stdio: 'inherit' });
  if (r.status === 0) return;
  if (process.env.UNION_REQUIRE_VMP) throw new Error('EVS VMP signing failed. Check the castLabs EVS login.');
  console.warn('\n[EVS] ⚠️  This Windows build is NOT VMP-signed: Netflix and Prime Video will refuse to play.');
  console.warn('[EVS]    Fix: python -m castlabs_evs.account reauth, then build again.\n');
};
