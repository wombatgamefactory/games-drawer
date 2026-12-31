// Draws the app icon and writes every size in public/icons/. Run: npm run icons
// Uses the WebKit that the browser tests already need to turn the drawing into PNG files.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { webkit } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../public/icons');
const art = (id) => `data:image/webp;base64,${readFileSync(path.resolve(here, `../src/cards/art/${id}.webp`)).toString('base64')}`;

const HEART = 'M0 10C-3.2 6-10.4 2-10.4-4C-10.4-7.9-7.7-10-4.9-10C-2.6-10-.8-8.7 0-6.4C.8-8.7 2.6-10 4.9-10C7.7-10 10.4-7.9 10.4-4C10.4 2 3.2 6 0 10Z';
const SPADE = 'M0-11C2.2-6.6 10-3 10 3C10 6 7.8 7.7 5.5 7.7C3.5 7.7 1.9 6.7 1 5.1C1.2 7.6 2.2 9.5 4 10.8H-4C-2.2 9.5-1.2 7.6-1 5.1C-1.9 6.7-3.5 7.7-5.5 7.7C-7.8 7.7-10 6-10 3C-10-3-2.2-6.6 0-11Z';

/** One court card, using the picture from the game's own cards. `slide` moves the picture sideways on the card. */
const card = ({ id, x, turn, slide, suit, fill }) => `<g transform="translate(${x} 222) rotate(${turn})">
  <rect x="-116" y="-168" width="232" height="336" rx="24" fill="#0d2618" opacity=".3" transform="translate(4 9)"/>
  <clipPath id="${id}"><rect x="-116" y="-168" width="232" height="336" rx="24"/></clipPath>
  <g clip-path="url(#${id})"><rect x="-116" y="-168" width="232" height="336" fill="#f9e9cb"/>
    <image href="${art(id)}" x="${-186 + slide}" y="-144" width="351" height="388"/></g>
  <rect x="-113" y="-165" width="226" height="330" rx="21" fill="none" stroke="#fffdf7" stroke-width="7"/>
  <text x="-84" y="-108" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="54" fill="${fill}">${id[0]}</text>
  <path d="${suit}" transform="translate(-84 -82) scale(1.75)" fill="${fill}"/></g>`;

/** `inset` leaves room round the edge for launchers that crop the icon to a circle. */
const drawing = (inset) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#2f6a53"/>
  <rect width="512" height="250" fill="#3d7a61"/>
  <g transform="translate(256 256) scale(${inset}) translate(-256 -256)">
    ${card({ id: 'KS', x: 141, turn: -8, slide: 24, suit: SPADE, fill: '#1d2a26' })}
    ${card({ id: 'QH', x: 370, turn: 8, slide: 25, suit: HEART, fill: '#b3221e' })}
    <rect x="36" y="358" width="440" height="122" rx="26" fill="#12301f" opacity=".35"/>
    <rect x="36" y="348" width="440" height="122" rx="26" fill="#e3bd68"/>
    <rect x="56" y="368" width="400" height="82" rx="14" fill="none" stroke="#b98a35" stroke-width="7"/>
    <circle cx="256" cy="409" r="20" fill="#fffaf0" stroke="#8a5a00" stroke-width="7"/>
  </g></svg>`;

const files = [
  ['icon-32.png', 32, 1.06],
  ['icon-180.png', 180, 0.95],
  ['icon-192.png', 192, 0.95],
  ['icon-512.png', 512, 0.95],
  ['icon-maskable-512.png', 512, 0.76],
];

mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
for (const [name, size, inset] of files) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${drawing(inset)}`);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('image')].map((el) => { const i = new Image(); i.src = el.getAttribute('href'); return i.decode(); })));
  writeFileSync(path.join(out, name), await page.screenshot({ clip: { x: 0, y: 0, width: size, height: size } }));
  await page.close();
}
await browser.close();
console.log(`Wrote ${files.length} icons to public/icons/`);
