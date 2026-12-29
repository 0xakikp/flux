// Where FLUX may connect on its own (F-14 in docs/SECURITY_REVIEW.md).
//
// An address the person entered (a download, a feed) is fetched wherever it points. What FLUX
// follows without the person choosing that exact address is held to a policy: a feed's redirects,
// the items a feed adds (with their redirects, the torrent files they lead to, HTTP trackers and
// web seeds), and the redirects of the torrent search and the extractor update. Those may reach:
//
// - never this Mac (loopback), link-local addresses (169.254.0.0/16, which includes the cloud
//   metadata address, and fe80::/10), unspecified addresses (0.0.0.0/8, ::), multicast or
//   reserved ranges;
// - private ranges (RFC 1918, CGNAT 100.64.0.0/10, IPv6 ULA fc00::/7) only when the feed the
//   person entered is itself on this Mac or the local network (a NAS, a local indexer);
// - the feed's own origin (its scheme, host and port), always: the person chose it.
//
// Each hop is checked after its name is resolved, and the connection goes to an address that was
// checked, so a name cannot answer one address for the check and another for the connection. A
// route that resolves names itself (Tor through socks5h, an HTTP proxy) gets the name: looking it
// up on this Mac would send it outside the route. There, only addresses written out and names that
// always mean this Mac (localhost) are refused, and the route's far end does the rest (Tor exits
// refuse private addresses). Nothing here runs when the module is imported.
import { BlockList, isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

/** What a transfer FLUX started on its own may reach (stored with the transfer). */
export interface DestinationPolicy {
  /** Private ranges are allowed: the feed the person entered is on this Mac or the local network. */
  private: boolean;
  /** The origin the person entered (scheme://host:port), which is always allowed. */
  origin?: string;
}

export type AddressKind = 'local' | 'private' | 'public';

/** How names are resolved for the checks. Only tests replace it, to give a name any address. */
export const resolver = {
  lookup: async (name: string, ipv4?: boolean): Promise<string[]> =>
    (await lookup(name, { all: true, verbatim: true, ...(ipv4 ? { family: 4 } : {}) })).map((a) => a.address),
};

/** An address FLUX does not connect to on its own. The message says why, for the person. */
export class DestinationRefused extends Error {
  readonly status = 403;
}

const local = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], // "this network", 0.0.0.0 itself
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata (169.254.169.254)
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const)
  local.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 96], // unspecified, loopback (::1) and the old IPv4-compatible form
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const)
  local.addSubnet(address, prefix, 'ipv6');

const privateRanges = new BlockList();
for (const [address, prefix] of [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10], // carrier-grade NAT
] as const)
  privateRanges.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['fc00::', 7], // unique local
  ['fec0::', 10], // site-local (deprecated, still routed on some networks)
] as const)
  privateRanges.addSubnet(address, prefix, 'ipv6');

/** The IPv4 address inside a NAT64 address (64:ff9b::a.b.c.d), which a NAT64 gateway connects to. */
function nat64(ip: string): string | undefined {
  if (!/^64:ff9b::/i.test(ip)) return undefined;
  const tail = ip.slice('64:ff9b::'.length);
  if (isIP(tail) === 4) return tail;
  const groups = tail.split(':');
  if (groups.length !== 2 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return undefined;
  const [high, low] = groups.map((g) => parseInt(g, 16));
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/** Whether an IP address is on this Mac (or link-local, multicast, reserved), private or public. */
export function addressKind(ip: string): AddressKind {
  const bare = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const family = isIP(bare);
  if (!family) throw new TypeError('Not an IP address: ' + ip);
  const embedded = family === 6 ? nat64(bare) : undefined;
  if (embedded) return addressKind(embedded);
  // BlockList checks an IPv4-mapped IPv6 address (::ffff:a.b.c.d) against the IPv4 ranges.
  const type = family === 4 ? 'ipv4' : 'ipv6';
  if (local.check(bare, type)) return 'local';
  if (privateRanges.check(bare, type)) return 'private';
  return 'public';
}

/** A host as a URL would name it: lower case, numeric forms of an IPv4 address written out. */
export function canonicalHost(host: string): string {
  const bare = host.replace(/^\[|\]$/g, '');
  try {
    return new URL('http://' + (isIP(bare) === 6 ? '[' + bare + ']' : bare) + '/').hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  } catch {
    return bare.toLowerCase().replace(/\.$/, '');
  }
}

/** What a host is, from its text alone: an IP address, a name for this Mac, or unknown (a name). */
export function hostKind(host: string): AddressKind | undefined {
  const name = canonicalHost(host);
  if (isIP(name)) return addressKind(name);
  // RFC 6761: localhost and every name under it always mean this Mac.
  if (name === 'localhost' || name.endsWith('.localhost')) return 'local';
  return undefined;
}

const defaultPort = (protocol: string) => (protocol === 'https:' ? 443 : protocol === 'http:' ? 80 : 0);

/** Whether host:port is the origin the person entered. */
export function isOrigin(policy: DestinationPolicy, host: string, port: number): boolean {
  if (!policy.origin) return false;
  try {
    const origin = new URL(policy.origin);
    return canonicalHost(origin.hostname) === canonicalHost(host) && (Number(origin.port) || defaultPort(origin.protocol)) === port;
  } catch {
    return false;
  }
}

function refusal(host: string, address: string | undefined, kind: AddressKind) {
  const where = host + (address && canonicalHost(address) !== canonicalHost(host) ? ' (' + address + ')' : '');
  return kind === 'local'
    ? 'FLUX did not connect to ' + where + ': that address is on this Mac, or is link-local, multicast or reserved. ' +
        'A link FLUX follows on its own, such as a redirect or a feed item, never leads there.'
    : 'FLUX did not connect to ' + where + ': that address is on the local network. ' +
        'A link FLUX follows on its own, such as a redirect or a feed item, leads there only for a feed that is itself on this Mac or the local network.';
}

function allowed(kind: AddressKind, policy: DestinationPolicy) {
  return kind === 'public' || (kind === 'private' && policy.private);
}

export interface CheckOptions {
  /**
   * Look the name up on this Mac and check every address it has. False when the route resolves
   * names itself (Tor, an HTTP proxy): the name then goes to the route, unresolved here.
   */
  resolve: boolean;
  /** Only IPv4 addresses (a retry over IPv4). */
  ipv4?: boolean;
}

/**
 * Checks a host and port FLUX is about to connect to on its own. Throws DestinationRefused if the
 * policy does not allow it. Returns the checked addresses to connect to (all of a name's
 * addresses must be allowed), or undefined when the name is left to the route.
 */
export async function checkDestination(
  host: string,
  port: number,
  policy: DestinationPolicy,
  options: CheckOptions,
): Promise<string[] | undefined> {
  const name = canonicalHost(host);
  if (isOrigin(policy, name, port)) return isIP(name) ? [name] : undefined;
  const known = hostKind(name);
  if (known) {
    if (!allowed(known, policy)) throw new DestinationRefused(refusal(host, undefined, known));
    return isIP(name) ? [name] : undefined;
  }
  if (!options.resolve) return undefined;
  let addresses: string[];
  try {
    addresses = await resolver.lookup(name, options.ipv4);
  } catch (err) {
    throw Object.assign(new Error('Could not resolve ' + host + ' (' + ((err as NodeJS.ErrnoException).code ?? 'lookup failed') + ')'), {
      code: (err as NodeJS.ErrnoException).code,
    });
  }
  if (!addresses.length) throw Object.assign(new Error('Could not resolve ' + host + ' (ENOTFOUND)'), { code: 'ENOTFOUND' });
  for (const address of addresses) {
    const kind = addressKind(address);
    if (!allowed(kind, policy)) throw new DestinationRefused(refusal(host, address, kind));
  }
  return addresses;
}

/** checkDestination for a URL (http or https). */
export function checkUrl(url: string | URL, policy: DestinationPolicy, options: CheckOptions): Promise<string[] | undefined> {
  const parsed = typeof url === 'string' ? new URL(url) : url;
  return checkDestination(parsed.hostname, Number(parsed.port) || defaultPort(parsed.protocol), policy, options);
}

/**
 * The policy for what a feed brings in, from the feed address the person entered: its origin is
 * allowed, and private ranges are too when the feed is on this Mac or the local network. The
 * feed's name is looked up here only when `resolve` (no route that resolves names itself).
 */
export async function feedPolicy(feedUrl: string, resolve: boolean): Promise<DestinationPolicy> {
  const url = new URL(feedUrl);
  let near = false;
  const kind = hostKind(url.hostname);
  if (kind) near = kind !== 'public';
  else if (resolve) {
    const addresses = await resolver.lookup(canonicalHost(url.hostname)).catch(() => [] as string[]);
    near = addresses.some((a) => addressKind(a) !== 'public');
  }
  return { private: near, origin: url.origin };
}

/** A policy read back from saved state, or undefined if it is not one. */
export function storedPolicy(value: unknown): DestinationPolicy | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { private: near, origin } = value as Record<string, unknown>;
  if (typeof near !== 'boolean') return undefined;
  return { private: near, ...(typeof origin === 'string' ? { origin } : {}) };
}
