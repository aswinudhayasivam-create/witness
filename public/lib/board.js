// Geometry shared by the page and the printed report, so a circle lands in the same place on
// both. Nothing here decides anything: it turns a box into ink.

/** The board's height for a photo, in board units where the width is 1000. */
export const boardHeight = (w, h) => (w > 0 ? 1000 * h / w : 1000);

/**
 * An open, slightly uneven loop, the way a person rings a line with a pencil.
 * box is [y0, x0, y1, x1] on the 0..1000 grid the page uses.
 */
export function ringPath(box, height) {
  const H = height;
  const [y0, x0, y1, x1] = box.map((v, i) => v / 1000 * (i % 2 ? 1000 : H));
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
