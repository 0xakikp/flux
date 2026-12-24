// Loopback stand-ins for Tor and for the person's proxies, for the network privacy tests. They
// never connect beyond this machine: a name they are asked for is either mapped to a loopback port
// by the test or refused, so a test can prove which route a request took, and that a SOCKS client
// sent the name (Tor resolves it) rather than an address it looked up itself.
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { authEnv } from './auth-env.mjs';

export const SECRET_USER = 'fluxtest';
export const SECRET_PASS = 'not-a-real-secret';
export const SECRET_BASIC = Buffer.from(SECRET_USER + ':' + SECRET_PASS).toString('base64');

export async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

export async function until(read, accept, message, ms = 20000) {
  const start = Date.now();
  let value;
  while (Date.now() - start < ms) {
    value = await read();
    if (accept(value)) return value;
    await delay(100);
  }
  throw new Error(message + ': ' + JSON.stringify(value));
}

/** A port nothing listens on (taken and released at once). */
export async function closedPort() {
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Where a fixture may connect: a mapped name, or loopback itself. Anything else is refused. */
function target(hosts, host, port) {
  if (Object.hasOwn(hosts, host)) return { host: '127.0.0.1', port: hosts[host] };
  if (host === '127.0.0.1' || host === 'localhost') return { host: '127.0.0.1', port };
  return undefined;
}

/**
 * A SOCKS5 proxy standing in for Tor or a person's SOCKS proxy. `login` requires RFC 1929
 * user/password authentication. Every request is recorded: the address type (3 = a name the
 * client did not resolve), the host and port, and the login it gave.
 */
export async function socksProxy(t, { login, hosts = {} } = {}) {
  const requests = [];
  const sockets = new Set();
  const server = net.createServer((client) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => {});
    let stage = 'greeting';
    let buffer = Buffer.alloc(0);
    let user;
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (stage === 'greeting') {
        if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
        const methods = [...buffer.subarray(2, 2 + buffer[1])];
        buffer = buffer.subarray(2 + buffer[1]);
        if (login) {
          if (!methods.includes(2)) return client.end(Buffer.from([5, 0xff]));
          client.write(Buffer.from([5, 2]));
          stage = 'auth';
        } else {
          client.write(Buffer.from([5, 0]));
          stage = 'request';
        }
      }
      if (stage === 'auth') {
        if (buffer.length < 2 || buffer.length < 3 + buffer[1]) return;
        const ulen = buffer[1];
        const plen = buffer[2 + ulen];
        if (buffer.length < 3 + ulen + plen) return;
        user = buffer.toString('utf8', 2, 2 + ulen);
        const pass = buffer.toString('utf8', 3 + ulen, 3 + ulen + plen);
        buffer = buffer.subarray(3 + ulen + plen);
        if (user !== login.user || pass !== login.pass) {
          requests.push({ refused: 'login', user });
          return client.end(Buffer.from([1, 1]));
        }
        client.write(Buffer.from([1, 0]));
        stage = 'request';
      }
      if (stage !== 'request' || buffer.length < 5) return;
      const type = buffer[3];
      const length = type === 1 ? 4 : type === 4 ? 16 : 1 + buffer[4];
      if (buffer.length < 4 + length + 2) return;
      const host = type === 1 ? [...buffer.subarray(4, 8)].join('.') : type === 3 ? buffer.toString('latin1', 5, 5 + buffer[4]) : '::1';
      const port = buffer.readUInt16BE(4 + length);
      const rest = buffer.subarray(4 + length + 2);
      stage = 'open';
      client.off('data', onData);
      const to = target(hosts, host, port);
      requests.push({ type, host, port, user, allowed: !!to });
      // 2: connection not allowed by ruleset.
      if (!to) return client.end(Buffer.from([5, 2, 0, 1, 0, 0, 0, 0, 0, 0]));
      const upstream = net.connect(to.port, to.host, () => {
        client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        if (rest.length) upstream.write(rest);
        client.pipe(upstream).pipe(client);
      });
      sockets.add(upstream);
      upstream.on('close', () => sockets.delete(upstream));
      upstream.on('error', () => client.destroy());
    };
    client.on('data', onData);
  });
  const port = await listen(server);
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests, url: 'socks5h://127.0.0.1:' + port };
}

/**
 * An HTTP forward proxy (absolute-form requests and CONNECT) that requires a Basic login when
 * `login` is given. Records each request with whether its login was right.
 */
export async function httpProxy(t, { login, hosts = {} } = {}) {
  const requests = [];
  const expected = login && 'Basic ' + Buffer.from(login.user + ':' + login.pass).toString('base64');
  const check = (req) => {
    const given = req.headers['proxy-authorization'];
    return !login ? 'none' : !given ? 'missing' : given === expected ? 'ok' : 'wrong';
  };
  const server = http.createServer((req, res) => {
    const auth = check(req);
    let url;
    try {
      url = new URL(req.url);
    } catch {
      return res.writeHead(400).end();
    }
    const to = target(hosts, url.hostname, Number(url.port) || 80);
    requests.push({ method: req.method, host: url.hostname, path: url.pathname, auth, allowed: !!to });
    if (login && auth !== 'ok') return res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="fixture"' }).end();
    if (!to) return res.writeHead(403).end();
    const headers = { ...req.headers };
    delete headers['proxy-authorization'];
    delete headers['proxy-connection'];
    const upstream = http.request({ host: to.host, port: to.port, method: req.method, path: url.pathname + url.search, headers }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('connect', (req, client, head) => {
    client.on('error', () => {});
    const auth = check(req);
    const [host, portText] = req.url.split(':');
    const to = target(hosts, host, Number(portText));
    requests.push({ method: 'CONNECT', host, port: Number(portText), auth, allowed: !!to });
    if (login && auth !== 'ok') return client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="fixture"\r\n\r\n');
    if (!to) return client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const upstream = net.connect(to.port, to.host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
    sockets.add(upstream);
    upstream.on('close', () => sockets.delete(upstream));
    upstream.on('error', () => client.destroy());
  });
  const port = await listen(server);
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests, url: 'http://127.0.0.1:' + port };
}

/**
 * Starts the built engine with a scratch HOME (in `vars`), FLUX_ISOLATED=1 and an ephemeral port.
 * Its standard output and error are kept in `output()`, for checks of what it logs.
 */
export async function startEngine(t, vars) {
  const port = await closedPort();
  let text = '';
  const engine = spawn(process.execPath, [new URL('../dist/index.js', import.meta.url).pathname], {
    env: { PATH: process.env.PATH, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'production', FLUX_ISOLATED: '1', ...authEnv, ...vars },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  engine.stdout.on('data', (chunk) => (text += chunk));
  engine.stderr.on('data', (chunk) => (text += chunk));
  const stop = async (signal = 'SIGTERM') => {
    if (engine.exitCode !== null || engine.signalCode !== null) return;
    const exited = once(engine, 'exit');
    engine.kill(signal);
    await exited;
  };
  t.after(() => stop());
  const root = 'http://127.0.0.1:' + port;
  await until(() => fetch(root + '/health').then((r) => r.ok, () => false), Boolean, 'Engine did not start', 15000);
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(root + '/api/v1' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
    const raw = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw;
    }
    return { status: res.status, body: parsed, raw };
  };
  return { root, port, call, stop, pid: engine.pid, output: () => text };
}
