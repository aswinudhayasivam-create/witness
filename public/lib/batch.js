// The stack: a tutor's pages, checked one at a time and sorted into groups.
//
// Pure. No DOM, no network, no model: it is handed what the reader read and what the checker
// decided, and it answers which group a page belongs to. That is the part worth testing, so it
// lives here rather than inside the page.

/** The three groups a run ends with, in the order a tutor wants them. */
export const GROUPS = ['break', 'unchecked', 'clean'];

/** Pages that are not one of the three, because they need another photograph. */
export const ASIDE = ['unreadable', 'second', 'failed'];

export const HEADING = {
  break: 'Pages with a proved break',
  unchecked: 'Pages with a step I could not check',
  clean: 'Pages where every line follows',
  unreadable: 'Pages I could not read',
  second: 'Pages that look like two problems in one photo',
  failed: 'Pages whose check did not go through',
};

/**
 * Which group one page belongs to.
 *
 * Order matters, and this is the whole of the rule:
 *   failed      the request never came back, so nothing is known about the page
 *   unreadable  nothing on the page could be read. A page nobody could read must never sit in
 *               "every line follows", which is the failure a single list of breaks invites.
 *   second      two problems in one photo: the page has to be photographed again
 *   break       a break was proved
 *   unchecked   a step could not be checked
 *   clean       every numbered step follows
 */
export function groupOf(page) {
  if (!page || page.error) return 'failed';
  const lines = page.lines ?? [];
  if (!lines.length) return 'unreadable';
  if (!lines.some(l => String(l?.text ?? '').trim())) return 'unreadable';
  const checked = page.checked;
  if (!checked) return 'unchecked';
  if (checked.second >= 0) return 'second';
  if (checked.bad >= 0) return 'break';
  if ((checked.results ?? []).some(r => r.verdict === 'unchecked')) return 'unchecked';
  return 'clean';
}

const firstBreak = page => (page.checked?.results ?? []).find(r => r.verdict === 'wrong' && r.before && r.after);
const breaksOf = page => (page.checked?.results ?? []).filter(r => r.verdict === 'wrong' && r.before && r.after);

/** One short line about a page, for the stack's list. */
export function noteFor(page) {
  const group = groupOf(page);
  const checked = page?.checked;
  if (group === 'failed') return page?.error ?? 'The check did not go through.';
  if (group === 'unreadable') return 'I could not read this page.';
  if (group === 'second') {
    const r = checked?.results?.[checked.second];
    return `Line ${r?.line ?? '?'} starts a second problem. Photograph that one on its own.`;
  }
  if (group === 'break') {
    const breaks = breaksOf(page);
    const first = firstBreak(page);
    if (breaks.length > 1) return `Lines ${breaks.map(b => b.line).join(', ')} do not follow.`;
    return `Line ${first?.line} does not follow from line ${first?.from}.`;
  }
  if (group === 'unchecked') {
    const open = (checked?.results ?? []).filter(r => r.verdict === 'unchecked');
    const named = open.filter(r => r.line).map(r => r.line);
    return named.length ? `Could not check line ${named.join(', ')}.` : 'A step could not be checked.';
  }
  return 'Every line follows.';
}

/**
 * The run, as rows: {no, page, group, note}. Numbering follows the order the photos arrived,
 * because that is what the tutor sees in the stack.
 */
export function groupPages(pages = []) {
  return pages.map((page, i) => ({ no: i + 1, page, group: groupOf(page), note: noteFor(page) }));
}

/** Counts per group, plus the three that the run reports. */
export function counts(pages = []) {
  const out = { break: 0, unchecked: 0, clean: 0, unreadable: 0, second: 0, failed: 0 };
  for (const page of pages) out[groupOf(page)] += 1;
  return out;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * One sentence for the top of the stack. It never says a page is clean when it could not be
 * read, and it says out loud when a page needs another photograph.
 */
export function summaryLine(pages = []) {
  const n = pages.length;
  const c = counts(pages);
  const items = [];
  if (c.break) items.push(`${plural(c.break, 'page', 'pages')} with a proved break`);
  if (c.unchecked) items.push(`${plural(c.unchecked, 'page', 'pages')} with a step I could not check`);
  if (c.clean) items.push(`${plural(c.clean, 'page', 'pages')} where every line follows`);
  const aside = c.unreadable + c.second + c.failed;
  const head = `${plural(n, 'page', 'pages')} checked`;
  const list = items.length
    ? `: ${items.slice(0, -1).join(', ')}${items.length > 1 ? ' and ' : ''}${items.at(-1)}`
    : '';
  const tail = aside
    ? ` ${plural(aside, 'page needs', 'pages need')} another photograph or another try.`
    : '';
  return `${head}${list}.${tail}`;
}
