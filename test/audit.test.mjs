// Cases found by the audit of 27 December 2026. Each one failed before it was fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorking, advice, label, leftOut } from '../public/checker.js';
import { parseLine } from '../public/lib/linear.js';
const run = (...t) => checkWorking(t.map(text => ({ text, readable: true })));
const verdict = (...t) => { const c = run(...t); return c.second >= 0 ? 'two' : c.bad >= 0 ? `break ${c.results[c.bad].line}` : c.results.some(r => r.verdict === 'unchecked') ? 'unchecked' : 'sound'; };

test('1. a slip carried forward is still a slip', () => {
  assert.equal(verdict('2x + 3 = 11', '2x = 14', 'x = 7'), 'break 2');
  assert.equal(verdict('3x + 5 = 20', '3x = 25'), 'break 2');
  assert.equal(verdict('2(x+3) = 10', '2x + 3 = 10', '2x = 7', 'x = 3.5'), 'break 2');
  assert.equal(verdict('3x = 15', 'x = 5', '2x = 8', 'x = 4'), 'two');
});
test('2. a bracket that is part of the sum is kept', () => {
  assert.equal(verdict('x - 3 = 10', 'x = 10 - (-3)', 'x = 13'), 'sound');
  assert.equal(verdict('x + 1 = 16', 'x = 3(5)', 'x = 15'), 'sound');
  assert.equal(verdict('x = 3(5)', 'x = 3'), 'break 2');
  assert.equal(verdict('2x + 3 = 11 (-3)', '2x = 8'), 'sound');
  assert.equal(verdict('x = 4 (3)', 'x = 12'), 'unchecked');
  assert.equal(verdict('x = 4 (3)', 'x = 4'), 'unchecked');
});
test('3. question labels go, factors stay', () => {
  for (const q of ['2. ', 'a) ', '(i) ', 'ii) ', '1) ', '(a) ', 'Q4 ']) assert.equal(verdict(`${q}x + 5 = 20`, 'x = 15'), 'sound', q);
  assert.equal(verdict('(2)x = 8', 'x = 4'), 'sound');
  assert.equal(verdict('(3)(x+1) = 12', 'x + 1 = 4'), 'sound');
  assert.equal(parseLine('2.x + 5 = 20').ok, false);
  assert.equal(verdict('1.3x + 5 = 20', '3x = 15'), 'unchecked');
  assert.equal(verdict('1.5x = 6', 'x = 4'), 'sound');
});
test('4. a slip inside a second problem is not pinned on its first line', () => {
  assert.equal(verdict('3x = 15', 'x = 5', '2x = 8', 'x = 3'), 'two');
});
test('5. numbers too large to compare are unchecked, never a crash', () => {
  assert.equal(verdict('3000001x = 9007199254740991', 'x = 6'), 'unchecked');
});
test('7. a line left out is admitted', () => {
  const of = (...t) => leftOut(t.map(text => ({ text })));
  assert.equal(of('3x = 2x + 5', '3x = 3x', 'x = 5'), true);
  assert.equal(of('3x = 15', '3x + 5 equals 20'), true);
  assert.equal(of('Q4 solve for x', '3x = 15', 'x = 5'), false);
});
test('8. the advice names the operation that was done', () => {
  assert.equal(advice('3x/2 = 6', '3x = 12'), 'Multiply both sides by 2.');
  assert.equal(advice('x/3 = 4', 'x = 12'), 'Multiply both sides by 3.');
  assert.equal(advice('(x+1)/2 = 5', 'x + 1 = 10'), 'Multiply both sides by 2.');
  assert.equal(advice('3x = 15', 'x = 5'), 'Divide both sides by 3.');
  assert.equal(advice('-3x = 12', 'x = -4'), 'Divide both sides by \u22123.');
  assert.equal(advice('2x = 4(3)', '2x = 12'), 'Work out each side fully.');
});
test('9. a line without a number is never given one', () => {
  const c = run('3x + 5 = 20', '3x = 15', '3(6) + 5 = 20', 'x = 5');
  assert.deepEqual(c.results.map(r => r.line), [1, 2, null, 3]);
});
test('10. a line it could not read is not called "not an equation"', () => {
  assert.match(label('2x + y = 7'), /could not read/);
});
test('14. a division that reads two ways is refused', () => {
  assert.equal(verdict('x = 12/(2)(3)', 'x = 18'), 'unchecked');
  assert.equal(verdict('x = 12/(2)', 'x = 6'), 'sound');
  assert.equal(verdict('2x = (6)/(3) + 4', 'x = 3'), 'sound');
});
test('15. -x = 5 is a step, not an answer; Q2 is a new question', () => {
  assert.equal(verdict('-x = 5', '2x = 10'), 'break 2');
  assert.equal(verdict('3x + 5 = 20', 'Q2 2x + 1 = 9'), 'two');
});
test('16. a contradiction that follows is not called a failed check', () => {
  const c = run('2x + 1 = 2x + 3', '1 = 3');
  assert.match(c.results[1].why, /no value satisfies the line above/);
});
test('17. a bracketed number that starts a sum is not a label', () => {
  assert.equal(verdict('(5) + x = 20', 'x = 15'), 'sound');
});

test('a misconception is named only when the wrong rule gives exactly that line', async () => {
  const { slip } = await import('../public/checker.js');
  assert.match(slip('2x + 3 = 11', '2x = 14'), /without changing its sign/);
  assert.match(slip('2x - 3 = 11', '2x = 8'), /without changing its sign/);
  assert.match(slip('5x = 2x + 9', '7x = 9'), /The x term/);
  assert.match(slip('2(x+3) = 10', '2x + 3 = 10'), /not by the other number/);
  assert.match(slip('3x = 15', 'x = 12'), /subtracted/);
  assert.match(slip('3x = 15', 'x = 45'), /not multiplied/);
  assert.match(slip('-3x = 12', 'x = 4'), /sign is wrong/);
  assert.equal(slip('3x = 15', 'x = 6'), '');
});
test('another site cannot spend the key, and one visitor is slowed', async () => {
  process.env.MODEL_API_KEY = 'k';
  const h = (await import('../api/analyze.js')).default;
  const call = async headers => { let s; const res = { status(c) { s = c; return this; }, json() { return this; }, setHeader() {} }; await h({ method: 'POST', headers, body: {} }, res); return s; };
  assert.equal(await call({ 'sec-fetch-site': 'cross-site' }), 403);
  let last; for (let i = 0; i < 13; i++) last = await call({ 'sec-fetch-site': 'same-origin', 'x-forwarded-for': '203.0.113.9' });
  assert.equal(last, 429);
});

// ---- upgrades of 27 December, evening: brackets, and every bad line ----
test('brackets are expanded before lines are compared', () => {
  const v = (...t) => verdict(...t);
  assert.equal(v('4(x + 2) = 20', '4x + 8 = 20', '4x = 12', 'x = 3'), 'sound');
  assert.equal(v('4(x + 2) = 20', '4x + 2 = 20'), 'break 2');          // his own page, problem 2
  assert.equal(v('3(x - 2) = 9', '3x - 6 = 9', 'x = 5'), 'sound');
  assert.equal(v('2(3(x + 1)) = 12', '6x + 6 = 12', 'x = 1'), 'sound');
  assert.equal(v('-2(x + 3) = 10', '-2x - 6 = 10', 'x = -8'), 'sound');
  assert.equal(v('(x + 2)/2 = 5', 'x + 2 = 10', 'x = 8'), 'sound');
  assert.equal(v('0.5(x + 4) = 3', 'x + 4 = 6', 'x = 2'), 'sound');
});

test('the bracket slip is named when it is the bracket that was mis-expanded', async () => {
  const { slip } = await import('../public/checker.js');
  assert.match(slip('4(x + 2) = 20', '4x + 2 = 20'), /not by the other number in the bracket/);
  assert.match(slip('3(x - 2) = 9', '3x - 2 = 9'), /not by the other number in the bracket/);
});

test('a bracket it cannot expand is refused, not guessed', () => {
  for (const t of ['x(x + 1) = 6', '2x(x + 1) = 6', '(x + 1)(x + 2) = 6', '3/(x + 1) = 2']) {
    assert.equal(parseLine(t).ok, false, t);
  }
});

test('two mistakes are both proved, each with its own line', () => {
  const c = run('2(x + 3) = 10', '2x + 3 = 10', '2x = 13', 'x = 6.5');
  const wrong = c.results.filter(r => r.verdict === 'wrong').map(r => r.line);
  assert.deepEqual(wrong, [2, 3], JSON.stringify(c.results.map(r => [r.line, r.verdict])));
  assert.equal(c.bad, 1);
});

test('margin notes in brackets, and as a note on its own line, are set aside', () => {
  assert.equal(verdict('4x - 3 = 9 (+3)', '4x = 12 (/4)', 'x = 3'), 'sound');
  assert.equal(verdict('4x - 3 = 9 (+3)', '4x = 12', 'x = 3'), 'sound');
  assert.equal(verdict('4x = 12 (×2)', 'x = 3'), 'sound');
  assert.equal(verdict('4x = 12', '/4', 'x = 3'), 'sound');          // a note on its own line
  assert.equal(verdict('4x - 3 = 9', '4x = 12 (+3)', 'x = 3'), 'sound');
});

test('a fractional coefficient is cleared by multiplying', () => {
  assert.equal(advice('x/3 = 5', 'x = 5/3'), 'Multiply both sides by 3.');
  assert.equal(advice('x/3 = 5', 'x = 15'), 'Multiply both sides by 3.');
  assert.equal(advice('3x = 15', 'x = 5'), 'Divide both sides by 3.');
});
