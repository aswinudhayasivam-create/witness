// The interface's checker API, answered by the tested engine in lib/linear.js.
// Nothing here decides anything: it converts shapes and formats fractions.
// The rules — what counts as a step, when a break is proved, when a line is unchecked —
// live in lib/linear.js and are covered by its own tests.

import { walk, parseLine as parse, correctFrom, isStep, kindOf } from './lib/linear.js';

const abs = n => (n < 0n ? -n : n);
const gcd = (a, b) => { a = abs(a); b = abs(b); while (b) [a, b] = [b, a % b]; return a || 1n; };
const toBig = v => (typeof v === 'bigint' ? v : BigInt(Math.round(v)));
function norm(f) {
  let n = toBig(f.n), d = toBig(f.d);
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const ZERO = { n: 0n, d: 1n };

export const show = f => {
  const v = norm(f);
  return (v.n < 0n ? '\u2212' : '') + abs(v.n) + (v.d === 1n ? '' : '/' + v.d);
};

// The page calls parseLine only to describe a correction in words, and the tests use
// it for roots, so it keeps the same shape the interface already expected.
export function parseLine(text) {
  const p = parse(text);
  if (!p.ok) return { ok: false, why: p.reason };
  const a = norm(p.a), b = norm(p.b);
  const root = a.n === 0n ? null : norm({ n: -b.n * a.d, d: b.d * a.n });
  return {
    ok: true, source: String(text), name: p.variable,
    a, b,
    left: { a: norm(p.left.a), b: norm(p.left.b) },
    right: { a: norm(p.right.a), b: norm(p.right.b) },
    root,
    always: a.n === 0n && b.n === 0n,
  };
}

export function checkWorking(lines) {
  const w = walk(lines);
  // A heading is context, so the numbers the page prints count only real steps.
  const stepNo = [];
  let n = 0;
  lines.forEach(l => stepNo.push(isStep(l) ? ++n : null));
  const results = w.results.map(r => {
    const index = r.line - 1;
    const prevIndex = r.from ? r.from - 1 : -1;
    const out = {
      line: stepNo[index] ?? r.line,
      from: prevIndex >= 0 ? (stepNo[prevIndex] ?? r.from) : 0,
      index, prevIndex,
      text: lines[index]?.text ?? '',
      prevText: prevIndex >= 0 ? (lines[prevIndex]?.text ?? '') : '',
      verdict: r.verdict,
    };
    if (r.why) out.why = r.why;
    if (r.verdict === 'agrees' || r.verdict === 'wrong') {
      out.name = r.name;
      out.value = r.value ? norm(r.value) : ZERO;
      out.before = r.before ? { left: norm(r.before.left), right: norm(r.before.right) } : null;
      out.after = r.after ? { left: norm(r.after.left), right: norm(r.after.right) } : null;
      if (r.verdict === 'wrong') out.correction = correctFrom(out.prevText);
    }
    return out;
  });
  // A second problem in the same photo: the lines from the break onwards hang together on
  // their own, so the break is where a new equation starts, not a mistake.
  let second = -1;
  if (w.bad >= 0) {
    const rest = walk(lines.slice(w.bad));
    const steps = rest.results.filter(r => r.verdict === 'agrees' || r.verdict === 'start').length;
    // Either the lines from the break hang together on their own (two steps or more), or the
    // break line is itself a fresh equation rather than a bare answer such as "x = 6".
    const p = parse(String(lines[w.bad]?.text ?? ''));
    const unit = s => Math.abs(Number(s.a.n)) === 1 && Number(s.b.n) === 0;
    const bareAnswer = p.ok && ((Number(p.right.a.n) === 0 && unit(p.left)) || (Number(p.left.a.n) === 0 && unit(p.right)));
    const chain = rest.bad < 0 && !rest.problems.length;
    if (chain && (steps >= 2 || !bareAnswer)) second = w.bad;
  }
  return { results, bad: w.bad, second };
}

// The plain-words advice for one correction step, read off the two equations either side of it.
export function advice(before, after) {
  const p = parseLine(before), q = parseLine(after);
  if (!p.ok || !q.ok) return '';
  const zero = f => f.n === 0n, one = f => f.n === 1n && f.d === 1n;
  const lone = (s, t) => !zero(s.a) && zero(s.b) && zero(t.a);
  const apart = e => (lone(e.left, e.right) ? e.left.a : lone(e.right, e.left) ? e.right.a : null);
  const k = apart(p), m = apart(q);
  if (k && m) return one(k) ? 'This was already the answer.' : `Divide both sides by ${show(k)}.`;
  if (m) return `Get ${q.name} on one side and the numbers on the other.`;
  return 'Work out each side fully before moving anything.';
}

// How a line should be labelled under the reading: '' for a step, otherwise what it is.
export function label(text) {
  const k = kindOf(text);
  if (k === 'step') return '';
  if (k === 'check') return 'A check, not a step, so I left it out of the numbering.';
  if (k === 'fragment') return 'Not a whole equation, so I could not check it.';
  if (k === 'falsecheck') return 'A check that does not come out true.';
  if (k === 'identity') return 'True whatever the letter is, so it does not move the working on.';
  return 'Not an equation, so I left it out.';
}

export { isStep };
