// Run after npm run build. The engine's own requests (services/routed-fetch.ts) keep their limits
// on the routed path: a size limit, a time limit, a redirect limit, http and https only, and every
// hop through the same route. Without curl a routed request is refused, never sent directly. A
// login with quotes, spaces and backslashes reaches the proxy intact through curl's standard
// input. Loopback only: a SOCKS5 proxy (with and without a login) and a local web server.
import './isolation-guard.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { curlBinary, FetchError, RouteError, routedFetch } from '../dist/services/routed-fetch.js';
import { listen, socksProxy } from './net-fixtures.mjs';

async function web(t) {
  const requests = [];
  const big = Buffer.alloc(3 * 1024 * 1024, 1);
  const server = http.createServer((req, res) => {
    requests.push({ host: req.headers.host, path: req.url, agent: req.headers['user-agent'] });
    const hop = /^\/hop\/(\d+)$/.exec(req.url);
    if (hop) {
      const n = Number(hop[1]);
      return res.writeHead(302, { Location: n > 1 ? '/hop/' + (n - 1) : '/ok' }).end();
    }
    if (req.url === '/ok') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('fine');
    if (req.url === '/big') return res.writeHead(200, { 'Content-Length': big.length }).end(big);
    // No length: only the byte count can stop it.
    if (req.url === '/stream') {
      res.writeHead(200);
      const timer = setInterval(() => res.write(Buffer.alloc(256 * 1024, 2)), 10);
      return res.on('close', () => clearInterval(timer));
    }
    if (req.url === '/file') return res.writeHead(302, { Location: 'file:///etc/hosts' }).end();
    if (req.url === '/ftp') return res.writeHead(302, { Location: 'ftp://127.0.0.1/x' }).end();
    if (req.url === '/silent') return; // never answers
    res.writeHead(404).end();
  });
  const port = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return { port, requests };
}

const options = (route, extra = {}) => ({ route, timeoutMs: 8000, maxBytes: 1024 * 1024, maxRedirects: 3, what: 'The fixture', ...extra });
const tor = (proxy) => ({ proxy, label: 'Tor', setting: 'the test' });

test('a routed request keeps its size, time and redirect limits, and stays on http and https through the route', async (t) => {
  const source = await web(t);
  const socks = await socksProxy(t, { hosts: { 'web.flux.test': source.port } });
  const route = tor(socks.url);
  const base = 'http://web.flux.test';

  const ok = await routedFetch(base + '/ok', options(route, { headers: { 'User-Agent': 'FLUX test' } }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.toString(), 'fine');
  assert.equal(source.requests.at(-1).agent, 'FLUX test');
  assert.equal(socks.requests.at(-1).type, 3, 'the name went to the proxy');

  // Three redirects are allowed, four are not; each hop goes through the route.
  const before = source.requests.length;
  const followed = await routedFetch(base + '/hop/3', options(route));
  assert.equal(followed.status, 200);
  assert.match(followed.url, /\/ok$/);
  // The name resolves only inside the proxy, so every hop that arrived came through it.
  const hops = source.requests.slice(before);
  assert.equal(hops.length, 4);
  assert.ok(hops.every((r) => r.host === 'web.flux.test'));
  await assert.rejects(routedFetch(base + '/hop/4', options(route)), (err) => err instanceof FetchError && /through Tor/.test(err.message));

  // Too large, with a length (curl stops at once) and without one (the byte count stops it).
  await assert.rejects(routedFetch(base + '/big', options(route)), (err) => err instanceof FetchError && /larger than 1 MB/.test(err.message));
  await assert.rejects(routedFetch(base + '/stream', options(route)), (err) => err instanceof FetchError && /larger than 1 MB/.test(err.message));

  // A redirect to another scheme is not followed.
  for (const path of ['/file', '/ftp']) await assert.rejects(routedFetch(base + path, options(route)), FetchError);

  // A source that never answers is given up on in time.
  const started = Date.now();
  await assert.rejects(routedFetch(base + '/silent', options(route, { timeoutMs: 1500 })), FetchError);
  assert.ok(Date.now() - started < 6000, 'stopped within the time limit');

  // An address that is not http or https is refused before anything is sent.
  const count = socks.requests.length;
  await assert.rejects(routedFetch('ftp://web.flux.test/x', options(route)), FetchError);
  assert.equal(socks.requests.length, count);
});

test('a login with quotes, spaces and backslashes reaches the proxy through curl standard input', async (t) => {
  const source = await web(t);
  const login = { user: 'flux user', pass: 'p"a\\ss w\'rd=1;#x' };
  const socks = await socksProxy(t, { login, hosts: { 'web.flux.test': source.port } });
  const proxy = 'socks5h://' + encodeURIComponent(login.user) + ':' + encodeURIComponent(login.pass) + '@127.0.0.1:' + socks.port;
  const ok = await routedFetch('http://web.flux.test/ok', options(tor(proxy)));
  assert.equal(ok.status, 200);
  assert.equal(socks.requests.at(-1).user, login.user);
  // A wrong login is refused by the proxy, and the message does not repeat it.
  const wrong = 'socks5h://' + encodeURIComponent(login.user) + ':nope-not-it-42@127.0.0.1:' + socks.port;
  await assert.rejects(routedFetch('http://web.flux.test/ok', options(tor(wrong))), (err) => {
    assert.ok(err instanceof FetchError);
    assert.doesNotMatch(err.message, /nope-not-it-42/);
    return true;
  });
});

test('without curl a routed request is refused and nothing is sent; an unrouted one uses the same limits', async (t) => {
  const source = await web(t);
  const socks = await socksProxy(t, { hosts: { 'web.flux.test': source.port } });
  const find = curlBinary.find;
  curlBinary.find = () => null;
  t.after(() => (curlBinary.find = find));
  await assert.rejects(routedFetch('http://127.0.0.1:' + source.port + '/ok', options(tor(socks.url))), (err) => {
    assert.ok(err instanceof RouteError);
    assert.match(err.message, /must go through Tor \(the test\), and FLUX needs curl for that\./);
    assert.match(err.message, /FLUX did not connect directly instead/);
    return true;
  });
  assert.equal(source.requests.length, 0);
  assert.equal(socks.requests.length, 0);
  // No route: Node's fetch, with the redirect and size limits.
  const ok = await routedFetch('http://127.0.0.1:' + source.port + '/hop/2', options(undefined));
  assert.equal(ok.status, 200);
  await assert.rejects(routedFetch('http://127.0.0.1:' + source.port + '/hop/4', options(undefined)), FetchError);
  await assert.rejects(routedFetch('http://127.0.0.1:' + source.port + '/stream', options(undefined)), /larger than 1 MB/);
  await assert.rejects(routedFetch('http://127.0.0.1:' + source.port + '/file', options(undefined)), FetchError);
});

test('a route curl cannot use is refused before anything is sent', async () => {
  for (const proxy of ['ftp://127.0.0.1:21', 'not a url', 'http://127.0.0.1:1\nx']) {
    await assert.rejects(routedFetch('http://127.0.0.1:1/x', options(tor(proxy))), (err) => {
      assert.ok(err instanceof RouteError, String(err));
      assert.match(err.message, /FLUX did not connect directly instead/);
      return true;
    });
  }
});
