// Which transfer failures mean the network (or the route to the source) is down, read from the
// messages curl, aria2, yt-dlp, Node and the engine's own gate give. A transfer that fails this way
// waits for the network after its automatic retries instead of failing (docs/design/NETWORK_RECOVERY.md).
// Anything else, an HTTP 4xx answer, a login, a certificate or a disk error above all, is not a
// network failure: waiting would not fix it.

export type NetworkFailure = 'refused' | 'reset' | 'timeout' | 'dns' | 'unreachable' | 'proxy';

// Checked first: a message that also mentions a connection (yt-dlp's "Unable to connect to proxy
// ... 407", curl's "CONNECT tunnel failed, response 407") is still not a network failure.
const notNetwork = new RegExp(
  [
    // An HTTP answer in the 400s: the source or proxy replied, and refused.
    String.raw`(?:HTTP(?:\/\d(?:\.\d)?)?(?: Error)?|returned error:?|response|status=?)\s*4\d\d\b`,
    String.raw`\b4\d\d (?:Proxy Authentication|Unauthorized|Forbidden|Not Found|Gone)`,
    // Logins.
    String.raw`authenticat|authoriz|password|credential|needs a login|refused the login`,
    // Certificates (a reset during a TLS handshake is still a network failure).
    String.raw`certificat|self.signed|CERT_|unable to get local issuer`,
    // Disk: full, read-only or not writable (curl 23, aria2 errorCode 9, 15, 16 and 17).
    String.raw`ENOSPC|No space left|Errno 28|disk space|Failure writing|Failed to write|EACCES|EROFS|read-only file system|curl: \(23\)|errorCode=(?:9|1[5-7])\b`,
  ].join('|'),
  'i',
);

// The proxy itself, or the route through it (SOCKS replies 1, 3, 4, 5 and 6 are failures to reach
// the source through the proxy; 2, 7 and 8 refuse the request and are not network failures).
const proxy =
  /Could not resolve proxy|curl: \(5\)|Unable to connect to proxy|Can't complete SOCKS\d? connection[^\n]*\((?:1|3|4|5|6)\)|Socks5?Error\((?:1|3|4|5|6),|general SOCKS server failure|SOCKS proxy could not connect \(code [13456]\)|Proxy CONNECT aborted|connection to proxy closed/i;
const dns =
  /Could not resolve host|curl: \(6\)|Name resolution for .* failed|errorCode=19\b|Failed to resolve|ENOTFOUND|EAI_AGAIN|EAI_NONAME|getaddrinfo|nodename nor servname|Temporary failure in name resolution|Name or service not known|No address associated with hostname/i;
const unreachable =
  /Network is unreachable|Network is down|ENETUNREACH|ENETDOWN|EHOSTUNREACH|EHOSTDOWN|No route to host|Host is down|Host unreachable|Errno (?:50|51|64|65)\b/i;
const refused =
  /Connection refused|ECONNREFUSED|Couldn't connect to server|Failed to connect to|curl: \(7\)|Errno (?:61|111)\b/i;
const timeout =
  /timed?\s*out|timeout|ETIMEDOUT|Operation too slow|curl: \(28\)|errorCode=2\b|Errno 60\b/i;
const reset =
  /Connection reset|ECONNRESET|EPIPE|Broken pipe|Recv failure|Send failure|Empty reply from server|transfer closed with|curl: \((?:18|52|55|56)\)|Remote end closed connection|Connection aborted|IncompleteRead|SSL_ERROR_SYSCALL|Network problem has occurred|errorCode=6\b|Errno (?:54|104)\b/i;

/** The kind of network failure `message` reports, or undefined if it is not one. */
export function networkFailure(message: string | undefined): NetworkFailure | undefined {
  if (!message || notNetwork.test(message)) return undefined;
  if (proxy.test(message)) return 'proxy';
  if (dns.test(message)) return 'dns';
  if (unreachable.test(message)) return 'unreachable';
  if (refused.test(message)) return 'refused';
  if (timeout.test(message)) return 'timeout';
  if (reset.test(message)) return 'reset';
  return undefined;
}

/** A plain sentence for the log: what went wrong, by kind. */
export function describeNetworkFailure(kind: NetworkFailure): string {
  return {
    refused: 'The source refused the connection',
    reset: 'The connection was cut off',
    timeout: 'The connection timed out',
    dns: 'The source name could not be resolved',
    unreachable: 'The network is unreachable',
    proxy: 'The proxy could not be reached',
  }[kind];
}
