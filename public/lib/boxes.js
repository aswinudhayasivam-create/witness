// Turning whatever the model sends for a line's position into fractions of the image.
// The model is asked for fractions; it sometimes answers in pixels instead, so both are accepted
// and everything downstream still sees 0..1.

export function normaliseBox(box, width, height) {
  if (!Array.isArray(box) || box.length !== 4) return null;
  if (!box.every(n => typeof n === 'number' && Number.isFinite(n))) return null;

  // Any component above 1 can only be a pixel coordinate: fractions stop at 1.
  const inPixels = box.some(n => n > 1);
  let out;
  if (inPixels) {
    if (!(width > 1) || !(height > 1)) return null;          // pixels with no image size to divide by
    out = [box[0] / width, box[1] / height, box[2] / width, box[3] / height];
  } else {
    out = box.slice();
  }

  if (!out.every(n => n >= -0.05 && n <= 1.05)) return null;  // fits neither reading
  const [x0, y0, x1, y1] = out.map(n => Math.min(1, Math.max(0, n)));
  if (x1 - x0 < 0.004 || y1 - y0 < 0.002) return null;        // too thin to circle honestly
  return [x0, y0, x1, y1];
}
