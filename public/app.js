// Interface only. checker.js decides the verdict; this file shows it.
import { checkWorking, show, isStep, advice, label, leftOut, slip } from './checker.js';
import { setBoard, play } from './player.js';
import { boardHeight, ringPath } from './lib/board.js';
import { GROUPS, ASIDE, HEADING, groupOf, groupPages, summaryLine } from './lib/batch.js';
import { reportHTML, reportModel } from './lib/report.js';

const $ = id => document.getElementById(id);
let photo = null;      // {href, w, h} of the page on screen
let currentLines = null;   // the reading on screen, so an edit can be checked again
let editTimer = null;
let checkNo = 0;       // goes up with every check, so a late circle cannot land on a newer verdict
let turn = 0;          // goes up with every new photo or check, so late replies are dropped
let pages = [];        // the stack, in the order the photos arrived
let current = -1;      // which page is on screen, or -1 for the stack summary
let altAction = null;  // what the second button does on this screen

const TODAY = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const SITE = 'witness-aswinudhayasivam-create.vercel.app';
const VERDICT_STATES = ['break', 'unchecked', 'sound'];
const MAX_PAGES = 20;  // a class set in one sitting; paced, a full run takes about two minutes

/* ───────── small helpers ───────── */
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
const para = t => el('p', '', t);
// Keep short equations on one line inside a sentence.
const solid = t => t.replace(/ /g, '\u00a0');

function screen(state, { title, body = [], go, alt = false, altLabel = 'Use a different photo', onAlt = null, plate = '' }) {
  document.body.dataset.state = state;
  $('title').textContent = title;
  $('verdict').replaceChildren(...body);
  $('go').textContent = go;
  $('go').disabled = state === 'reading';
  $('alt').hidden = !alt;
  $('alt').textContent = altLabel;
  altAction = onAlt ?? choose;
  $('plate').textContent = plate;
  $('plate').hidden = !plate;
  $('sample').hidden = state !== 'idle';
  $('privacy').hidden = state !== 'idle';
  // A report exists only once something has been checked.
  $('print').hidden = !(VERDICT_STATES.includes(state) || state === 'stack');
  $('print').textContent = state === 'stack' ? 'Print the whole stack' : 'Print this page';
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
        delete l.reread;               // a reading typed by hand is better than a second guess
        if (currentLines) currentLines.hypothesis = '';   // the guess was about the old reading
        queueCheck();
      });
      s.append(b);
      // The second reading pass: a line the reader was unsure of, read once more on its own.
      // Nothing is applied without a person saying so.
      if (l.reread) {
        const again = el('small', 'again');
        again.append(document.createTextNode('Read again: '), el('span', 'againtext', l.reread), document.createTextNode(' '));
        const use = el('button', 'use', 'Use this reading');
        use.type = 'button';
        use.onclick = () => {
          l.text = l.reread; l.readable = true; delete l.reread;
          showReading(currentLines);
          apply(currentLines);
        };
        again.append(use);
        s.append(again);
      } else if (!l.readable) s.append(el('small', 'hint', 'My best guess. This line is hard to read.'));
      else if (label(l.text)) s.append(el('small', 'hint', label(l.text)));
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
    // Only the plain note is rewritten here: the second-reading chip has its own button and
    // must survive a renumbering.
    const span = li.lastChild, note = span.querySelector('small.hint');
    // A second reading replaces every other note on that line: two notes on one line is noise.
    const chip = span.querySelector('small.again');
    const want = chip ? '' : (!l.readable ? 'My best guess. This line is hard to read.' : label(l.text));
    if (!want && note) note.remove();
    else if (want && !note) span.append(el('small', 'hint', want));
    else if (want && note.textContent !== want) note.textContent = want;
  }
}
// A second reading can land while a person is typing; never take the caret out from under them.
function refreshReading() {
  if (!currentLines) return;
  const active = document.activeElement;
  if (active?.isContentEditable && active.closest?.('#read')) return;
  showReading(currentLines);
  renumber();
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
    remember(lines, null);
    return renumber();
  }
  $('how').hidden = true;
  $('fix').hidden = true;          // the correction belongs only to a proved break
  if (checked.bad >= 0 && checked.second >= 0) twoProblems(lines, checked);
  else if (checked.bad >= 0) proved(lines, checked);
  else if (checked.results.some(r => r.verdict === 'unchecked')) unchecked(lines, checked);
  else sound(checked, lines);
  renumber();                      // the numbers follow the text, not the photo
  remember(lines, checked);
}
// The stack stays in step with whatever is on screen, including after an edit.
function remember(lines, checked) {
  if (!pages.length) pages = [{ photo, lines, checked }];
  if (current < 0 || !pages[current]) current = 0;
  pages[current] = { ...pages[current], photo, lines, checked, headline: $('title').textContent };
}

/* ───────── screens ───────── */
function idle(note) {
  photo = null;
  pages = []; current = -1;
  clearResult();
  screen('idle', {
    title: note ?? 'Find where a student’s working turned.',
    body: [para(note ? 'Try a JPEG or PNG photo.' : 'For teachers and tutors: photograph a student’s handwritten working. Witness finds the lines that don’t follow, proves each with a number, and shows the steps that should be there.')],
    go: 'Add photos',
  });
}
function ready() {
  clearResult();
  drawPhoto();
  screen('ready', { title: 'Is every line in the photo?', body: [para('Check that the writing is sharp and nothing is cut off at the edges.'), para('Checking sends this photo to Google’s free Gemini tier, where human reviewers may read it. Crop out names, school headers and anything printed at the top of the page first.')], go: 'Check my working', alt: true });
}
function trouble(title, text) {
  screen('trouble', { title, body: [para(text)], go: 'Try again', alt: true });
}

/* ───────── getting the photos ───────── */
async function usePhoto(file, run = false) {
  if (!file) return;
  const mine = ++turn;
  pages = []; current = -1;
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
// On the stack, more photos are added to it; the cap is for the run, not for one pick.
// A stack, once it exists, is the working set: another photo is a page added to it, never a
// reason to throw the pages already read away.
const onStack = () => pages.length > 1;
function takeFiles(picked) {
  const files = [...picked];
  if (!files.length) return;
  if (onStack()) return runBatch(files.slice(0, Math.max(1, MAX_PAGES - pages.length)), { append: true });
  const capped = files.slice(0, MAX_PAGES);
  if (capped.length > 1) runBatch(capped);
  else usePhoto(capped[0]);
}
$('file').onchange = e => { const picked = [...e.target.files]; e.target.value = ''; takeFiles(picked); };
$('alt').onclick = () => (altAction ?? choose)();
$('sample').onclick = async () => {
  try {
    const r = await fetch('wrong-working.jpg');
    if (!r.ok) throw new Error();
    const blob = await r.blob();
    usePhoto(new File([blob], 'wrong-working.jpg', { type: 'image/jpeg' }), true);
  } catch { idle('The sample could not be loaded.'); }
};
$('go').onclick = () => {
  const state = document.body.dataset.state;
  if (state === 'trouble' && current >= 0 && pages[current]?.error) return retryPage(current);
  if (['ready', 'trouble'].includes(state)) return check();
  return choose();
};
// One page, asked again: the same file, the same path, replacing that row in the stack.
async function retryPage(i) {
  const page = pages[i];
  if (!page?.file) return;
  const mine = ++turn;
  screen('reading', { title: 'Reading that page again…', body: [para('The same photo, asked once more.')], go: 'Checking' });
  pacing = true;
  let fresh;
  try { fresh = await checkOne(page.file, mine); } finally { pacing = false; }
  if (mine !== turn) return;
  pages[i] = fresh;
  openPage(i);
}
document.addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items ?? [])].find(i => i.type.startsWith('image/'));
  if (item) { e.preventDefault(); takeFiles([item.getAsFile()]); }
});
document.addEventListener('dragover', e => { e.preventDefault(); $('case').classList.add('over'); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('case').classList.remove('over'); });
document.addEventListener('drop', e => {
  e.preventDefault();
  $('case').classList.remove('over');
  takeFiles(e.dataTransfer.files ?? []);
});

/* ───────── checking one photo ───────── */
async function check() {
  const mine = ++turn;
  clearResult();
  drawPhoto();
  screen('reading', { title: 'Reading your handwriting…', body: [para('Every line is being copied out exactly as you wrote it.')], go: 'Checking' });
  try {
    let lines;
    try { lines = await readPhoto(photo); }
    catch (e) {
      if (mine === turn) trouble('That didn’t go through.', e?.shown ?? 'I couldn’t reach the server. Check your connection and try again.');
      return;
    }
    if (mine !== turn) return;
    if (!lines.length) { trouble('I couldn’t find any working.', 'Try a closer, brighter photo with the writing filling the frame. I read handwriting only, so printed working is ignored.'); return; }
    current = 0;
    pages = [{ photo, lines, checked: null }];
    currentLines = lines;
    showReading(lines);
    apply(lines);                               // the verdict comes from the code alone
    rereadPass(pages[0], mine);                 // the wider second pass, if a line was unsure
  } catch (err) {
    console.error(err);
    // Whatever went wrong, the page must never be left waiting on a reply that will not come.
    if (mine === turn) trouble('Something went wrong on the way.', 'Nothing was changed. Try the photo again, or use a smaller one.');
  }
}

/* ───────── the stack: many pages, one after another ───────── */
// Choosing more pages on the stack adds to it; choosing them from anywhere else starts a new one.
async function runBatch(files, { append = false } = {}) {
  const mine = ++turn;
  if (!append) { pages = []; }
  current = -1;
  clearResult();
  pacing = true;
  try {
    for (let i = 0; i < files.length; i++) {
      progress(i, files.length, append ? pages.length : 0);
      const page = await checkOne(files[i], mine);
      if (mine !== turn) return;
      pages.push(page);
    }
  } finally { pacing = false; }
  if (mine !== turn) return;
  showStack();
}
function progress(done, total, already = 0) {
  // Requests are spaced out, so the page says roughly how long the rest will take rather than
  // leaving a tutor watching a number with no idea whether to wait.
  const left = Math.max(0, total - done);
  const minutes = Math.max(1, Math.round(left * PACE_MS * 1.3 / 60_000));
  const body = [para(done
    ? `${done} of ${total} read. At least ${minutes} minute${minutes === 1 ? '' : 's'} left. One request per page, plus up to two second reads and up to three placement calls, each of which can try the model twice.`
    : 'One request per page, plus up to two more on a page where a line has to be read again. They are spaced out to stay inside the server\'s minute allowance, so leave this page open; a full stack of twenty takes two minutes or more, depending on how many lines need a second look.')];
  screen('reading', { title: `Reading page ${Math.min(already + done + 1, already + total)} of ${already + total}…`, body, go: 'Checking' });
}
async function checkOne(file, mine) {
  let small;
  try { small = await shrink(file); } catch { return { file, error: 'I could not open that file.' }; }
  let lines;
  try { lines = await readPhoto(small); }
  catch (e) { return { file, photo: small, error: e?.shown ?? 'The reading did not go through.' }; }
  if (!lines.length) return { file, photo: small, lines: [] };
  let checked = null;
  try { checked = checkWorking(lines); } catch { checked = null; }
  const page = { file, photo: small, lines, checked };
  if (mine === turn) await placeMissing(page, mine);
  if (mine === turn) await rereadPass(page, mine);
  return page;
}
// A page that is printed before it is opened still needs its circle, so the placement call runs
// during the stack rather than only when a page is on screen. Same call, same limit: three lines
// a page, and nothing is invented if it comes back empty.
async function placeMissing(page, mine) {
  const breaks = (page.checked?.results ?? []).filter(r => r.verdict === 'wrong' && r.before && r.after);
  for (const r of breaks.slice(0, 3)) {
    const line = page.lines?.[r.index];
    if (!line || Array.isArray(line.box)) continue;
    try {
      const { data } = await post({
        mode: 'box',
        image: page.photo.href.slice(page.photo.href.indexOf(',') + 1),
        mimeType: 'image/jpeg',
        width: page.photo.w,
        height: page.photo.h,
        text: line.read || line.text,
      }, 15_000);
      if (mine !== turn) return;
      const b = Array.isArray(data?.box) && data.box.length === 4 ? data.box : null;
      if (b) line.box = [b[1] * 1000, b[0] * 1000, b[3] * 1000, b[2] * 1000];
    } catch { /* no box means no circle, never a guess */ }
  }
}

function showStack() {
  current = -1;
  const rows = groupPages(pages);
  const body = [para(summaryLine(pages))];
  // Pages that need another photograph come first: they are the ones a tutor has to act on.
  for (const g of [...ASIDE, ...GROUPS]) {
    const items = rows.filter(r => r.group === g);
    if (!items.length) continue;
    body.push(el('h2', 'stackhead', HEADING[g]));
    const ol = el('ol', 'stack');
    for (const r of items) {
      const li = el('li');
      // A page whose file could not be opened has no photograph to show, so its row is a note
      // rather than a way in.
      if (!r.page?.photo) {
        li.append(el('p', 'stacknote', `Page ${r.no}: ${r.note}`));
      } else {
        const b = el('button', 'stackrow', `Page ${r.no}: ${r.note}`);
        b.type = 'button';
        b.onclick = () => openPage(r.no - 1);
        li.append(b);
      }
      ol.append(li);
    }
    body.push(ol);
  }
  screen('stack', { title: pages.length === 1 ? 'One page checked.' : `The stack: ${pages.length} pages.`, body, go: 'Add more pages' });
}
function openPage(i) {
  const page = pages[i];
  if (!page) return;
  current = i;
  turn += 1;                       // a late reply from another page must not land on this one
  if (page.error) {
    // A page that failed keeps its own message and a way to try it again, rather than a dead end.
    if (page.photo) { photo = page.photo; drawPhoto(); }
    screen('trouble', {
      title: 'That page did not go through.',
      body: [para(page.error), para('The other pages in the stack are not affected.')],
      go: 'Try this page again', alt: true, altLabel: 'Back to the stack', onAlt: showStack,
    });
    return;
  }
  photo = page.photo;
  currentLines = page.lines;
  showReading(page.lines);
  apply(page.lines);
  $('alt').hidden = false;
  $('alt').textContent = 'Back to the stack';
  altAction = showStack;
  $('print').hidden = false;
}

/* ───────── the wider second reading pass ───────── */
// Any line the first pass flagged as unreadable is asked for once more on its own, with the
// image size supplied, and the answer is offered as a correction for the user to confirm.
// Nothing is applied on its own, and a failed second read costs nothing.
async function rereadPass(page, mine) {
  const hard = (page.lines ?? []).filter(l => l && l.readable === false).slice(0, 2);
  for (const line of hard) {
    const text = String(line.read || line.text || '').trim();
    if (!text) continue;
    let data = null;
    try {
      ({ data } = await post({
        mode: 'reread',
        image: page.photo.href.slice(page.photo.href.indexOf(',') + 1),
        mimeType: 'image/jpeg',
        width: page.photo.w,
        height: page.photo.h,
        text,
        // Named fractions, not the page's own 0..1000 array: a bare array is read x-first by the
        // server and a normal line then looks taller than it is wide, so it would be refused.
        box: Array.isArray(line.box)
          ? { x1: line.box[1] / 1000, y1: line.box[0] / 1000, x2: line.box[3] / 1000, y2: line.box[2] / 1000 }
          : null,
      }, 12_000));
    } catch { data = null; }
    if (mine !== turn) return;
    const t = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!t || t === (line.text ?? '').trim()) continue;
    line.reread = t;
    if (page.lines === currentLines) refreshReading();   // only if that page is the one on screen
  }
}

// The server stops at 30 s. A phone that loses signal may never hear back, so stop waiting too.
//
// A stack makes one request per page, plus up to three second reads and one placement call on a
// page that needs them, and the server allows twelve requests a minute per visitor. So a stack
// paces itself: one request at a time, and a gap between them, which is what keeps a class set
// from being refused halfway. A 429 that still arrives is waited out and the same request is
// sent again, up to twice; a single photo is never paced, because a person is waiting on it.
const PACE_MS = Number(globalThis.WITNESS_PACE_MS) > 0 ? Number(globalThis.WITNESS_PACE_MS) : 5200;
const RETRY_AFTER_MS = Number(globalThis.WITNESS_RETRY_MS) > 0 ? Number(globalThis.WITNESS_RETRY_MS) : 12_000;
let pacing = false;      // true while a stack is running
let lastPost = 0;        // when the last request left, for the gap

const wait = ms => new Promise(done => setTimeout(done, ms));
async function post(body, ms) {
  for (let attempt = 0; ; attempt += 1) {
    if (pacing) {
      const gap = lastPost + PACE_MS - Date.now();
      if (gap > 0) await wait(gap);
    }
    lastPost = Date.now();
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
    try {
      const r = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal });
      const data = await r.json().catch(e => { if (stop.signal.aborted) throw e; return {}; });
      // Busy or over the minute's allowance: wait it out and ask once more, never twice.
      if (r.status === 429 && attempt < 2) { await wait(RETRY_AFTER_MS); continue; }
      return { r, data };
    } catch (e) {
      if (stop.signal.aborted) throw { shown: 'Reading the photo took too long. Check your connection and try again.' };
      if (attempt < 2) { await wait(1500); continue; }
      throw e;
    } finally { clearTimeout(timer); }
  }
}
async function readPhoto(page) {
  const { r, data } = await post({
    image: page.href.slice(page.href.indexOf(',') + 1),
    mimeType: 'image/jpeg',
    width: page.w,
    height: page.h,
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
const tall = () => boardHeight(photo.w, photo.h);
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
const ring = box => ringPath(box, tall());

/* ───────── the printed report ───────── */
function modelFor(page, i) {
  const status = groupOf(page);
  return reportModel({
    no: i + 1,
    total: pages.length,
    status,
    headline: page.headline ?? 'This page has not been checked.',
    photo: page.photo,
    lines: page.lines ?? [],
    checked: page.checked,
    notes: status === 'unreadable' ? ['I could not read this page, so nothing on it has been checked.']
      : status === 'failed' ? [page.error ?? 'The check did not go through.']
      : [],
    date: TODAY,
    url: SITE,
  });
}
$('print').onclick = () => {
  const which = current >= 0 && document.body.dataset.state !== 'stack'
    ? [{ page: pages[current], i: current }]
    : pages.map((page, i) => ({ page, i }));
  const html = which.filter(w => w.page).map(w => reportHTML(modelFor(w.page, w.i))).join('');
  $('report').innerHTML = html || '<p class="rnote">Nothing has been checked yet.</p>';
  window.print();
};

idle();
