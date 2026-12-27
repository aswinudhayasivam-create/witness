// Exact-arithmetic checker for one-variable linear equations.
// This module is the product: it decides whether one line follows from the previous one.
// It never sees the photo and never trusts the model's opinion; it only reads text.

// ---------- exact rationals (integers only, reduced) ----------
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a || 1; };
export class TooBig extends Error {}
const SAFE = Number.MAX_SAFE_INTEGER;
export function frac(n, d = 1) {
  if (!Number.isInteger(n) || !Number.isInteger(d)) throw new TooBig('not an exact integer');
  if (Math.abs(n) > SAFE || Math.abs(d) > SAFE) throw new TooBig('numbers too large to check exactly');
  if (d === 0) throw new Error('division by zero');
  if (d < 0) { n = -n; d = -d; }
  const g = gcd(n, d);
  const nn = n / g;
  return { n: nn === 0 ? 0 : nn, d: d / g };
}
const fAdd = (a, b) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const fSub = (a, b) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
const fMul = (a, b) => frac(a.n * b.n, a.d * b.d);
const fDiv = (a, b) => { if (b.n === 0) throw new Error('division by zero'); return frac(a.n * b.d, a.d * b.n); };
const fIsZero = a => a.n === 0;
export const fEq = (a, b) => a.n === b.n && a.d === b.d;
export const fText = a => (a.d === 1 ? String(a.n) : `${a.n}/${a.d}`);
const fNum = a => a.n / a.d;

// ---------- tokeniser ----------
const NORMALISE = [
  [/[\u2212\u2013\u2014]/g, '-'], [/[\u00d7\u22c5\u00b7]/g, '*'], [/[\u00f7]/g, '/'],
  [/\u221a/g, 'sqrt'], [/[,\s]+$/g, ''], [/^[.\s]+/, ''],
];
function tokenise(src) {
  let s = String(src).replace(/^\s*(=>|⇒|→|∴|hence|so)\s*/i, '');
  for (const [re, to] of NORMALISE) s = s.replace(re, to);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || c === '.') {
      let j = i, whole = '', dec = '';
      while (j < s.length && /[0-9]/.test(s[j])) whole += s[j++];
      if (s[j] === '.') { j++; while (j < s.length && /[0-9]/.test(s[j])) dec += s[j++]; }
      if (!whole && !dec) return { error: 'a stray dot' };
      out.push({ t: 'num', n: Number((whole || '0') + dec), d: Math.pow(10, dec.length), places: dec.length });
      i = j; continue;
    }
    if (/[a-zA-Z]/.test(c)) { out.push({ t: 'var', v: c.toLowerCase() }); i++; continue; }
    if ('+-*/()='.includes(c)) { out.push({ t: c }); i++; continue; }
    return { error: `the character "${c}"` };
  }
  return { tokens: out };
}

// ---------- parser: expression -> {a, b, vars:Set}  meaning a*x + b ----------
function parseExpr(tk, pos, vars) {
  let left = parseTerm(tk, pos, vars);
  if (left.error) return left;
  let acc = left.value; pos = left.pos;
  while (tk[pos] && (tk[pos].t === '+' || tk[pos].t === '-')) {
    const op = tk[pos].t;
    const right = parseTerm(tk, pos + 1, vars);
    if (right.error) return right;
    acc = op === '+' ? { a: fAdd(acc.a, right.value.a), b: fAdd(acc.b, right.value.b) }
                     : { a: fSub(acc.a, right.value.a), b: fSub(acc.b, right.value.b) };
    pos = right.pos;
  }
  return { value: acc, pos };
}
function parseTerm(tk, pos, vars) {
  let left = parseFactor(tk, pos, vars);
  if (left.error) return left;
  let acc = left.value; pos = left.pos;
  let divided = false;
  while (tk[pos] && (tk[pos].t === '*' || tk[pos].t === '/')) {
    const op = tk[pos].t;
    // 3/4x could be (3/4)x or 3/(4x). A checker that must never guess refuses it.
    if (op === '/' && tk[pos + 1]?.t === 'num' && (tk[pos + 2]?.t === 'var' || tk[pos + 2]?.t === '(')) {
      return { error: 'a fraction that could be read two ways, such as 3/4x' };
    }
    const right = parseFactor(tk, pos + 1, vars);
    if (right.error) return right;
    if (op === '/') divided = true;
    if (op === '*') {
      if (!fIsZero(acc.a) && !fIsZero(right.value.a)) return { error: 'two variables multiplied together' };
      acc = { a: fAdd(fMul(acc.a, right.value.b), fMul(right.value.a, acc.b)), b: fMul(acc.b, right.value.b) };
    } else {
      if (!fIsZero(right.value.a)) return { error: 'a variable in a denominator' };
      if (fIsZero(right.value.b)) return { error: 'division by zero' };
      acc = { a: fDiv(acc.a, right.value.b), b: fDiv(acc.b, right.value.b) };
    }
    pos = right.pos;
  }
  return { value: acc, pos };
}
function parseFactor(tk, pos, vars) {
  const tok = tk[pos];
  if (!tok) return { error: 'an expression that stops early' };
  if (tok.t === '+') return parseFactor(tk, pos + 1, vars);
  if (tok.t === '-') { const r = parseFactor(tk, pos + 1, vars); if (r.error) return r; return { value: { a: fMul(r.value.a, frac(-1)), b: fMul(r.value.b, frac(-1)) }, pos: r.pos }; }
  if (tok.t === 'num' || tok.t === 'var' || tok.t === '(') {
    let base;
    let p = pos;
    if (tok.t === 'num') { base = { a: frac(0), b: frac(tok.n, tok.d) }; p = pos + 1; }
    else if (tok.t === 'var') { vars.add(tok.v); base = { a: frac(1), b: frac(0) }; p = pos + 1; }
    else {
      const inner = parseExpr(tk, pos + 1, vars);
      if (inner.error) return inner;
      if (!tk[inner.pos] || tk[inner.pos].t !== ')') return { error: 'a bracket that is never closed' };
      base = inner.value; p = inner.pos + 1;
    }
    // implicit multiplication: 2x, 3(x+1), x(x+1). Two numbers side by side are
    // not a product here: they are what a misread "23" looks like, so refuse them.
    while (tk[p] && (tk[p].t === 'num' || tk[p].t === 'var' || tk[p].t === '(')) {
      if (tok.t === 'num' && tk[p].t === 'num') return { error: 'two numbers side by side, which could be one number misread' };
      const r = parseFactor(tk, p, vars);
      if (r.error) return r;
      if (!fIsZero(base.a) && !fIsZero(r.value.a)) return { error: 'two variables multiplied together' };
      base = { a: fAdd(fMul(base.a, r.value.b), fMul(r.value.a, base.b)), b: fMul(base.b, r.value.b) };
      p = r.pos;
    }
    return { value: base, pos: p };
  }
  return { error: `the symbol "${tok.t}"` };
}

// ---------- public: read one line ----------
// Returns {ok:true, a, b, variable} meaning a*x + b = 0,
// or {ok:false, reason} when the line is outside what this check can prove.
export function parseLine(text) {
  try { return parseLineInner(text); }
  catch (e) { if (e instanceof TooBig) return { ok: false, reason: 'its numbers are too large for this check to stay exact' }; throw e; }
}
function parseLineInner(text) {
  let raw = String(text ?? '').trim();
  // "check: 3(5) + 5 = 20" is a labelled line, not a different kind of line.
  const labelled = raw.replace(/^[A-Za-z][A-Za-z .'-]{0,24}:\s*/, '');
  if (labelled !== raw && labelled.includes('=')) raw = labelled;
  if (!raw) return { ok: false, reason: 'the line is empty' };
  if (raw.length > 200) return { ok: false, reason: 'it is too long to be one line of working' };
  const parts = raw.split('=');
  if (parts.length === 1) return { ok: false, reason: 'there is no "=" on this line' };
  if (parts.length > 2) return { ok: false, reason: 'there is more than one "=" on this line' };
  const vars = new Set();
  const sides = [];
  let places = null;
  for (const part of parts) {
    const t = tokenise(part);
    if (t.error) return { ok: false, reason: `this line contains ${t.error}, which I cannot read as arithmetic` };
    if (!t.tokens.length) return { ok: false, reason: 'one side of the "=" is empty' };
    for (const tok of t.tokens) if (tok.t === 'num') places = places === null ? tok.places : Math.min(places, tok.places);
    const r = parseExpr(t.tokens, 0, vars);
    if (r.error) return { ok: false, reason: r.error };
    if (r.pos !== t.tokens.length) return { ok: false, reason: 'there is something on this line I cannot read as arithmetic' };
    sides.push(r.value);
  }
  if (vars.size > 1) return { ok: false, reason: `this line uses more than one letter (${[...vars].join(', ')}), so it is not a one-variable equation` };
  const variable = [...vars][0] || null;
  const a = fSub(sides[0].a, sides[1].a);
  const b = fSub(sides[0].b, sides[1].b);
  return { ok: true, a, b, variable, left: sides[0], right: sides[1], places };
}

// ---------- solution set of a parsed line ----------
export function solutionOf(p) {
  if (!p.ok) return null;
  if (fIsZero(p.a)) return fIsZero(p.b) ? { kind: 'any' } : { kind: 'none' };
  return { kind: 'one', value: fDiv({ n: -p.b.n, d: p.b.d }, p.a) };
}

export function describeSolution(s) {
  if (!s) return 'not checkable';
  if (s.kind === 'any') return 'true for every value';
  if (s.kind === 'none') return 'true for no value';
  return `the one value ${fText(s.value)}`;
}

// ---------- the check itself ----------
// Compares two consecutive lines by asking: does the same value satisfy both?
// For one-variable linear equations that is exactly a solution-set comparison.
export function sameSolution(prev, cur) {
  const sp = solutionOf(prev), sc = solutionOf(cur);
  if (!sp || !sc) return { checkable: false, reason: (!prev.ok ? prev.reason : cur.reason) };
  if (sp.kind !== sc.kind) return { checkable: true, same: false, prev: sp, cur: sc };
  if (sp.kind === 'one') return { checkable: true, same: fEq(sp.value, sc.value), prev: sp, cur: sc };
  return { checkable: true, same: true, prev: sp, cur: sc };
}

// Substitute a value into both sides of a line, for showing the proof in numbers.
export function substitute(p, value) {
  if (!p.ok || !value) return null;
  const left = fAdd(fMul(p.left.a, value), p.left.b);
  const right = fAdd(fMul(p.right.a, value), p.right.b);
  return { left, right, equal: fEq(left, right) };
}

// Walk a list of lines and find the first line that does not follow.
// lines: [{text, ...}] -> {verdict, index, ...} where index is the 0-based position of the
// first line that does not follow (the line that is wrong), or -1 when none does.
export function findFirstBreak(lines) {
  const parsed = lines.map(l => parseLine(typeof l === 'string' ? l : l.text));
  const notes = lines.map((l, i) => !isStep(textOf(l)));
  const problems = [];
  let prevIdx = -1;                       // index of the last line that was an equation
  for (let i = 0; i < parsed.length; i++) {
    if (notes[i]) continue;               // a heading, or a check that is true for every value
    const cur = parsed[i];
    if (prevIdx < 0) { if (!cur.ok) problems.push({ index: i, uncheckable: true, reason: cur.reason }); prevIdx = i; continue; }
    const prev = parsed[prevIdx];
    if (!cur.ok) { problems.push({ index: i, uncheckable: true, reason: cur.reason }); prevIdx = i; continue; }
    if (prev.variable && cur.variable && prev.variable !== cur.variable) {
      problems.push({ index: i, uncheckable: true, reason: `this line uses "${cur.variable}" where the line above uses "${prev.variable}"` });
      prevIdx = i; continue;
    }
    const cmp = sameSolution(prev, cur);
    if (!cmp.checkable) { problems.push({ index: i, uncheckable: true, reason: cmp.reason }); prevIdx = i; continue; }
    if (!cmp.same) {
      if (mayBeRounding(prev, cur, cmp)) {
        problems.push({ index: i, uncheckable: true, reason: 'its decimals are close enough that this may only be rounding' });
        prevIdx = i; continue;
      }
      const witness = cmp.prev.kind === 'one' ? cmp.prev.value : (cmp.cur.kind === 'one' ? cmp.cur.value : null);
      return {
        verdict: 'break', index: i, uncheckable: false, prevIndex: prevIdx,
        prev: { text: textOf(lines[prevIdx]), solution: cmp.prev, substitute: witness ? substitute(prev, witness) : null },
        cur: { text: textOf(lines[i]), solution: cmp.cur, substitute: witness ? substitute(cur, witness) : null },
        witness, problems,
      };
    }
    prevIdx = i;
  }
  return { verdict: problems.length ? 'partial' : 'clean', index: -1, uncheckable: false, problems, parsed, notes };
}

// A line is a step when the checker can compare it with the step above:
// not a heading, and not a statement that is true for every value (a check).
export function isStep(text) {
  if (isNote(text)) return false;
  const p = parseLine(text);
  if (!p.ok) return true;                 // unreadable arithmetic is still a step, just an unchecked one
  return !(p.a.n === 0 && p.b.n === 0);   // "15 = 15" confirms; it does not advance the working
}

// A line that is words rather than arithmetic (a heading, "solve for x") is not a step.
export function isNote(text) {
  const t = String(text || '');
  if (t.includes('=')) return false;
  return /[a-zA-Z]{2,}/.test(t);
}

// Two lines can disagree by an amount that is smaller than the last decimal place
// either of them was written to. That is rounding, not a broken step, and this
// check must not accuse a student of an error it cannot prove.
function mayBeRounding(prev, cur, cmp) {
  if (cmp.prev.kind !== 'one' || cmp.cur.kind !== 'one') return false;
  const places = [prev.places, cur.places].filter(p => typeof p === 'number' && p > 0);
  if (!places.length) return false;                       // no decimal point on either line: nothing to allow for
  const tol = Math.pow(10, -Math.min(...places));
  const gap = Math.abs(cmp.prev.value.n / cmp.prev.value.d - cmp.cur.value.n / cmp.cur.value.d);
  return gap <= tol;
}

const textOf = l => (typeof l === 'string' ? l : l.text);

// The line code can prove, from the last good line: the solution written out.
export function correctionFor(prevLine, variable) {
  const p = parseLine(prevLine);
  const s = solutionOf(p);
  if (!s || s.kind !== 'one') return null;
  const v = variable || p.variable || 'x';
  return { variable: v, value: s.value, text: `${v} = ${fText(s.value)}`, numeric: fNum(s.value) };
}

// Does a proposed corrected line have the same solution as the line above it?
export function verifyCorrection(prevLine, candidateLine) {
  const prev = parseLine(prevLine), cand = parseLine(candidateLine);
  if (!prev.ok || !cand.ok) return { ok: false, reason: (!cand.ok ? cand.reason : prev.reason) };
  const cmp = sameSolution(prev, cand);
  return { ok: cmp.checkable && cmp.same, detail: cmp };
}
