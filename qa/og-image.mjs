// The link-preview image (og:image, 1200×630): the story's cover as it stands, without its buttons.
// Run after a pipeline or cover change, against a preview server: node qa/og-image.mjs [baseUrl]  ->  public/og-image.png
// (then rebuild, so dist/ carries it).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_URL, launch } from './_browser.mjs';

const BASE = process.argv[2] || BASE_URL;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'og-image.png');

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
// Hide interactive elements and keep the SMEP masthead on the preview.
await page.addStyleTag({ content: '.st-cta, .st-share, .st-bars, .st-top .btn-line, .st-num-go { display: none !important; } .st-hero .st-text { transform: none !important; opacity: 1 !important; }' });
await page.waitForFunction(() => /7 in 10/.test(document.querySelector('.st-hero')?.textContent || ''), null, { timeout: 15000 });
await page.waitForTimeout(3500);          // the figures count up, the map settles
await page.screenshot({ path: OUT });
await browser.close();
console.log(`written ${OUT}`);
