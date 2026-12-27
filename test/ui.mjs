import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('../public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.md': 'text/markdown', '.json': 'application/json' };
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

const box = y => [0.11, y, 0.45, y + 0.09];
const PAYLOADS = {
  break: { hypothesis: 'dividing 15 by 3 and landing on 6', lines: [
    { text: 'Q4 solve for x', readable: true, box: box(0.08) },
    { text: '3x + 5 = 20', readable: true, box: box(0.2) },
    { text: '3x = 15', readable: true, box: box(0.4) },
    { text: 'x = 6', readable: true, box: box(0.6) },
  ] },
  sound: { hypothesis: '', lines: [
    { text: '3x + 5 = 20', readable: true, box: box(0.2) },
    { text: '3x = 15', readable: true, box: box(0.4) },
    { text: 'x = 5', readable: true, box: box(0.6) },
  ] },
  unchecked: { hypothesis: '', lines: [
    { text: '3x + 5 = 20', readable: true, box: box(0.2) },
    { text: '3x = 1S', readable: true, box: box(0.4) },
    { text: 'x = 5', readable: true, box: box(0.6) },
  ] },
};

const rings = page => page.evaluate(() => document.querySelectorAll('#layer path[stroke="#74203A"]').length);
const state = page => page.evaluate(() => document.body.dataset.state);

const browser = await chromium.launch();
const problems = [];
for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  for (const [label, payload] of Object.entries(PAYLOADS)) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    page.on('pageerror', e => problems.push(`${name}/${label}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') problems.push(`${name}/${label}: ${m.text()}`); });
    await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) }));
    await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
    if (label === 'break') await page.screenshot({ path: `shots/${name}-idle.png`, fullPage: true });
    await page.click('#sample');                                   // the sample, through the real upload path
    await page.waitForSelector('body[data-state="ready"]');
    if (label === 'break') await page.screenshot({ path: `shots/${name}-ready.png`, fullPage: true });
    await page.click('#go');
    await page.waitForSelector(`body[data-state="${label}"]`, { timeout: 20000 });
    await page.waitForTimeout(3200);
    if (label === 'break') {
      assert.ok(await rings(page) > 0, 'a proved break must be circled');
      const heading = await page.evaluate(() => document.querySelector('#title').textContent);
      assert.match(heading, /Line 3 does not follow from line 2/, `verdict numbering: ${heading}`);
      const numbers = await page.evaluate(() => [...document.querySelectorAll('#read i')].map(i => i.textContent));
      assert.deepEqual(numbers, ['', '1', '2', '3'], `reading numbering: ${JSON.stringify(numbers)}`);
    } else assert.equal(await rings(page), 0, `${label} must not leave a circle`);
    await page.screenshot({ path: `shots/${name}-${label}.png`, fullPage: true });

    if (label === 'break') {
      // correcting the line by hand must clear the circle, and putting the slip back must restore it
      const last = page.locator('#read b').nth(3);
      await last.fill('x = 5');
      await page.waitForSelector('body[data-state="sound"]', { timeout: 8000 });
      await page.waitForTimeout(400);
      assert.equal(await rings(page), 0, 'a corrected line must clear the circle');
      assert.equal(await page.evaluate(() => document.getElementById('fix').hidden), true,
        'no correction card when nothing is proved wrong');
      await page.screenshot({ path: `shots/${name}-edited-fixed.png`, fullPage: true });
      await last.fill('x = 6');
      await page.waitForSelector('body[data-state="break"]', { timeout: 8000 });
      await page.waitForTimeout(3200);
      assert.ok(await rings(page) > 0, 'the slip put back must be circled again');
      assert.equal(await page.evaluate(() => document.getElementById('fix').hidden), false,
        'the correction card comes back with the proved break');
      const again = await page.evaluate(() => document.querySelector('#title').textContent);
      assert.match(again, /Line 3 does not follow from line 2/, `verdict after editing back: ${again}`);
    }
    await ctx.close();
  }
}
await browser.close();
server.close();
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console or page errors');
