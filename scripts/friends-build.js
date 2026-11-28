// npm run dist:friends: a test build to share with people you trust, with the TMDB key and your
// NordVPN service login built in (see scripts/bundle-tmdb-key.js --friends), so their setup skips
// those screens. The installer is copied to "release/for friends/" (inside release/, which git
// ignores); afterwards the normal bundled key (TMDB only) is put back so other builds stay clean.
// Usage: node scripts/friends-build.js mac [--dad]   (Windows: run it on the windows branch with "win")
// --dad: the copy for the owner's dad, with the NordVPN login from .env.dad built in. Saved next to
// the friends build as "…-for-dad-mac.dmg". Never upload or share it.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const target = process.argv[2] || 'mac';
const dad = process.argv.includes('--dad');
const name = dad ? 'for-dad' : 'friends';
const version = require('../package.json').version;
const work = path.join(root, 'release', 'friends-work');
const share = path.join(root, 'release', 'for friends');
const run = cmd => execSync(cmd, { cwd: root, stdio: 'inherit' });

try {
  run(`node scripts/bundle-tmdb-key.js ${dad ? '--dad' : '--friends'}`);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(share, { recursive: true });
  if (target === 'mac') {
    run(`npx electron-builder --mac dmg --arm64 -c.directories.output="${work}" --publish never`);
    const dmg = fs.readdirSync(work).find(f => f.endsWith('.dmg'));
    if (!dmg) throw new Error('no .dmg was built');
    for (const f of fs.readdirSync(share)) if (f.endsWith(`-${name}-mac.dmg`)) fs.rmSync(path.join(share, f)); // keep one of each
    fs.copyFileSync(path.join(work, dmg), path.join(share, `Union-${version}-${name}-mac.dmg`));
  } else throw new Error(`unknown target "${target}"`);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`[friends] ready in release/for friends/`);
} finally {
  run('node scripts/bundle-tmdb-key.js'); // back to the normal key (no NordVPN login) for other builds
}
