// A total download limit shared by every web transfer.
//
// aria2, curl and yt-dlp each take a rate when they start, and only aria2 can change it while it
// runs. To hold all of them to one total, the engine runs this small HTTP proxy on loopback and
// points each web transfer at it. Every transfer gets its own random credentials, so the proxy
// knows which transfer a connection belongs to; it then shares one byte budget between the
// transfers that are receiving data (max-min fair: a transfer whose source is slower than its
// share keeps what it uses and the rest goes to the others) and can change the budget at any time.
//
// Only the direction that brings data in is held back. HTTPS stays end to end: the proxy relays
// CONNECT tunnels and never sees inside them. A transfer that already uses a proxy (Tor, or one
// the person set) is chained through it, so names still resolve where they did before. A plain
// HTTP request (absolute form) gets exactly one request per connection, so a server can never
// receive a request meant for another host on a connection it keeps open.
//
// BitTorrent peer traffic does not go through HTTP proxies, so the gate cannot hold torrents back.
// The engine reports what running torrents receive (setReserved) and web transfers share what is
// left, so torrents count toward the total; each torrent is still limited on its own by aria2.
//
// A transfer FLUX started on its own (a feed's item) also comes here, unmetered, so that every
// connection it makes, redirects included, is checked against where it may go
// (utils/destinations.ts): the gate resolves the name, checks every address and connects to one
// it checked. A refused connection is answered 403, and the lease says why.
// Nothing runs until the first transfer asks for a lease.
import net from 'node:net';
import { lookup } from 'node:dns/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { checkDestination, DestinationRefused, type DestinationPolicy } from '../utils/destinations.js';

/** What a tool needs to use the gate. */
export interface GateLease {
  /** http://127.0.0.1:<port>, without credentials. */
  proxy: string;
  user: string;
  pass: string;
  /** The proxy URL with credentials, for tools that only take a URL (yt-dlp). */
  url: string;
  /**
   * Whether tools should tunnel plain HTTP too (CONNECT). False when the transfer's own proxy is
   * an HTTP proxy: plain HTTP then goes to it as an ordinary proxy request, as it did without the
   * gate, because many HTTP proxies allow CONNECT only to port 443.
   */
  tunnel: boolean;
  /**
   * Why the gate last failed to reach the source (or the transfer's own proxy) for this transfer,
   * if it did. A tool sees only the gate's 502; the engine reads this to tell a lost network apart.
   */
  failure(): string | undefined;
  /** Why the gate last refused a connection that the transfer's destination policy does not allow. */
  refusal(): string | undefined;
  close(): void;
}

export interface GateOptions {
  /** How long reaching a source through a proxy may take, handshake included. Tor needs up to 2 minutes. */
  handshakeTimeoutMs?: number;
}

export interface FlowStats {
  id: string;
  /** Bytes delivered to the tool so far. */
  bytes: number;
  /** Measured bytes per second, smoothed over about a second. */
  rate: number;
  /** The share the gate currently allows, in bytes per second; 0 when there is no limit. */
  allowed: number;
  connections: number;
}

interface Upstream {
  kind: 'direct' | 'http' | 'socks5' | 'socks5h';
  host?: string;
  port?: number;
  auth?: { user: string; pass: string };
}

interface Conn {
  client: net.Socket;
  /** The socket being connected, before the proxy handshake is done. */
  pending?: net.Socket;
  upstream?: net.Socket;
  throttled: boolean;
  blocked: boolean;
}

/** A plain HTTP request, ready to send upstream. */
interface PlainRequest {
  head: Buffer;
  /** Request body bytes that follow the head. */
  body: number;
  /** Where to connect when the request does not go to an HTTP upstream proxy. */
  host: string;
  port: number;
}

interface Flow {
  id: string;
  user: string;
  pass: Buffer;
  upstream: Upstream;
  ipv4: boolean;
  conns: Set<Conn>;
  /** Allowed bytes per second; 0 = unlimited. */
  rate: number;
  /** Token bucket in bytes; negative while the flow pays back what it received over its share. */
  tokens: number;
  stamp: number;
  timer?: NodeJS.Timeout;
  paused: boolean;
  bytes: number;
  window: number;
  measured: number;
  /** Ran out of budget since the last allocation, so it could use more. */
  wanted: boolean;
  /** When the flow last had data or an open connection. */
  seen: number;
  /** The last error reaching the source, cleared by the next connection that gets through. */
  failure?: string;
  /**
   * Shares the total limit. A flow opened only to carry a transfer's route (see open) is never
   * held back: that transfer keeps its own limit, as it would without the gate.
   */
  metered: boolean;
  /** Where the transfer may connect, for one FLUX started on its own (utils/destinations.ts). */
  destinations?: DestinationPolicy;
  refusal?: string;
  onRefused?: (message: string) => void;
}

const TICK_MS = 200;
const BURST_S = 0.1;
const MIN_BUCKET = 32 * 1024;
const MAX_HEAD = 16 * 1024;
const MAX_RESPONSE_HEAD = 64 * 1024;
const MAX_CONNECTIONS_PER_FLOW = 64;
const CONNECT_TIMEOUT_MS = 15000;
// Tor answers a SOCKS request once it has built a circuit; it gives up after 2 minutes itself.
const HANDSHAKE_TIMEOUT_MS = 120000;
// SOCKS5 sends names, users and passwords with a one-byte length (RFC 1928, RFC 1929).
const SOCKS_FIELD_MAX = 255;
const HOP_BY_HOP = /^(proxy-authorization|proxy-connection|connection|keep-alive)\s*:/i;

/** The upstream a transfer's own proxy setting asks for, or undefined if the gate cannot chain it. */
export function parseUpstream(proxy?: string): Upstream | undefined {
  if (!proxy) return { kind: 'direct' };
  let url: URL;
  try {
    url = new URL(proxy);
  } catch {
    return undefined;
  }
  const scheme = url.protocol.replace(/:$/, '').toLowerCase();
  const kind =
    scheme === 'http' ? 'http' : scheme === 'socks5' ? 'socks5' : scheme === 'socks5h' ? 'socks5h' : undefined;
  if (!kind || !url.hostname) return undefined;
  // A missing port is 80 for HTTP, as aria2 and yt-dlp take it (curl alone assumes 1080).
  const port = Number(url.port) || (kind === 'http' ? 80 : 1080);
  const auth = url.username
    ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) }
    : undefined;
  if (
    auth &&
    kind !== 'http' &&
    (Buffer.byteLength(auth.user) > SOCKS_FIELD_MAX || Buffer.byteLength(auth.pass) > SOCKS_FIELD_MAX)
  )
    return undefined;
  return { kind, host: url.hostname.replace(/^\[|\]$/g, ''), port, auth };
}

/** Reads from `socket` until `done(bytes)` returns a length; hands back the bytes after it too. */
function readUntil(socket: net.Socket, done: (data: Buffer) => number | undefined, limit = MAX_HEAD) {
  return new Promise<{ head: Buffer; rest: Buffer }>((resolve, reject) => {
    let data = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      data = Buffer.concat([data, chunk]);
      const end = done(data);
      if (end !== undefined) {
        cleanup();
        socket.pause();
        resolve({ head: data.subarray(0, end), rest: data.subarray(end) });
      } else if (data.length > limit) {
        cleanup();
        reject(new Error('Too much data before the end of the header'));
      }
    };
    const onEnd = () => {
      cleanup();
      reject(new Error('Connection closed'));
    };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('end', onEnd);
      socket.off('error', onEnd);
      socket.off('close', onEnd);
    };
    socket.on('data', onData);
    socket.once('end', onEnd);
    socket.once('error', onEnd);
    socket.once('close', onEnd);
    socket.resume();
  });
}

const headEnd = (data: Buffer) => {
  const i = data.indexOf('\r\n\r\n');
  return i < 0 ? undefined : i + 4;
};

type Track = (socket: net.Socket) => void;

function connectSocket(host: string, port: number, ipv4: boolean, track?: Track) {
  return new Promise<net.Socket>((resolve, reject) => {
    const socket = net.connect({ host, port, ...(ipv4 ? { family: 4 } : {}) });
    track?.(socket);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Timed out connecting to ' + host + ':' + port));
    }, CONNECT_TIMEOUT_MS);
    const onError = (err: Error) => {
      clearTimeout(timer);
      reject(err);
    };
    socket.once('error', onError);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.off('error', onError);
      resolve(socket);
    });
  });
}

const proxyLogin = (up: Upstream) =>
  up.auth ? 'Proxy-Authorization: Basic ' + Buffer.from(up.auth.user + ':' + up.auth.pass).toString('base64') : '';

async function viaHttpProxy(up: Upstream, host: string, port: number, track?: Track) {
  const socket = await connectSocket(up.host!, up.port!, false, track);
  const target = (host.includes(':') ? '[' + host + ']' : host) + ':' + port;
  const auth = up.auth ? proxyLogin(up) + '\r\n' : '';
  socket.write('CONNECT ' + target + ' HTTP/1.1\r\nHost: ' + target + '\r\n' + auth + '\r\n');
  try {
    const { head, rest } = await readUntil(socket, headEnd);
    const status = head.toString('latin1').split('\r\n')[0];
    if (!/^HTTP\/1\.[01] 2\d\d/.test(status)) throw new Error('The proxy refused the connection (' + status.slice(0, 80) + ')');
    if (rest.length) socket.unshift(rest);
    return socket;
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

function ipv6Bytes(ip: string) {
  const [head, tail = ''] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const groups = [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  const out = Buffer.alloc(16);
  groups.slice(0, 8).forEach((g, i) => out.writeUInt16BE(parseInt(g, 16) || 0, i * 2));
  return out;
}

async function viaSocks(up: Upstream, host: string, port: number, ipv4: boolean, track?: Track) {
  const name = up.kind === 'socks5h' && !net.isIP(host) ? Buffer.from(host) : undefined;
  if (name && name.length > SOCKS_FIELD_MAX) throw new Error('The name is too long for SOCKS');
  const socket = await connectSocket(up.host!, up.port!, false, track);
  const take = async (n: number) => {
    const { head, rest } = await readUntil(socket, (d) => (d.length >= n ? n : undefined), 1024);
    if (rest.length) socket.unshift(rest);
    return head;
  };
  try {
    socket.write(Buffer.from(up.auth ? [5, 2, 0, 2] : [5, 1, 0]));
    const greeting = await take(2);
    const method = greeting[1];
    if (greeting[0] !== 5 || (method !== 0 && method !== 2)) throw new Error('The SOCKS proxy refused');
    if (method === 2) {
      if (!up.auth) throw new Error('The SOCKS proxy needs a login');
      const user = Buffer.from(up.auth.user);
      const pass = Buffer.from(up.auth.pass);
      socket.write(Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]));
      if ((await take(2))[1] !== 0) throw new Error('The SOCKS proxy refused the login');
    }
    let address: Buffer;
    if (name) {
      // socks5h: the proxy resolves the name, so no lookup happens outside it (Tor).
      address = Buffer.concat([Buffer.from([3, name.length]), name]);
    } else {
      const ip = net.isIP(host) ? host : (await lookup(host, ipv4 ? { family: 4 } : {})).address;
      address =
        net.isIP(ip) === 4
          ? Buffer.from([1, ...ip.split('.').map(Number)])
          : Buffer.concat([Buffer.from([4]), ipv6Bytes(ip)]);
    }
    socket.write(Buffer.concat([Buffer.from([5, 1, 0]), address, Buffer.from([port >> 8, port & 255])]));
    const start = await take(5);
    if (start[1] !== 0) throw new Error('The SOCKS proxy could not connect (code ' + start[1] + ')');
    const kind = start[3];
    const length = 4 + (kind === 1 ? 4 : kind === 4 ? 16 : 1 + start[4]) + 2;
    await take(length - 5);
    return socket;
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

/** Connects to the first of `addresses` that answers. */
async function connectAny(addresses: string[], port: number, track: Track) {
  let last: unknown;
  for (const address of addresses) {
    try {
      return await connectSocket(address, port, false, track);
    } catch (err) {
      last = err;
    }
  }
  throw last ?? new Error('No address to connect to');
}

function openUpstream(flow: Flow, host: string, port: number, track: Track, addresses?: string[]) {
  const up = flow.upstream;
  // Addresses the destination check resolved and allowed: the connection goes to one of them.
  if (addresses?.length) return up.kind === 'direct' ? connectAny(addresses, port, track) : viaSocks(up, addresses[0], port, flow.ipv4, track);
  if (up.kind === 'direct') return connectSocket(host, port, flow.ipv4, track);
  if (up.kind === 'http') return viaHttpProxy(up, host, port, track);
  return viaSocks(up, host, port, flow.ipv4, track);
}

/**
 * Turns an absolute-form request (`GET http://host/path`) into one to send upstream: origin form
 * for the source itself, or unchanged for an HTTP upstream proxy, which also gets its own login.
 * Returns the status to answer with when the request cannot go through.
 */
function plainRequest(flow: Flow, method: string, target: string, version: string | undefined, lines: string[]) {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return '400 Bad Request';
  }
  const viaProxy = flow.upstream.kind === 'http';
  // An HTTP upstream proxy also takes ftp:// requests, as it did when the tools reached it directly.
  if (url.protocol !== 'http:' && !(viaProxy && url.protocol === 'ftp:')) return '501 Not Implemented';
  const headers = lines.slice(1).filter(Boolean);
  // One request per connection means knowing where the body ends: no chunked request bodies.
  if (headers.some((l) => /^transfer-encoding\s*:/i.test(l))) return '411 Length Required';
  const lengths = headers.filter((l) => /^content-length\s*:/i.test(l)).map((l) => l.slice(l.indexOf(':') + 1).trim());
  if (lengths.some((v) => !/^\d{1,15}$/.test(v)) || new Set(lengths).size > 1) return '400 Bad Request';
  const kept = headers.filter((l) => !HOP_BY_HOP.test(l));
  if (!kept.some((l) => /^host\s*:/i.test(l))) kept.unshift('Host: ' + url.host);
  if (viaProxy && flow.upstream.auth) kept.push(proxyLogin(flow.upstream));
  const requestLine = method + ' ' + (viaProxy ? target : url.pathname + url.search) + ' ' + (version || 'HTTP/1.1');
  return {
    head: Buffer.from([requestLine, ...kept, 'Connection: close', '', ''].join('\r\n'), 'latin1'),
    body: lengths.length ? Number(lengths[0]) : 0,
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port) || 80,
  } satisfies PlainRequest;
}

/** A response head with `Connection: close`, so the tool does not send another request on it. */
function closingHead(head: string) {
  const lines = head.slice(0, -4).split('\r\n').filter((l) => !HOP_BY_HOP.test(l));
  return Buffer.from([...lines, 'Connection: close', '', ''].join('\r\n'), 'latin1');
}

function answer(socket: net.Socket, status: string, extra = '') {
  if (!socket.writable) return void socket.destroy();
  socket.end('HTTP/1.1 ' + status + '\r\n' + extra + 'Connection: close\r\nContent-Length: 0\r\n\r\n');
  // A peer that never closes its side must not hold the connection (or stop()) open.
  socket.setTimeout(ANSWER_LINGER_MS, () => socket.destroy());
}

/** How long a refused connection may stay open after its answer. */
const ANSWER_LINGER_MS = 5000;

export class BandwidthGate {
  private readonly handshakeMs: number;
  private server?: net.Server;
  /** Every accepted connection, so stop() can close them: server.close() waits for each one. */
  private readonly clients = new Set<net.Socket>();
  private starting?: Promise<number>;
  private port = 0;
  private limit = 0;
  private reserved = 0;
  private flows = new Map<string, Flow>();
  private ticker?: NodeJS.Timeout;
  private lastTick = Date.now();

  constructor(options: GateOptions = {}) {
    this.handshakeMs = options.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS;
  }

  /** Starts the proxy on loopback if it is not running. Resolves to its port. */
  start(): Promise<number> {
    if (this.port) return Promise.resolve(this.port);
    if (this.starting) return this.starting;
    this.starting = new Promise<number>((resolve, reject) => {
      const server = net.createServer((client) => {
        this.clients.add(client);
        client.once('close', () => this.clients.delete(client));
        void this.accept(client);
      });
      server.once('error', (err) => {
        this.starting = undefined;
        reject(err);
      });
      server.listen(0, '127.0.0.1', () => {
        // A failed accept must not take the engine down; the tool sees its connection fail and retries.
        server.on('error', () => undefined);
        this.server = server;
        this.port = (server.address() as net.AddressInfo).port;
        server.unref();
        this.ticker = setInterval(() => this.allocate(), TICK_MS);
        this.ticker.unref();
        resolve(this.port);
      });
    });
    return this.starting;
  }

  /** Stops the proxy and drops every connection. */
  async stop() {
    clearInterval(this.ticker);
    for (const flow of this.flows.values()) this.drop(flow);
    this.flows.clear();
    const server = this.server;
    this.server = undefined;
    this.starting = undefined;
    this.port = 0;
    const closed = server && new Promise<void>((resolve) => server.close(() => resolve()));
    for (const client of this.clients) client.destroy();
    this.clients.clear();
    await closed;
  }

  /** The total in bytes per second; 0 removes the limit. Running transfers follow it at once. */
  setLimit(bps: number) {
    this.limit = Math.max(0, Math.floor(bps) || 0);
    this.allocate();
  }

  getLimit() {
    return this.limit;
  }

  /**
   * Bytes per second that transfers outside the gate (torrents) are receiving now. Web transfers
   * share the limit minus this, but never less than a small floor, so their connections stay open.
   */
  setReserved(bps: number) {
    const next = Math.max(0, Math.floor(bps) || 0);
    // Small changes are noise in a once-a-second reading; skip the work.
    if (Math.abs(next - this.reserved) < Math.max(8192, this.limit * 0.02)) return;
    this.reserved = next;
    this.allocate();
  }

  /**
   * Registers a transfer. Resolves to undefined if the transfer's own proxy is of a kind the gate
   * cannot chain through; that transfer then runs as before.
   *
   * With metered false the flow only carries the transfer to its proxy: every tool it starts gets
   * an HTTP proxy on loopback, which some tools need to reach a SOCKS route at all (FFmpeg, which
   * yt-dlp hands some streams to, takes only http:// proxies).
   */
  async open(
    id: string,
    options: {
      upstream?: string;
      ipv4?: boolean;
      metered?: boolean;
      /** Check every connection against this policy (a transfer FLUX started on its own). */
      destinations?: DestinationPolicy;
      /** Told each time a connection is refused by the policy. */
      onRefused?: (message: string) => void;
    } = {},
  ): Promise<GateLease | undefined> {
    const upstream = parseUpstream(options.upstream);
    if (!upstream) return undefined;
    const port = await this.start();
    const user = 'flux-' + randomBytes(9).toString('hex');
    const pass = randomBytes(24).toString('hex');
    const flow: Flow = {
      id,
      user,
      pass: Buffer.from(pass),
      upstream,
      ipv4: !!options.ipv4,
      conns: new Set(),
      rate: 0,
      tokens: 0,
      stamp: Date.now(),
      paused: false,
      bytes: 0,
      window: 0,
      measured: 0,
      wanted: true,
      seen: 0,
      metered: options.metered ?? true,
      destinations: options.destinations,
      onRefused: options.onRefused,
    };
    this.flows.set(user, flow);
    const proxy = 'http://127.0.0.1:' + port;
    return {
      proxy,
      user,
      pass,
      url: 'http://' + user + ':' + pass + '@127.0.0.1:' + port,
      tunnel: upstream.kind !== 'http',
      failure: () => flow.failure,
      refusal: () => flow.refusal,
      close: () => {
        if (!this.flows.delete(user)) return;
        this.drop(flow);
        this.allocate();
      },
    };
  }

  stats(): FlowStats[] {
    return [...this.flows.values()].map((f) => ({
      id: f.id,
      bytes: f.bytes,
      rate: f.measured,
      allowed: f.rate,
      connections: f.conns.size,
    }));
  }

  private drop(flow: Flow) {
    clearTimeout(flow.timer);
    for (const conn of flow.conns) {
      conn.pending?.destroy();
      conn.upstream?.destroy();
      conn.client.destroy();
    }
    flow.conns.clear();
  }

  private authorize(header: string | undefined): Flow | undefined {
    const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header || '');
    if (!match) return undefined;
    const decoded = Buffer.from(match[1], 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon < 0) return undefined;
    const flow = this.flows.get(decoded.slice(0, colon));
    if (!flow) return undefined;
    const given = Buffer.from(decoded.slice(colon + 1));
    return given.length === flow.pass.length && timingSafeEqual(given, flow.pass) ? flow : undefined;
  }

  private async accept(client: net.Socket) {
    client.on('error', () => client.destroy());
    client.setTimeout(CONNECT_TIMEOUT_MS, () => client.destroy());
    let head: Buffer, rest: Buffer;
    try {
      ({ head, rest } = await readUntil(client, headEnd));
    } catch {
      return void client.destroy();
    }
    client.setTimeout(0);
    const lines = head.toString('latin1').split('\r\n');
    const [method, target = '', version] = (lines[0] || '').split(' ');
    let authorization: string | undefined;
    for (const line of lines.slice(1)) {
      const m = /^proxy-authorization\s*:\s*(.*)$/i.exec(line);
      if (m) authorization = m[1].trim();
    }
    const flow = this.authorize(authorization);
    if (!flow) return answer(client, '407 Proxy Authentication Required', 'Proxy-Authenticate: Basic realm="FLUX"\r\n');
    if (flow.conns.size >= MAX_CONNECTIONS_PER_FLOW) return answer(client, '429 Too Many Requests');

    const tunnel = method === 'CONNECT';
    let host: string, port: number, first: Buffer, body = 0;
    if (tunnel) {
      const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(target);
      if (!m) return answer(client, '400 Bad Request');
      host = m[1];
      port = Number(m[2]);
      first = rest;
    } else {
      const plain = plainRequest(flow, method, target, version, lines);
      if (typeof plain === 'string') return answer(client, plain);
      // A second request already sent behind this one (pipelining) would go to the same server.
      if (rest.length > plain.body) return answer(client, '400 Bad Request');
      ({ host, port, body } = plain);
      first = Buffer.concat([plain.head, rest]);
      body -= rest.length;
    }
    const toProxy = !tunnel && flow.upstream.kind === 'http';
    if (!toProxy && (!port || port > 65535)) return answer(client, '400 Bad Request');

    // A transfer FLUX started on its own: checked before anything is sent. The name is resolved
    // here only when nothing behind the gate resolves it (direct, or a socks5:// route, which
    // would resolve it here anyway); the connection then goes to an address that was checked.
    let addresses: string[] | undefined;
    if (flow.destinations) {
      try {
        addresses = await checkDestination(host, port || (toProxy ? 80 : 0), flow.destinations, {
          resolve: flow.upstream.kind === 'direct' || flow.upstream.kind === 'socks5',
          ipv4: flow.ipv4,
        });
      } catch (err) {
        if (!(err instanceof DestinationRefused)) {
          flow.failure = (err as Error).message;
          return answer(client, '502 Bad Gateway');
        }
        flow.refusal = err.message;
        flow.onRefused?.(err.message);
        return answer(client, '403 Forbidden');
      }
      if (!this.flows.has(flow.user) || client.destroyed) return void client.destroy();
    }

    const conn: Conn = { client, throttled: false, blocked: false };
    flow.conns.add(conn);
    flow.seen = Date.now();
    // Set before reaching the source, so a tool that gives up during a slow handshake frees its slot.
    client.on('close', () => {
      conn.pending?.destroy();
      conn.upstream?.destroy();
      flow.conns.delete(conn);
    });
    let upstream: net.Socket;
    try {
      upstream = await this.reach(flow, conn, toProxy ? undefined : { host, port, addresses });
    } catch (err) {
      flow.conns.delete(conn);
      flow.failure = (err as Error).message || 'The source could not be reached';
      return answer(client, '502 Bad Gateway');
    }
    flow.failure = undefined;
    if (client.destroyed || !this.flows.has(flow.user)) {
      flow.conns.delete(conn);
      upstream.destroy();
      return void client.destroy();
    }
    conn.upstream = upstream;
    upstream.on('error', () => client.destroy());
    upstream.on('close', () => {
      flow.conns.delete(conn);
      if (!client.destroyed) client.end();
    });
    client.on('drain', () => {
      conn.blocked = false;
      this.wake(conn);
    });
    if (tunnel) {
      upstream.on('data', (chunk: Buffer) => this.deliver(flow, conn, chunk));
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (first.length) upstream.write(first);
      client.pipe(upstream);
    } else {
      this.relayPlain(flow, conn, upstream, first, body);
    }
    client.resume();
    // A newcomer gets its share now rather than at the next tick.
    this.allocate();
    // A socket read through a proxy handshake is paused; a 'data' listener alone does not resume it.
    if (flow.paused) this.hold(conn);
    else upstream.resume();
  }

  /** Connects to the source (or to an HTTP upstream proxy itself), within the handshake timeout. */
  private reach(flow: Flow, conn: Conn, target?: { host: string; port: number; addresses?: string[] }) {
    const track: Track = (socket) => (conn.pending = socket);
    const up = flow.upstream;
    const work = target
      ? openUpstream(flow, target.host, target.port, track, target.addresses)
      : connectSocket(up.host!, up.port!, false, track);
    return new Promise<net.Socket>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        settled = true;
        conn.pending?.destroy();
        reject(new Error('Timed out reaching the source'));
      }, this.handshakeMs);
      work.then(
        (socket) => {
          clearTimeout(timer);
          conn.pending = undefined;
          if (settled) return void socket.destroy();
          settled = true;
          resolve(socket);
        },
        (err) => {
          clearTimeout(timer);
          conn.pending = undefined;
          if (!settled) reject(err);
          settled = true;
        },
      );
    });
  }

  /**
   * One plain HTTP request on this connection. The request and its declared body go upstream; any
   * byte after them would be a second request, possibly for another host, and closes both sides.
   * The response says `Connection: close`, so tools open a new connection for the next request.
   */
  private relayPlain(flow: Flow, conn: Conn, upstream: net.Socket, first: Buffer, body: number) {
    const { client } = conn;
    upstream.write(first);
    client.on('data', (chunk: Buffer) => {
      if (chunk.length > body) {
        client.destroy();
        upstream.destroy();
        return;
      }
      body -= chunk.length;
      if (!upstream.write(chunk)) {
        client.pause();
        upstream.once('drain', () => client.resume());
      }
    });
    let head: Buffer | undefined = Buffer.alloc(0);
    upstream.on('data', (chunk: Buffer) => {
      if (!head) return this.deliver(flow, conn, chunk);
      head = Buffer.concat([head, chunk]);
      const out: Buffer[] = [];
      while (head) {
        const end = headEnd(head);
        if (end === undefined) {
          if (head.length > MAX_RESPONSE_HEAD) {
            upstream.destroy();
            return void client.destroy();
          }
          break;
        }
        const text = head.subarray(0, end).toString('latin1');
        const status = /^HTTP\/\d\.\d (\d{3})/.exec(text);
        if (!status) {
          upstream.destroy();
          return void client.destroy();
        }
        out.push(closingHead(text));
        head = head.subarray(end);
        // 1xx answers come before the real one, which needs the same treatment.
        if (!status[1].startsWith('1')) {
          out.push(head);
          head = undefined;
        }
      }
      if (out.length) this.deliver(flow, conn, Buffer.concat(out));
    });
  }

  private deliver(flow: Flow, conn: Conn, chunk: Buffer) {
    if (!conn.client.write(chunk)) {
      conn.blocked = true;
      conn.upstream?.pause();
    }
    flow.bytes += chunk.length;
    flow.window += chunk.length;
    flow.seen = Date.now();
    if (!flow.rate) return;
    this.refill(flow);
    flow.tokens -= chunk.length;
    if (flow.tokens < 0) {
      flow.wanted = true;
      this.pauseFlow(flow);
    }
  }

  private refill(flow: Flow) {
    const now = Date.now();
    const cap = Math.max(MIN_BUCKET, flow.rate * BURST_S);
    flow.tokens = Math.min(cap, flow.tokens + (flow.rate * (now - flow.stamp)) / 1000);
    flow.stamp = now;
  }

  private hold(conn: Conn) {
    conn.throttled = true;
    conn.upstream?.pause();
  }

  private wake(conn: Conn) {
    if (!conn.throttled && !conn.blocked) conn.upstream?.resume();
  }

  private pauseFlow(flow: Flow) {
    if (!flow.paused) {
      flow.paused = true;
      for (const conn of flow.conns) this.hold(conn);
    }
    this.schedule(flow);
  }

  private schedule(flow: Flow) {
    clearTimeout(flow.timer);
    if (!flow.paused) return;
    if (!flow.rate) return this.resumeFlow(flow);
    const wait = Math.max(2, Math.ceil((-flow.tokens * 1000) / flow.rate));
    flow.timer = setTimeout(() => {
      this.refill(flow);
      if (flow.tokens >= 0) this.resumeFlow(flow);
      else this.schedule(flow);
    }, wait);
  }

  private resumeFlow(flow: Flow) {
    flow.paused = false;
    clearTimeout(flow.timer);
    for (const conn of flow.conns) {
      conn.throttled = false;
      this.wake(conn);
    }
  }

  /**
   * Shares the limit between the transfers that are active. One that ran out of budget may use
   * any amount; one that did not gets a little more than it used. Whatever is left is spread over
   * all of them so each can speed up. The active shares never add up to more than the limit; an
   * idle transfer holds only a small floor until its first connection brings a new allocation.
   */
  private allocate() {
    const now = Date.now();
    const elapsed = now - this.lastTick;
    const measuring = elapsed >= TICK_MS / 2;
    if (measuring) this.lastTick = now;
    const active: Flow[] = [];
    for (const flow of this.flows.values()) {
      if (measuring) {
        const instant = (flow.window * 1000) / elapsed;
        flow.measured = flow.measured ? flow.measured * 0.6 + instant * 0.4 : instant;
        flow.window = 0;
      }
      if (flow.metered && (flow.conns.size || now - flow.seen < 1000)) active.push(flow);
    }
    if (!this.limit) {
      for (const flow of this.flows.values()) {
        flow.rate = 0;
        if (flow.paused) this.resumeFlow(flow);
      }
      return;
    }
    const floor = Math.max(4096, this.limit * 0.02);
    const budget = Math.max(floor, this.limit - this.reserved);
    const demand = new Map<Flow, number>();
    // Paused means it is over its share right now, so it wants more too.
    for (const flow of active)
      demand.set(flow, flow.wanted || flow.paused ? Infinity : Math.max(floor, flow.measured * 1.5));
    const order = [...active].sort((a, b) => demand.get(a)! - demand.get(b)!);
    const share = new Map<Flow, number>();
    let remaining = budget;
    order.forEach((flow, i) => {
      const given = Math.min(demand.get(flow)!, remaining / (order.length - i));
      share.set(flow, given);
      remaining -= given;
    });
    if (remaining > 0 && order.length)
      for (const flow of order) share.set(flow, share.get(flow)! + remaining / order.length);
    for (const flow of this.flows.values()) {
      if (!flow.metered) {
        flow.rate = 0;
        if (flow.paused) this.resumeFlow(flow);
        continue;
      }
      // An idle transfer keeps a small share so its first bytes are not held back for long.
      const next = Math.max(1, Math.floor(share.get(flow) ?? Math.min(floor, budget)));
      if (flow.rate === 0) {
        // From no limit to a limit: start with an empty bucket.
        flow.tokens = 0;
        flow.stamp = now;
      } else this.refill(flow);
      flow.rate = next;
      if (measuring) flow.wanted = flow.paused;
      if (flow.paused) this.schedule(flow);
    }
  }
}

/** The engine's one gate. It listens only once a transfer asks for a lease. */
export const bandwidthGate = new BandwidthGate();
