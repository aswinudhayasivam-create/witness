// The interface's checker API, answered by the tested engine in lib/linear.js.
// Nothing here decides anything: it converts shapes and formats fractions.
// The rules — what counts as a step, when a break is proved, when a line is unchecked —
// live in lib/linear.js and are covered by its own tests.

import { walk, parseLine as parse, correctFrom, isStep, kindOf, withoutLead } from './lib/linear.js';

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
      line: stepNo[index],            // null for a line the page does not number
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
      if (r.verdict === 'wrong') {
        try { out.correction = correctFrom(out.prevText); } catch { out.correction = []; }   // too big to write out
      }
    }
    return out;
  });
  // A second problem: the line above had already reached an answer (x = 5) and this line is a
  // full equation again. Agreeing with the lines below proves nothing, because a slip that is
  // carried forward agrees with them too.
  let second = -1;
  if (w.bad >= 0) {
    const bare = (t, signs) => {                        // x = 5 is an answer; -x = 5 is still a step
      const p = parse(String(t ?? ''));
      const unit = (s, o) => signs.includes(Number(s.a.n)) && Number(s.a.d) === 1 && Number(s.b.n) === 0 && Number(o.a.n) === 0;
      return p.ok && (unit(p.left, p.right) || unit(p.right, p.left));
    };
    const { prev, cur } = w.breakInfo;
    const newQuestion = /^\s*(?:q|question)\s*\.?\s*\d/i.test(cur.text);
    if (newQuestion || (bare(prev.text, [1]) && !bare(cur.text, [1, -1]))) second = w.bad;
  }
  return { results, bad: w.bad, second };
}

// The plain-words advice for one correction step, read off the two equations either side of it.
export function advice(before, after) {
  const p = parseLine(before), q = parseLine(after);
  if (!p.ok || !q.ok) return '';
  const zero = f => Number(f.n) === 0, one = f => Number(f.n) === 1 && Number(f.d) === 1;
  const lone = (s, t) => !zero(s.a) && zero(s.b) && zero(t.a);
  const apart = e => (lone(e.left, e.right) ? e.left.a : lone(e.right, e.left) ? e.right.a : null);
  const same = (f, g) => Number(f.n) === Number(g.n) && Number(f.d) === Number(g.d);
  const over = (f, g) => norm({ n: f.n * g.d, d: f.d * g.n });
  const times = (f, r) => norm({ n: f.n * r.n, d: f.d * r.d });
  // The whole line multiplied by one number: this is how fractions are cleared.
  const pick = [['left', 'a'], ['right', 'a'], ['left', 'b'], ['right', 'b']].find(([s, c]) => !zero(p[s][c]));
  const r = pick ? over(q[pick[0]][pick[1]], p[pick[0]][pick[1]]) : null;
  const scaled = r && !zero(r) && ['left', 'right'].every(s => ['a', 'b'].every(c => same(times(p[s][c], r), q[s][c])));
  if (scaled && Number(r.d) === 1 && !one(r)) return `Multiply both sides by ${show(r)}.`;
  const k = apart(p), m = apart(q);
  if (scaled && one(r)) return k && one(k) && !/[+*/(]|\d\s*[-\u2212]/.test(before) ? 'This was already the answer.' : 'Work out each side fully.';
  // A fractional coefficient is cleared by multiplying, not by dividing by the fraction.
  if (k && m && Number(k.d) !== 1) return `Multiply both sides by ${show({ n: k.d, d: k.n })}.`;
  if (k && m) return `Divide both sides by ${show(over(k, m))}.`;
  // A constant sitting beside the x term: it is cleared by undoing it on both sides. This is the
  // commonest first step, and naming it is what makes the slip sentence beside it agree.
  const b = p.left.b;
  if (!zero(b) && zero(q.left.b) && same(p.left.a, q.left.a)) {
    return Number(b.n) > 0 ? `Subtract ${show(b)} from both sides.` : `Add ${show({ n: -b.n, d: b.d })} to both sides.`;
  }
  if (m) return `Get ${q.name} on one side and the numbers on the other.`;
  return 'Work out each side fully before moving anything.';
}

// A misconception is named only when a known wrong rule, applied to the line above, gives
// exactly the line the student wrote. The code decides this; the model is not asked.
export function slip(before, after) {
  const p = parseLine(before), q = parseLine(after);
  if (!p.ok || !q.ok) return '';
  const N = f => Number(f.n) / Number(f.d), eq = (a, b) => Math.abs(a - b) < 1e-9;
  const [a, b, c, d] = [p.left.a, p.left.b, p.right.a, p.right.b].map(N);
  const [e, f, g, h] = [q.left.a, q.left.b, q.right.a, q.right.b].map(N);
  const is = (A, B, Cc, D) => eq(e, A) && eq(f, B) && eq(g, Cc) && eq(h, D);
  const x = p.name;
  // A problem label at the front ("2) ", "Q4) ", "3. ") is not part of the equation, so the
  // bracket rule must see the line without it or a real bracket slip is only guessed at.
  const m = withoutLead(before).replace(/\s|\u2212/g, s => (s === '\u2212' ? '-' : '')).match(/^(-?\d+)\(([a-z])([+-]\d+)\)=(-?\d+)$/i);
  if (m && is(+m[1], +m[3], 0, +m[4])) return `${m[1]} was multiplied by ${m[2]} but not by the other number in the bracket.`;
  if (b && !c && is(a, 0, 0, d + b)) return `A number was moved across the equals sign without changing its sign.`;
  if (c && is(a + c, 0, 0, d - b)) return `The ${x} term was moved across the equals sign without changing its sign.`;
  if (!b && !c && a !== 1 && a) {
    if (is(1, 0, 0, d - a)) return `${show(p.left.a)} was subtracted, but ${show(p.left.a)}${x} means ${show(p.left.a)} times ${x}, so divide.`;
    // The student multiplied where they should have divided. Say what they did and what to do
    // instead, in the same words as the correction table, so the two never disagree.
    if (is(1, 0, 0, d * a)) {
      const fix = advice(before, after).replace(/\.$/, '');
      const instead = fix ? `; instead, ${fix[0].toLowerCase()}${fix.slice(1)}` : ', not multiplied';
      return `Both sides were multiplied by ${show(p.left.a)}${instead}.`;
    }
    if (d && is(1, 0, 0, -d / a)) return `The size is right but the sign is wrong.`;
    if (d && is(1, 0, 0, a / d)) return `The division is upside down.`;
  }
  return '';
}

// How a line should be labelled under the reading: '' for a step, otherwise what it is.
export function label(text) {
  const k = kindOf(text);
  if (k === 'step') return '';
  if (k === 'check') return 'A check, not a step, so I left it out of the numbering.';
  if (k === 'fragment') return 'Not a whole equation, so I could not check it.';
  if (k === 'falsecheck') return 'A check that does not come out true.';
  if (k === 'identity') return 'True whatever the letter is, so it does not move the working on.';
  if (k === 'unreadable') return 'I could not read this as an equation in one letter, so I did not check it.';
  return 'Not an equation, so I left it out.';
}

// Lines left out of the check that a reader might take for working, so "every line" would overclaim.
export const leftOut = lines => lines.some(l => {
  const k = kindOf(l), t = String(l?.text ?? '').replace(/^\s*(?:q|question)?\s*\.?\s*\d+[).:]?\s*/i, '');
  return k === 'identity' || (k === 'note' && /\d/.test(t));
});

export { isStep };
