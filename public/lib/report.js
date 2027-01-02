// The printable report: one page per photograph, carrying the circled line, the substitution,
// the named slip and the correction. This module only formats; every verdict in it was decided
// by checker.js and lib/linear.js before it got here.
//
// It returns a string of HTML rather than touching the document, so the escaping and the shape
// of a report can be tested without a browser. Text from a photograph is text from outside:
// everything that came off the paper is escaped before it is put on the page.

import { boardHeight, ringPath } from './board.js';
import { advice, isStep, show, slip } from '../checker.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

function photoBlock(model) {
  const p = model.photo;
  if (!p?.href) return '';
  const H = boardHeight(p.w || 1000, p.h || 1000);
  const rings = (model.rings ?? [])
    .map(d => `<path d="${d}" fill="none" stroke="#74203A" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  const label = rings ? 'The page, with the line that does not follow circled' : 'The page as it was photographed';
  return `<figure class="rphoto"><svg viewBox="0 0 1000 ${H.toFixed(1)}" role="img" aria-label="${label}">`
    + `<image href="${esc(p.href)}" x="0" y="0" width="1000" height="${H.toFixed(1)}"/>${rings}</svg></figure>`;
}

function breakBlock(b) {
  const rows = [
    `<tr><th>Line ${esc(b.from)}</th><td class="req">${esc(b.prevText)}</td><td class="rsum">${esc(b.before)}</td></tr>`,
    `<tr><th>Line ${esc(b.line)}</th><td class="req">${esc(b.text)}</td><td class="rsum">${esc(b.after)}</td></tr>`,
  ].join('');
  const fix = (b.correction ?? []).map(c => `<tr><th>${esc(c.no ?? '')}</th><td class="req">${esc(c.right)}</td><td class="rwhy">${esc(c.why ?? '')}</td></tr>`).join('');
  return `<div class="rbreak">`
    + `<p class="rput">Put in <b>${esc(b.value)}</b></p>`
    + `<table class="rtest">${rows}</table>`
    + `<p class="rsame">The same number makes line ${esc(b.from)} true and line ${esc(b.line)} false.</p>`
    + (b.slip ? `<p class="rslip">This matches a common slip: ${esc(b.slip)}</p>` : '')
    + (fix ? `<table class="rfix"><tr><th></th><th>Correction</th><th>What to do</th></tr>${fix}</table>` : '')
    + `</div>`;
}

function openBlock(model) {
  const rows = (model.open ?? []).map(o => `<tr><th>${o.line ? `Line ${esc(o.line)}` : 'Note'}</th><td>${esc(o.why)}</td></tr>`).join('');
  return rows ? `<table class="ropen"><tr><th>Line</th><th>Why I could not check it</th></tr>${rows}</table>` : '';
}

function readBlock(model) {
  const rows = (model.lines ?? []).map(l => `<li><i>${esc(l.no ?? '')}</i><span>${esc(l.text)}</span>${l.note ? `<small>${esc(l.note)}</small>` : ''}</li>`).join('');
  return rows ? `<section class="rread"><h2>What I read</h2><ol>${rows}</ol></section>` : '';
}

/**
 * One report, as HTML. `model` is built by reportModel below from a page that has already been
 * checked; this function adds nothing to it and decides nothing.
 */
export function reportHTML(model) {
  const where = model.total > 1 ? `Page ${model.no} of ${model.total}` : 'One page';
  const notes = (model.notes ?? []).map(n => `<p class="rnote">${esc(n)}</p>`).join('');
  return `<article class="r" data-status="${esc(model.status)}">`
    + `<header class="rhead"><p class="rname">Witness</p>`
    + `<p class="rmeta">${esc(where)} &middot; checked ${esc(model.date ?? '')} &middot; ${esc(model.url ?? '')}</p></header>`
    + `<h1 class="rtitle">${esc(model.headline)}</h1>`
    + photoBlock(model)
    + `<section class="rproof">${(model.breaks ?? []).map(breakBlock).join('')}${openBlock(model)}${notes}</section>`
    + readBlock(model)
    + `<footer class="rfoot">Every line above was read from the photograph and can be corrected on the page before it is printed. `
    + `One linear equation per photo, one letter, no powers. Where a step could not be checked, nothing is circled.</footer>`
    + `</article>`;
}

/**
 * Build the report model from a checked page.
 *
 *   no, total   which page of how many
 *   status      'break' | 'unchecked' | 'clean' | 'second' | 'unreadable' | 'failed'
 *   headline    the sentence the page itself showed
 *   photo       {href, w, h}
 *   lines       the readings on screen, in order
 *   checked     what checker.js returned for them
 */
export function reportModel({ no = 1, total = 1, status, headline, photo, lines = [], checked, notes = [], date, url }) {
  const results = checked?.results ?? [];
  let n = 0;
  const numbered = lines.map(l => ({ ...l, stepNo: isStep(l) ? ++n : null }));
  const breaks = results
    .filter(r => r.verdict === 'wrong' && r.before && r.after)
    .map(r => {
      const above = results.find(x => x.index === r.prevIndex);
      // A slip is named only where the line above was itself sound, exactly as the page does it.
      let known = '';
      if (above && (above.verdict === 'agrees' || above.verdict === 'start')) {
        try { known = slip(r.prevText, r.text); } catch { known = ''; }
      }
      const correction = (r.correction ?? []).map((right, i) => {
        let why = '';
        try { why = advice(i ? r.correction[i - 1] : r.prevText, right); } catch { why = ''; }
        return { right, why };
      });
      return {
        index: r.index,
        line: r.line, from: r.from,
        prevText: r.prevText, text: r.text,
        before: `${show(r.before.left)} = ${show(r.before.right)}`,
        after: `${show(r.after.left)} \u2260 ${show(r.after.right)}`,
        value: `${r.name} = ${show(r.value)}`,
        slip: known,
        correction,
      };
    });
  const open = results
    .filter(r => r.verdict === 'unchecked')
    .map(r => ({ line: r.line, why: r.why ?? 'I could not check this step.' }));
  // A circle is drawn only where a break was proved and that line has a position on the photo.
  const H = boardHeight(photo?.w || 1000, photo?.h || 1000);
  const rings = breaks
    .map(b => numbered[b.index])
    .filter(l => l && Array.isArray(l.box))
    .map(l => ringPath(l.box, H));
  // Where no slip could be proved, the page shows the reader's guess and labels it as one. The
  // report says the same, rather than quietly dropping the only explanation on the page.
  const guess = lines.hypothesis ?? '';
  const allNotes = [...notes];
  if (breaks.length && !breaks.some(b => b.slip) && guess) allNotes.push(`A guess at what happened, not proved: ${guess}`);
  return {
    no, total, status, headline, photo, breaks, open, rings, notes: allNotes, date, url,
    lines: numbered.map(l => ({
      no: l.stepNo,
      text: l.text || 'Nothing I could make out',
      note: l.readable === false ? 'Hard to read. This is my best guess.' : '',
    })),
  };
}
