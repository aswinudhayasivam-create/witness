import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.ttf': 'font/ttf', '.md': 'text/markdown', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  try {
    const body = await readFile(join(ROOT, normalize(p)));
    res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(8099, '127.0.0.1', r));

const STUB = {
  model: 'gemini-3.5-flash-lite',
  hypothesis: 'dividing 15 by 3 and landing on 6, which is the slip this sample was written to contain',
  lines: [
    { text: '3x + 5 = 20', readable: true, box: [0.11, 0.2, 0.42, 0.32] },
    { text: '3x = 15', readable: true, box: [0.11, 0.4, 0.34, 0.52] },
    { text: 'x = 6', readable: true, box: [0.11, 0.6, 0.28, 0.72] },
  ],
};

const browser = await chromium.launch();
const problems = [];
async function shoot(name, viewport, steps) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`${name}: pageerror ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`${name}: console ${m.text()}`); });
  await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(STUB) }));
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await steps(page, name);
  await ctx.close();
}

await shoot('idle', { width: 1280, height: 900 }, async (page, n) => {
  await page.screenshot({ path: `shots/${n}-idle.png`, fullPage: true });
});

await shoot('desktop', { width: 1280, height: 900 }, async (page, n) => {
  await page.click('#sampleBtn');
  await page.waitForSelector('#lineList input');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `shots/${n}-1-reading.png`, fullPage: true });

  await page.waitForSelector('.card.bad');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#circle')).opacity), '1', 'break state must show the circle');
  assert.equal(await page.evaluate(() => document.querySelector('#boardwrap').hidden), false, 'break state must show the board');
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `shots/${n}-2-break.png`, fullPage: true });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `shots/${n}-2b-board.png`, fullPage: true });

  await page.locator('#lineList input').nth(2).fill('x = 5');
  await page.waitForSelector('.card.good');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#circle')).opacity), '0', 'clean state must not leave a circle');
  assert.equal(await page.evaluate(() => document.querySelector('#boardwrap').hidden), true, 'clean state must not leave a board');
  await page.screenshot({ path: `shots/${n}-3-clean.png`, fullPage: true });

  await page.locator('#lineList input').nth(1).fill('3x = 1S');
  await page.waitForSelector('.card.unknown');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#circle')).opacity), '0', 'unchecked state must not leave a circle');
  assert.equal(await page.evaluate(() => document.querySelector('#boardwrap').hidden), true, 'unchecked state must not leave a board');
  await page.screenshot({ path: `shots/${n}-4-uncheckable.png`, fullPage: true });
});

await shoot('mobile', { width: 390, height: 844 }, async (page, n) => {
  await page.click('#sampleBtn');
  await page.waitForSelector('#lineList input');
  await page.waitForSelector('.card.bad');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#circle')).opacity), '1', 'break state must show the circle');
  assert.equal(await page.evaluate(() => document.querySelector('#boardwrap').hidden), false, 'break state must show the board');
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `shots/${n}-break.png`, fullPage: true });
});

await browser.close();
server.close();
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console or page errors');
