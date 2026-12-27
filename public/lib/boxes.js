// Where each line sits on the photo, as fractions of the image: [x0, y0, x1, y1], each 0..1.
//
// The model is asked for four NAMED fields (x1, y1, x2, y2), because a four-number array can be
// transposed: some calls come back x-first in fractions, others y-first on a 0..1000 grid, and
// nothing in the array says which. A named key cannot be transposed. Anything that does not
// validate is refused, so a line is either circled where it really is, or not circled at all.

const num = n => (typeof n === 'number' ? n : typeof n === 'string' && n.trim() !== '' ? Number(n) : NaN);

// A line of writing is wider than it is tall - in the photo's own pixels, not in normalised
// fractions, or a short wide line on a landscape photo would look taller than it is.
const lineShaped = (x0, y0, x1, y1, width, height) => {
  const w = width > 1 && height > 1 ? (x1 - x0) * width : x1 - x0;
  const h = width > 1 && height > 1 ? (y1 - y0) * height : y1 - y0;
  return w > h;
};

function finish(x0, y0, x1, y1, width, height) {
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
  if (!(x0 < x1) || !(y0 < y1)) return null;                       // out of order: refuse, never reorder
  const [a0, b0, a1, b1] = [x0, y0, x1, y1].map(n => Math.min(1, Math.max(0, n)));
  if (a1 - a0 < 0.004 || b1 - b0 < 0.002) return null;             // too thin to circle honestly
  if (!lineShaped(a0, b0, a1, b1, width, height)) return null;                    // taller than wide: not this line
  return [a0, b0, a1, b1];
}

// width and height are accepted for compatibility and deliberately unused: dividing a box by the
// image size is what made a 0..1000 grid answer look like a pixel answer, and inflated it by the
// image's aspect (a true y of 0.601 became 0.791 on a 760-pixel-tall page).
export function normaliseBox(box, width, height) {
  // 1. The shape that is asked for: named fields. Scale may still be fractions or a 0..1000 grid,
  //    but the names say which number is which, so nothing can be transposed.
  if (box && typeof box === 'object' && !Array.isArray(box)) {
    const x1 = num(box.x1 ?? box.left), y1 = num(box.y1 ?? box.top);
    const x2 = num(box.x2 ?? box.right), y2 = num(box.y2 ?? box.bottom);
    return scale([x1, y1, x2, y2], width, height);
  }
  // 2. A bare array, from an older reply or a model that ignored the schema. It is read as
  //    [x1, y1, x2, y2] and nothing else: no swapping, no guessing which way round it is.
  if (!Array.isArray(box) || box.length < 4) return null;
  return scale(box.slice(0, 4).map(num), width, height);
}

// Three rules, in this order, and nothing else:
//   every value 0..1        -> fractions, used as they are
//   any value above 1, all 1000 or less -> a 0..1000 grid, every value divided by 1000
//   anything else           -> refused
function scale(v, width, height) {
  if (!v.every(Number.isFinite)) return null;
  const max = Math.max(...v.map(Math.abs));
  if (max <= 1) return finish(...v, width, height);
  if (max <= 1000) return finish(...v.map(n => n / 1000), width, height);
  return null;
}
