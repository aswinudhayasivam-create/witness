import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseBox } from '../public/lib/boxes.js';

const close = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1e-9);

test('a fractional box passes through unchanged', () => {
  const frac = [0.1845454545, 0.15, 0.2345454545, 0.4394736842];
  const out = normaliseBox(frac, 1100, 760);
  assert.ok(close(out, frac), JSON.stringify(out));
});

test('a pixel box on the same line normalises to the same fractions', () => {
  const pixels = [203, 114, 258, 334];            // what the live model actually returned
  const frac = [203 / 1100, 114 / 760, 258 / 1100, 334 / 760];
  const a = normaliseBox(pixels, 1100, 760);
  const b = normaliseBox(frac, 1100, 760);
  assert.ok(a && b, `${a} ${b}`);
  assert.ok(close(a, b), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
});

test('a pixel box with no image size is refused, not guessed', () => {
  assert.equal(normaliseBox([203, 114, 258, 334], undefined, undefined), null);
  assert.equal(normaliseBox([203, 114, 258, 334], 0, 0), null);
});

test('nonsense is refused', () => {
  assert.equal(normaliseBox(null, 100, 100), null);
  assert.equal(normaliseBox([0.1, 0.2, 0.3], 100, 100), null);
  assert.equal(normaliseBox([0.1, 0.2, 'x', 0.4], 100, 100), null);
  assert.equal(normaliseBox([0.4, 0.5, 0.1, 0.6], 100, 100), null);   // backwards is too thin once ordered
  assert.equal(normaliseBox([2, 0.2, 0.3, 0.4], 100, 100), null);     // mixed pixel and fraction
  assert.equal(normaliseBox([0.5, 0.5, 0.5005, 0.5006], 100, 100), null); // too small to circle
});

test('a fractional box slightly outside the edge is clamped, not dropped', () => {
  const out = normaliseBox([-0.01, 0.2, 0.99, 0.4], 100, 100);
  assert.deepEqual(out, [0, 0.2, 0.99, 0.4]);
});
