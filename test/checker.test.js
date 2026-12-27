import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorking, parseLine, show, advice, label } from '../public/checker.js';

const run = (...lines) => checkWorking(lines.map(l => (typeof l === 'string' ? { text: l, readable: true } : l)));
const verdicts = r => r.results.map(x => x.verdict).join(' ');
const step = (a, b) => run(a, b).results[1].verdict;

test('correct working is never circled', () => {
  for (const w of [
    ['2x + 3 = 11', '2x = 8', 'x = 4'],
    ['2(x + 3) = 14', '2x + 6 = 14', '2x = 8', 'x = 4'],
    ['5x − 3 = 2x + 12', '3x = 15', 'x = 5'],
    ['(x+1)/2 = 5', 'x + 1 = 10', 'x = 9'],
    ['x/3 + x/6 = 1', '(1/2)x = 1', 'x = 2'],
    ['3 - 2x = 9', '-2x = 6', 'x = -3'],
    ['12 = 3X', '4 = x'],
    ['0.5x = 2', 'x = 4.0'],
    ['3x = 10', 'x = 10/3'],
  ]) {
    const r = run(...w);
    assert.equal(r.bad, -1, w.join(' ; '));
    assert.ok(r.results.slice(1).every(x => x.verdict === 'agrees'), w.join(' ; '));
  }
});

test('the first wrong line is found, and only that one is reported', () => {
  assert.equal(run('2x + 3 = 11', '2x = 14', 'x = 7').bad, 1);
  assert.equal(run('2(x+3) = 14', '2x + 6 = 14', '2x = 20', 'x = 5').bad, 2);
  assert.equal(step('2(x+3) = 14', '2x + 3 = 14'), 'wrong');
  assert.equal(step('-2x = 6', 'x = 3'), 'wrong');
  assert.equal(step('5x = 0', 'x = 5'), 'wrong');
  // "x + 1 = x + 1" is true for every value, so it is not a step and cannot be a break;
  // the reviewer's case, and the reason the old expectation here was wrong.
  assert.equal(step('x + 1 = x + 1', 'x = 3'), 'start');
  assert.equal(step('x = 3.6', 'x = 3.5'), 'wrong');
});

test('the proof holds: the value balances the line before and not the line after', () => {
  const r = run('2x + 3 = 11', '2x = 14').results[1];
  assert.equal(show(r.value), '4');
  assert.deepEqual([show(r.before.left), show(r.before.right)], ['11', '11']);
  assert.deepEqual([show(r.after.left), show(r.after.right)], ['8', '14']);
});

test('what cannot be proven is unchecked, never wrong', () => {
  for (const [a, b] of [
    ['3x = 10', 'x = 3.33'], ['3x = 5', 'x = 1.6'], ['x = x + 1', 'x = 3'],
    ['x^2 = 9', 'x = 3'], ['x * x = 9', 'x = 3'], ['6/x = 2', 'x = 3'], ['2x = 8', 'y = 4'], ['x + y = 3', 'x = 1'],
    ['3/4x = 6', 'x = 8'], ['2x = 8', 'x = 8/2 = 4'], ['2 1/2 x = 5', 'x = 2'], ['2x = 8', 'x = '], ['2x = 8', 'x = 4)'],
    ['2x = 8', '(x = 4'], ['2x = 8', 'x = 1,5'], ['2x = 8', 'x ≈ 4 = 4'], ['2x = 8', 'x = 1/0'], ['2x = 8', 'x3 = 12'], ['2½x = 5', 'x = 9'],
  ]) assert.equal(step(a, b), 'unchecked', `${a} ; ${b}`);
});

test('an unreadable line is not parsed, and neither step touching it is checked', () => {
  const r = run('2x + 3 = 11', { text: '2x = 14', readable: false }, 'x = 9');
  assert.equal(verdicts(r), 'start unchecked unchecked');
  assert.equal(r.bad, -1);
});

test('a row with no equals sign is a note and does not break the chain', () => {
  const r = run('2x + 3 = 11', '-3 -3', '2x = 14');
  assert.equal(verdicts(r), 'start note wrong');
  assert.equal(r.results[2].from, 1);
});

test('the correction starts from the last good line', () => {
  const fix = (...w) => { const r = run(...w); return r.results[r.bad].correction; };
  assert.deepEqual(fix('2x + 3 = 11', '2x = 14'), ['2x = 8', 'x = 4']);
  assert.deepEqual(fix('2(x + 3) = 14', '2x + 3 = 14'), ['2x + 6 = 14', '2x = 8', 'x = 4']);
  assert.deepEqual(fix('2x + 3 = 5x - 9', '7x = 12'), ['12 = 3x', 'x = 4']);
  assert.deepEqual(fix('(x+1)/2 = 5', 'x + 1 = 5'), ['x + 1 = 10', 'x = 9']);
  assert.deepEqual(fix('2x + 3x = 10', '6x = 10'), ['5x = 10', 'x = 2']);
  assert.deepEqual(fix('x = 4', 'x = 5'), ['x = 4']);
});

test('random working: correct steps agree, altered steps are caught', () => {
  const R = n => Math.floor(Math.random() * (2 * n + 1)) - n;
  const L = (a, b) => `${a}x ${b < 0 ? '-' : '+'} ${Math.abs(b)}`;
  for (let i = 0; i < 5000; i++) {
    const [a, b, c, d] = [R(9), R(20), R(9), R(20)];
    if (a === c) continue;
    const start = `${L(a, b)} = ${L(c, d)}`;
    assert.equal(step(start, `${a - c}x = ${d - b}`), 'agrees', start);
    const off = R(5) || 1;
    assert.equal(step(start, `${a - c}x = ${d - b + off}`), 'wrong', start);
    const fix = run(start, `${a - c}x = ${d - b + off}`).results[1].correction;
    assert.ok(fix.length, start);
    for (const f of fix) assert.equal(step(start, f), 'agrees', `${start} ; ${f}`);
  }
});

test('parser keeps multiplication signs and brackets straight', () => {
  assert.equal(show(parseLine('2 × (x − 1) = 6 ÷ 2').root), '5/2');
  assert.equal(show(parseLine('(2x+1)(3) = 9').root), '1');
});

test('the advice for a division is a division, with a heading above it', () => {
  assert.equal(advice('3x = 15', 'x = 5'), 'Divide both sides by 3.');
  // the same pair with a heading at the top of the reading: the advice must not drift
  const r = run('Q4 solve for x', '3x + 5 = 20', '3x = 15', 'x = 6');
  assert.equal(r.bad, 3);
  assert.deepEqual(r.results[3].correction, ['x = 5']);
  assert.equal(advice(r.results[3].prevText, 'x = 5'), 'Divide both sides by 3.');
});

test('a check line is context, and a fragment is reported', () => {
  assert.equal(label('3(5) + 5 = 20'), 'A check, not a step, so I left it out of the numbering.');
  assert.equal(label('x - 6'), 'Not a whole equation, so I could not check it.');
  assert.equal(label('Q4 solve for x'), 'Not an equation, so I left it out.');
  assert.equal(label('3x = 15'), '');
});

test('a second problem in one photo is detected, not blamed on the student', () => {
  const r = checkWorking([{ text: 'x = 4' }, { text: '3x - 1 = 8' }]);
  assert.equal(r.bad, 1);
  assert.equal(r.second, 1, 'the lines from the break hang together, so a new problem starts there');
  const one = checkWorking([{ text: '3x + 5 = 20' }, { text: '3x = 15' }, { text: 'x = 6' }]);
  assert.equal(one.bad, 2);
  assert.equal(one.second, -1, 'a single problem is not called two');
});

test('an identity line is labelled, not numbered', () => {
  assert.equal(label('2(x+1) = 2x + 2'), 'True whatever the letter is, so it does not move the working on.');
  assert.equal(label('2x + 3 = 11 (-3)'), '');
});
