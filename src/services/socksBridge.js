// Local bridge: Chromium/Electron can't send a username + password to a SOCKS5 proxy, but
// NordVPN's proxies require one. So the player talks to a tiny HTTP proxy on 127.0.0.1, and this
// bridge opens a SOCKS5 connection to NordVPN with the credentials (RFC 1928 + RFC 1929).
// Idea from apify/proxy-chain (Apache-2.0); written from scratch, no dependencies.
// Host names are sent to NordVPN unresolved (ATYP 3), so DNS also happens in the VPN country.
const net = require('net');

const TIMEOUT_MS = 15000;

// Opens a tunnel to host:port through the SOCKS5 server. Resolves with the connected socket.
function socksConnect({ host: proxyHost, port: proxyPort, username, password }, host, port) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host: proxyHost, port: proxyPort });
    s.setTimeout(TIMEOUT_MS, () => fail(new Error('SOCKS5 timeout')));
    let stage = 'greet';
    let buf = Buffer.alloc(0);
    const fail = err => { s.destroy(); reject(err); };
    s.once('error', fail);
    s.on('connect', () => s.write(Buffer.from([0x05, 0x01, 0x02]))); // v5, 1 method: username/password
    s.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greet' && buf.length >= 2) {
        if (buf[0] !== 0x05 || buf[1] !== 0x02) return fail(new Error('Proxy does not accept username/password login'));
        buf = buf.subarray(2);
        const u = Buffer.from(username || ''), p = Buffer.from(password || '');
        s.write(Buffer.concat([Buffer.from([0x01, u.length]), u, Buffer.from([p.length]), p]));
        stage = 'auth';
      }
      if (stage === 'auth' && buf.length >= 2) {
        if (buf[1] !== 0x00) return fail(Object.assign(new Error('NordVPN rejected the username/password'), { code: 'AUTH' }));
        buf = buf.subarray(2);
        const h = Buffer.from(host);
        s.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x03, h.length]), h, Buffer.from([port >> 8, port & 0xff])]));
        stage = 'connect';
      }
      if (stage === 'connect' && buf.length >= 5) {
        if (buf[1] !== 0x00) return fail(new Error(`SOCKS5 connect failed (code ${buf[1]})`));
        const addrLen = buf[3] === 0x01 ? 4 : buf[3] === 0x04 ? 16 : 1 + buf[4];
        const total = 4 + addrLen + 2;
        if (buf.length < total) return; // wait for the rest of the reply
        const rest = buf.subarray(total);
        stage = 'open';
        s.pause(); // hold incoming bytes until the caller pipe()s (which resumes) — else they're dropped
        s.removeAllListeners('data');
        s.removeListener('error', fail);
        s.setTimeout(0);
        if (rest.length) s.unshift(rest);
        resolve(s);
      }
    });
  });
}

// Starts the local HTTP proxy. upstream = { host, port, username, password }.
// Returns { port, close(), test() }.
function start(upstream) {
  const sockets = new Set();
  let lastError = null;

  const server = net.createServer(client => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => {});
    let head = Buffer.alloc(0);
    const onData = async chunk => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end === -1) { if (head.length > 65536) client.destroy(); return; }
      client.removeListener('data', onData);
      client.pause(); // same for the browser side while the SOCKS5 tunnel is being set up
      const headerText = head.subarray(0, end).toString('latin1');
      const body = head.subarray(end + 4);
      const [method, target] = headerText.split('\r\n')[0].split(' ');
      try {
        if (method === 'CONNECT') { // HTTPS: tunnel host:port
          const [host, p] = target.split(':');
          const remote = await socksConnect(upstream, host, Number(p) || 443);
          sockets.add(remote); remote.on('close', () => sockets.delete(remote)); remote.on('error', () => client.destroy());
          client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          if (body.length) remote.write(body);
          client.pipe(remote); remote.pipe(client);
        } else { // plain HTTP: forward the request with an origin-form path
          const url = new URL(target);
          const remote = await socksConnect(upstream, url.hostname, Number(url.port) || 80);
          sockets.add(remote); remote.on('close', () => sockets.delete(remote)); remote.on('error', () => client.destroy());
          const lines = headerText.split('\r\n');
          lines[0] = `${method} ${url.pathname}${url.search} ${lines[0].split(' ')[2] || 'HTTP/1.1'}`;
          const kept = lines.filter(l => !/^proxy-(connection|authorization):/i.test(l));
          remote.write(`${kept.join('\r\n')}\r\n\r\n`);
          if (body.length) remote.write(body);
          client.pipe(remote); remote.pipe(client);
        }
      } catch (err) {
        lastError = err;
        client.end(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${err.message}`);
      }
    };
    client.on('data', onData);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        port,
        lastError: () => lastError,
        // Checks the credentials by opening one tunnel to the IP-country service.
        test: async () => { const s = await socksConnect(upstream, 'api.country.is', 443); s.destroy(); return true; },
        close: () => new Promise(done => { for (const s of sockets) s.destroy(); server.close(() => done()); }),
      });
    });
  });
}

module.exports = { start, socksConnect };
