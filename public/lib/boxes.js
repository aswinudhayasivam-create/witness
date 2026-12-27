// Turning whatever the model sends for a line's position into fractions of the image.
// The model is asked for fractions of the image; it sometimes answers in pixels, sometimes on a
// 0..1000 grid, sometimes with the axes the other way round, and sometimes with strings. All of
// those are accepted here, and everything downstream still sees [x0, y0, x1, y1] in 0..1.

const num = n => (typeof n === 'number' ? n : typeof n === 'string' && n.trim() !== '' ? Number(n) : NaN);

export function normaliseBox(box, width, height) {
  if (!Array.isArray(box) || box.length < 4) return null;
  const raw = box.slice(0, 4).map(num);
  if (!raw.every(n => Number.isFinite(n))) return null;

  // A line of writing is wider than it is tall. If the box arrives taller than wide, the four
  // numbers were given as [top, left, bottom, right]; swap them back before scaling.
  let [x0, y0, x1, y1] = raw;
  if (y1 - y0 > x1 - x0) [x0, y0, x1, y1] = [y0, x0, y1, x1];
  if (x1 < x0) [x0, x1] = [x1, x0];
  if (y1 < y0) [y0, y1] = [y1, y0];

  const max = Math.max(...[x0, y0, x1, y1].map(Math.abs));
  let out;
  if (max <= 1.05) {
    out = [x0, y0, x1, y1];                                     // already fractions
  } else if (width > 1 && height > 1 && x1 <= width && y1 <= height) {
    out = [x0 / width, y0 / height, x1 / width, y1 / height];   // pixels of the image that was sent
  } else if (max <= 1000.5) {
    out = [x0 / 1000, y0 / 1000, x1 / 1000, y1 / 1000];         // a 0..1000 grid
  } else {
    return null;                                                // fits no reading we can defend
  }

  if (!out.every(n => n >= -0.05 && n <= 1.05)) return null;
  const [a0, b0, a1, b1] = out.map(n => Math.min(1, Math.max(0, n)));
  if (a1 - a0 < 0.004 || b1 - b0 < 0.002) return null;           // too thin to circle honestly
  return [a0, b0, a1, b1];
}
