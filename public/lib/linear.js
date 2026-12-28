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
  [/\u221a/g, 'sqrt'], [/[,\s]+$/g, ''],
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
      // "2.x" could be question 2, or 2 times x. Refuse it rather than guess.
      if (s[j - 1] === '.' && /[0-9a-zA-Z(]/.test(s.slice(j).trim()[0] ?? '')) return { error: 'a dot that could be a question number' };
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
// Where the bracket opened at pos is closed.
function closing(tk, pos) {
  let depth = 0;
  for (let i = pos; i < tk.length; i++) {
    if (tk[i].t === '(') depth += 1;
    else if (tk[i].t === ')' && --depth === 0) return i;
  }
  return -1;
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
    // 12/(2)(3) could be 12/6 or 6 times 3. The same rule: refuse it.
    if (op === '/' && tk[pos + 1]?.t === '(' && right.pos !== closing(tk, pos + 1) + 1) {
      return { error: 'a division that could be read two ways, such as 12/(2)(3)' };
    }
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
    // A number straight after a letter is refused too: "x3" is a misread, not 3x.
    let lastType = tok.t === '(' ? ')' : tok.t;
    while (tk[p] && (tk[p].t === 'num' || tk[p].t === 'var' || tk[p].t === '(')) {
      if (lastType === 'num' && tk[p].t === 'num') return { error: 'two numbers side by side, which could be one number misread' };
      if ((lastType === 'var' || lastType === ')') && tk[p].t === 'num') return { error: 'a number straight after a letter, which could be a misread' };
      lastType = tk[p].t;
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
  try {
    const p = parseLineInner(text);
    // Whether a tight trailing fragment is a margin note or part of the sum is a guess, so the
    // line keeps both readings and walk() refuses to decide a pair that depends on the guess.
    if (p.ok) {
      const asWritten = clean(text, false);
      if (asWritten !== clean(text, true)) {
        const alt = parseLineInner(asWritten, false);
        if (alt.ok) p.asWritten = alt;
      }
    }
    return p;
  }
  catch (e) { if (e instanceof TooBig) return { ok: false, reason: 'its numbers are too large for this check to stay exact' }; throw e; }
}
// An arrow before the line, a tick after it, or a bracketed aside in the margin: none of
// these is part of the equation, and all of them used to change what the line said.
// "2. " needs its space, or 2.5x would lose its 2. "(2)" needs one too, or (2)x would lose its factor.
const LEAD = /^\s*(?:(?:q|question)\s*\.?\s*\d{1,3}[a-h]?\s*(?:[).:]\s*|\s)|\d{1,3}\.\s+|\d{1,3}[a-h]?\)\s*|\(\d{1,3}[a-h]?\)\s+(?![+*\/=])|\(?(?:[a-h]|i{1,3}|iv|vi{0,3})\)\s*(?![+*\/=])|(?:=>|⇒|→|∴)\s*)+/i;
export const withoutLead = text => String(text ?? '').replace(LEAD, '').trim();
function clean(raw, notes = true) {
  let t = withoutLead(raw);
  t = t.replace(/^(?:=>|->|→|⇒|∴)\s*/, '');
  t = t.replace(/[\s.,;]*[✓✔√]+\s*$/, '');
  // A note written the way a student writes one: the operator sits against its number, "9 +3".
  // Arithmetic written out has a space on both sides ("3 + 5"), so the two are distinguishable.
  const noteCut = t.replace(COMPACT_TAIL, '').trim();
  if (notes && noteCut.split('=').length === 2 && noteCut.split('=')[1].trim()) t = noteCut;
  return t.replace(ASIDE, '$1').trim();
}
// The note must follow an operand, not the equals sign: "= -4" is arithmetic, "12 /4" is a note.
const COMPACT_TAIL = /(?<=[0-9)])[ \t]+[+\-\u00d7*\u00f7\/]\d+(?:[.,]\d+)?\s*$/;
// A side note needs a gap before it and no operator: "11 (-3)" is a note, "3(5)" and "10 - (-3)" are sums.
const ASIDE = /(=.*[^\s+\-*\/=(×÷·−–—])\s+(?:[-–—]{2,}\s*)?\([^()=a-zA-Z]*\)\s*$/;

// A margin note without brackets: a trailing operator and number, separated from the sum, as in
// "4x = 12 /4" or "4x - 3 = 9 +3". Returns the line with the fragment set aside.

// The other honest ways to read a line whose label or side note could be part of the sum.
function otherReadings(text, same) {
  const t = String(text ?? ''), out = [];
  if (ASIDE.test(t)) out.push(t.replace(/\s+\(([^()]*)\)\s*$/, '($1)'));          // 4 (3) as 4 times 3
  if (/^\s*\(\d{1,3}\)\s+/.test(t)) out.push(t.replace(/\)\s+/, ')'));          // (2) x as 2 times x
  if (!same && /^\s*[1-9]\d?\.\d/.test(t)) out.push(t.replace(/^\s*\d{1,2}\./, ''));   // 1.3x as question 1, 3x
  return out.map(parseLine).filter(p => p.ok);
}
// Is the verdict only as good as our choice of reading? Then it is not proved.
function readingDecides(prevText, curText, prev, cur, same) {
  const signedNote = t => /\(\s*[-+−÷×*\/][^()]*\)\s*$/.test(t);              // "(-3)": plainly a working note
  const ps = [prev, ...otherReadings(prevText, same)], cs = [cur, ...otherReadings(curText, same)];
  if (same && (signedNote(prevText) || signedNote(curText))) return false;
  return ps.some(p => cs.some(c => { const r = sameSolution(p, c); return r.checkable && r.same !== same; }));
}
function parseLineInner(text, notes = true) {
  let raw = clean(text, notes);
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
    if (t.error) return { ok: false, reason: `it contains ${t.error}, which I cannot read as arithmetic` };
    if (!t.tokens.length) return { ok: false, reason: 'one side of the "=" is empty' };
    for (const tok of t.tokens) if (tok.t === 'num') places = places === null ? tok.places : Math.min(places, tok.places);
    const r = parseExpr(t.tokens, 0, vars);
    if (r.error) return { ok: false, reason: r.error };
    if (r.pos !== t.tokens.length) return { ok: false, reason: 'there is something on this line I cannot read as arithmetic' };
    sides.push(r.value);
  }
  if (vars.size > 1) return { ok: false, reason: `it uses more than one letter (${[...vars].join(', ')}), so it is not a one-variable equation` };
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
// The whole page, line by line, in the order a reader would go down it.
// Every line gets a verdict; the first break is reported separately.
export function walk(lines, resolved = null) {
  const parsed = resolved ? resolved.map((p, i) => p ?? parseAny(lines[i])) : lines.map(l => parseAny(l));
  const kinds = lines.map(l => (l && typeof l === 'object' && l.readable === false && !String(l.text ?? '').trim()
    ? 'unreadable'
    : kindOf(textOf(l))));
  const notes = kinds.map(k => k === 'note' || k === 'check' || k === 'identity');   // context, not working
  const results = [];
  const problems = [];
  let prevIdx = -1, bad = -1, breakInfo = null;
  const noteCount = parsed.filter(p => p && p.asWritten).length;

  // One reading per line, decided once for the whole page. A tight trailing fragment may be a
  // margin note or part of the sum; when several lines carry one, the page itself says which
  // reading it was, by which combination makes the working hold together. Exactly one: use it.
  // None, or more than one: refuse, because the answer would be a guess.
  if (!resolved && noteCount >= 2) {
    const at = parsed.map((p, i) => (p && p.asWritten ? i : -1)).filter(i => i >= 0);
    const why = 'a number at the end of a line could be a margin note or part of the sum';
    if (at.length > 6) return refuseFrom(walk(lines, parsed), at[0], why);
    let holds = 0, chosen = null;
    for (let mask = 0; mask < (1 << at.length); mask++) {
      const pick = parsed.slice();
      at.forEach((idx, k) => { if (mask & (1 << k)) pick[idx] = parsed[idx].asWritten; });
      const r = walk(lines, pick);
      if (r.bad < 0) { holds += 1; chosen = pick; }
    }
    if (holds === 1) return walk(lines, chosen);
    return refuseFrom(walk(lines, parsed), at[0], why);
  }

  for (let i = 0; i < parsed.length; i++) {
    if (kinds[i] === 'fragment' || kinds[i] === 'falsecheck') {
      // Arithmetic that is not a whole equation is reported, never quietly skipped. It is not
      // a step, so the next step is still compared with the last real one.
      const above = prevIdx >= 0 ? solutionOf(parsed[prevIdx]) : null;
      const why = kinds[i] === 'falsecheck' && above?.kind === 'none'
        ? 'no value satisfies the line above it either, so there is no number to test'
        : kinds[i] === 'falsecheck'
        ? 'it is a check that does not come out true, so I could not tell which line is wrong'
        : 'it is not a whole equation, so I could not check it';
      results.push({ line: i + 1, from: 0, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      continue;
    }
    if (notes[i]) { results.push({ line: i + 1, from: 0, verdict: 'note' }); continue; }
    let cur = parsed[i];
    if (!cur.ok) {
      results.push({ line: i + 1, from: prevIdx + 1, verdict: 'unchecked', why: cur.reason });
      problems.push({ index: i, uncheckable: true, reason: cur.reason });
      prevIdx = i; continue;
    }
    if (prevIdx < 0) { results.push({ line: i + 1, from: 0, verdict: 'start' }); prevIdx = i; continue; }

    let prev = parsed[prevIdx];
    const base = { line: i + 1, from: prevIdx + 1 };
    try {
    if (!prev.ok) {
      const why = `the line above it could not be checked`;
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i; continue;
    }
    if (prev.variable && cur.variable && prev.variable !== cur.variable) {
      const why = `it uses "${cur.variable}" where the line above uses "${prev.variable}"`;
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i; continue;
    }
    const prevSol = solutionOf(prev);
    if (prevSol && prevSol.kind === 'none') {
      const why = 'no value satisfies the line above it, so there is nothing to put into this one';
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i; continue;
    }
    const curSol = solutionOf(cur);
    if (curSol && curSol.kind === 'any') {
      const why = 'it is true for every value, so it does not say what the letter is';
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i; continue;
    }
    // One reading per line, chosen once in parseLine before any pair is compared: a line that
    // parses as written is used as written, and a tight trailing fragment ("9 +3", "12 /4") was
    // already set aside by the parser's own note rule. Nothing here re-reads a line to make the
    // pair agree, so a line cannot mean one thing against the line above and another below.
    const cmp = sameSolution(prev, cur);
    // Where exactly one of the two lines carries a tight fragment, the verdict is a guess about
    // that fragment. Do not decide: say so, and let the reader tap the line to correct it.
    const guessOnly = (() => {
      const one = prev.asWritten, two = cur.asWritten;
      // Only when this is the one line in the working whose fragment is a guess. When several
      // lines carry a tight fragment, the notes are the student's habit and the chain decides.
      if (resolved || noteCount !== 1 || !!one === !!two || !cmp.checkable) return false;
      const r = one ? sameSolution(one, cur) : sameSolution(prev, two);
      return r.checkable && r.same !== cmp.same;
    })();
    if (guessOnly) {
      const why = cur.asWritten
        ? 'a number at the end of a line could be a margin note or part of the sum'
        : 'the line above ends with a number that could be a margin note or part of the sum';
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i; continue;
    }
    if (!cmp.checkable) {
      results.push({ ...base, verdict: 'unchecked', why: cmp.reason });
      problems.push({ index: i, uncheckable: true, reason: cmp.reason });
      prevIdx = i; continue;
    }
    // If the verdict depends on which honest reading of a bracketed note we chose, it is not proved.
    if (readingDecides(textOf(lines[prevIdx]), textOf(lines[i]), prev, cur, cmp.same)) {
      const why = 'a number at the edge of the line could be a label, a side note or part of the sum';
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i; continue;
    }
    const witness = cmp.prev.kind === 'one' ? cmp.prev.value : (cmp.cur.kind === 'one' ? cmp.cur.value : null);
    const before = witness ? substitute(prev, witness) : null;
    const after = witness ? substitute(cur, witness) : null;
    const name = prev.variable || cur.variable || 'x';
    if (!cmp.same) {
      if (mayBeRounding(prev, cur, cmp, textOf(lines[i]))) {
        const why = 'its decimals are close enough that this may only be rounding';
        results.push({ ...base, verdict: 'unchecked', why });
        problems.push({ index: i, uncheckable: true, reason: why });
        prevIdx = i; continue;
      }
      results.push({ ...base, verdict: 'wrong', name, value: witness, before, after, prev: prev, cur: cur });
      if (bad < 0) {
        bad = i;
        breakInfo = {
          index: i, prevIndex: prevIdx,
          prev: { text: textOf(lines[prevIdx]), solution: cmp.prev, substitute: before },
          cur: { text: textOf(lines[i]), solution: cmp.cur, substitute: after },
          witness,
        };
      }
      prevIdx = i; continue;
    }
    results.push({ ...base, verdict: 'agrees', name, value: witness, before, after });
    prevIdx = i;
    } catch (e) {
      // The lines parse, but comparing them needs numbers too big to hold exactly.
      if (!(e instanceof TooBig)) throw e;
      const why = 'its numbers are too large for this check to stay exact';
      results.push({ ...base, verdict: 'unchecked', why });
      problems.push({ index: i, uncheckable: true, reason: why });
      prevIdx = i;
    }
  }

  return { results, bad, breakInfo, problems, parsed, notes };
}

// Refuse a page whose reading is a guess: from the first guessed line down, nothing is decided.
function refuseFrom(r, from, why) {
  const results = r.results.map(x => (x.line - 1 >= from && ['agrees', 'wrong', 'start'].includes(x.verdict)
    ? { line: x.line, from: x.from, verdict: 'unchecked', why }
    : x));
  return { ...r, results, bad: -1, breakInfo: null, problems: [...(r.problems || []), { index: from, uncheckable: true, reason: why }] };
}

// A line is unreadable when the page says so, not only when the text looks odd.
function parseAny(l) {
  const text = textOf(l);
  if (l && typeof l === 'object' && l.readable === false) {
    return { ok: false, reason: 'the handwriting could not be read' };
  }
  return parseLine(text);
}

export function findFirstBreak(lines) {
  const w = walk(lines);
  if (w.bad >= 0) return { verdict: 'break', uncheckable: false, problems: w.problems, ...w.breakInfo };
  return { verdict: w.problems.length ? 'partial' : 'clean', index: -1, uncheckable: false, problems: w.problems, parsed: w.parsed, notes: w.notes };
}

// A line is a step when the checker can compare it with the step above:
// not a heading, and not a statement that is true for every value (a check).
export function isStep(text) {
  // A line the reader could not make out is still a line of working: it is numbered and reported,
  // never silently dropped, or the step either side of it would be judged across a gap.
  if (text && typeof text === 'object' && text.readable === false && !String(text.text ?? '').trim()) return true;
  const k = kindOf(text);
  return k === 'step' || k === 'unreadable';
}

// What a line is. One place decides, so the numbering, the checker and the page agree.
//  step        an equation in the letter: the checker compares it with the step above
//  unreadable  equation-shaped but not parseable: still numbered, and reported as unchecked
//  check       no letter and it adds up: it confirms the step above, so it is context
//  falsecheck  no letter and it does not add up: reported, because it cannot be passed over
//  fragment    arithmetic that is not a whole equation, such as "x - 6"
//  note        words, or a bare number such as a "-3 -3" side note
export function kindOf(text) {
  const t = typeof text === 'string' ? text : String(text?.text ?? '');
  if (!t.includes('=')) {
    if (isNote(t)) return 'note';
    return /[a-zA-Z]/.test(t) ? 'fragment' : 'note';
  }
  if (isLabelledCheck(t)) return 'check';
  const p = parseLine(t);
  if (!p.ok) return 'unreadable';
  if (p.variable) {
    // "2(x+1) = 2x + 2" is true whatever x is: it restates the line above, it does not advance.
    return isZero(p.a.n) && isZero(p.b.n) ? 'identity' : 'step';
  }
  return isZero(p.a.n) && isZero(p.b.n) ? 'check' : 'falsecheck';
}

const LABEL = /^[A-Za-z][A-Za-z .'-]{0,24}:\s*/;
const isZero = v => v === 0 || v === 0n;
function isLabelledCheck(t) {
  if (!LABEL.test(t)) return false;
  const p = parseLine(t);
  return p.ok && isZero(p.a.n) && isZero(p.b.n);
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
// Would nudging one decimal on this line by a single unit in its last place explain the gap?
// A rounded answer has to be allowed for, or the page accuses a student of rounding correctly.
function oneDecimalExplainsIt(text, cur, root) {
  const miss = p => fAdd(fMul(p.a, root), p.b);
  const off = miss(cur);
  for (const m of String(text).matchAll(/\d*\.\d+/g)) {
    const places = m[0].split('.')[1].length;
    const up = (Number(m[0].replace('.', '')) + 1).toString().padStart(places + 1, '0');
    const nudged = parseLine(`${text.slice(0, m.index)}${up.slice(0, -places)}.${up.slice(-places)}${text.slice(m.index + m[0].length)}`);
    if (!nudged.ok) continue;
    const moved = fSub(miss(nudged), off);
    if (fIsZero(moved)) continue;
    const units = fDiv(off, moved);
    if (units.d !== 1 && Math.abs(units.n) < units.d) return true;
  }
  return false;
}

function mayBeRounding(prev, cur, cmp, curText = '') {
  if (cmp.prev.kind === 'one' && oneDecimalExplainsIt(curText, cur, cmp.prev.value)) return true;
  if (cmp.prev.kind !== 'one' || cmp.cur.kind !== 'one') return false;
  const places = [prev.places, cur.places].filter(p => typeof p === 'number' && p > 0);
  if (!places.length) return false;                       // no decimal point on either line: nothing to allow for
  const tol = Math.pow(10, -Math.min(...places));
  const root = cmp.prev.value.n / cmp.prev.value.d;
  const scaled = root * Math.pow(10, Math.min(...places));
  const exactAtThatPrecision = Math.abs(scaled - Math.round(scaled)) < 1e-9;
  if (exactAtThatPrecision) return false;              // 3.6 written to one place is not a rounding of 3.5
  const gap = Math.abs(root - cmp.cur.value.n / cmp.cur.value.d);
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

// ---------- the correction, worked out from the last line that was sound ----------
// A student needs the step, not only the answer, so the working is rebuilt from the
// line above: fractions cleared, letters on one side, numbers on the other, then the value.
// Every line offered here is put through the same check as the student's own lines.
function sideText(side, x) {
  if (fIsZero(side.a)) return fText(side.b);
  const neg = side.a.n < 0;
  const k = neg ? { n: -side.a.n, d: side.a.d } : side.a;
  const coef = k.n === 1 && k.d === 1 ? '' : fText(k);
  const head = `${neg ? '-' : ''}${coef}${x}`;
  if (fIsZero(side.b)) return head;
  const m = side.b.n < 0 ? { n: -side.b.n, d: side.b.d } : side.b;
  return `${head} ${side.b.n < 0 ? '-' : '+'} ${fText(m)}`;
}
const lineText = (l, r, x) => `${sideText(l, x)} = ${sideText(r, x)}`;

export function correctFrom(prevLineText) {
  const p = parseLine(prevLineText);
  if (!p.ok) return [];
  const x = p.variable || 'x';
  const s = solutionOf(p);
  if (!s) return [];
  if (s.kind === 'any') return [`true for every ${x}`];
  if (s.kind === 'none') return [];
  let left = p.left, right = p.right;
  const out = [];
  const lcm = [left.a, left.b, right.a, right.b].reduce((m, f) => (m / gcd(m, f.d)) * f.d, 1);
  if (lcm > 1) {
    left = { a: fMul(left.a, frac(lcm)), b: fMul(left.b, frac(lcm)) };
    right = { a: fMul(right.a, frac(lcm)), b: fMul(right.b, frac(lcm)) };
  }
  out.push(lineText(left, right, x));                       // fractions and brackets cleared
  const a = fSub(left.a, right.a), b = fSub(right.b, left.b);
  if (a.n < 0 && !fIsZero(right.a)) out.push(lineText({ a: frac(0), b: { n: -b.n, d: b.d } }, { a: { n: -a.n, d: a.d }, b: frac(0) }, x));
  else out.push(lineText({ a, b: frac(0) }, { a: frac(0), b }, x));
  out.push(`${x} = ${fText(s.value)}`);
  const squash = t => String(t).replace(/\s/g, '').replace(/[\u2212\u2013\u2014]/g, '-');
  const keep = out.filter((t, i) => out.indexOf(t) === i && squash(t) !== squash(prevLineText) && verifyCorrection(prevLineText, t).ok);
  return keep.length ? keep : [`${x} = ${fText(s.value)}`];
}
