import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, findFirstBreak, correctionFor, verifyCorrection, sameSolution, substitute, fText, isStep, solutionOf as solutionOfLine } from '../public/lib/linear.js';

const ok = t => { const p = parseLine(t); assert.ok(p.ok, `${t} should parse: ${p.reason}`); return p; };
const bad = t => { const p = parseLine(t); assert.ok(!p.ok, `${t} should be refused`); return p; };

test('reads ordinary working exactly', () => {
  const p = ok('4x + 8 = 6x - 40');
  assert.equal(fText(p.a), '-2');
  assert.equal(fText(p.b), '48');
  assert.equal(p.variable, 'x');
});

test('implicit multiplication, brackets, negative and divided terms', () => {
  ok('2(x+3)=10'); ok('3(6) + 5 = 23'); ok('-3x = 12'); ok('x/2 + 1 = 4'); ok('2x=8'); ok('x = 6');
  assert.equal(fText(ok('2(x+3)=10').b), '-4');
});

test('decimals are exact, not floating point', () => {
  const p = ok('0.1x = 0.3');
  assert.equal(fText(p.a), '1/10');
  assert.equal(fText(p.b), '-3/10');
});

test('refuses what it cannot prove', () => {
  assert.match(bad('x^2 = 4').reason, /character/);
  assert.match(bad('20x-6x=9+7z+28').reason, /more than one letter/);
  assert.match(bad('2x + 3').reason, /no "="/);
  assert.match(bad('y = kx + b').reason, /two variables/);
  assert.match(bad('1/x = 2').reason, /denominator/);
  assert.match(bad('3/4x = 6').reason, /two ways/);        // (3/4)x or 3/(4x)? refuse it
  assert.match(bad('2 3 = 6').reason, /side by side/);     // a misread 23, not a product
  assert.match(bad('x'.repeat(200) + ' = 4').reason, /too long|read as arithmetic|cannot/);
  assert.match(bad('').reason, /empty/);
});

test('a genuine slip is caught, and the line above is named', () => {
  const r = findFirstBreak(['3x + 5 = 20', '3x = 15', 'x = 6']);
  assert.equal(r.verdict, 'break');
  assert.equal(r.index, 2);            // zero-based position of the line that does not follow
  assert.equal(r.prev.text, '3x = 15');
  assert.equal(r.cur.text, 'x = 6');
  assert.equal(fText(r.witness), '5');
  assert.equal(r.prev.substitute.equal, true);
  assert.equal(r.cur.substitute.equal, false);
});

test('working that hangs together is not called wrong', () => {
  const r = findFirstBreak(['3x + 5 = 20', '3x = 15', 'x = 5']);
  assert.equal(r.verdict, 'clean');
  assert.equal(r.index, -1);
});

test('a line it cannot read is reported, never guessed at', () => {
  const r = findFirstBreak(['3x + 5 = 20', '3x = 1S', 'x = 5']);
  assert.equal(r.verdict, 'partial');
  assert.equal(r.problems.length, 2);   // both pairs that touch the bad line
  assert.ok(r.problems.every(p => p.uncheckable));
});

test('the correction it draws is the one the arithmetic gives', () => {
  const c = correctionFor('3x = 15', 'x');
  assert.equal(c.text, 'x = 5');
  assert.equal(verifyCorrection('3x = 15', 'x = 5').ok, true);
  assert.equal(verifyCorrection('3x = 15', 'x = 6').ok, false);
  assert.equal(correctionFor('0 = 0'), null);          // nothing to solve
  assert.equal(correctionFor('2x + 1 = 2x + 3'), null);
});

test('identities and contradictions are handled', () => {
  assert.equal(sameSolution(parseLine('5 = 5'), parseLine('0 = 0')).same, true);
  assert.equal(sameSolution(parseLine('4 = 5'), parseLine('0 = 1')).same, true);
  assert.equal(sameSolution(parseLine('x = 2'), parseLine('x = 3')).same, false);
});

test('substitution is shown in real numbers', () => {
  const s = substitute(parseLine('3x = 15'), { n: 5, d: 1 });
  assert.equal(fText(s.left), '15');
  assert.equal(fText(s.right), '15');
  assert.equal(s.equal, true);
});

test('unicode minus and multiplication signs from a model are tolerated', () => {
  ok('4x \u2212 8 = 6x \u2212 40');
  ok('3 \u00d7 x = 15');
});

test('a leading implication arrow is read as working, not as a symbol', () => {
  const p = ok('\u21d2 4x = 8');
  assert.equal(p.variable, 'x');
  assert.equal(fText(p.a), '4');
});

test('case of the letter does not split the working in two', () => {
  const r = findFirstBreak(['3X = 15', 'x = 5']);
  assert.equal(r.verdict, 'clean');
});

test('rounding is not called an error', () => {
  const r = findFirstBreak(['3x = 1', 'x = 0.33']);
  assert.equal(r.verdict, 'partial');
  assert.match(r.problems[0].reason, /rounding/);
});

test('a real slip between whole numbers is still a break', () => {
  const r = findFirstBreak(['3x = 15', 'x = 6']);
  assert.equal(r.verdict, 'break');
  assert.equal(r.index, 1);
});

test('a heading is not a step', () => {
  const r = findFirstBreak(['Q4 solve for x', '3x + 5 = 20', '3x = 15', 'x = 5']);
  assert.equal(r.verdict, 'clean');
});

test('random equations: the answer it gives is the answer an oracle gives', () => {
  // Independent oracle: build a·x + b = 0 from a chosen root and check both directions.
  for (let i = 0; i < 4000; i++) {
    let a = 1 + Math.floor(Math.random() * 20);
    if (Math.random() < 0.3) a = -a;
    if (a === 0) a = 7;
    const root = Math.floor(Math.random() * 41) - 20;
    const b = -a * root;
    const line = `${a === 1 ? '' : a === -1 ? '-' : a}x ${b < 0 ? '-' : '+'} ${Math.abs(b)} = 0`;
    const p = parseLine(line);
    assert.ok(p.ok, `${line} should parse: ${p.reason}`);
    const s = solutionOfLine(p);
    assert.equal(s.kind, 'one', line);
    assert.equal(s.value.n / s.value.d, root, `${line} should solve to ${root}`);
    // and the same root, written differently, must agree
    const other = parseLine(`x = ${root}`);
    assert.equal(sameSolution(p, other).same, true, `${line} vs x = ${root}`);
  }
});

test('random pairs: differing roots are always a break, equal roots never are', () => {
  for (let i = 0; i < 4000; i++) {
    const a = 1 + Math.floor(Math.random() * 9);
    const r1 = Math.floor(Math.random() * 21) - 10;
    const r2 = Math.random() < 0.5 ? r1 : Math.floor(Math.random() * 21) - 10;
    const l1 = `${a}x = ${a * r1}`;
    const l2 = `x = ${r2}`;
    const res = findFirstBreak([l1, l2]);
    assert.equal(res.verdict, r1 === r2 ? 'clean' : 'break', `${l1} then ${l2}`);
  }
});

test('a note in the middle of the working is skipped, and the line below is compared with the equation above it', () => {
  const r = findFirstBreak(['3x + 5 = 20', 'check this', '3x = 15', 'x = 6']);
  assert.equal(r.verdict, 'break');
  assert.equal(r.prev.text, '3x = 15');       // not the note
  assert.equal(r.cur.text, 'x = 6');
  assert.equal(r.prevIndex, 2);
});

test('a check line that comes out true is not a step and does not break the numbering', () => {
  const r = findFirstBreak(['3x + 5 = 20', '3x = 15', 'x = 5', 'check: 3(5) + 5 = 20']);
  assert.equal(r.verdict, 'clean');
  assert.equal(isStep('check: 3(5) + 5 = 20'), false);
  assert.equal(isStep('Q4 solve for x'), false);
  assert.equal(isStep('3x = 15'), true);
  assert.equal(isStep('3x = 1S'), true);       // unreadable arithmetic is still a step
});

test('a check that does not come out true is reported, not passed over', () => {
  // A line with no letter in it is never a step, so it cannot be circled as one. A false check
  // is still reported: the page says it could not check that line and why.
  const r = findFirstBreak(['3x + 5 = 20', '3x = 15', 'check: 3(6) + 5 = 20', 'x = 6']);
  const bad = r.problems.find(p => p.index === 2);
  assert.ok(bad, JSON.stringify(r.problems));
  assert.match(bad.reason, /does not come out true/);
  // and the check does not become the line the next step is measured against
  assert.equal(r.prev.text, '3x = 15');
  assert.equal(r.cur.text, 'x = 6');
});

test('numbering stays contiguous with notes at the start, middle and end', () => {
  const lines = ['Q4 solve for x', '3x + 5 = 20', 'careful', '3x = 15', 'x = 6', 'end'];
  const nums = lines.map(t => (isStep(t) ? 1 : 0));
  assert.deepEqual(nums, [0, 1, 0, 1, 1, 0]);
  const r = findFirstBreak(lines);
  assert.equal(r.index, 4);                    // x = 6 is the fifth line of the page, the third of the working
  assert.equal(r.prevIndex, 3);
});

test('a check line is not compared with the answer below it', () => {
  // x = 5, then the check 3(5) + 5 = 20, then x = 5 again. The last line must be measured
  // against the first, not against the check, or a correct answer gets circled.
  const r = findFirstBreak(['x = 5', '3(5) + 5 = 20', 'x = 5']);
  assert.equal(r.verdict, 'clean', JSON.stringify(r).slice(0, 300));
  assert.equal(isStep('3(5) + 5 = 20'), false);
});

test('a line with no equals sign that is not words is reported, not dropped', () => {
  const r = findFirstBreak(['3x + 5 = 20', '3x = 15', 'x - 6']);
  assert.equal(r.verdict, 'partial');
  assert.ok(r.problems.some(p => p.index === 2), JSON.stringify(r.problems));
});

test('a decimal without a leading zero is a half, not a five', () => {
  const p = parseLine('x = .5');
  assert.ok(p.ok);
  assert.equal(fText(p.b), '-1/2');            // x - 0.5 = 0
  assert.equal(findFirstBreak(['2x = 1', 'x = .5']).verdict, 'clean');
  assert.equal(findFirstBreak(['2x = 10', 'x = .5']).verdict, 'break');
});

test('a line that is true for every value is not a step', () => {
  assert.equal(isStep('2(x+1) = 2x + 2'), false);
  const r = findFirstBreak(['2(x+1) = 2x + 2', 'x = 3']);
  assert.equal(r.verdict, 'clean', JSON.stringify(r).slice(0, 200));
});

test('a margin note after the equation is not a factor', () => {
  assert.equal(fText(parseLine('2x + 3 = 11 (-3)').b), '-8');   // 2x = 8
  assert.equal(fText(parseLine('x = 11 ---(1)').b), '-11');
  assert.equal(fText(parseLine('x = 11 (2)').b), '-11');
  assert.equal(fText(parseLine('3(x+1) = 12').b), '-9');        // a real bracket is still a factor
});

test('an arrow before a line and a tick after it are not part of the equation', () => {
  assert.equal(fText(parseLine('=> x = 4').b), '-4');
  assert.equal(fText(parseLine('→ x = 4').b), '-4');
  assert.equal(fText(parseLine('x = 4 ✓').b), '-4');
  assert.equal(findFirstBreak(['3x = 12', '=> x = 4']).verdict, 'clean');
});

test('a rounded answer is not called wrong, and a real slip still is', () => {
  assert.equal(findFirstBreak(['6x = 10', '2x = 3.33']).verdict, 'partial');   // rounding, left unchecked
  assert.equal(findFirstBreak(['6x = 10', '2x = 4']).verdict, 'break');
});

test('a question number does not stop the check', () => {
  for (const lead of ['1) ', '(a) ', 'Q1. ', 'Q4 ', '3) ']) {
    assert.equal(fText(parseLine(lead + '3x = 15').b), '-15', lead);
    assert.equal(findFirstBreak([lead + '3x + 5 = 20', '3x = 15']).verdict, 'clean', lead);
  }
});

test('a line nobody could read is still a line, and it is reported', () => {
  const r = findFirstBreak([{ text: '3x = 15' }, { text: '', readable: false }, { text: 'x = 5' }]);
  assert.equal(r.verdict, 'partial');
  assert.ok(r.problems.some(p => p.index === 1), JSON.stringify(r.problems));
  assert.equal(isStep({ text: '', readable: false }), true, 'it must be numbered, not dropped');
});
