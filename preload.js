// Safe bridge between our UI and the main process. The UI never sees Node or the TMDB token.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const on = (channel, fn) => {
  const listener = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('union', {
  platform: process.platform, // 'darwin' | 'win32' | 'linux' (see src/platform.js)
  pad: key => ipcRenderer.send('pad:key', key), // a game controller button → a real key press (src/padKeys.js)
  appleTvTarget: ipcRenderer.sendSync('platform:appleTvTarget'), // 'Apple’s TV app' | 'your browser'
  ...(process.env.UNION_TEST_HOOKS ? { test: { openPlayer: x => call('test:openPlayer', x), window: what => call('test:window', what) } } : {}),
  settings: { get: () => call('settings:get'), set: patch => call('settings:set', patch), testTmdb: () => call('tmdb:test') },
  engine: { status: () => call('engine:status'), onChange: fn => on('engine:changed', fn) },
  providers: () => call('providers:list'),
  home: { rows: () => call('home:rows'), row: id => call('home:row', id), upcoming: () => call('upcoming:list') },
  catalog: {
    browse: filters => call('catalog:browse', filters),
    search: (q, filters) => call('catalog:search', q, filters),
    filters: () => call('catalog:filters'),
  },
  title: {
    details: (type, id) => call('title:details', type, id),
    season: (id, n) => call('title:season', id, n),
    availability: (type, id) => call('title:availability', type, id),
    ratings: (type, id) => call('title:ratings', type, id),
  },
  region: { detect: force => call('region:detect', force), onChange: fn => on('region:changed', fn) },
  vpn: {
    status: force => call('vpn:status', force),
    on: (country, host) => call('vpn:on', country, host),
    off: () => call('vpn:off'),
    openApp: () => call('vpn:openApp'),
    saveLogin: (username, password) => call('vpn:saveLogin', username, password),
    clearLogin: () => call('vpn:clearLogin'),
    testLogin: country => call('vpn:testLogin', country),
    onChange: fn => on('vpn:changed', fn),
    onConnecting: fn => on('vpn:connecting', fn),
  },
  live: { list: () => call('live:list'), watch: sport => call('live:watch', sport), unwatch: sport => call('live:unwatch', sport), onTiming: fn => on('live:timing', fn) },
  play: { order: () => call('play:order'), cancel: () => call('play:cancel'), title: req => call('play:title', req), live: ev => call('play:live', ev), prefetch: req => call('play:prefetch', req), checkListings: (req, opts) => call('play:checkListings', req, opts), close: () => call('player:close'), onEvent: fn => on('player:event', fn) },
  health: { get: () => call('health:get'), reset: () => call('health:reset'), onChanged: fn => on('health:changed', fn) },
  services: { login: key => call('services:login', key), signOutAll: () => call('services:signOutAll'), status: () => call('services:status'), refresh: keys => call('services:refresh', keys), onChanged: fn => on('services:changed', fn) },
  history: {
    list: () => call('history:list'),
    remove: (type, id) => call('history:remove', type, id),
    clear: () => call('history:clear'),
    onChange: fn => on('history:changed', fn),
  },
  app: { online: () => call('app:online'), setup: () => call('app:setup'), cacheSize: () => call('app:cacheSize'), clearCache: () => call('app:clearCache'), uninstall: () => call('app:uninstall') },
  watchlist: {
    list: () => call('watchlist:list'),
    has: (type, id) => call('watchlist:has', type, id),
    add: item => call('watchlist:add', item),
    remove: (type, id) => call('watchlist:remove', type, id),
    onChange: fn => on('watchlist:changed', fn),
  },
  openExternal: url => call('shell:open', url),
});
