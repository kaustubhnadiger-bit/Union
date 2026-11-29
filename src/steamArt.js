// Steam Deck: when Union was added to Steam as a non-Steam game, give it proper library art
// (tile, wide tile, banner, logo) instead of Steam's grey placeholders. Steam keeps custom art
// as image files in userdata/<you>/config/grid/, named after the shortcut's id, which is stored
// in shortcuts.vdf. Union only adds missing files (art you set yourself is never replaced), and
// Steam shows it after its next restart (e.g. switching to Game Mode). Images: src/steam-art/.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ART = path.join(__dirname, 'steam-art');
// file name suffix in grid/ → our image
const FILES = { 'p.png': 'capsule.png', '.png': 'wide.png', '_hero.png': 'hero.png', '_logo.png': 'logo.png' };

// shortcuts.vdf is Steam's "binary VDF": 0x00 name {…} 0x08 = a group, 0x01 name text = text,
// 0x02 name int32 = number, 0x08 = end of the group.
function parseVdf(buf) {
  let i = 0;
  const text = () => { const end = buf.indexOf(0, i); if (end < 0) throw new Error('bad vdf'); const s = buf.toString('utf8', i, end); i = end + 1; return s; };
  const group = () => {
    const out = {};
    for (;;) {
      if (i >= buf.length) return out;
      const type = buf[i++];
      if (type === 0x08) return out;
      const key = text();
      if (type === 0x00) out[key] = group();
      else if (type === 0x01) out[key] = text();
      else if (type === 0x02) { out[key] = buf.readInt32LE(i); i += 4; }
      else if (type === 0x07) { out[key] = buf.readBigUInt64LE(i); i += 8; }
      else throw new Error(`bad vdf type ${type}`);
    }
  };
  return group();
}

const field = (o, name) => o[Object.keys(o).find(k => k.toLowerCase() === name)];

// The id Steam names the art files with. Newer Steam stores it; older ones derive it from the
// program path + name.
function gridId(shortcut) {
  const stored = field(shortcut, 'appid');
  if (typeof stored === 'number' && stored !== 0) return stored >>> 0;
  const crc = zlib.crc32(Buffer.from(`${field(shortcut, 'exe') || ''}${field(shortcut, 'appname') || ''}`, 'utf8'));
  return (crc | 0x80000000) >>> 0;
}

function steamUserDirs(home) {
  const roots = [path.join(home, '.steam', 'steam', 'userdata'), path.join(home, '.local', 'share', 'Steam', 'userdata')];
  const seen = new Set(), out = [];
  for (const r of roots) {
    let real; try { real = fs.realpathSync(r); } catch { continue; }
    if (seen.has(real)) continue;
    seen.add(real);
    for (const u of fs.readdirSync(real)) if (/^\d+$/.test(u)) out.push(path.join(real, u));
  }
  return out;
}

// appImage: the path of the running AppImage. Returns the art files written (empty if none).
function install({ appImage = process.env.APPIMAGE, home = os.homedir() } = {}) {
  if (!appImage) return [];
  const written = [];
  for (const user of steamUserDirs(home)) {
    let shortcuts;
    try { shortcuts = field(parseVdf(fs.readFileSync(path.join(user, 'config', 'shortcuts.vdf'))), 'shortcuts') || {}; } catch { continue; }
    for (const s of Object.values(shortcuts)) {
      const exe = String(field(s, 'exe') || '').replace(/^"|"$/g, '');
      if (exe !== appImage && path.basename(exe) !== path.basename(appImage)) continue;
      const id = gridId(s);
      const grid = path.join(user, 'config', 'grid');
      fs.mkdirSync(grid, { recursive: true });
      for (const [suffix, src] of Object.entries(FILES)) {
        const dest = path.join(grid, `${id}${suffix}`);
        if (fs.existsSync(dest)) continue; // your own art stays
        fs.writeFileSync(dest, fs.readFileSync(path.join(ART, src)));
        written.push(dest);
      }
    }
  }
  return written;
}

module.exports = { install, parseVdf, gridId };
