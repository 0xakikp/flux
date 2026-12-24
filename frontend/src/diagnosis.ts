// What a failed transfer's engine message means, in a sentence a person can act on. The first
// sentence is short enough for a row; the whole text goes in the inspector.
export function diagnosis(error = '') {
  if (/timed?\s*out|timeout|curl:\s*\(28\)/i.test(error))
    return 'Connection timed out. Check whether the source opens in your browser, then retry.';
  if (/certificate|SSL|TLS/i.test(error))
    return 'The secure connection failed. Check the site certificate and your system clock.';
  if (/403|401|sign in|forbidden/i.test(error))
    return 'The source denied access. For a signed-in download, send it from the browser extension with session sharing enabled.';
  if (/404|410|not found/i.test(error))
    return 'The source could not be found. Check that the download link is still valid.';
  if (/ENOTFOUND|resolve host|name resolution/i.test(error))
    return 'The hostname could not be resolved. Check the address and your network connection.';
  if (/curl:\s*\(7\)|ECONNREFUSED|connection refused|couldn.t connect to server/i.test(error))
    return 'The server refused the connection. Check that the site is up, then retry.';
  return error || 'Open the transfer details to inspect the engine log.';
}

/** "1 seed", "3 seeds", "— seeds" when the engine has not reported a count yet. */
export function count(value: number | undefined | null, one: string, many = one + 's') {
  if (value === undefined || value === null) return '— ' + many;
  return value + ' ' + (value === 1 ? one : many);
}
