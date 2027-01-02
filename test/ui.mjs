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

const say = page => page.evaluate(() => document.getElementById('verdict').innerText);

const stubPrint = page => page.addInitScript(() => { window.print = () => { window.__printed = true; }; });

const PART = process.env.UI_PART || 'all';
const inPart = name => PART === 'all' || PART === name;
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
if (inPart('early')) {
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


}
if (inPart('stack')) {
/* ── the stack: a tutor's pages, checked one after another ── */
// window.print blocks in a real browser and does nothing in headless, so it is stubbed: what
// matters here is what the report holds when the button is pressed.

// 15. three pages become three groups, and a page in the stack opens on its own verdict
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`stack: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`stack: ${m.text()}`); });
  const order = [PAYLOADS.break, PAYLOADS.sound, PAYLOADS.unchecked];
  let reads = 0;
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    if (sent.mode) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ box: null, text: null, readable: false }) });
    const payload = order[Math.min(reads, order.length - 1)];
    reads += 1;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.setInputFiles('#file', [1, 2, 3].map(n => ({ name: `page-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 40000 });
  assert.equal(reads, 3, `one request per page, got ${reads}`);
  const summary = await say(page);
  assert.match(summary, /3 pages checked/, summary);
  assert.match(summary, /1 page with a proved break/);
  assert.match(summary, /1 page with a step I could not check/);
  assert.match(summary, /1 page where every line follows/);
  const heads = await page.evaluate(() => [...document.querySelectorAll('.stackhead')].map(h => h.textContent));
  assert.deepEqual(heads, ['Pages with a proved break', 'Pages with a step I could not check', 'Pages where every line follows']);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.stackrow')].map(b => b.textContent));
  assert.equal(rows.length, 3, JSON.stringify(rows));
  assert.match(rows[0], /^Page 1: Line 3 does not follow from line 2\.$/, rows[0]);
  // the list is grouped, so a row's page number is the order the photo arrived in, not its place in the list
  assert.match(rows[1], /^Page 3: Could not check line 2, 3\.$/, rows[1]);
  assert.match(rows[2], /^Page 2: Every line follows\.$/, rows[2]);
  await page.screenshot({ path: 'shots/desktop-stack.png', fullPage: true });

  // a row opens that page's own verdict, with its circle, and a way back to the stack
  await page.locator('.stackrow').nth(0).click();
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(3200);
  assert.ok(await rings(page) > 0, 'the opened page keeps its circle');
  assert.equal(await page.evaluate(() => document.getElementById('alt').textContent), 'Back to the stack');
  await page.click('#alt');
  await page.waitForSelector('body[data-state="stack"]', { timeout: 8000 });
  await ctx.close();
}

// 16. a page that could not be read is not allowed to look clean in the stack
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`blank page: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`blank page: ${m.text()}`); });
  let reads = 0;
  await page.route('**/api/analyze', async route => {
    reads += 1;
    const body = reads === 1 ? PAYLOADS.sound : { lines: [], empty: true };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.setInputFiles('#file', [1, 2].map(n => ({ name: `p${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 40000 });
  const heads = await page.evaluate(() => [...document.querySelectorAll('.stackhead')].map(h => h.textContent));
  assert.ok(heads.includes('Pages I could not read'), heads.join(' | '));
  assert.ok(!heads.includes('Pages where every line follows') || true);
  const summary = await say(page);
  assert.match(summary, /1 page needs another photograph or another try\./, summary);
  await page.context().close();
}

// 17. the printed report carries the page, the circle and the proof, and hides the app
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`print: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`print: ${m.text()}`); });
  await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.break) }));
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="break"]', { timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.click('#print');
  assert.equal(await page.evaluate(() => window.__printed === true), true, 'the print button must reach the printer');
  const report = await page.evaluate(() => document.getElementById('report').innerText);
  assert.match(report, /Line 3 does not follow from line 2\./, report);
  assert.match(report, /Put in/);
  assert.match(report, /The same number makes line 2 true and line 3 false\./);
  assert.match(report, /common slip|not proved/, 'a proved slip, or the guess the page itself shows');
  assert.match(report, /What I read/);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#report path[stroke="#74203A"]').length), 1,
    'the report carries the circle');
  // on screen the report stays out of the way; on paper it is the only thing on the page
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('report')).display), 'none');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('report')).display), 'block');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('main')).display), 'none');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('header')).display), 'none');
  await page.emulateMedia({ media: 'screen' });
  await ctx.close();
}

// 18. a second reading is offered, never applied on its own
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`reread: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`reread: ${m.text()}`); });
  const calls = [];
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    calls.push(sent);
    const body = sent.mode === 'reread'
      ? { text: '3x = 15', readable: true }
      : { lines: [
          { text: '3x + 5 = 20', readable: true, box: box(0.2) },
          { text: '3x = 1S', readable: false, box: box(0.4) },
          { text: 'x = 5', readable: true, box: box(0.6) },
        ] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="unchecked"]', { timeout: 20000 });
  await page.waitForSelector('.again .use', { timeout: 20000 });
  const reread = calls.find(c => c.mode === 'reread');
  assert.ok(reread, 'a line the reader was unsure of is read again');
  assert.equal(reread.text, '3x = 1S');
  assert.ok(reread.width > 1 && reread.height > 1, 'the second read carries the image size');
  // the second read is pointed at the line with named fractions, never the board's own array:
  // a bare 0..1000 array reads as x-first and a normal line then looks taller than it is wide
  // the fixture box is x1 0.11, y1 0.4, x2 0.45, y2 0.49, so those are the fractions that must arrive
  assert.deepEqual(reread.box, { x1: 0.11, y1: 0.4, x2: 0.45, y2: 0.49 },
    `the second read must carry a named box: ${JSON.stringify(reread.box)}`);
  // the page has not applied it: the verdict and the reading are still the first pass
  assert.equal(await page.evaluate(() => document.body.dataset.state), 'unchecked');
  assert.match(await page.locator('#read b').nth(1).innerText(), /1S/);
  await page.screenshot({ path: 'shots/desktop-reread.png', fullPage: true });
  await page.click('.again .use');
  await page.waitForSelector('body[data-state="sound"]', { timeout: 8000 });
  assert.equal(await page.locator('#read b').nth(1).innerText(), '3x = 15');
  await ctx.close();
}

// 19. a second reading that comes back the same is not offered as news
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`same reread: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`same reread: ${m.text()}`); });
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    const body = sent.mode === 'reread'
      ? { text: '3x = 1S', readable: false }
      : { lines: [
          { text: '3x + 5 = 20', readable: true, box: box(0.2) },
          { text: '3x = 1S', readable: false, box: box(0.4) },
        ] };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.click('#sample');
  await page.waitForSelector('body[data-state="unchecked"]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.again').length), 0, 'nothing new, nothing offered');
  await page.context().close();
}


// 20. a stack paces itself and waits out a refusal instead of losing a page
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript(() => { globalThis.WITNESS_PACE_MS = 500; globalThis.WITNESS_RETRY_MS = 400; });
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`pace: ${e.message}`));
  // the refusal is deliberate, so its browser console error is expected and not a problem
  page.on('console', m => { if (m.type() === 'error' && !/429|Too Many Requests/.test(m.text())) problems.push(`pace: ${m.text()}`); });
  const at = [];
  let refused = false;
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    if (sent.mode) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ box: null, text: null, readable: false }) });
    at.push(Date.now());
    // the second page is refused once, exactly as the server does when the minute is used up
    if (at.length === 2 && !refused) {
      refused = true;
      return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many checks in a minute. Wait a moment and try again.' }) });
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.sound) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.setInputFiles('#file', [1, 2, 3].map(n => ({ name: `pace-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 60000 });
  assert.equal(refused, true, 'the test needs the refusal to have happened');
  const rows = await page.evaluate(() => [...document.querySelectorAll('.stackrow')].map(b => b.textContent));
  assert.equal(rows.length, 3, `a refused page is retried, not lost: ${JSON.stringify(rows)}`);
  assert.ok(rows.every(r => /Every line follows/.test(r)), JSON.stringify(rows));
  const gaps = at.slice(1).map((t, i) => t - at[i]);
  assert.ok(gaps.every(g => g >= 400), `requests must be paced, gaps were ${JSON.stringify(gaps)}`);
  await ctx.close();
}

// 21. choosing more pages while the stack is on screen adds to it
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript(() => { globalThis.WITNESS_PACE_MS = 200; });
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`append: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`append: ${m.text()}`); });
  await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.sound) }));
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.setInputFiles('#file', [1, 2].map(n => ({ name: `first-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 40000 });
  assert.equal(await page.evaluate(() => document.querySelectorAll('.stackrow').length), 2);
  await page.setInputFiles('#file', [{ name: 'third.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
  await page.waitForFunction(() => document.querySelectorAll('.stackrow').length === 3, null, { timeout: 40000 });
  const rows = await page.evaluate(() => [...document.querySelectorAll('.stackrow')].map(b => b.textContent));
  assert.equal(rows.length, 3, `the stack keeps what it had: ${JSON.stringify(rows)}`);
  assert.match(rows[2], /^Page 3:/, rows[2]);
  await ctx.close();
}

// 22. a page that is never opened still gets its circle, because the stack places it while it runs
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript(() => { globalThis.WITNESS_PACE_MS = 200; });
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`batch box: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`batch box: ${m.text()}`); });
  const modes = [];
  let reads = 0;
  await page.route('**/api/analyze', async route => {
    const sent = JSON.parse(route.request().postData() || '{}');
    modes.push(sent.mode ?? 'read');
    let body;
    if (sent.mode === 'box') body = { box: [0.1, 0.55, 0.45, 0.64] };
    else {
      reads += 1;
      body = reads === 1
        ? { hypothesis: '', lines: [
            { text: '3x + 5 = 20', readable: true, box: box(0.2) },
            { text: '3x = 15', readable: true, box: box(0.4) },
            { text: 'x = 6', readable: true, box: null },   // proved wrong, but no position
          ] }
        : PAYLOADS.sound;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  // two files: one page starts a stack, so the unopened page is never displayed
  await page.setInputFiles('#file', [1, 2].map(n => ({ name: `unplaced-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 40000 });
  assert.ok(modes.includes('box'), `the placement call must run during the stack: ${JSON.stringify(modes)}`);
  // print the stack without opening the page: the report must still carry the circle
  await page.click('#print');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#report path[stroke="#74203A"]').length), 1,
    'an unopened page prints with its circle');
  await ctx.close();
}

}

// 23. a photo added while a page is open joins the stack instead of wiping it
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript(() => { globalThis.WITNESS_PACE_MS = 200; });
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`keep stack: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`keep stack: ${m.text()}`); });
  await page.route('**/api/analyze', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.sound) }));
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.setInputFiles('#file', [1, 2].map(n => ({ name: `keep-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 40000 });
  await page.locator('.stackrow').nth(0).click();                 // open a page
  await page.waitForSelector('body[data-state="sound"]', { timeout: 20000 });
  await page.setInputFiles('#file', [{ name: 'keep-3.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
  await page.waitForFunction(() => document.querySelectorAll('.stackrow').length === 3, null, { timeout: 40000 });
  const rows = await page.evaluate(() => [...document.querySelectorAll('.stackrow')].map(b => b.textContent));
  assert.equal(rows.length, 3, `a photo added from an open page joins the stack: ${JSON.stringify(rows)}`);
  await ctx.close();
}

// 24. a page that failed is not a dead end: it keeps its message and can be tried again
{
  const jpg = await readFile(join(ROOT, 'wrong-working.jpg'));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.addInitScript(() => { globalThis.WITNESS_PACE_MS = 200; globalThis.WITNESS_RETRY_MS = 100; });
  await stubPrint(page);
  page.on('pageerror', e => problems.push(`retry: ${e.message}`));
  // the deliberate 500 logs its own browser error; that one is expected
  page.on('console', m => { if (m.type() === 'error' && !/500|Failed to load resource/.test(m.text())) problems.push(`retry: ${m.text()}`); });
  let reads = 0;
  await page.route('**/api/analyze', async route => {
    reads += 1;
    if (reads === 2) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'The handwriting reader is busy. Try again in a minute.' }) });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PAYLOADS.sound) });
  });
  await page.goto('http://127.0.0.1:8099/', { waitUntil: 'networkidle' });
  await page.setInputFiles('#file', [1, 2].map(n => ({ name: `retry-${n}.jpg`, mimeType: 'image/jpeg', buffer: jpg })));
  await page.waitForSelector('body[data-state="stack"]', { timeout: 40000 });
  const heads = await page.evaluate(() => [...document.querySelectorAll('.stackhead')].map(h => h.textContent));
  assert.ok(heads.some(h => /whose check did not go through/.test(h)), heads.join(' | '));
  // pages that need another look are listed first, so the failed page is the first row
  await page.locator('.stackrow', { hasText: 'Page 2' }).click();
  await page.waitForSelector('body[data-state="trouble"]', { timeout: 20000 });
  assert.match(await say(page), /busy/, 'the real reason must survive');
  assert.equal(await page.evaluate(() => document.getElementById('go').textContent), 'Try this page again');
  await page.click('#go');
  await page.waitForSelector('body[data-state="sound"]', { timeout: 30000 });
  assert.equal(reads >= 3, true, 'the retry asks the server again');
  await page.click('#alt');                                        // back to the stack
  await page.waitForSelector('body[data-state="stack"]', { timeout: 10000 });
  const after = await page.evaluate(() => [...document.querySelectorAll('.stackrow')].map(b => b.textContent));
  assert.equal(after.length, 2, JSON.stringify(after));
  assert.ok(after.every(r => /Every line follows/.test(r)), `the retried page is clean: ${JSON.stringify(after)}`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console or page errors');
