// Interface only. checker.js decides the verdict; this file shows it.
import { checkWorking, show, isStep, advice, label } from './checker.js';
import { setBoard, play } from './player.js';

const $ = id => document.getElementById(id);
let photo = null;      // {href, w, h}
let currentLines = null;   // the reading on screen, so an edit can be checked again
let editTimer = null;
let turn = 0;          // goes up with every new photo or check, so late replies are dropped

/* ───────── small helpers ───────── */
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
const para = t => el('p', '', t);
// Keep short equations on one line inside a sentence.
const solid = t => t.replace(/ /g, '\u00a0');

function screen(state, { title, body = [], go, alt = false, plate = '' }) {
  document.body.dataset.state = state;
  $('title').textContent = title;
  $('verdict').replaceChildren(...body);
  $('go').textContent = go;
  $('go').disabled = state === 'reading';
  $('alt').hidden = !alt;
  $('plate').textContent = plate;
  $('plate').hidden = !plate;
  $('sample').hidden = state !== 'idle';
  $('privacy').hidden = state !== 'idle';
}
function showReading(lines = []) {
  const rows = lines.length ? lines : [null, null, null, null];
  $('note').hidden = !lines.length;
  let n = 0;
  $('read').replaceChildren(...rows.map((l, i) => {
    const li = el('li'), s = el('span');
    li.dataset.i = i;
    const step = l ? isStep(l) : false;
    if (step) n += 1;
    li.append(el('i', '', step ? n : ''), s);
    if (l) {
      const b = el('b', '', l.text || 'Nothing I could make out');
      b.contentEditable = 'true';                 // 'plaintext-only' is not honoured by older iOS
      b.spellcheck = false;
      b.setAttribute('autocapitalize', 'off');
      b.setAttribute('autocorrect', 'off');
      b.setAttribute('enterkeyhint', 'done');
      // Keep pasted text plain, since the row is a plain text field in disguise.
      b.addEventListener('paste', e => {
        e.preventDefault();
        const t = (e.clipboardData?.getData('text') ?? '').replace(/\s+/g, ' ').trim();
        if (!t) return;
        document.execCommand('insertText', false, t);
        l.text = b.textContent; queueCheck();
      });
      // Enter ends the edit and puts the phone's keyboard away.
      b.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); b.blur(); } });
      b.setAttribute('aria-label', step ? `Line ${n} as read from your photo. You can correct it.` : 'A line of context. You can correct it.');
      b.addEventListener('input', () => {
        l.text = b.textContent.trim();
        l.readable = true;             // the student has read it, so it can be checked now
        if (currentLines) currentLines.hypothesis = '';   // the guess was about the old reading
        queueCheck();
      });
      s.append(b);
      if (!l.readable) s.append(el('small', '', 'My best guess. This line is hard to read.'));
      else if (label(l.text)) s.append(el('small', '', label(l.text)));
    }
    return li;
  }));
}
// An edit can turn a heading into an equation or back, so the numbers and notes are redone.
function renumber() {
  if (!currentLines) return;
  let n = 0;
  for (const li of $('read').children) {
    const l = currentLines[Number(li.dataset.i)];
    if (!l) continue;
    const step = isStep(l);
    if (step) n += 1;
    li.firstChild.textContent = step ? n : '';
    const span = li.lastChild, note = span.querySelector('small');
    const want = !l.readable ? 'My best guess. This line is hard to read.' : label(l.text);
    if (!want && note) note.remove();
    else if (want && !note) span.append(el('small', '', want));
    else if (want && note.textContent !== want) note.textContent = want;
  }
}
function clearResult() { currentLines = null; $('fix').hidden = true; $('how').hidden = false; showReading(); }
// One character fixed by hand is cheaper than a wrong circle, so an edit re-runs the check.
function queueCheck() {
  clearTimeout(editTimer);
  editTimer = setTimeout(() => { if (currentLines) apply(currentLines); }, 350);
}
function apply(lines) {
  drawPhoto();                     // clear the board and any old circle before deciding again
  const checked = checkWorking(lines);
  $('how').hidden = true;
  $('fix').hidden = true;          // the correction belongs only to a proved break
  if (checked.bad >= 0 && checked.second >= 0) twoProblems(lines, checked);
  else if (checked.bad >= 0) proved(lines, checked);
  else if (checked.results.some(r => r.verdict === 'unchecked')) unchecked(lines, checked);
  else sound(checked);
  renumber();                      // the numbers follow the text, not the photo
}

/* ───────── screens ───────── */
function idle(note) {
  photo = null;
  clearResult();
  screen('idle', {
    title: note ?? 'Find the line where your working turned.',
    body: [para(note ? 'Try a JPEG or PNG photo.' : 'Photograph the working you got wrong. Witness finds the first line that doesn’t follow, proves it with a number, and shows you the step that should be there.')],
    go: 'Add a photo',
  });
}
function ready() {
  clearResult();
  drawPhoto();
  screen('ready', { title: 'Is every line in the photo?', body: [para('Check that the writing is sharp and nothing is cut off at the edges.')], go: 'Check my working', alt: true });
}
function trouble(title, text) {
  screen('trouble', { title, body: [para(text)], go: 'Try again', alt: true });
}

/* ───────── getting the photo ───────── */
async function usePhoto(file, run = false) {
  if (!file) return;
  const mine = ++turn;
  try {
    const small = await shrink(file);
    if (mine !== turn) return;
    photo = small;
    if (run) return check();       // the sample is a demonstration: one click to the verdict
    ready();
  } catch {
    if (mine === turn) idle('I couldn’t open that file.');
  }
}
// Redrawing also turns the photo the right way up and drops its hidden data, such as location.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { href: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}
const choose = () => $('file').click();
$('file').onchange = e => { usePhoto(e.target.files[0]); e.target.value = ''; };
$('alt').onclick = choose;
$('sample').onclick = async () => {
  try {
    const r = await fetch('wrong-working.jpg');
    if (!r.ok) throw new Error();
    const blob = await r.blob();
    usePhoto(new File([blob], 'wrong-working.jpg', { type: 'image/jpeg' }), true);
  } catch { idle('The sample could not be loaded.'); }
};
$('go').onclick = () => (['ready', 'trouble'].includes(document.body.dataset.state) ? check() : choose());
document.addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items ?? [])].find(i => i.type.startsWith('image/'));
  if (item) { e.preventDefault(); usePhoto(item.getAsFile()); }
});
document.addEventListener('dragover', e => { e.preventDefault(); $('case').classList.add('over'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('case').classList.remove('over'); });
document.addEventListener('drop', e => { e.preventDefault(); $('case').classList.remove('over'); usePhoto(e.dataTransfer.files[0]); });

/* ───────── checking ───────── */
async function check() {
  const mine = ++turn;
  clearResult();
  drawPhoto();
  screen('reading', { title: 'Reading your handwriting…', body: [para('Every line is being copied out exactly as you wrote it.')], go: 'Checking' });
  try {
    let lines;
    try { lines = await readPhoto(photo.href); }
    catch (e) {
      if (mine === turn) trouble('That didn’t go through.', e?.shown ?? 'I couldn’t reach the server. Check your connection and try again.');
      return;
    }
    if (mine !== turn) return;
    if (!lines.length) { trouble('I couldn’t find any working.', 'Try a closer, brighter photo with the writing filling the frame.'); return; }
    currentLines = lines;
    showReading(lines);
    apply(lines);                               // the verdict comes from the code alone
  } catch (err) {
    // Whatever went wrong, the page must never be left waiting on a reply that will not come.
    if (mine === turn) trouble('Something went wrong on the way.', 'Nothing was changed. Try the photo again, or use a smaller one.');
  }
}
async function readPhoto(href) {
  const r = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // width and height are the size actually sent: the model sometimes answers boxes in
    // pixels, and the server can only turn those into fractions with the real image size.
    body: JSON.stringify({
      image: href.slice(href.indexOf(',') + 1),
      mimeType: 'image/jpeg',
      width: photo.w,
      height: photo.h,
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(data.lines)) throw { shown: data.error ?? 'The server had a problem. Try again.' };
  // The engine gives boxes as fractions of the image; this board is measured in 0..1000.
  // It also gives one hypothesis for the page rather than one per line, so it is carried
  // here and shown against the line that was proved wrong.
  const lines = data.lines.map(l => ({
    text: l.text,
    readable: l.readable !== false,
    box: Array.isArray(l.box) ? [l.box[1] * 1000, l.box[0] * 1000, l.box[3] * 1000, l.box[2] * 1000] : null,
    guess: '',
  }));
  lines.hypothesis = typeof data.hypothesis === 'string' ? data.hypothesis : '';
  return lines;
}
const NEXT = { go: 'Check another photo' };

/* ───────── two problems in one photo ───────── */
function twoProblems(lines, { results, bad }) {
  const r = results[bad];
  screen('break', {
    title: 'This looks like two problems in one photo.',
    body: [
      para(`Line ${r.line} starts again from its own equation, and the lines from there hang together, so I haven’t called it a mistake.`),
      para('I check one equation per photo. Photograph that one on its own and I can check it properly.'),
    ],
    plate: `Line ${r.line} starts a second problem`,
    ...NEXT,
  });
}

/* ───────── a proved break ───────── */
function proved(lines, { results, bad }) {
  const r = results[bad];
  // No substitution, no proof: fall back to the honest "could not check" screen rather than
  // drawing a claim the engine did not make.
  if (!r?.before || !r?.after) return unchecked(lines, { results });
  const value = `${r.name} = ${show(r.value)}`;
  const put = el('p', 'put', 'Put in ');
  put.append(el('b', '', solid(value)));
  const test = el('dl', 'test');
  const row = (no, side, sign, eq) => {
    const sum = `${show(side.left)} ${sign} ${show(side.right)}`;
    const d = el('div', eq.length + sum.length > 27 ? 'long' : '');
    d.append(el('dt', '', `Line ${no}`), el('dd', 'eq', eq), el('dd', 'sum', sum));
    test.append(d);
  };
  row(r.from, r.before, '=', r.prevText);
  row(r.line, r.after, '≠', r.text);
  const body = [put, test, para(`The same number makes line ${r.from} true and line ${r.line} false.`)];
  const earlier = results.slice(0, bad).filter(x => x.verdict === 'unchecked').map(x => x.line);
  if (earlier.length) body.push(para(`I couldn’t check ${list(earlier)}, so there may be an earlier slip there.`));
  const { box } = lines[bad];
  const guess = lines[bad].guess || lines.hypothesis;
  if (guess) body.push(para(`A guess at what happened, not proved: ${guess}`));
  screen('break', { title: `Line ${r.line} does not follow from line ${r.from}.`, body, plate: `Line ${r.line}, tested with ${solid(value)}`, ...NEXT });
  whiteboard(lines, r, bad, results);
  if (box) play([{ op: 'path', id: 'ring', color: 'red', width: 7, d: ring(box) }]);
  else placeLine(lines[bad].text);   // one follow-up for this one line, then the honest message
}
// The model sometimes answers with no usable position for a line. Rather than send the whole
// page again, ask once about the one line that was proved wrong.
async function placeLine(text) {
  const mine = turn;
  let box = null;
  try {
    const r = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'box',
        image: photo.href.slice(photo.href.indexOf(',') + 1),
        mimeType: 'image/jpeg',
        width: photo.w,
        height: photo.h,
        text,
      }),
    });
    const d = await r.json().catch(() => ({}));
    const b = Array.isArray(d.box) && d.box.length === 4 ? d.box : null;
    if (b) box = [b[1] * 1000, b[0] * 1000, b[3] * 1000, b[2] * 1000];
  } catch { box = null; }
  if (mine !== turn) return;                        // another photo arrived while this was out
  if (box) { play([{ op: 'path', id: 'ring', color: 'red', width: 7, d: ring(box) }]); return; }
  $('verdict').append(para('I couldn’t place this line on the photo, so it isn’t circled.'));
}
const list = n => (n.length > 1 ? `lines ${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `line ${n[0]}`);

function whiteboard(lines, r, bad, results) {
  $('fixTitle').textContent = `From line ${r.from}, it goes like this`;
  const heads = el('li', 'heads');
  heads.append(el('span'), el('span', '', 'Your steps'), el('span', '', 'Correction'), el('span', '', 'What to do'));
  // On a phone the table stacks, so the labels sit above it rather than in columns.
  if (matchMedia('(max-width:900px)').matches) heads.style.display = 'block';
  let n = 0;
  const yours = lines.map(l => ({ ...l, no: isStep(l) ? ++n : null })).slice(bad).filter(l => l.readable && l.no);
  // Say a line is fine only when it was actually checked.
  const prev = results?.find(x => x.index === r.prevIndex);
  const fine = prev && prev.verdict === 'agrees' ? 'This line is fine.' : 'I couldn’t check this line.';
  const rows = [[r.from, r.prevText, '', fine]];
  for (let i = 0; i < Math.max(yours.length, r.correction.length); i++) {
    const right = r.correction[i] ?? '';
    rows.push([yours[i]?.no ?? '', yours[i]?.text ?? '', right, right && advice(i ? r.correction[i - 1] : lines[r.prevIndex].text, right)]);
  }
  $('steps').replaceChildren(heads, ...rows.map(([no, mine, right, why], i) => {
    const li = el('li');
    li.style.setProperty('--i', i);
    li.append(el('i', '', no), el('span', 'mine', mine), el('span', 'right', right), el('span', 'why', why));
    return li;
  }));
  $('fix').hidden = false;
}
/* ───────── unchecked, and nothing wrong ───────── */
function unchecked(lines, { results }) {
  const open = results.filter(r => r.verdict === 'unchecked');
  const test = el('dl', 'test');
  for (const r of open.slice(0, 4)) {
    const d = el('div', 'wide'), l = lines[r.index];
    const why = !l.readable ? (l.text ? `Hard to read. I thought it said ${solid(l.text)}, but I’m not sure enough to test it.` : 'Too hard to read.')
      : /^line \d+ before it/.test(r.why) ? `It may well be right, but it depends on line ${r.from}.`
      : `I left it alone because ${r.why}.`;
    d.append(el('dt', '', `Line ${r.line}`), el('dd', '', why));
    test.append(d);
  }
  const fine = results.filter(r => r.verdict === 'agrees').map(r => r.line);
  const body = [para('So I haven’t circled anything. That doesn’t mean there’s a mistake.'), test];
  if (fine.length) body.push(para(`I did check ${list(fine)}, and ${fine.length > 1 ? 'they follow' : 'it follows'} from the line before.`));
  screen('unchecked', { title: open.length > 1 ? 'I couldn’t check every step.' : 'I couldn’t check this step.', body, plate: `${list(open.map(r => r.line)).replace('l', 'L')} not checked`, ...NEXT });
}
function sound({ results }) {
  const ok = results.filter(r => r.verdict === 'agrees'), last = ok.at(-1);
  if (!last) screen('sound', { title: 'There’s nothing for me to compare.', body: [para('I need at least two equations, one under the other, before I can check a step. What I read is listed below, so you can see what I made of the page.')], ...NEXT });
  else screen('sound', { title: 'Every line follows.', body: [para(`I put ${solid(`${last.name} = ${show(last.value)}`)} into each line, and both sides agreed every time.`), para('I can’t tell whether line 1 was copied correctly from the question.')], ...NEXT });
}

/* ───────── the photo and its circle ───────── */
const tall = () => 1000 * photo.h / photo.w;
function drawPhoto() { setBoard(1000, tall(), { href: photo.href, x: 0, y: 0, w: 1000, h: tall() }); }
// An open, slightly uneven loop, the way a person rings a line with a pencil.
function ring(box) {
  const H = tall(), [y0, x0, y1, x1] = box.map((v, i) => v / 1000 * (i % 2 ? 1000 : H));
  const rx = (x1 - x0) / 2 * 1.12 + 20, ry = (y1 - y0) / 2 * 1.12 + 12;
  const keep = (c, r, max) => Math.min(Math.max(c, Math.min(r + 8, max / 2)), Math.max(max - r - 8, max / 2));
  const cx = keep((x0 + x1) / 2, rx, 1000), cy = keep((y0 + y1) / 2, ry, H);
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, a = -2.35 + t * 6.75, w = 1.05 - 0.09 * t + 0.02 * Math.sin(a * 2 + 1);
    pts.push(`${(cx + Math.cos(a) * rx * w).toFixed(1)} ${(cy + Math.sin(a) * ry * w).toFixed(1)}`);
  }
  return `M ${pts.join(' L ')}`;
}

idle();
