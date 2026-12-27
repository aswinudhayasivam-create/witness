import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseBox } from '../public/lib/boxes.js';

const close = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1e-9);

test('a fractional box passes through unchanged', () => {
  const frac = [0.115, 0.2, 0.332, 0.257];        // a line of writing: wider than tall
  const out = normaliseBox(frac, 1100, 760);
  assert.ok(close(out, frac), JSON.stringify(out));
});

test('a pixel box on the same line normalises to the same fractions', () => {
  const pixels = [127, 152, 365, 195];            // the ink of "3x + 5 = 20" on the 1100x760 sample
  const frac = [127 / 1100, 152 / 760, 365 / 1100, 195 / 760];
  const a = normaliseBox(pixels, 1100, 760);
  const b = normaliseBox(frac, 1100, 760);
  assert.ok(a && b, `${a} ${b}`);
  assert.ok(close(a, b), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
});

test('the live pixel reply, which came back taller than wide, is turned the right way round', () => {
  // [203, 114, 258, 334] from a live call is 55 wide and 220 tall: no line of writing looks
  // like that, so it was given as [top, left, bottom, right]. Turned round it is a line.
  const out = normaliseBox([203, 114, 258, 334], 1100, 760);
  assert.ok(close(out, [114 / 1100, 203 / 760, 334 / 1100, 258 / 760]), JSON.stringify(out));
  assert.ok(out[2] - out[0] > out[3] - out[1], 'a line box must end up wider than tall');
});

test('a pixel box with no image size falls back to the 0..1000 grid Gemini documents', () => {
  const out = normaliseBox([203, 114, 258, 334], 0, 0);
  assert.ok(out, 'a box we can still place beats no circle at all');
  assert.ok(close(out, [0.114, 0.203, 0.334, 0.258]), JSON.stringify(out));
});

test('nonsense is refused', () => {
  assert.equal(normaliseBox(null, 100, 100), null);
  assert.equal(normaliseBox([0.1, 0.2, 0.3], 100, 100), null);
  assert.equal(normaliseBox([0.1, 0.2, 'x', 0.4], 100, 100), null);
  assert.ok(normaliseBox([0.4, 0.5, 0.1, 0.6], 100, 100), 'corners given the wrong way round are put in order');
  assert.equal(normaliseBox([2, 0.2, 0.3, 0.4], 100, 100), null);     // mixed pixel and fraction
  assert.equal(normaliseBox([0.5, 0.5, 0.5005, 0.5006], 100, 100), null); // too small to circle
});

test('a fractional box slightly outside the edge is clamped, not dropped', () => {
  const out = normaliseBox([-0.01, 0.2, 0.99, 0.4], 100, 100);
  assert.deepEqual(out, [0, 0.2, 0.99, 0.4]);
});

test('the reply the live model actually gave is taken as it comes', () => {
  // run 1 of the live sample, for "3x + 5 = 20" on the 1100x760 page
  const live = [0.111, 0.201, 0.334, 0.264];
  assert.ok(close(normaliseBox(live, 1100, 760), live));
});

test('a box given as [top, left, bottom, right] is turned the right way round', () => {
  const ink = [0.115, 0.2, 0.332, 0.257];               // where the line really is
  const asTopLeft = [ink[1], ink[0], ink[3], ink[2]];
  assert.ok(close(normaliseBox(asTopLeft, 1100, 760), ink), JSON.stringify(normaliseBox(asTopLeft, 1100, 760)));
});

test('a 0..1000 grid is read as a grid when pixels make no sense', () => {
  const out = normaliseBox([115, 900, 332, 957], 1100, 760);   // y beyond the image: a grid
  assert.ok(out && close(out, [0.115, 0.9, 0.332, 0.957]), JSON.stringify(out));
});

test('boxes that arrive as strings are not thrown away', () => {
  assert.ok(close(normaliseBox(['0.111', '0.201', '0.334', '0.264'], 1100, 760), [0.111, 0.201, 0.334, 0.264]));
  assert.ok(close(normaliseBox(['122', '153', '367', '201'], 1100, 760), [122 / 1100, 153 / 760, 367 / 1100, 201 / 760]));
});

test('a nested or padded box is read, and nonsense is still refused', () => {
  assert.ok(normaliseBox([0.111, 0.201, 0.334, 0.264, 99], 1100, 760), 'extra values are ignored');
  assert.equal(normaliseBox([{ x: 1 }, 0.2, 0.3, 0.4], 1100, 760), null);
  assert.equal(normaliseBox(['a', 'b', 'c', 'd'], 1100, 760), null);
  assert.equal(normaliseBox([5000, 6000, 7000, 8000], 1100, 760), null);
});
