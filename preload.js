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
  },
  region: { detect: force => call('region:detect', force), onChange: fn => on('region:changed', fn) },
  vpn: { status: force => call('vpn:status', force), on: c => call('vpn:on', c), off: () => call('vpn:off'), openApp: () => call('vpn:openApp') },
  live: { list: () => call('live:list'), demoTime: () => call('live:demoTime') },
  play: { order: () => call('play:order'), title: req => call('play:title', req), live: ev => call('play:live', ev), close: () => call('player:close'), onEvent: fn => on('player:event', fn) },
  services: { login: key => call('services:login', key), signOutAll: () => call('services:signOutAll'), status: () => call('services:status') },
  history: {
    list: () => call('history:list'),
    remove: (type, id) => call('history:remove', type, id),
    clear: () => call('history:clear'),
    onChange: fn => on('history:changed', fn),
  },
  openExternal: url => call('shell:open', url),
});
