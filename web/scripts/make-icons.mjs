// Renders the PNG app icons from the vector logo. Run: node scripts/make-icons.mjs
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';

const mark = readFileSync('public/icon.svg', 'utf8');
// Maskable icons must fill the square; the mark sits inside the safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#3ED3EE"/><stop offset="1" stop-color="#6C5CF0"/></linearGradient></defs>
  <rect width="64" height="64" fill="url(#g)"/>
  <circle cx="32" cy="32" r="12.5" fill="none" stroke="#fff" stroke-opacity="0.3" stroke-width="4.8"/>
  <path d="M32 19.5a12.5 12.5 0 1 1-12.5 12.5" fill="none" stroke="#fff" stroke-width="4.8" stroke-linecap="round"/>
  <circle cx="32" cy="32" r="3.6" fill="#fff"/>
</svg>`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' });
const page = await browser.newPage();
for (const [name, svg, size] of [
  ['icon-192.png', mark, 192],
  ['icon-512.png', mark, 512],
  ['icon-maskable-512.png', maskable, 512],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  writeFileSync(`public/${name}`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
