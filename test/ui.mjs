// Browser tests. The reader is stubbed, so the verdicts in these screenshots are computed from
// INVENTED readings laid over the sample photo: they are fixtures for checking layout, not
// evidence, and nothing here may be published in docs/ or the README. README images are captures
// of the live app running its own sample.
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
    // one click is all it takes: the sample runs the check itself, with no confirm step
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
// ── the edge paths, one at a time, on a desktop viewport ──
async function open(payload, { status = 200, body, onRequest } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`edge: ${e.message}`));
  // a deliberate failure status logs its own browser error; that one is expected
  page.on('console', m => { if (m.type() === 'error' && status === 200) problems.push(`edge: ${m.text()}`); });
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    if (onRequest) await onRequest(sent, page);
    const out = typeof body === 'function' ? body(sent) : body ?? JSON.stringify(payload);
    await route.fulfill({ status, contentType: 'application/json', body: out });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  return page;
}
const say = page => page.evaluate(() => document.getElementById('verdict').innerText);

// 1. pixel boxes: the page must tell the server the image size, and the circle must still land
{
  const page = await open(null, {
    onRequest: async sent => {
      assert.ok(sent.width > 1 && sent.height > 1, `the request must carry the image size, got ${sent.width}x${sent.height}`);
      assert.equal(sent.mimeType, 'image/jpeg');
    },
    // the server hands the page fractions, whatever units the model answered in
    body: JSON.stringify(PAYLOADS.break),
  });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(3200);
  assert.ok(await rings(page) > 0, 'a normalised box must still be circled');
  assert.match(await page.evaluate(() => document.getElementById('title').textContent), /Line 3 does not follow/);
  await page.screenshot({ path: 'shots/edge-pixels.png', fullPage: true });
  await page.context().close();
}

// 2. a break the model could not place: still a verdict, no circle, and it says so
{
  const page = await open({ hypothesis: '', lines: [
    { text: '3x + 5 = 20', readable: true, box: box(0.2) },
    { text: '3x = 15', readable: true, box: box(0.4) },
    { text: 'x = 6', readable: true, box: null },
  ] });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(600);
  assert.equal(await rings(page), 0, 'no box, no circle');
  assert.match(await say(page), /couldn.t place this line/, 'it must admit it cannot place the line');
  await page.context().close();
}

// 3. the reader fails: the page must say what happened and stay usable
{
  const page = await open(null, { status: 500, body: JSON.stringify({ error: 'The free reading quota is used up for now. Try again in a minute.' }) });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="trouble"]', { timeout: 20000 });
  assert.match(await say(page), /quota is used up/, 'the server message must reach the page');
  assert.equal(await page.evaluate(() => document.getElementById('go').textContent), 'Try again');
  await page.screenshot({ path: 'shots/edge-failed.png', fullPage: true });
  await page.context().close();
}

// 4. no lines found: a plain instruction, not a blank screen
{
  const page = await open({ lines: [], empty: true });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="trouble"]', { timeout: 20000 });
  const head = await page.evaluate(() => document.getElementById('title').textContent);
  assert.match(head, /couldn.t find any working/, `empty reading title: ${head}`);
  await page.context().close();
}

// 5. editing a heading into an equation renumbers it and keeps the verdict's numbers honest
{
  const page = await open(PAYLOADS.break);
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(600);
  const heading = page.locator('#read b').nth(0);
  await heading.fill('2x = 4');
  await page.waitForTimeout(900);
  const numbers = await page.evaluate(() => [...document.querySelectorAll('#read i')].map(i => i.textContent));
  assert.deepEqual(numbers, ['1', '2', '3', '4'], `a heading edited into an equation is numbered: ${JSON.stringify(numbers)}`);
  await heading.fill('Q4 solve for x');
  await page.waitForTimeout(900);
  const back = await page.evaluate(() => [...document.querySelectorAll('#read i')].map(i => i.textContent));
  assert.deepEqual(back, ['', '1', '2', '3'], `and unnumbered again when it is a heading: ${JSON.stringify(back)}`);
  await page.context().close();
}

// 6. a break with no usable box: one targeted follow-up, and the circle if it answers
{
  let calls = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`place: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`place: ${m.text()}`); });
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    calls.push(sent);
    const body = sent.mode === 'box'
      ? { box: [0.1, 0.6, 0.45, 0.69] }                    // the line, placed on the second ask
      : { hypothesis: '', lines: [
          { text: '3x + 5 = 20', readable: true, box: box(0.2) },
          { text: '3x = 15', readable: true, box: box(0.4) },
          { text: 'x = 6', readable: true, box: null },      // the line the checker proves wrong
        ] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(3400);
  assert.equal(calls.length, 2, `exactly one follow-up, got ${calls.length} calls`);
  assert.equal(calls[1].mode, 'box');
  assert.equal(calls[1].text, 'x = 6', 'the follow-up asks only about the proved line');
  assert.ok(calls[1].width > 1 && calls[1].height > 1, 'the follow-up carries the image size');
  assert.ok(await rings(page) > 0, 'a placed line must be circled');
  assert.doesNotMatch(await say(page), /couldn.t place this line/);
  await page.screenshot({ path: 'shots/edge-placed.png', fullPage: true });
  await page.context().close();
}

// 7. and when the follow-up cannot place it either, the page says so and stops asking
{
  let calls = 0;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`unplaced: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`unplaced: ${m.text()}`); });
  await page.route('**/api/analyze', async route => {
    calls += 1;
    const sent = JSON.parse(route.request().postData() || '{}');
    const body = sent.mode === 'box' ? { box: null } : { lines: [
      { text: '3x = 15', readable: true, box: box(0.4) },
      { text: 'x = 6', readable: true, box: null },
    ] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  assert.equal(calls, 2, `one read plus one follow-up, got ${calls}`);
  assert.equal(await rings(page), 0);
  assert.match(await say(page), /couldn.t place this line/, 'the honest message stays');
  await page.context().close();
}

// 8. the reading rows take a tap on a phone: focused, editable, and the keyboard has a target
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`tap: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`tap: ${m.text()}`); });
  await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.break) }));
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(800);
  const row = page.locator('#read b').nth(3);
  await row.tap();
  const focused = await page.evaluate(() => {
    const b = document.querySelectorAll('#read b')[3];
    return { isActive: document.activeElement === b, editable: b.isContentEditable,
             selectable: getComputedStyle(b).webkitUserSelect || getComputedStyle(b).userSelect };
  });
  assert.ok(focused.isActive, 'a tapped row must take focus, which is what raises the keyboard');
  assert.equal(focused.editable, true, 'the row must be editable');
  assert.notEqual(focused.selectable, 'none', 'the row must be selectable, or iOS will not focus it');
  await page.keyboard.type('5');                    // a typed character reaches the row
  await page.waitForTimeout(900);
  assert.match(await row.innerText(), /5/, 'typing must land in the row');
  await page.context().close();
}

// 9. a check line and a false check: no crash, and the page never stays on "Reading…"
{
  const page = await open({ lines: [
    { text: '3(5) + 5 = 20', readable: true, box: box(0.2) },
    { text: '15 + 5 = 21', readable: true, box: box(0.4) },
  ] });
  await page.click('#sample');
  await page.waitForFunction(() => ['break', 'sound', 'unchecked', 'trouble'].includes(document.body.dataset.state), null, { timeout: 20000 });
  const state = await page.evaluate(() => document.body.dataset.state);
  assert.ok(['break', 'sound', 'unchecked', 'trouble'].includes(state), `left in state ${state}`);
  assert.equal(await rings(page), 0, 'a check line is never circled');
  await page.context().close();
}

// 10. correct working with a check line in it is not called wrong
{
  const page = await open({ lines: [
    { text: 'x = 5', readable: true, box: box(0.2) },
    { text: '3(5) + 5 = 20', readable: true, box: box(0.4) },
    { text: 'x = 5', readable: true, box: box(0.6) },
  ] });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="sound"]', { timeout: 20000 });
  assert.equal(await rings(page), 0, 'a correct answer must never be circled');
  const numbers = await page.evaluate(() => [...document.querySelectorAll('#read i')].map(i => i.textContent));
  assert.deepEqual(numbers, ['1', '', '2'], `a check line is unnumbered: ${JSON.stringify(numbers)}`);
  await page.context().close();
}

// 11. the privacy warning is on the page, beside the photo button, not in a fold
{
  const page = await open(PAYLOADS.break);
  const text = await page.evaluate(() => {
    const p = document.getElementById('privacy');
    return { hidden: p.hidden, text: p.innerText, box: p.getBoundingClientRect() };
  });
  assert.equal(text.hidden, false, 'the warning must be visible before a photo is chosen');
  assert.match(text.text, /Google/);
  assert.match(text.text, /reviewers/);
  assert.ok(text.box.width > 0 && text.box.top < 900, 'and it must be on screen, not below the fold');
  await page.context().close();
}

// 12. on a phone the correction table keeps its labels
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push(`phone table: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`phone table: ${m.text()}`); });
  await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.break) }));
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(800);
  const heads = await page.evaluate(() => {
    const h = document.querySelector('.steps .heads');
    const box = h.getBoundingClientRect();
    return { text: h.innerText.replace(/\s+/g, ' ').trim(), shown: getComputedStyle(h).display !== 'none', height: box.height };
  });
  assert.equal(heads.shown, true, 'the column labels must not disappear on a phone');
  assert.ok(heads.height > 0);
  assert.match(heads.text, /correction/i, heads.text);
  await page.screenshot({ path: 'shots/phone-table.png', fullPage: true });
  await page.context().close();
}

// 13. correcting a line the reader could not make out makes it checkable
{
  const page = await open({ lines: [
    { text: '3x = 15', readable: true, box: box(0.2) },
    { text: 'x = 1S', readable: false, box: box(0.5) },
  ] });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="unchecked"]', { timeout: 20000 });
  const row = page.locator('#read b').nth(1);
  await row.fill('x = 5');
  await page.waitForSelector('body[data-state="sound"]', { timeout: 8000 });
  const title = await page.evaluate(() => document.getElementById('title').textContent);
  assert.match(title, /Every line follows/, `after correcting a faint line: ${title}`);
  await page.context().close();
}

// 14. two mistakes: both proved, each with its own line, and a circle on each
{
  const page = await open({ hypothesis: '', lines: [
    { text: '2(x + 3) = 10', readable: true, box: box(0.15) },
    { text: '2x + 3 = 10', readable: true, box: box(0.35) },
    { text: '2x = 13', readable: true, box: box(0.55) },
    { text: 'x = 6.5', readable: true, box: box(0.75) },
  ] });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(3600);
  const title = await page.evaluate(() => document.getElementById('title').textContent);
  assert.match(title, /Lines 2 and 3 don’t follow/, `two-break title: ${title}`);
  assert.equal(await rings(page), 2, 'both proved lines are circled');
  const tables = await page.evaluate(() => document.querySelectorAll('#steps .steps').length);
  assert.equal(tables, 2, `one correction table per break, got ${tables}`);
  const slips = await page.evaluate(() => document.getElementById('verdict').innerText);
  assert.match(slips, /common slip/, 'the bracket slip is named');
  await page.screenshot({ path: 'shots/desktop-two.png', fullPage: true });
  await page.context().close();
}

await browser.close();
server.close();
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console or page errors');
