// Interface only. checker.js decides the verdict; this file shows it.
import { checkWorking, show, isStep, advice, label, leftOut, slip } from './checker.js';
import { setBoard, play } from './player.js';

const $ = id => document.getElementById(id);
let photo = null;      // {href, w, h}
let currentLines = null;   // the reading on screen, so an edit can be checked again
let editTimer = null;
let checkNo = 0;       // goes up with every check, so a late circle cannot land on a newer verdict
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
const rowLabel = (step, n) => (step ? `Line ${n} as read from your photo. You can correct it.` : 'A line of context. You can correct it.');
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
      b.setAttribute('aria-label', rowLabel(step, n));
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
    li.querySelector('b')?.setAttribute('aria-label', rowLabel(step, n));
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
  checkNo += 1;
  drawPhoto();                     // clear the board and any old circle before deciding again
  let checked;
  try { checked = checkWorking(lines); }
  catch (err) {                    // never leave the last verdict beside new text
    console.error(err);
    $('how').hidden = true; $('fix').hidden = true;
    screen('unchecked', { title: 'I couldn’t check this.', body: [para('So I haven’t circled anything. That doesn’t mean there’s a mistake.')], ...NEXT });
    return renumber();
  }
  $('how').hidden = true;
  $('fix').hidden = true;          // the correction belongs only to a proved break
  if (checked.bad >= 0 && checked.second >= 0) twoProblems(lines, checked);
  else if (checked.bad >= 0) proved(lines, checked);
  else if (checked.results.some(r => r.verdict === 'unchecked')) unchecked(lines, checked);
  else sound(checked, lines);
  renumber();                      // the numbers follow the text, not the photo
}

/* ───────── screens ───────── */
function idle(note) {
  photo = null;
  clearResult();
  screen('idle', {
    title: note ?? 'Find where a student’s working turned.',
    body: [para(note ? 'Try a JPEG or PNG photo.' : 'For teachers and tutors: photograph a student’s handwritten working. Witness finds every line that doesn’t follow, proves each with a number, and shows the steps that should be there.')],
    go: 'Add a photo',
  });
}
function ready() {
  clearResult();
  drawPhoto();
  screen('ready', { title: 'Is every line in the photo?', body: [para('Check that the writing is sharp and nothing is cut off at the edges.'), para('Checking sends this photo through our server on Vercel to Google’s free Gemini tier, where human reviewers may read it. Leave out names and schools.')], go: 'Check my working', alt: true });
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
    if (!lines.length) { trouble('I couldn’t find any working.', 'Try a closer, brighter photo with the writing filling the frame. I read handwriting only, so printed working is ignored.'); return; }
    currentLines = lines;
    showReading(lines);
    apply(lines);                               // the verdict comes from the code alone
  } catch (err) {
    console.error(err);
    // Whatever went wrong, the page must never be left waiting on a reply that will not come.
    if (mine === turn) trouble('Something went wrong on the way.', 'Nothing was changed. Try the photo again, or use a smaller one.');
  }
}
// The server stops at 30 s. A phone that loses signal may never hear back, so stop waiting too.
async function post(body, ms) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  try {
    const r = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal });
    const data = await r.json().catch(e => { if (stop.signal.aborted) throw e; return {}; });
    return { r, data };
  } catch (e) {
    if (stop.signal.aborted) throw { shown: 'Reading the photo took too long. Check your connection and try again.' };
    throw e;
  } finally { clearTimeout(timer); }
}
async function readPhoto(href) {
  const { r, data } = await post({
    image: href.slice(href.indexOf(',') + 1),
    mimeType: 'image/jpeg',
    width: photo.w,
    height: photo.h,
  }, 35_000);
  if (!r.ok || !Array.isArray(data.lines)) throw { shown: data.error ?? 'The server had a problem. Try again.' };
  // The engine gives boxes as fractions of the image; this board is measured in 0..1000.
  // It also gives one hypothesis for the page rather than one per line, so it is carried
  // here and shown against the line that was proved wrong.
  const lines = data.lines.map(l => ({
    text: l.text,
    read: l.text,
    readable: l.readable !== false,
    box: Array.isArray(l.box) ? [l.box[1] * 1000, l.box[0] * 1000, l.box[3] * 1000, l.box[2] * 1000] : null,
    guess: '',
  }));
  lines.hypothesis = typeof data.hypothesis === 'string' ? data.hypothesis : '';
  return lines;
}
const NEXT = { go: 'Check another photo' };
const list = n => (n.length > 1 ? `lines ${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `line ${n[0]}`);
// "lines 2 and 3", and a line with no number is named by what it says.
const named = rs => [rs.some(r => r.line) ? list(rs.filter(r => r.line).map(r => r.line)) : '', ...rs.filter(r => !r.line).map(r => `“${solid(r.text)}”`)].filter(Boolean).join(' and ');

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

/* ───────── proved breaks: every line that does not follow ───────── */
function proved(lines, checked) {
  const { results } = checked;
  // Every proved break, not only the first: two mistakes get two proofs.
  const breaks = results.filter(r => r.verdict === 'wrong' && r.before && r.after);
  if (!breaks.length) return unchecked(lines, checked);
  const many = breaks.length > 1;
  const body = [];
  for (const r of breaks) {
    const value = `${r.name} = ${show(r.value)}`;
    const put = el('p', 'put', many ? `Line ${r.line}: put in ` : 'Put in ');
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
    body.push(put, test, para(`The same number makes line ${r.from} true and line ${r.line} false.`));
    // Name a slip only where the line above was itself sound: a break that follows a break is
    // usually the same mistake carried forward, not a second one.
    const above = results.find(x => x.index === r.prevIndex);
    const known = above && (above.verdict === 'agrees' || above.verdict === 'start') ? slip(r.prevText, r.text) : '';
    if (known) body.push(para(`This matches a common slip: ${known}`));
  }
  const first = breaks[0];
  const earlier = results.filter(x => x.verdict === 'unchecked' && x.index < first.index);
  if (earlier.length) body.push(para(`I couldn’t check ${named(earlier)}, so there may be an earlier slip there.`));
  const guess = lines[first.index].guess || lines.hypothesis;
  if (!breaks.some(b => slip(b.prevText, b.text)) && guess) body.push(para(`A guess at what happened, not proved: ${guess}`));
  body.push(para(many
    ? 'This is based on what I read. If any of those lines is not what was written, correct it below.'
    : `This is based on what I read. If line ${first.from} or line ${first.line} is not what you wrote, correct it below.`));
  const linesList = list(breaks.map(b => b.line)).replace(/^l/, 'L');
  screen('break', {
    title: many ? `${linesList} don’t follow.` : `Line ${first.line} does not follow from line ${first.from}.`,
    body,
    plate: many ? `${linesList} tested` : `Line ${first.line}, tested with ${solid(`${first.name} = ${show(first.value)}`)}`,
    ...NEXT,
  });
  whiteboard(lines, breaks, results);
  // A ring for each proved line, drawn in one pass so the second does not cancel the first.
  const placeable = breaks.filter(r => lines[r.index]?.box);
  if (placeable.length) play(placeable.map(r => ({ op: 'path', id: `ring-${r.line}`, color: 'red', width: 7, d: ring(lines[r.index].box) })));
  for (const r of breaks) if (!lines[r.index]?.box) placeLine(lines[r.index]);   // one follow-up per line
}

// The model sometimes answers with no usable position for a line. Rather than send the whole
// page again, ask once about the one line that was proved wrong.
async function placeLine(line) {
  const mine = checkNo, photoTurn = turn;
  let box = null;
  try {
    // Asked once per line, by the words on the paper: an edit does not change where the line sits.
    line.asked ??= post({
      mode: 'box',
      image: photo.href.slice(photo.href.indexOf(',') + 1),
      mimeType: 'image/jpeg',
      width: photo.w,
      height: photo.h,
      text: line.read || line.text,
    }, 15_000);
    const { data: d } = await line.asked;
    const b = Array.isArray(d.box) && d.box.length === 4 ? d.box : null;
    if (b) box = line.box = [b[1] * 1000, b[0] * 1000, b[3] * 1000, b[2] * 1000];
  } catch { box = null; }
  if (mine !== checkNo || photoTurn !== turn) return;   // an edit or another photo arrived while this was out
  if (box) { play([{ op: 'path', id: 'ring-placed', color: 'red', width: 7, d: ring(box) }]); return; }
  $('verdict').append(para('I couldn’t place this line on the photo, so it isn’t circled.'));
}

function whiteboard(lines, breaks, results) {
  const many = breaks.length > 1;
  $('fixTitle').textContent = many ? 'The steps that should be there' : `From line ${breaks[0].from}, it goes like this`;
  let n = 0;
  const numbered = lines.map(l => ({ ...l, no: isStep(l) ? ++n : null }));
  const blocks = breaks.map(r => {
    const heads = el('li', 'heads');
    heads.append(el('span'), el('span', '', 'Your steps'), el('span', '', 'Correction'), el('span', '', 'What to do'));
    if (matchMedia('(max-width:900px)').matches) heads.style.display = 'block';
    const yours = numbered.slice(r.index).filter(l => l.readable && l.no);
    const prev = results?.find(x => x.index === r.prevIndex);
    const fine = prev && prev.verdict === 'agrees' ? 'This line is fine.'
      : prev?.verdict === 'start' ? 'Nothing above this line to check it against.'
      : prev?.verdict === 'wrong' ? 'This line doesn’t follow either.'
      : 'I couldn’t check this line.';
    const rows = [[r.from, r.prevText, '', fine]];
    for (let i = 0; i < Math.max(yours.length, r.correction.length); i++) {
      const right = r.correction[i] ?? '';
      rows.push([yours[i]?.no ?? '', yours[i]?.text ?? '', right, right && advice(i ? r.correction[i - 1] : lines[r.prevIndex].text, right)]);
    }
    const ol = el('ol', 'steps');
    ol.append(heads, ...rows.map(([no, mine, right, why], i) => {
      const li = el('li');
      li.style.setProperty('--i', i);
      li.append(el('i', '', no), el('span', 'mine', mine), el('span', 'right', right), el('span', 'why', why));
      return li;
    }));
    if (!many) return ol;
    const wrap = el('div', 'fixone');
    wrap.append(el('h3', 'fixline', `From line ${r.from}`), ol);
    return wrap;
  });
  $('steps').replaceChildren(...blocks);
  $('fix').hidden = false;
}

/* ───────── the photo and its circle ───────── */
const tall = () => 1000 * photo.h / photo.w;
/* ───────── unchecked, and nothing wrong ───────── */
function unchecked(lines, { results }) {
  const open = results.filter(r => r.verdict === 'unchecked');
  const test = el('dl', 'test');
  for (const r of open.slice(0, 4)) {
    const d = el('div', 'wide'), l = lines[r.index];
    const why = !l.readable ? (l.text ? `Hard to read. I thought it said ${solid(l.text)}, but I’m not sure enough to test it.` : 'Too hard to read.')
      : /^line \d+ before it/.test(r.why) ? `It may well be right, but it depends on line ${r.from}.`
      : `I left it alone because ${r.why}.`;
    d.append(el('dt', '', r.line ? `Line ${r.line}` : 'Note'), el('dd', '', r.line ? why : `“${solid(r.text)}”. ${why}`));
    test.append(d);
  }
  const fine = results.filter(r => r.verdict === 'agrees').map(r => r.line);
  const body = [para('So I haven’t circled anything. That doesn’t mean there’s a mistake.'), test];
  if (fine.length) body.push(para(`I did check ${list(fine)}, and ${fine.length > 1 ? 'they follow' : 'it follows'} from the line before.`));
  screen('unchecked', { title: open.length > 1 ? 'I couldn’t check every step.' : 'I couldn’t check this step.', body, plate: `${named(open).replace(/^l/, 'L')} not checked`, ...NEXT });
}
function sound({ results }, lines) {
  const ok = results.filter(r => r.verdict === 'agrees'), last = ok.at(-1);
  if (!last) screen('sound', { title: 'There’s nothing for me to compare.', body: [para('I need at least two equations, one under the other, before I can check a step. What I read is listed below, so you can see what I made of the page.')], ...NEXT });
  else screen('sound', { title: leftOut(lines) ? 'Every line I checked follows.' : 'Every line follows.', body: [para(`I put ${solid(`${last.name} = ${show(last.value)}`)} into each numbered line, and both sides agreed every time.`), ...(leftOut(lines) ? [para('I left out at least one line that says nothing about the letter. It is marked below.')] : []), para('I can’t tell whether line 1 was copied correctly from the question.')], ...NEXT });
}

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
