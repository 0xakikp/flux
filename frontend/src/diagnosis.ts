// What a failed transfer's engine message means, in a sentence a person can act on. The first
// sentence is short enough for a row; the whole text goes in the inspector.
export function diagnosis(error = '') {
  // Write failures come first: their messages carry byte counts that other rules could misread.
  if (/ENOSPC|No space left|Errno 28|not enough disk space/i.test(error))
    return 'The disk is full. Free some space, then retry.';
  if (/curl:\s*\(23\)|Failure writing output|Failed to write into|EACCES|EROFS|read-only file system/i.test(error))
    return 'The file could not be written: the disk may be full or the folder may be read-only. Free some space or choose another folder, then retry.';
  // The engine waited for the network after its retries, then stopped (its message names how long).
  const gaveUp = /^Gave up after waiting (.+?) for the network/.exec(error);
  if (gaveUp)
    return 'FLUX waited ' + gaveUp[1] + ' for the network, then stopped. Check your connection or proxy, then retry.';
  if (/\b407\b|Proxy Authentication/i.test(error))
    return 'The proxy asked for a login. Add the user name and password to the proxy address, then retry.';
  if (/Could not resolve proxy|Unable to connect to proxy|Can.t complete SOCKS|SOCKS server failure|Socks5Error|SOCKS proxy could not connect|curl:\s*\((?:5|97)\)/i.test(error))
    return 'The proxy could not be reached. Check that it, or Tor, is running, then retry.';
  if (/timed?\s*out|timeout|curl:\s*\(28\)/i.test(error))
    return 'Connection timed out. Check whether the source opens in your browser, then retry.';
  if (/certificate|SSL|TLS/i.test(error))
    return 'The secure connection failed. Check the site certificate and your system clock.';
  if (/403|401|sign in|forbidden/i.test(error))
    return 'The source denied access. For a signed-in download, send it from the browser extension with session sharing enabled.';
  if (/404|410|not found/i.test(error))
    return 'The source could not be found. Check that the download link is still valid.';
  if (/ENOTFOUND|resolve host|name resolution|Failed to resolve|nodename nor servname/i.test(error))
    return 'The hostname could not be resolved. Check the address and your network connection.';
  if (/Network is unreachable|No route to host|ENETUNREACH|EHOSTUNREACH|Errno (?:51|65)\b/i.test(error))
    return 'The network is unreachable. Check your connection, then retry.';
  if (/curl:\s*\(7\)|ECONNREFUSED|connection refused|couldn.t connect to server/i.test(error))
    return 'The server refused the connection. Check that the site is up, then retry.';
  if (/Connection reset|ECONNRESET|Empty reply from server|transfer closed with|Recv failure|Connection aborted|Remote end closed/i.test(error))
    return 'The connection was cut off. Check your connection, then retry.';
  return error || 'Open the transfer details to inspect the engine log.';
}

/** "1 seed", "3 seeds", "— seeds" when the engine has not reported a count yet. */
export function count(value: number | undefined | null, one: string, many = one + 's') {
  if (value === undefined || value === null) return '— ' + many;
  return value + ' ' + (value === 1 ? one : many);
}
