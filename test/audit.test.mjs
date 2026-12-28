// Cases found by the audit of 27 December 2026. Each one failed before it was fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorking, advice, label, leftOut, slip as slipOf } from '../public/checker.js';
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
  assert.match(slip('3x = 15', 'x = 45'), /multiplied by 3; instead, divide both sides by 3/);
  assert.match(slip('-3x = 12', 'x = 4'), /sign is wrong/);
  assert.equal(slip('3x = 15', 'x = 6'), '');
});
test('a problem label does not stop the slip matcher', async () => {
  const { slip } = await import('../public/checker.js');
  // The label is not part of the equation: "2) 4(x+2)=20" carries the same bracket slip as
  // "4(x+2)=20", and the sentence must be proved rather than left to a guess.
  assert.match(slip('2) 4(x+2)=20', '4x+2=20'), /not by the other number in the bracket/);
  assert.match(slip('Q4) 2(x+3)=8', '2x+3=8'), /not by the other number in the bracket/);
  assert.match(slip('3. 2(x+3)=8', '2x+3=8'), /not by the other number in the bracket/);
  assert.match(slip('2(x+3)=8', '2x+3=8'), /not by the other number in the bracket/);
  assert.equal(slip('2) 3x = 15', 'x = 6'), '');
});

test('the slip sentence names the same action as the correction beside it', async () => {
  const { slip, advice } = await import('../public/checker.js');
  // Multiplying where the answer needs dividing. The sentence must not describe the inverse of
  // the fix printed in the table next to it.
  const frac = slip('x/3 = 5', 'x = 5/3');
  assert.equal(frac, 'Both sides were multiplied by 1/3; instead, multiply both sides by 3.');
  assert.doesNotMatch(frac, /divided by 1\/3/);
  assert.equal(advice('x/3 = 5', 'x = 5/3'), 'Multiply both sides by 3.');
  assert.equal(slip('x/4 = 2', 'x = 1/2'), 'Both sides were multiplied by 1/4; instead, multiply both sides by 4.');
  assert.equal(slip('4x = 12', 'x = 48'), 'Both sides were multiplied by 4; instead, divide both sides by 4.');
  assert.equal(advice('4x = 12', 'x = 48'), 'Divide both sides by 4.');
  // A whole number subtracted instead of divided: the sentence says divide, and the table does too.
  assert.match(slip('4x = 12', 'x = 8'), /so divide/);
  assert.equal(advice('4x = 12', 'x = 8'), 'Divide both sides by 4.');
  // A constant moved without changing its sign: the table names the move it should have been.
  assert.equal(advice('4x + 3 = 9', '4x = 12'), 'Subtract 3 from both sides.');
  assert.match(slip('4x + 3 = 9', '4x = 12'), /without changing its sign/);
  assert.equal(advice('4x - 3 = 9', '4x = 6'), 'Add 3 to both sides.');
  assert.match(slip('4x - 3 = 9', '4x = 6'), /without changing its sign/);
  assert.equal(advice('2x - 5 = 7', '2x = 2'), 'Add 5 to both sides.');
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

test('a margin note without brackets is set aside, and real arithmetic is kept', () => {
  assert.equal(verdict('4x - 3 = 9 +3', '4x = 12 /4', 'x = 3'), 'sound');
  // A fragment written tight against its number is a note ("/4", "+3"); a fragment written with a
  // space after the operator is arithmetic as written ("/ 4" divides, "- 4" subtracts). That is
  // the line the engine draws, and it is what lets a real margin note be set aside while a sum is
  // never quietly dropped.
  // A single tight fragment in a whole page is a guess about that one line, so the page says it
  // could not check rather than deciding it either way (a note written on two lines is a habit,
  // and the chain decides: see the case below).
  assert.equal(verdict('4x = 12 /4', 'x = 3'), 'unchecked');
  assert.equal(verdict('4x = 12 / 4', 'x = 3'), 'break 2');
  // Each of these is one tight fragment on the whole page, so the verdict rests on that one guess
  // and the page says it could not check: it never accuses, and it never passes on the guess.
  assert.equal(verdict('4x = 12 ×2', 'x = 3'), 'unchecked');
  assert.equal(verdict('4x = 12 -5', 'x = 3'), 'unchecked');
  assert.equal(verdict('x/3 = 4 /3', 'x = 12'), 'unchecked');
  assert.equal(verdict('x = 3 + 5', 'x = 8'), 'sound');            // arithmetic, not a note
  assert.equal(verdict('x - 5 = 3', 'x = 3 + 5'), 'sound');
  // Two guessed fragments and no reading that holds the page together: refused, not accused.
  // A real slip is still caught where nothing is a guess (Case A, the sample, the bracket photo).
  assert.equal(verdict('4x - 3 = 9 +3', '4x = 12 /4', 'x = 4'), 'unchecked');
});

test('the page decides its readings once, by which combination holds together', () => {
  // Every operation shown on both sides, mixed spacing: 19 -4 and 15 /3 are arithmetic, and the
  // only reading under which the whole page holds is the one where they are. Sound, not accused.
  assert.equal(verdict('3x + 4 = 19', '3x + 4 - 4 = 19 -4', '3x = 15', '3x / 3 = 15 /3', 'x = 5'), 'sound');
  assert.equal(verdict('3x + 4 = 19', '3x + 4 - 4 = 19 - 4', '3x = 15', '3x / 3 = 15 / 3', 'x = 5'), 'sound');
  assert.equal(verdict('3x+4=19', '3x+4-4=19-4', '3x=15', '3x/3=15/3', 'x=5'), 'sound');
  // Two guesses and no reading that holds: refused, with a reason on the guessed lines.
  const c = run('4x - 3 = 9 +3', '4x = 12 /4', 'x = 4');
  assert.equal(c.bad, -1);
  assert.equal(c.results[1].verdict, 'unchecked');
  assert.match(c.results[1].why, /margin note or part of the sum/);
});

test('a note guess that would change the verdict is not decided', () => {
  // Muse's case: 2x = 12 -4 is correct arithmetic. Calling it a note would make it wrong, so the
  // line is unchecked with a reason, never wrong.
  const c = run('2x + 4 = 12', '2x = 12 -4', 'x = 4');
  assert.equal(c.bad, -1);
  assert.equal(c.results[1].verdict, 'unchecked');
  assert.match(c.results[1].why, /margin note or part of the sum/);
  // and the same in the other direction: a tight fragment that would hide a real slip is not a pass
  const d = run('2x + 4 = 12', '2x + 4 = 12 -4', '2x = 4', 'x = 2');
  assert.equal(d.bad, -1);
  assert.equal(d.results[1].verdict, 'unchecked');
});

test('one reading per line: a line that parses as written is used as written', () => {
  // Case A: line 2 is 2x + 4 = 12 - 4, which is x = 2 against line 1's x = 4. It must break,
  // spaced or unspaced, and the reading must not change to suit the pair below it.
  assert.equal(verdict('2x + 4 = 12', '2x + 4 = 12 - 4', '2x = 4', 'x = 2'), 'break 2');
  assert.equal(verdict('2x+4=12', '2x+4=12-4', '2x=4', 'x=2'), 'break 2');
  // Case B: the same shape done correctly must come back clean, spaced or unspaced.
  assert.equal(verdict('2x + 4 = 12', '2x = 12 - 4', '2x = 8', 'x = 4'), 'sound');
  assert.equal(verdict('2x+4=12', '2x=12-4', '2x=8', 'x=4'), 'sound');
  // The proof for the spaced break is the honest reading, not the truncated one.
  const c = run('2x + 4 = 12', '2x + 4 = 12 - 4', '2x = 4', 'x = 2');
  assert.equal(c.bad, 1);
  assert.equal(c.results[1].verdict, 'wrong');
});

test('the bundled sample still breaks at line 2 with the same proof and slip', () => {
  const c = run('2x + 5 = 17', '2x = 17 + 5', '2x = 22', 'x = 11');
  assert.equal(c.bad, 1);
  assert.equal(c.results[1].verdict, 'wrong');
  assert.equal(c.results[1].before.left.n, 17n);      // 2(6) + 5 = 17
  assert.equal(c.results[1].before.right.n, 17n);
  assert.equal(c.results[1].after.left.n, 12n);       // 2(6) = 12 against 22
  assert.equal(c.results[1].after.right.n, 22n);
  assert.equal(c.results[1].value.n, 6n);
  assert.equal(slipOf('2x + 5 = 17', '2x = 17 + 5'), 'A number was moved across the equals sign without changing its sign.');
});

test('the bracketed shape keeps working, with its slip named', () => {
  assert.equal(verdict('4(x+2)=20', '4x+2=20', '4x=18', 'x=4.5'), 'break 2');
  assert.equal(verdict('3(x+2) - 5 = 16', '3x + 6 - 5 = 16', '3x + 1 = 16', '3x = 15', 'x = 5'), 'sound');
  assert.equal(slipOf('4(x+2)=20', '4x+2=20'), '4 was multiplied by x but not by the other number in the bracket.');
});

test('a box is line-shaped in the photo pixels, not in fractions', async () => {
  // a short wide line low on a 1000x400 landscape photo: 0.5 wide, 0.06 tall in fractions
  const { normaliseBox } = await import('../public/lib/boxes.js');
  const b = normaliseBox({ x1: 0.1, y1: 0.6, x2: 0.6, y2: 0.66 }, 1000, 400);
  assert.ok(b, 'a wide short line must not be refused');
});
