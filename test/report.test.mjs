// The printed report: what it says, and what it must never let through. The verdicts here come
// from the real checker; only the readings are made up.
import test from 'node:test';
import assert from 'node:assert/strict';

import { checkWorking } from '../public/checker.js';
import { reportModel, reportHTML, esc } from '../public/lib/report.js';

const photo = { href: 'data:image/jpeg;base64,AA', w: 1000, h: 800 };
const page = (texts, { boxes = false } = {}) => {
  const lines = texts.map((text, i) => ({
    text, read: text, readable: true,
    box: boxes ? [100 + i * 60, 100, 900, 140 + i * 60] : null,
  }));
  return { photo, lines, checked: checkWorking(lines) };
};
const model = (texts, extra = {}) => {
  const p = page(texts, { boxes: true });
  return reportModel({ no: 1, total: 1, status: 'break', headline: 'Line 2 does not follow from line 1.',
    photo, lines: p.lines, checked: p.checked, date: '2 January 2027', url: 'witness.example', ...extra });
};

test('anything from the photograph is escaped before it is put on the page', () => {
  assert.equal(esc('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(esc('a & b "c" \'d\''), 'a &amp; b &quot;c&quot; &#39;d&#39;');
  const html = reportHTML(model(['2x + 5 = 17', '<img src=x onerror=alert(1)> = 3', 'x = 6']));
  assert.ok(!html.includes('<img src=x'), 'a reading must never arrive as markup');
  assert.ok(html.includes('&lt;img src=x'));
});

test('a proved break carries the substitution, the slip and the correction', () => {
  const m = model(['2x + 5 = 17', '2x = 17 + 5', '2x = 22', 'x = 11']);
  assert.equal(m.breaks.length, 1);
  const b = m.breaks[0];
  assert.equal(b.line, 2);
  assert.equal(b.from, 1);
  assert.equal(b.value, 'x = 6');
  assert.equal(b.before, '17 = 17');
  assert.equal(b.after, '12 \u2260 22');
  assert.match(b.slip, /moved across the equals sign/);
  assert.deepEqual(b.correction.map(c => c.right), ['2x = 12', 'x = 6']);
  assert.match(b.correction[0].why, /Subtract 5 from both sides\./);
  const html = reportHTML(m);
  assert.ok(html.includes('12 \u2260 22'));
  assert.ok(html.includes('Subtract 5 from both sides.'));
  assert.ok(html.includes('Put in'));
});

test('a circle is drawn for a proved break, and only where the line has a position', () => {
  assert.equal(model(['2x + 5 = 17', '2x = 17 + 5']).rings.length, 1);
  const noBoxes = page(['2x + 5 = 17', '2x = 17 + 5']);
  const m = reportModel({ no: 1, total: 1, status: 'break', headline: 'x', photo, lines: noBoxes.lines, checked: noBoxes.checked });
  assert.equal(m.rings.length, 0, 'no position means no circle, never a guess');
  assert.ok(!reportHTML(m).includes('<path d='));
});

test('a page where every line follows claims nothing more than that', () => {
  const p = page(['3x + 5 = 20', '3x = 15', 'x = 5']);
  const m = reportModel({ no: 1, total: 1, status: 'clean', headline: 'Every line follows.', photo, lines: p.lines, checked: p.checked });
  assert.deepEqual(m.breaks, []);
  assert.deepEqual(m.rings, []);
  const html = reportHTML(m);
  assert.ok(html.includes('Every line follows.'));
  assert.ok(!html.includes('does not follow'));
});

test('a page that could not be checked lists the line and the reason, with no circle', () => {
  const p = page(['3x + 5 = 20', '3x = 1S', 'x = 5']);
  const m = reportModel({ no: 1, total: 1, status: 'unchecked', headline: 'I couldn\u2019t check this step.', photo, lines: p.lines, checked: p.checked });
  assert.deepEqual(m.rings, []);
  assert.ok(m.open.length >= 1);
  const html = reportHTML(m);
  assert.ok(html.includes('Why I could not check it'));
});

test('a page of the stack says which page it is', () => {
  const m = model(['3x + 5 = 20', 'x = 6'], { no: 3, total: 7 });
  assert.ok(reportHTML(m).includes('Page 3 of 7'));
  assert.ok(reportHTML(model(['3x + 5 = 20', 'x = 6'])).includes('One page'));
});

test('a line nobody could read is marked as a best guess in the report', () => {
  const lines = [{ text: '3x = 1S', read: '3x = 1S', readable: false, box: null }, { text: 'x = 5', read: 'x = 5', readable: true, box: null }];
  const m = reportModel({ no: 1, total: 1, status: 'unchecked', headline: 'x', photo, lines, checked: checkWorking(lines) });
  assert.equal(m.lines[0].note, 'Hard to read. This is my best guess.');
  assert.ok(reportHTML(m).includes('Hard to read. This is my best guess.'));
});

test('where no slip can be proved, the report carries the guess the page shows, labelled as a guess', () => {
  const lines = ['3x + 5 = 20', '3x = 15', 'x = 6'].map((text, i) => ({ text, read: text, readable: true, box: [100 + i * 60, 100, 900, 140 + i * 60] }));
  lines.hypothesis = 'dividing 15 by 3 and landing on 6';
  const m = reportModel({ no: 1, total: 1, status: 'break', headline: 'Line 3 does not follow from line 2.', photo, lines, checked: checkWorking(lines) });
  assert.equal(m.breaks[0].slip, '', 'no slip is invented for this one');
  assert.deepEqual(m.notes, ['A guess at what happened, not proved: dividing 15 by 3 and landing on 6']);
  assert.ok(reportHTML(m).includes('not proved: dividing 15 by 3'));
});
