// Shared by the popup and the service worker. Verify the service before sending any browser context.
let discovery;
let engineVersion;
async function discover() {
  let compatible;
  for (const port of [3001, 3002]) {
    const base = 'http://127.0.0.1:' + port;
    try {
      const response = await fetch(base + '/api/v1/health', {
        signal: AbortSignal.timeout(1500),
        cache: 'no-store',
      });
      if (!response.ok) continue;
      const health = await response.json();
      // Engines answer 'kelex' until extensions from before the FLUX rename have updated.
      if (health.service !== 'flux' && health.service !== 'kelex') continue;
      if (health.browserHandoff) {
        engineVersion = null;
        return base;
      }
      compatible ??= { base, version: health.version };
    } catch {
      /* The desktop may be using the other port. */
    }
  }
  if (compatible) {
    engineVersion = compatible.version;
    return compatible.base;
  }
  throw new Error('Open the FLUX desktop app, then try again.');
}
function locateEngine() {
  discovery ??= discover().finally(() => {
    discovery = undefined;
  });
  return discovery;
}
async function engineRequest(path, body) {
  const base = await locateEngine();
  // Engines predating browser handoff validate their original download fields strictly.
  if (engineVersion && path === 'downloads' && body) {
    body = { ...body };
    delete body.userAgent;
    delete body.expectMedia;
  }
  const options =
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(base + '/api/v1/' + path, {
    ...options,
    cache: 'no-store',
    signal: AbortSignal.timeout(path === 'downloads/inspect' ? 65000 : 12000),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(data.message || data.error || 'The engine could not complete this request.');
  return data;
}
