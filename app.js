import { findFirstBreak, correctionFor, verifyCorrection, parseLine, substitute, fText, isStep } from './lib/linear.js';

const $ = s => document.querySelector(s);
const MAX_EDGE = 1400;
const QUALITY = 0.82;

const state = { dataUrl: null, base64: null, mimeType: 'image/jpeg', width: 0, height: 0, lines: [], analysis: null, board: null, checked: false };
let editTimer = null;

/* ---------- tabs ---------- */
function setTab(n) {
  for (const i of [1, 2, 3]) {
    const el = $('#tab' + i);
    el.classList.toggle('is-current', i === n);
    el.classList.toggle('is-done', i < n);
  }
}

/* ---------- image in ---------- */
function readFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('That file could not be opened.'));
    fr.readAsDataURL(file);
  });
}

async function shrink(dataUrl) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('That photo could not be read. A JPEG or PNG works best; if you photographed in HEIC, share it as a JPEG.'));
    i.src = dataUrl;
  });
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const out = canvas.toDataURL('image/jpeg', QUALITY);
  return { dataUrl: out, base64: out.split(',')[1], width: w, height: h, shrunk: scale < 1 };
}

async function acceptImage(dataUrl, sourceLabel) {
  try {
    $('#readError').hidden = true;
    const small = await shrink(dataUrl);
    state.dataUrl = small.dataUrl; state.base64 = small.base64; state.mimeType = 'image/jpeg';
    state.width = small.width; state.height = small.height;
    $('#paper').src = small.dataUrl;
    $('#shot').hidden = false;
    $('#drop').hidden = true;
    $('#shotCaption').textContent = sourceLabel + ((small.shrunk ? ` · shrunk to ${small.width}×${small.height} in your browser` : ''));
    $('#paneIdle').hidden = true;
    $('#paneVerdict').hidden = true;
    $('#paneReading').hidden = false;
    $('#lineList').innerHTML = '<li class="waiting">Reading the handwriting…</li>';
    setTab(1);
    hideCircle();
    await analyse();
  } catch (err) {
    showReadError(err.message);
  }
}

function showReadError(msg) {
  const box = $('#readError');
  box.hidden = false;
  box.textContent = msg;
}

/* ---------- the one call to the model ---------- */
async function analyse() {
  $('#checkBtn').disabled = true;
  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: state.base64, mimeType: state.mimeType, width: state.width, height: state.height }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `The reading service answered ${res.status}.`);
    if (!data.lines || !data.lines.length) {
      $('#lineList').innerHTML = '';
      throw new Error('I could not find a line of writing in that photo. Try a closer photo of just the working, in good light.');
    }
    state.analysis = data;
    state.lines = data.lines.map(l => ({ text: l.text, readable: l.readable !== false, box: l.box }));
    renderLines();
    setTab(2);
    runCheck();            // the reading is shown and editable; the verdict appears beside it
  } catch (err) {
    $('#lineList').innerHTML = '';
    showReadError(err.message);
  } finally {
    $('#checkBtn').disabled = false;
  }
}

// A heading is not a step. Numbers count only the lines the checker will actually
// treat as equations, so the number on screen matches the number in the verdict,
// on the photo's caption and on the whiteboard.
function stepNumbers() {
  const out = [];
  let n = 0;
  for (const line of state.lines) out.push(isStep(line.text) ? ++n : null);
  return out;
}
function previousStep(i) {
  for (let j = i - 1; j >= 0; j--) if (isStep(state.lines[j].text)) return j;
  return -1;
}

function renderLines() {
  const list = $('#lineList');
  list.innerHTML = '';
  const nums = stepNumbers();
  state.lines.forEach((line, i) => {
    const li = document.createElement('li');
    const note = nums[i] === null;
    li.className = 'line' + (note ? ' context' : '');
    const n = document.createElement('span'); n.className = 'n';
    n.textContent = note ? '·' : String(nums[i]);
    if (note) n.title = 'A heading, not a step: it is not numbered and not checked';
    const input = document.createElement('input');
    input.type = 'text'; input.value = line.text; input.spellcheck = false;
    input.setAttribute('aria-label', note ? 'A heading, not a step' : `Line ${nums[i]}, as read from your photo`);
    input.addEventListener('input', () => {
      state.lines[i].text = input.value;
      li.classList.remove('flagged');
      clearTimeout(editTimer);
      editTimer = setTimeout(() => { if (state.checked) runCheck(); }, 350);
    });
    li.append(n, input);
    if (!line.readable) {
      const flag = document.createElement('span');
      flag.className = 'flag';
      flag.textContent = 'unclear in the photo — check this one';
      li.append(flag);
      li.classList.add('flagged');
    }
    list.append(li);
  });
  const steps = nums.filter(v => v !== null).length;
  $('#readingHead').textContent = 'This is what I read';
  $('#readingNote').textContent = `${steps} line${steps === 1 ? '' : 's'} of working${steps === state.lines.length ? '' : ` and ${state.lines.length - steps} heading${state.lines.length - steps === 1 ? '' : 's'}`}. Fix anything I got wrong. The check below reads these lines, not the photo, and updates as you type.`;
  $('#readError').hidden = true;
}

/* ---------- the check ---------- */
function runCheck() {
  state.checked = true;
  const texts = state.lines.map(l => l.text.trim()).filter(Boolean);
  const result = findFirstBreak(texts);
  renderVerdict(result, texts);
  $('#checkBtn').textContent = 'Check again';
  setTab(result.verdict === 'break' ? 3 : 2);
  if (result.verdict === 'break') drawBreak(result, texts);
  else {
    hideCircle();
    clearBoard();
    $('#shotCaption').textContent = result.verdict === 'partial'
      ? 'Nothing is circled: the check could not test every line.'
      : 'Nothing is circled: every line follows from the one above it.';
  }
}

function renderVerdict(result, texts) {
  const v = $('#verdict');
  $('#paneReading').hidden = false;
  $('#paneVerdict').hidden = false;
  v.innerHTML = '';

  if (result.verdict === 'break') {
    const nums = stepNumbers();
    const prevArray = result.prevIndex ?? previousStep(result.index);
    const badIdx = nums[result.index];            // the number the student would count to
    const prevIdx = prevArray >= 0 ? nums[prevArray] : 0;
    const card = el('div', 'card bad');
    card.append(
      el('p', 'kicker', 'The check proved a break'),
      el('h2', '', `Line ${badIdx} does not follow from line ${prevIdx}.`),
    );
    const proof = el('div', 'proof');
    proof.innerHTML = `
      <div class="prow"><span class="lbl">Line ${prevIdx}</span><code>${esc(result.prev.text)}</code><span class="sol">only ${esc(solutionWords(result.prev.solution))} works</span></div>
      <div class="prow"><span class="lbl">Line ${badIdx}</span><code>${esc(result.cur.text)}</code><span class="sol">only ${esc(solutionWords(result.cur.solution))} works</span></div>`;
    if (result.witness && result.prev.substitute && result.cur.substitute) {
      const w = fText(result.witness);
      proof.innerHTML += `
        <p class="sub">Put the value from line ${prevIdx}, ${esc(varName(texts, prevIdx))} = ${esc(w)}, into both lines:</p>
        <div class="subrow"><code>${esc(result.prev.text)}</code> → ${esc(equationCheck(result.prev.substitute))} <b class="ok">holds</b></div>
        <div class="subrow"><code>${esc(result.cur.text)}</code> → ${esc(equationCheck(result.cur.substitute))} <b class="no">does not hold</b></div>`;
    }
    card.append(proof);

    const corr = correctionFor(result.prev.text, variableOf(texts[prevIdx]));
    if (corr) {
      const verified = verifyCorrection(result.prev.text, corr.text);
      const fix = el('div', 'fix');
      fix.append(el('p', 'kicker', 'The line code can prove'));
      fix.append(el('p', 'bigfix', `${corr.variable} = ${fText(corr.value)}`));
      fix.append(el('p', 'muted', verified.ok
        ? `This satisfies line ${prevIdx}, so it is the value that line was pointing at. The board beside you draws it.`
        : 'The check could not confirm its own correction, so it is not shown on the board.'));
      card.append(fix);
      state.board = { prevText: result.prev.text, correction: corr, badText: result.cur.text, badIdx, prevIdx };
    }

    if (state.analysis && state.analysis.hypothesis) {
      const h = el('div', 'hypothesis');
      h.append(el('p', 'kicker', 'A guess, not a finding'));
      h.append(el('p', '', `The model's guess at the kind of slip: “${state.analysis.hypothesis}”`));
      h.append(el('p', 'muted', 'It did not decide anything. The two lines above are what decided.'));
      card.append(h);
    }
    v.append(card);
    drawBoard();
  } else if (result.verdict === 'partial') {
    const card = el('div', 'card unknown');
    card.append(el('p', 'kicker', 'The check could not test everything'));
    card.append(el('h2', '', 'It found no break, and it also could not check some lines.'));
    const ul = el('ul', 'probs');
    for (const p of result.problems) {
      ul.append(el('li', '', `Line ${p.index + 1}: ${p.reason}.`));
    }
    card.append(ul);
    card.append(el('p', 'muted', 'This is not a pass. Lines it could not read are lines it cannot vouch for. Fix the wording above and check again, or work those lines out by hand.'));
    v.append(card);
  } else {
    const card = el('div', 'card good');
    card.append(el('p', 'kicker', 'The check proved nothing wrong'));
    card.append(el('h2', '', 'Every line follows from the one above it.'));
    card.append(el('p', '', 'The same value satisfies each consecutive pair. That is all this proves: the steps hang together. It does not prove the answer is right, and it is not a mark.'));
    v.append(card);
  }
  const badge = el('p', 'scope muted', 'Scope: one-variable linear equations. Anything else is reported as unchecked rather than guessed at.');
  v.append(badge);
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function solutionWords(sol) {
  if (!sol) return 'a value this check cannot pin down';
  if (sol.kind === 'any') return 'any value';
  if (sol.kind === 'none') return 'no value';
  return `${fText(sol.value)}`;
}
function equationCheck(sub) {
  const l = fText(sub.left), r = fText(sub.right);
  return `${l} ${sub.equal ? '=' : '≠'} ${r}`;
}
function varName(texts, i) {
  const p = parseLine(texts[i]);
  return (p.ok && p.variable) || 'x';
}
function variableOf(t) { const p = parseLine(t); return (p.ok && p.variable) || 'x'; }

/* ---------- the circle on their own paper ---------- */
function hideCircle() {
  const c = $('#circle');
  c.style.transition = 'none';
  c.style.opacity = '0';
  c.setAttribute('stroke-dashoffset', '1');
}
function drawBreak(result, texts) {
  const box = state.lines[result.index]?.box;
  const c = $('#circle');
  if (!box) { hideCircle(); $('#shotCaption').textContent = 'No position came back for that line, so nothing is circled on the photo.'; return; }
  const padX = 0.02, padY = 0.012;
  const [x0, y0, x1, y1] = box;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  c.setAttribute('cx', cx); c.setAttribute('cy', cy);
  c.setAttribute('rx', Math.max((x1 - x0) / 2 + padX, 0.04));
  c.setAttribute('ry', Math.max((y1 - y0) / 2 + padY, 0.022));
  c.setAttribute('transform', `rotate(-1.5 ${cx} ${cy})`);
  c.setAttribute('stroke-dashoffset', '1');
  c.style.transition = 'none';
  c.style.opacity = '1';
  requestAnimationFrame(() => {
    c.style.transition = 'stroke-dashoffset 900ms ease-out';
    c.setAttribute('stroke-dashoffset', '0');
  });
  $('#shotCaption').textContent = `Circled on your photo: line ${stepNumbers()[result.index]}.`;
}

/* ---------- the whiteboard ---------- */
function lessonFor(board) {
  const prev = board.prevText;
  const fix = `${board.correction.variable} = ${fText(board.correction.value)}`;
  const v = board.correction.variable;
  const numeric = fText(board.correction.value);
  const steps = [
    {
      id: 's1', title: 'The line before', say: 'Start from the last line that was sound.',
      ops: [
        { op: 'write', id: 'l1', x: 140, y: 190, text: 'your line ' + board.prevIdx, size: 32, color: 'gray' },
        { op: 'write', id: 'l2', x: 140, y: 240, text: prev, size: 68 },
      ],
    },
    {
      id: 's2', title: 'The line that did not follow', say: 'This is the line that does not follow from it.',
      ops: [
        { op: 'write', id: 'l3', x: 140, y: 430, text: 'your line ' + board.badIdx, size: 32, color: 'gray' },
        { op: 'write', id: 'l4', x: 140, y: 480, text: board.badText, size: 68, color: 'red' },
        { op: 'ellipse', id: 'e1', cx: 285, cy: 532, rx: 200, ry: 72, rotate: -2, color: 'red', width: 5 },
      ],
    },
    {
      id: 's3', title: 'The value the sound line fixes', say: 'That line has exactly one solution, and code found it.',
      ops: [
        { op: 'write', id: 'l5', x: 930, y: 190, text: 'the witness', size: 32, color: 'gray' },
        { op: 'write', id: 'l6', x: 930, y: 240, text: fix, size: 68, color: 'green', underline: true },
      ],
    },
    {
      id: 's4', title: 'Put it back in', say: 'Substituting it into the sound line makes both sides equal, which is what makes it the value.',
      ops: [
        { op: 'write', id: 'l7', x: 930, y: 430, text: 'put ' + v + ' = ' + numeric, size: 42 },
        { op: 'write', id: 'l8', x: 930, y: 500, text: 'into ' + prev, size: 42 },
        { op: 'write', id: 'l9', x: 930, y: 600, text: 'both sides agree', size: 42, color: 'green' },
      ],
    },
  ];
  return { title: 'Where it breaks', question: '', steps };
}

function clearBoard() {
  state.board = null;
  const wrap = $('#boardwrap');
  wrap.hidden = true;
  const win = $('#board').contentWindow;
  if (win && win.__ready) win.postMessage({ type: 'ffs-lesson', lesson: { steps: [] }, clear: true }, '*');
}

function drawBoard() {
  if (!state.board) return;
  const wrap = $('#boardwrap');
  wrap.hidden = false;
  const frame = $('#board');
  const lesson = lessonFor(state.board);
  const send = (tries = 0) => {
    const win = frame.contentWindow;
    if (win && win.__ready) { win.postMessage({ type: 'ffs-lesson', lesson, speed: 2 }, '*'); return; }
    if (tries < 60) setTimeout(() => send(tries + 1), 150);
  };
  send();
  requestAnimationFrame(() => wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

/* ---------- wiring ---------- */
$('#drop').addEventListener('click', () => $('#file').click());
$('#drop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });
$('#file').addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  try { acceptImage(await readFile(f), f.name); } catch (err) { showReadError(err.message); }
});
$('#sampleBtn').addEventListener('click', async e => {
  e.stopPropagation();
  try {
    const r = await fetch('samples/wrong-working.jpg');
    if (!r.ok) throw new Error('The sample could not be loaded.');
    const blob = await r.blob();
    acceptImage(await readFile(blob), 'Sample page');
  } catch (err) { showReadError(err.message); }
});
$('#checkBtn').addEventListener('click', runCheck);
$('#editBtn')?.addEventListener('click', () => { $('#paneVerdict').hidden = true; $('#paneReading').hidden = false; setTab(2); });
$('#againBtn').addEventListener('click', () => location.reload());
$('#restartBtn').addEventListener('click', () => location.reload());
