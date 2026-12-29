// Shared by the popup and the service worker.
//
// The engine accepts requests only with a token. FLUX Capture gets its own by pairing: it asks the
// engine, FLUX shows the request with a code, and the user allows it there. Before every request
// the engine must prove it holds that token, by answering a random challenge with an HMAC bound to
// the port we dialled, so a program squatting on 3001 or 3002 never receives links or cookies.
//
// Once paired, an engine that cannot give that proof is never paired with in its place on its own
// say: it may be a program posing as FLUX while FLUX is closed. The pairing is kept, nothing is
// sent, and only the user's Pair again (requestPairing({ replace: true })) starts a new one.
const PAIRING_KEY = 'fluxPairing';
// How long one pairing request may take before FLUX counts as not answering.
const PAIRING_TIMEOUT = 8000;
const ENGINE_PORTS = [3001, 3002];
const engineBase = (port) => 'http://127.0.0.1:' + port;
// Engine requests target one loopback origin. FLUX's own token is the only credential they need.
const ENGINE_FETCH = { cache: 'no-store', credentials: 'omit', redirect: 'error' };
let discovery;

class PairingRequired extends Error {
  constructor(base) {
    super('Connect FLUX Capture to FLUX: open the extension and choose Connect to FLUX.');
    this.name = 'PairingRequired';
    this.base = base;
  }
}

// A pairing is saved, and what answers on FLUX's port cannot prove it holds that pairing's token:
// another program posing as FLUX, or FLUX after this browser was disconnected there.
class EngineUnproven extends Error {
  constructor(base) {
    super('FLUX did not prove itself, so nothing was sent to it. Open the FLUX Capture popup for details.');
    this.name = 'EngineUnproven';
    this.base = base;
  }
}

// A request to FLUX that failed on the way, in FLUX's words rather than the browser's.
function unanswered(err) {
  return new Error(
    err?.name === 'TimeoutError' || err?.name === 'AbortError'
      ? 'FLUX did not answer in time. Check that FLUX is open, then try again.'
      : 'FLUX stopped answering. Check that FLUX is open, then try again.',
  );
}
function unreadable() {
  return Object.assign(new Error('FLUX gave an answer FLUX Capture could not read. Try again, or update FLUX.'), { unreadable: true });
}
/** fetch, with the browser's own failures put in plain words. Resolves to the response and its JSON. */
async function ask(url, options, timeout) {
  let res;
  let data;
  try {
    res = await fetch(url, { ...options, ...ENGINE_FETCH, signal: AbortSignal.timeout(timeout) });
    data = await res.json().catch((err) => {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw err;
      if (res.ok) throw unreadable();
      return {};
    });
  } catch (err) {
    throw err?.unreadable ? err : unanswered(err);
  }
  return { res, data };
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
  let unproven;
  let outdated = false;
  for (const port of ENGINE_PORTS) {
    const base = engineBase(port);
    try {
      const challenge = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const query = '?challenge=' + challenge + (pairing ? '&client=' + encodeURIComponent(pairing.clientId) : '');
      const response = await fetch(base + '/api/v1/health' + query, {
        ...ENGINE_FETCH,
        signal: AbortSignal.timeout(1500),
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
      if (pairing) unproven ??= base;
      else unpaired ??= base;
    } catch {
      /* The desktop may be using the other port. */
    }
  }
  if (unproven) throw new EngineUnproven(unproven);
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
  const { res, data } = await ask(base + '/api/v1/' + path, { ...options, headers }, path === 'downloads/inspect' ? 65000 : 12000);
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

/**
 * Asks the engine to pair. Resolves to { base, id, code, expiresAt }, or { paired: true } if already
 * paired. With a saved pairing that the engine cannot prove, it refuses unless `replace` is set:
 * that is the user's explicit Pair again, and the saved pairing is replaced only once FLUX allows
 * the new request.
 */
async function requestPairing({ replace = false } = {}) {
  let base;
  try {
    await locateEngine();
    return { paired: true };
  } catch (err) {
    if (err.name !== 'PairingRequired' && !(replace && err.name === 'EngineUnproven')) throw err;
    base = err.base;
  }
  const { res, data } = await ask(
    base + '/api/v1/pair',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: browserLabel() }) },
    PAIRING_TIMEOUT,
  );
  if (!res.ok) throw new Error(data?.error || 'FLUX could not start connecting.');
  if (typeof data?.id !== 'string' || !data.id || typeof data.code !== 'string' || !data.code || !Number.isFinite(data.expiresAt))
    throw unreadable();
  return { base, id: data.id, code: data.code, expiresAt: data.expiresAt };
}

/** 'pending', 'approved' (the token is saved), 'denied' or 'expired'. */
async function pairingProgress(base, id) {
  if (!ENGINE_PORTS.some((port) => engineBase(port) === base)) throw unreadable();
  const { res, data } = await ask(base + '/api/v1/pair/' + encodeURIComponent(id), {}, PAIRING_TIMEOUT);
  if (!res.ok) throw new Error(data?.error || 'FLUX could not finish connecting.');
  const status = data?.status;
  if (status === 'approved') {
    if (typeof data.token !== 'string' || !data.token || typeof data.clientId !== 'string' || !data.clientId)
      throw unreadable();
    await pairingStore().set({ [PAIRING_KEY]: { token: data.token, clientId: data.clientId } });
  } else if (!['pending', 'denied', 'expired'].includes(status)) throw unreadable();
  return status;
}
