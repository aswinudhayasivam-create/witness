// The interface's checker API, answered by the tested engine in lib/linear.js.
// Nothing here decides anything: it converts shapes and formats fractions.
// The rules — what counts as a step, when a break is proved, when a line is unchecked —
// live in lib/linear.js and are covered by its own tests.

import { walk, parseLine as parse, correctFrom, isStep } from './lib/linear.js';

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
  return { results, bad: w.bad };
}

export { isStep };
