// Draws the app icon and writes every size in public/icons/. Run: npm run icons
// Uses the WebKit that the browser tests already need to turn the drawing into PNG files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { webkit } from '@playwright/test';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/icons');

const HEART = 'M0 10C-3.2 6-10.4 2-10.4-4C-10.4-7.9-7.7-10-4.9-10C-2.6-10-.8-8.7 0-6.4C.8-8.7 2.6-10 4.9-10C7.7-10 10.4-7.9 10.4-4C10.4 2 3.2 6 0 10Z';
const SPADE = 'M0-11C2.2-6.6 10-3 10 3C10 6 7.8 7.7 5.5 7.7C3.5 7.7 1.9 6.7 1 5.1C1.2 7.6 2.2 9.5 4 10.8H-4C-2.2 9.5-1.2 7.6-1 5.1C-1.9 6.7-3.5 7.7-5.5 7.7C-7.8 7.7-10 6-10 3C-10-3-2.2-6.6 0-11Z';

const card = (x, y, turn, suit, fill) => `<g transform="translate(${x} ${y}) rotate(${turn})">
  <rect x="-78" y="-112" width="156" height="224" rx="20" fill="#0d2618" opacity=".25" transform="translate(4 8)"/>
  <rect x="-78" y="-112" width="156" height="224" rx="20" fill="#fffdf7"/>
  <path d="${suit}" transform="translate(0 -34) scale(4.6)" fill="${fill}"/></g>`;

/** `inset` leaves room round the edge for launchers that crop the icon to a circle. */
const drawing = (inset) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#2f6a53"/>
  <rect width="512" height="250" fill="#3d7a61"/>
  <g transform="translate(256 262) scale(${inset}) translate(-256 -256)">
    ${card(176, 216, -14, SPADE, '#1d2a26')}
    ${card(336, 216, 14, HEART, '#b3221e')}
    <rect x="52" y="262" width="408" height="180" rx="26" fill="#12301f" opacity=".35" transform="translate(0 10)"/>
    <rect x="52" y="256" width="408" height="180" rx="26" fill="#e3bd68"/>
    <rect x="78" y="282" width="356" height="128" rx="14" fill="none" stroke="#b98a35" stroke-width="7"/>
    <circle cx="256" cy="346" r="27" fill="#fffaf0"/><circle cx="256" cy="346" r="27" fill="none" stroke="#8a5a00" stroke-width="7"/>
  </g></svg>`;

const files = [
  ['icon-32.png', 32, 1.12],
  ['icon-180.png', 180, 1],
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.76],
];

mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
for (const [name, size, inset] of files) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${drawing(inset)}`);
  writeFileSync(path.join(out, name), await page.screenshot({ clip: { x: 0, y: 0, width: size, height: size } }));
  await page.close();
}
await browser.close();
console.log(`Wrote ${files.length} icons to public/icons/`);
