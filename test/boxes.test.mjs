import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseBox } from '../public/lib/boxes.js';

const close = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1e-9);
const INK = { x1: 0.115, y1: 0.2, x2: 0.332, y2: 0.257 };   // "3x + 5 = 20" on the 1100x760 sample

test('the named fields the model is asked for pass straight through', () => {
  assert.ok(close(normaliseBox(INK, 1100, 760), [0.115, 0.2, 0.332, 0.257]));
});

test('the key order in the reply cannot transpose the box', () => {
  const yFirst = { y1: INK.y1, x1: INK.x1, y2: INK.y2, x2: INK.x2 };
  assert.ok(close(normaliseBox(yFirst, 1100, 760), normaliseBox(INK, 1100, 760)));
});

test('named fields on a 0..1000 grid land in the same place', () => {
  const grid = { x1: 115, y1: 200, x2: 332, y2: 257 };
  assert.ok(close(normaliseBox(grid, 1100, 760), normaliseBox(INK, 1100, 760)));
});

test('a box that is taller than wide is refused, never turned round', () => {
  // the transposed box: if this were accepted and rotated, the ring lands on the wrong row
  const transposed = { x1: INK.y1, y1: INK.x1, x2: INK.y2, y2: INK.x2 };
  assert.equal(normaliseBox(transposed, 1100, 760), null);
  assert.equal(normaliseBox([0.2, 0.115, 0.257, 0.332], 1100, 760), null);
});

test('an out-of-order box is refused rather than reordered', () => {
  assert.equal(normaliseBox({ x1: 0.4, y1: 0.2, x2: 0.1, y2: 0.25 }, 1100, 760), null);
  assert.equal(normaliseBox({ x1: 0.1, y1: 0.25, x2: 0.4, y2: 0.2 }, 1100, 760), null);
});

test('a bare array is read as fractions or as a 0..1000 grid, never as pixels', () => {
  assert.ok(close(normaliseBox([0.115, 0.2, 0.332, 0.257], 1100, 760), [0.115, 0.2, 0.332, 0.257]));
  assert.ok(close(normaliseBox([115, 200, 332, 257], 1100, 760), [0.115, 0.2, 0.332, 0.257]));
  // the same numbers with no image size must land in the same place: size is not an input
  assert.ok(close(normaliseBox([115, 200, 332, 257], 0, 0), [0.115, 0.2, 0.332, 0.257]));
});

test('the row that was mis-circled is either right or refused', () => {
  // a reply that put the ring centre at 0.82 of the height, when the line sits at 0.62
  const wrong = [0.1, 0.79, 0.45, 0.86];        // wide, ordered, and simply in the wrong place
  const asIs = normaliseBox(wrong, 1100, 760);
  assert.ok(asIs, 'an ordered, line-shaped box cannot be detected as wrong: it is used as given');
  assert.ok(Math.abs((asIs[1] + asIs[3]) / 2 - 0.825) < 0.01);
  // the transposed version of the true box, which is what produced it, is refused
  assert.equal(normaliseBox([0.62, 0.115, 0.651, 0.332], 1100, 760), null);
});

test('nonsense is still refused', () => {
  assert.equal(normaliseBox(null, 100, 100), null);
  assert.equal(normaliseBox([0.1, 0.2, 0.3], 100, 100), null);
  assert.equal(normaliseBox({ x1: 0.1, y1: 0.2 }, 100, 100), null);
  assert.equal(normaliseBox(['a', 'b', 'c', 'd'], 100, 100), null);
  assert.equal(normaliseBox({ x1: 'a', y1: 'b', x2: 'c', y2: 'd' }, 100, 100), null);
  assert.equal(normaliseBox([5000, 6000, 7000, 8000], 1100, 760), null);
});

// The ten replies the deploy agent captured from the live endpoint, with the true position of the
// "x = 6" line measured off the image: y 0.601 to 0.651, x 0.124 to 0.216.
const TRUE_Y = [0.601, 0.651];
const centre = b => (b[1] + b[3]) / 2;

test('the four good replies from the live endpoint land on the line', () => {
  for (const reply of [[0.119, 0.601, 0.222, 0.655], [0.119, 0.597, 0.223, 0.655], [0.121, 0.601, 0.221, 0.665], [0.119, 0.601, 0.222, 0.655]]) {
    const b = normaliseBox(reply, 1100, 760);
    assert.ok(b, JSON.stringify(reply));
    assert.ok(Math.abs(centre(b) - 0.626) < 0.02, `${JSON.stringify(reply)} -> ${centre(b)}`);
  }
});

test('the two replies that were misread as pixels are grids, and land on the same line', () => {
  // the raw replies were on a 0..1000 grid; the old pixel branch divided them by 1100 and 760
  const wrong = [[122, 601, 219, 650], [113, 597, 222, 655]];
  for (const raw of wrong) {
    const b = normaliseBox(raw, 1100, 760);
    assert.ok(b, JSON.stringify(raw));
    assert.ok(Math.abs(centre(b) - 0.626) < 0.02, `${JSON.stringify(raw)} -> ${centre(b)}`);
    assert.ok(Math.abs(centre(b) - 0.82) > 0.1, 'must not inflate to the 0.82 cluster');
    assert.ok(close(b, normaliseBox([raw[0] / 1000, raw[1] / 1000, raw[2] / 1000, raw[3] / 1000], 1100, 760)));
  }
});

test('a box that cannot be a fraction or a grid is refused', () => {
  assert.equal(normaliseBox([122, 1601, 219, 650], 1100, 760), null);
  assert.equal(normaliseBox({ x1: 0.1, y1: 0.6, x2: 0.2, y2: 2400 }, 1100, 760), null);
});
