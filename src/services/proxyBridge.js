// Local bridge to NordVPN's HTTPS proxies (the ones the NordVPN browser extension uses).
// The player talks to a plain HTTP proxy on 127.0.0.1; this bridge opens an encrypted TLS
// connection to <server>.proxy.nordvpn.com:89 (certificate checked as normal), logs in with the
// service credentials, and passes the traffic through. Doing the login here (instead of in
// Chromium's proxy-auth prompt) means every request — page loads and our own country checks —
// gets through without a login dialog.
// Idea from apify/proxy-chain (Apache-2.0); written from scratch, no dependencies.
const net = require('net');
const tls = require('tls');

const TIMEOUT_MS = 15000;

function authHeader({ username, password }) {
  return `Basic ${Buffer.from(`${username || ''}:${password || ''}`).toString('base64')}`;
}

// TLS to the upstream proxy. `ca` is only for tests (a local fake proxy with its own certificate).
function connectUpstream(up) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host: up.host, port: up.port, ...(net.isIP(up.host) ? {} : { servername: up.host }), ...(up.ca ? { ca: up.ca } : {}) });
    s.setTimeout(TIMEOUT_MS, () => { s.destroy(); reject(new Error('VPN server did not answer')); });
    s.once('secureConnect', () => { s.setTimeout(0); s.removeAllListeners('error'); resolve(s); });
    s.once('error', err => reject(new Error(`Can't reach the VPN server (${err.code || err.message})`)));
  });
}

// Opens a tunnel to host:port through the upstream proxy. Resolves with the connected socket.
async function tunnel(up, host, port) {
  const s = await connectUpstream(up);
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const fail = err => { s.destroy(); reject(err); };
    s.setTimeout(TIMEOUT_MS, () => fail(new Error('VPN server timeout')));
    s.once('error', fail);
    s.on('data', function onData(chunk) {
      buf = Buffer.concat([buf, chunk]);
      const end = buf.indexOf('\r\n\r\n');
      if (end === -1) return;
      const status = Number(buf.subarray(0, end).toString('latin1').split(' ')[1]);
      if (status === 407) return fail(Object.assign(new Error('NordVPN rejected the username/password'), { code: 'AUTH' }));
      if (status !== 200) return fail(new Error(`VPN server refused the connection (HTTP ${status})`));
      s.pause(); // hold bytes until the caller pipe()s — else they'd be dropped
      s.removeListener('data', onData);
      s.removeListener('error', fail);
      s.setTimeout(0);
      const rest = buf.subarray(end + 4);
      if (rest.length) s.unshift(rest);
      resolve(s);
    });
    s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nProxy-Authorization: ${authHeader(up)}\r\n\r\n`);
  });
}

// Starts the local proxy. upstream = { host, port, username, password, ca? }. Returns { port, test(), close() }.
function start(upstream) {
  const sockets = new Set();
  const track = s => { sockets.add(s); s.on('close', () => sockets.delete(s)); };

  const server = net.createServer(client => {
    track(client);
    client.on('error', () => {});
    let head = Buffer.alloc(0);
    const onData = async chunk => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end === -1) { if (head.length > 65536) client.destroy(); return; }
      client.removeListener('data', onData);
      client.pause(); // hold the browser's bytes while the tunnel is being set up
      const headerText = head.subarray(0, end).toString('latin1');
      const body = head.subarray(end + 4);
      const [method, target] = headerText.split('\r\n')[0].split(' ');
      try {
        let host, port, first;
        if (method === 'CONNECT') { // HTTPS sites
          [host, port] = target.split(':');
          port = Number(port) || 443;
        } else { // plain HTTP: tunnel to port 80 and send the request in origin form
          const url = new URL(target);
          host = url.hostname; port = Number(url.port) || 80;
          const lines = headerText.split('\r\n');
          lines[0] = `${method} ${url.pathname}${url.search} ${lines[0].split(' ')[2] || 'HTTP/1.1'}`;
          first = `${lines.filter(l => !/^proxy-(connection|authorization):/i.test(l)).join('\r\n')}\r\n\r\n`;
        }
        const remote = await tunnel(upstream, host, port);
        track(remote);
        remote.on('error', () => client.destroy());
        if (method === 'CONNECT') client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        else remote.write(first);
        if (body.length) remote.write(body);
        client.pipe(remote); remote.pipe(client);
      } catch (err) {
        client.end(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${err.message}`);
      }
    };
    client.on('data', onData);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      port: server.address().port,
      // Checks the login (and that the server is up) by opening one tunnel.
      test: async () => { const s = await tunnel(upstream, 'api.country.is', 443); s.destroy(); return true; },
      close: () => new Promise(done => { for (const s of sockets) s.destroy(); server.close(() => done()); }),
    }));
  });
}

module.exports = { start, tunnel };
