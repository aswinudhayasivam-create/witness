// The stack's grouping, on its own. These are the rules a tutor relies on when a page they
// could not read must never come back as "every line follows".
import test from 'node:test';
import assert from 'node:assert/strict';

import { checkWorking } from '../public/checker.js';
import { groupOf, groupPages, counts, summaryLine, noteFor, GROUPS, ASIDE } from '../public/lib/batch.js';

// A page as the page itself builds it: readings in, checker's answer out.
const page = (texts, { boxes = false } = {}) => {
  const lines = texts.map((text, i) => ({
    text, read: text, readable: true,
    box: boxes ? [100 + i * 60, 100, 900, 140 + i * 60] : null,
  }));
  return { photo: { href: 'data:image/jpeg;base64,AA', w: 1000, h: 800 }, lines, checked: checkWorking(lines) };
};

const BREAK = ['2x + 5 = 17', '2x = 17 + 5', '2x = 22', 'x = 11'];
const CLEAN = ['3x + 5 = 20', '3x = 15', 'x = 5'];
const UNCHECKED = ['3x + 5 = 20', '3x = 1S', 'x = 5'];
const SECOND = ['3x + 5 = 20', 'x = 5', 'Q2) 2x = 8', 'x = 4'];

test('a page with a proved break is in the break group, and says which line', () => {
  const p = page(BREAK);
  assert.equal(groupOf(p), 'break');
  assert.equal(noteFor(p), 'Line 2 does not follow from line 1.');
});

test('a page where every line follows is clean', () => {
  const p = page(CLEAN);
  assert.equal(groupOf(p), 'clean');
  assert.equal(noteFor(p), 'Every line follows.');
});

test('a page with a step that could not be checked is not called clean', () => {
  const p = page(UNCHECKED);
  assert.equal(groupOf(p), 'unchecked');
  assert.match(noteFor(p), /^Could not check line 2/);
});

test('two problems in one photo is its own group, and asks for another photo', () => {
  const p = page(SECOND);
  assert.ok(p.checked.second >= 0, 'the checker should flag a second problem');
  assert.equal(groupOf(p), 'second');
  assert.match(noteFor(p), /starts a second problem\. Photograph that one on its own\./);
});

test('a page the reader could not read can never sit in "every line follows"', () => {
  const nothing = { photo: null, lines: [], checked: checkWorking([]) };
  assert.equal(groupOf(nothing), 'unreadable');
  const blank = { photo: null, lines: [{ text: '', readable: false }], checked: checkWorking([{ text: '', readable: false }]) };
  assert.equal(groupOf(blank), 'unreadable');
  assert.equal(noteFor(nothing), 'I could not read this page.');
});

test('a page whose request failed is failed, not clean', () => {
  assert.equal(groupOf({ error: 'The reading did not go through.' }), 'failed');
  assert.equal(groupOf(null), 'failed');
  assert.equal(noteFor({ error: 'The reading did not go through.' }), 'The reading did not go through.');
});

test('a break outranks an unchecked line on the same page', () => {
  // The last line cannot be parsed, but the break above it is proved: the break is the news.
  const p = page(['2x + 5 = 17', '2x = 17 + 5', '2x = 22', 'x = 1']);
  assert.ok(p.checked.bad >= 0);
  const withOpen = { ...p, lines: [...p.lines, { text: 'and then', readable: false }] };
  withOpen.checked = checkWorking(withOpen.lines);
  assert.equal(groupOf(withOpen), 'break');
});

test('every page is numbered in the order the photos arrived', () => {
  const rows = groupPages([page(BREAK), page(CLEAN), { lines: [] }]);
  assert.deepEqual(rows.map(r => r.no), [1, 2, 3]);
  assert.deepEqual(rows.map(r => r.group), ['break', 'clean', 'unreadable']);
  assert.deepEqual(rows.map(r => r.page), rows.map(r => r.page));
});

test('the counts add up, and every group a page can land in is counted', () => {
  const c = counts([page(BREAK), page(CLEAN), page(CLEAN), page(UNCHECKED), page(SECOND), { lines: [] }, { error: 'x' }]);
  assert.deepEqual(c, { break: 1, unchecked: 1, clean: 2, unreadable: 1, second: 1, failed: 1 });
  assert.deepEqual([...GROUPS, ...ASIDE].sort(), Object.keys(c).sort(), 'no group may be missing from the count');
});

test('the summary sentence names only the groups that happened', () => {
  assert.equal(summaryLine([page(BREAK), page(CLEAN)]),
    '2 pages checked: 1 page with a proved break and 1 page where every line follows.');
  assert.equal(summaryLine([page(CLEAN)]), '1 page checked: 1 page where every line follows.');
  assert.equal(summaryLine([page(BREAK), page(UNCHECKED), page(CLEAN)]),
    '3 pages checked: 1 page with a proved break, 1 page with a step I could not check and 1 page where every line follows.');
});

test('a page that needs another photograph is said out loud in the summary', () => {
  const line = summaryLine([page(BREAK), { lines: [] }]);
  assert.match(line, /1 page needs another photograph or another try\.$/);
  assert.match(summaryLine([page(CLEAN), page(SECOND)]), /1 page needs another photograph or another try\.$/);
});
