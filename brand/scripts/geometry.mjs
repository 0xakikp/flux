// FLUX canonical geometry. Every brand SVG in brand/source is written by this file, so the
// symbol, wordmark, lockups and icon tiles share exact numbers. Run: node brand/scripts/geometry.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'source');
mkdirSync(out, { recursive: true });

export const colors = {
  ink: '#0B0B0D', // black variant, light surfaces
  paper: '#FFFFFF', // white variant, dark surfaces
  graphite: '#16161A',
  blue: '#7AA5FF', // Flux Blue on dark surfaces
  blueDeep: '#2A62D8', // Flux Blue on light surfaces
};

// Symbol "Lanes": two concentric channels turning the same corner. 64-unit grid, stroke 9,
// lane pitch 15, bend centre (40.5, 40). Outlined so every renderer draws it identically.
export const lanes = {
  outer: 'M10 54V40A30.5 30.5 0 0 1 40.5 9.5H54V18.5H40.5A21.5 21.5 0 0 0 19 40V54Z',
  inner: 'M25 46V40A15.5 15.5 0 0 1 40.5 24.5H48V33.5H40.5A6.5 6.5 0 0 0 34 40V46Z',
  box: { x: 10, y: 9.5, w: 44, h: 44.5 },
};

// Wordmark: geometric capitals on a 40-unit cap height with stroke 7. F and L share the
// symbol's bend (outer radius 16 on a stroke of 7, the symbol's proportion). The detached-arm
// alternative is kept in brand/concepts.
export const wordmark = {
  paths: [
    'M0 40V16A16 16 0 0 1 16 0H26V7H16A9 9 0 0 0 7 16V40Z', // F
    'M7 17H22V24H7Z', // F middle arm
    'M34 0H41V24A9 9 0 0 0 50 33H60V40H50A16 16 0 0 1 34 24Z', // L
    'M69 0H76V25A8 8 0 0 0 92 25V0H99V25A15 15 0 0 1 69 25Z', // U
    'M108 0H116.545L136 40H127.455Z', // X
    'M136 0H127.455L108 40H116.545Z',
  ],
  w: 136,
  h: 40,
};

const svg = (viewBox, body, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${extra}>\n${body}\n</svg>\n`;
const symbolBody = (outer, inner = outer) =>
  `  <path fill="${outer}" d="${lanes.outer}"/>\n  <path fill="${inner}" d="${lanes.inner}"/>`;
const wordBody = (fill) => wordmark.paths.map((d) => `  <path fill="${fill}" d="${d}"/>`).join('\n');

// Apple's icon outline is a continuous-curvature squircle, not a rounded rectangle.
// A superellipse with n = 5 matches it closely.
function squircle(cx, cy, r, n = 5, steps = 720) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([cx + r * Math.sign(c) * Math.abs(c) ** (2 / n), cy + r * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  return 'M' + pts.map(([x, y]) => x.toFixed(2) + ' ' + y.toFixed(2)).join('L') + 'Z';
}

// The symbol placed into a square canvas: `size` px wide, mark `scale` of the canvas.
function placed(size, markWidth, outer, inner) {
  const k = markWidth / lanes.box.w;
  const tx = size / 2 - (lanes.box.x + lanes.box.w / 2) * k;
  const ty = size / 2 - (lanes.box.y + lanes.box.h / 2) * k;
  return `  <g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${k.toFixed(5)})">\n  ${symbolBody(outer, inner).replace(/\n/g, '\n  ')}\n  </g>`;
}

const files = {};
// Symbol: currentColor for embedding, and fixed black / white / two-tone variants.
files['symbol.svg'] = svg('0 0 64 64', symbolBody('currentColor'));
files['symbol-black.svg'] = svg('0 0 64 64', symbolBody(colors.ink));
files['symbol-white.svg'] = svg('0 0 64 64', symbolBody(colors.paper));
files['symbol-dark.svg'] = svg('0 0 64 64', symbolBody(colors.paper, colors.blue));
files['symbol-light.svg'] = svg('0 0 64 64', symbolBody(colors.ink, colors.blueDeep));

files['wordmark.svg'] = svg(`0 0 ${wordmark.w} ${wordmark.h}`, wordBody('currentColor'));
files['wordmark-black.svg'] = svg(`0 0 ${wordmark.w} ${wordmark.h}`, wordBody(colors.ink));
files['wordmark-white.svg'] = svg(`0 0 ${wordmark.w} ${wordmark.h}`, wordBody(colors.paper));

// Horizontal lockup: symbol at 1.6x cap height, gap 0.75x cap height.
function lockup(symbolOuter, symbolInner, word) {
  const cap = 40, mark = cap * 1.6, gap = cap * 0.75;
  const k = mark / lanes.box.h;
  const markW = lanes.box.w * k;
  const w = markW + gap + wordmark.w, h = mark;
  const body =
    `  <g transform="scale(${k.toFixed(5)}) translate(${-lanes.box.x} ${-lanes.box.y})">\n  ${symbolBody(symbolOuter, symbolInner).replace(/\n/g, '\n  ')}\n  </g>\n` +
    `  <g transform="translate(${(markW + gap).toFixed(3)} ${((h - cap) / 2).toFixed(3)})">\n  ${wordBody(word).replace(/\n/g, '\n  ')}\n  </g>`;
  return svg(`0 0 ${w.toFixed(3)} ${h}`, body);
}
files['lockup.svg'] = lockup('currentColor', 'currentColor', 'currentColor');
files['lockup-black.svg'] = lockup(colors.ink, colors.ink, colors.ink);
files['lockup-white.svg'] = lockup(colors.paper, colors.paper, colors.paper);
files['lockup-dark.svg'] = lockup(colors.paper, colors.blue, colors.paper);
files['lockup-light.svg'] = lockup(colors.ink, colors.blueDeep, colors.ink);

// macOS app icon: 1024 canvas, 824 squircle, Apple's padding and drop shadow.
const tileDefs = (id) => `  <defs>
    <linearGradient id="${id}-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2B2B31"/>
      <stop offset="1" stop-color="#0E0E11"/>
    </linearGradient>
    <linearGradient id="${id}-rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.22"/>
      <stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0.04"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0.08"/>
    </linearGradient>
    <filter id="${id}-shadow" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="0.32"/>
    </filter>
  </defs>`;
const shape = squircle(512, 512, 412);
files['app-icon-macos.svg'] = svg(
  '0 0 1024 1024',
  `${tileDefs('mac')}
  <path d="${shape}" fill="#000" filter="url(#mac-shadow)"/>
  <path d="${shape}" fill="url(#mac-bg)"/>
  <path d="${shape}" fill="none" stroke="url(#mac-rim)" stroke-width="3"/>
${placed(1024, 452, '#F4F4F6', colors.blue)}`,
);
// Windows and Linux: the same tile filling its canvas (those platforms do not mask icons).
const full = squircle(512, 512, 500);
files['app-icon-tile.svg'] = svg(
  '0 0 1024 1024',
  `${tileDefs('tile')}
  <path d="${full}" fill="url(#tile-bg)"/>
  <path d="${full}" fill="none" stroke="url(#tile-rim)" stroke-width="4"/>
${placed(1024, 560, '#F4F4F6', colors.blue)}`,
);
// Small sizes (16–48 px): a flat tile with a larger mark, no gradient or rim, so pixels stay crisp.
files['app-icon-small.svg'] = svg(
  '0 0 64 64',
  `  <rect width="64" height="64" rx="14" fill="${colors.graphite}"/>
${placed(64, 42, '#F4F4F6', colors.blue)}`,
);
// Menu bar / tray: template image (black + alpha); macOS tints it for light and dark bars.
files['tray-template.svg'] = svg('0 0 64 64', placed(64, 58, '#000000', '#000000'));
files['tray-white.svg'] = svg('0 0 64 64', placed(64, 58, '#FFFFFF', '#FFFFFF'));

// Installer and listing artwork. Text is set in the wordmark geometry, never a font, so it
// renders the same on every machine.
const word = (x, y, cap, fill) =>
  `  <g transform="translate(${x} ${y}) scale(${cap / wordmark.h})">\n  ${wordBody(fill).replace(/\n/g, '\n  ')}\n  </g>`;
const mark = (x, y, h, outer, inner) =>
  `  <g transform="translate(${x} ${y}) scale(${(h / lanes.box.h).toFixed(5)}) translate(${-lanes.box.x} ${-lanes.box.y})">\n  ${symbolBody(outer, inner).replace(/\n/g, '\n  ')}\n  </g>`;
// macOS DMG window (660 x 400): app at (180, 210), Applications at (480, 210) in tauri.conf.json.
files['installer-dmg.svg'] = svg(
  '0 0 660 400',
  `  <rect width="660" height="400" fill="#0E0E11"/>
  <rect width="660" height="1" y="0" fill="#FFFFFF" fill-opacity="0.06"/>
${mark(32, 30, 22, '#F4F4F6', colors.blue)}
${word(62, 37, 9, '#F4F4F6')}
  <path d="M262 210H384M372 200L386 210L372 220" fill="none" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="2"/>`,
);
// Windows NSIS header (150 x 57) and welcome sidebar (164 x 314).
files['installer-nsis-header.svg'] = svg('0 0 150 57', `  <rect width="150" height="57" fill="#FFFFFF"/>\n${mark(104, 15, 27, colors.ink, colors.blueDeep)}`);
files['installer-nsis-sidebar.svg'] = svg(
  '0 0 164 314',
  `  <rect width="164" height="314" fill="#0B0B0D"/>\n${mark(24, 32, 40, '#F4F4F6', colors.blue)}\n${word(24, 270, 14, '#F4F4F6')}`,
);
// GitHub social preview (1280 x 640): the standard lockup (mark 1.6x cap height), centred.
{
  const cap = 72, h = cap * 1.6, gap = cap * 0.75;
  const markW = (lanes.box.w * h) / lanes.box.h, wordW = (wordmark.w * cap) / wordmark.h;
  const x0 = (1280 - (markW + gap + wordW)) / 2, cy = 288;
  files['social-preview.svg'] = svg(
    '0 0 1280 640',
    `  <rect width="1280" height="640" fill="#0B0B0D"/>
${mark(x0.toFixed(2), (cy - h / 2).toFixed(2), h, '#F4F4F6', colors.blue)}
${word((x0 + markW + gap).toFixed(2), cy - cap / 2, cap, '#F4F4F6')}
  <text x="640" y="430" text-anchor="middle" fill="#8B8B93" font-family="-apple-system, 'Helvetica Neue', Arial, sans-serif" font-size="32" letter-spacing="0.3">Control the flow.</text>`,
  );
}

for (const [name, body] of Object.entries(files)) writeFileSync(join(out, name), body);
console.log('wrote', Object.keys(files).length, 'files to', out);
