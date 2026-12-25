// Shared by the popup and the service worker.
//
// The engine accepts requests only with a token. FLUX Capture gets its own by pairing: it asks the
// engine, FLUX shows the request with a code, and the user allows it there. Before every request
// the engine must prove it holds that token, by answering a random challenge with an HMAC bound to
// the port we dialled, so a program squatting on 3001 or 3002 never receives links or cookies.
const PAIRING_KEY = 'fluxPairing';
let discovery;

class PairingRequired extends Error {
  constructor(base) {
    super('Connect FLUX Capture to FLUX: open the extension and choose Connect to FLUX.');
    this.name = 'PairingRequired';
    this.base = base;
  }
}

const pairingStore = () => globalThis.chrome?.storage?.local;
async function savedPairing() {
  const store = pairingStore();
  return (store && (await store.get(PAIRING_KEY))[PAIRING_KEY]) || null;
}
async function forgetPairing() {
  await pairingStore()?.remove(PAIRING_KEY);
}

const toHex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
async function expectedProof(token, port, challenge) {
  const text = new TextEncoder();
  const key = await crypto.subtle.digest('SHA-256', text.encode(token));
  const hmac = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', hmac, text.encode('flux-proof:' + port + ':' + challenge)));
}

async function discover() {
  const pairing = await savedPairing();
  let unpaired;
  let outdated = false;
  for (const port of [3001, 3002]) {
    const base = 'http://127.0.0.1:' + port;
    try {
      const challenge = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const query = '?challenge=' + challenge + (pairing ? '&client=' + encodeURIComponent(pairing.clientId) : '');
      const response = await fetch(base + '/api/v1/health' + query, {
        signal: AbortSignal.timeout(1500),
        cache: 'no-store',
      });
      if (!response.ok) continue;
      const health = await response.json();
      // Engines answer 'kelex' until extensions from before the FLUX rename have updated.
      if (health.service !== 'flux' && health.service !== 'kelex') continue;
      if (health.auth !== 'token') {
        outdated = true;
        continue;
      }
      if (pairing && typeof health.proof === 'string' && health.proof === (await expectedProof(pairing.token, port, challenge)))
        return { base, token: pairing.token };
      unpaired ??= base;
    } catch {
      /* The desktop may be using the other port. */
    }
  }
  if (unpaired) throw new PairingRequired(unpaired);
  if (outdated) throw new Error('Update the FLUX desktop app to use this version of FLUX Capture.');
  throw new Error('Open the FLUX desktop app, then try again.');
}
function locateEngine() {
  discovery ??= discover().finally(() => {
    discovery = undefined;
  });
  return discovery;
}

async function engineRequest(path, body) {
  const { base, token } = await locateEngine();
  const headers = { Authorization: 'Bearer ' + token };
  const options = body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + '/api/v1/' + path, {
    ...options,
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(path === 'downloads/inspect' ? 65000 : 12000),
  });
  const data = await res.json();
  if (res.status === 401) {
    // Disconnected in FLUX: pair again.
    await forgetPairing();
    throw new PairingRequired(base);
  }
  if (!res.ok) {
    const error = new Error(data.message || data.error || 'The engine could not complete this request.');
    // FLUX answered and declined the link in its own words (a torrent under the Tor default is
    // refused rather than sent another way): the popup keeps that answer on screen.
    error.status = res.status;
    error.refused = res.status >= 400 && res.status < 500 && !!(data.message || data.error);
    throw error;
  }
  return data;
}

function browserLabel() {
  const brands = (globalThis.navigator?.userAgentData?.brands || []).map((b) => b.brand);
  const known = ['Brave', 'Microsoft Edge', 'Opera', 'Vivaldi', 'Google Chrome'].find((b) => brands.includes(b));
  return 'FLUX Capture (' + (known ? known.replace('Microsoft ', '').replace('Google ', '') : 'Chromium') + ')';
}

/** Asks the engine to pair. Resolves to { base, id, code, expiresAt }, or { paired: true } if already paired. */
async function requestPairing() {
  let base;
  try {
    await locateEngine();
    return { paired: true };
  } catch (err) {
    if (err.name !== 'PairingRequired') throw err;
    base = err.base;
  }
  const res = await fetch(base + '/api/v1/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: browserLabel() }),
    cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'FLUX could not start connecting.');
  return { base, ...data };
}

/** 'pending', 'approved' (the token is saved), 'denied' or 'expired'. */
async function pairingProgress(base, id) {
  const res = await fetch(base + '/api/v1/pair/' + encodeURIComponent(id), { cache: 'no-store' });
  const data = await res.json();
  if (data.status === 'approved' && data.token && data.clientId)
    await pairingStore().set({ [PAIRING_KEY]: { token: data.token, clientId: data.clientId } });
  return data.status;
}
