// Measures the FLUX interface with synthetic demo queues in headless Chrome.
//
//   (cd frontend && VITE_FLUX_DEMO=1 npx vite build --outDir /tmp/flux-a)
//   node scripts/perf/queue.mjs 3 /tmp/flux-a [/tmp/flux-b]
//
// Each build directory is served on loopback and opened with ?demo=empty, 100, 1000
// and 10000. CHROME overrides the browser path. Results go to stdout as JSON lines.
// Set FLUX_PERF_PRESENTATION=table to compare builds in Table, or =flow for Flow.
// Demo mode replaces the whole list once a second, so the tick numbers measure
// rendering, not the WebSocket batching.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const reps = Number(process.argv[2] || 3);
const builds = process.argv.slice(3);
if (!builds.length) throw new Error('Usage: node queue.mjs <reps> <build-dir> [<build-dir> ...]');
const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const presentation = process.env.FLUX_PERF_PRESENTATION;
if (presentation && !['table', 'flow'].includes(presentation)) throw new Error('Expected table or flow');
const rowSelector = '.job-row, .flow-row';
const sizes = [['empty', 0], ['100', 100], ['1000', 1000], ['10000', 10000]];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

function serve(dir, port) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      const file = join(dir, path === '/' ? 'index.html' : path);
      try {
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

async function session(url) {
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = await mkdtemp(join(tmpdir(), 'flux-perf-'));
  const chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--disable-background-networking',
    '--disable-component-update', '--no-first-run', `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`, '--window-size=1280,800', 'about:blank',
  ], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await delay(150);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  if (!target) {
    chrome.kill();
    await rm(profile, { recursive: true, force: true });
    throw new Error('Headless Chrome did not open a debugging page');
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).result.metrics.map((m) => [m.name, m.value]));
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Performance.enable', { timeDomain: 'timeTicks' });
  await send('Page.enable');
  await send('Runtime.enable');
  // Record when the first queue row (or the empty state) appears, and every long task.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    ${presentation ? `localStorage.setItem('flux.workspace.v3', JSON.stringify({ version: 3, presentation: ${JSON.stringify(presentation)} }));` : ''}
    window.__long = []; window.__first = null;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: 'longtask', buffered: true });
    (function check() {
      if (document.querySelector('${rowSelector}, .empty')) window.__first = performance.now();
      else requestAnimationFrame(check);
    })();
  ` });
  await send('Page.navigate', { url });
  return { send, evaluate, metrics, close: async () => { ws.close(); chrome.kill(); await delay(300); await rm(profile, { recursive: true, force: true }); } };
}

async function measure(base, demo) {
  const live = await session(base + '/?demo=' + demo);
  try {
    for (let i = 0; i < 200; i++) { if (await live.evaluate('window.__first')) break; await delay(100); }
    await delay(2500);
    const first = await live.evaluate('window.__first');
    if (first === null) throw new Error('The queue did not render. Build with VITE_FLUX_DEMO=1.');
    const loadLong = await live.evaluate('window.__long.reduce((a,b)=>a+b,0)');
    const nodes = await live.evaluate("document.getElementsByTagName('*').length");
    const rows = await live.evaluate(`document.querySelectorAll('${rowSelector}').length`);
    await live.evaluate('window.__long = []');
    const m0 = await live.metrics();
    await delay(10000); // ten demo progress ticks
    const m1 = await live.metrics();
    const tickLong = await live.evaluate('({n: window.__long.length, max: Math.max(0, ...window.__long)})');
    const busy = (k) => (m1[k] - m0[k]) * 1000 / ((m1.Timestamp - m0.Timestamp));
    // Search: time from a keystroke to the next painted frame.
    const search = await live.evaluate(`(async () => {
      const i = document.querySelector('input[aria-label="Search transfers"]');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const t = performance.now();
      set.call(i, 'build-00'); i.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      const d = performance.now() - t;
      set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 500));
      return d;
    })()`);
    // Scroll: jump to the middle of the list, time to the next painted frame.
    const scroll = await live.evaluate(`(async () => {
      const s = document.querySelector('.queue-scroll');
      if (!s) return null;
      const t = performance.now();
      s.scrollTop = s.scrollHeight / 2;
      s.dispatchEvent(new Event('scroll'));
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      return performance.now() - t;
    })()`);
    return {
      firstRowsMs: Math.round(first), loadLongTaskMs: Math.round(loadLong), domNodes: nodes, renderedRows: rows,
      heapMB: +(m1.JSHeapUsedSize / 1048576).toFixed(1),
      scriptMsPerSec: +busy('ScriptDuration').toFixed(1),
      layoutStyleMsPerSec: +(busy('LayoutDuration') + busy('RecalcStyleDuration')).toFixed(1),
      layoutsPerSec: +((m1.LayoutCount - m0.LayoutCount) / (m1.Timestamp - m0.Timestamp)).toFixed(1),
      tickLongTasks: tickLong.n, tickLongestMs: Math.round(tickLong.max),
      searchMs: Math.round(search), scrollMs: scroll === null ? null : Math.round(scroll),
    };
  } finally {
    await live.close();
  }
}

const servers = [];
try {
  for (const [i, dir] of builds.entries()) servers.push({ dir, port: 5301 + i, server: await serve(dir, 5301 + i) });
  for (let r = 0; r < reps; r++)
    for (const [demo, n] of sizes)
      for (const { dir, port } of servers) {
        const res = await measure('http://127.0.0.1:' + port, demo);
        console.log(JSON.stringify({ rep: r + 1, build: dir, transfers: n, ...res }));
      }
} finally {
  for (const { server } of servers) server.close();
}
