// The server function on its own: what it sends to Gemini, and what it hands back.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MODEL_API_KEY = 'test-key';
const { default: handler } = await import('../api/analyze.js');

const reply = (lines, hypothesis = '') => ({ ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines, hypothesis }) }] } }] }) });
const res = () => ({ code: 0, body: null, setHeader() {},
  status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
const call = async (body, method = 'POST') => {
  const r = res();
  await handler({ method, body }, r);
  return r;
};
const close = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1e-9);

test('a 0..1000 grid reply comes back as fractions, whatever the image size', async () => {
  let sent;
  globalThis.fetch = async (_url, init) => { sent = JSON.parse(init.body); return reply([{ text: 'x = 6', readable: true, box: [122, 601, 219, 650] }]); };
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760 });
  assert.equal(r.code, 200);
  const box = r.body.lines[0].box;
  assert.ok(close(box, [0.122, 0.601, 0.219, 0.65]), JSON.stringify(box));
  // the shape that broke a live deploy must never come back
  assert.equal(sent.generationConfig.thinkingConfig, undefined);
  assert.equal(sent.generationConfig.temperature, 0);
  assert.equal(sent.generationConfig.responseMimeType, 'application/json');
});

test('the live reply is taken as it came', async () => {
  // the exact box a live call gave for "3x + 5 = 20" on the sample, in fractions, x first
  globalThis.fetch = async () => reply([{ text: '3x + 5 = 20', readable: true, box: [0.111, 0.201, 0.334, 0.264] }]);
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760 });
  assert.ok(close(r.body.lines[0].box, [0.111, 0.201, 0.334, 0.264]), JSON.stringify(r.body.lines[0].box));
});

test('a box with no image size still gets placed on the 0..1000 grid', async () => {
  globalThis.fetch = async () => reply([{ text: 'x = 6', readable: true, box: [123, 600, 216, 651] }]);
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg' });
  assert.equal(r.code, 200);
  assert.ok(close(r.body.lines[0].box, [0.123, 0.6, 0.216, 0.651]), JSON.stringify(r.body.lines[0].box));
});

test('fractional boxes pass through untouched', async () => {
  globalThis.fetch = async () => reply([{ text: 'x = 6', readable: true, box: [0.1, 0.2, 0.4, 0.3] }]);
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760 });
  assert.ok(close(r.body.lines[0].box, [0.1, 0.2, 0.4, 0.3]));
});

test('the model never supplies a verdict', async () => {
  globalThis.fetch = async () => reply([{ text: 'x = 6', readable: true, box: [0.1, 0.2, 0.4, 0.3], verdict: 'wrong' }], 'divide by 3');
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760 });
  assert.deepEqual(Object.keys(r.body).sort(), ['hypothesis', 'lines', 'model']);
  assert.equal(r.body.lines[0].verdict, undefined);
});

test('nothing read is an empty answer, not an error', async () => {
  globalThis.fetch = async () => reply([]);
  const r = await call({ image: 'AAAA' });
  assert.equal(r.code, 200);
  assert.equal(r.body.empty, true);
  assert.deepEqual(r.body.lines, []);
});

test('bad requests are refused with a readable reason', async () => {
  assert.equal((await call({ image: 'AAAA' }, 'GET')).code, 405);
  assert.equal((await call({})).code, 400);
  assert.equal((await call({ image: 'AAAA', mimeType: 'application/pdf' })).code, 415);
  assert.equal((await call({ image: 'A'.repeat(3_600_000) })).code, 413);
});

test('an upstream failure and a quota refusal stay distinguishable', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) });
  assert.equal((await call({ image: 'AAAA' })).code, 429);
  globalThis.fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'API key not valid' } }) });
  const r = await call({ image: 'AAAA' });
  assert.equal(r.code, 502);
  assert.match(r.body.error, /not set up correctly|refused the request/, r.body.error);
  globalThis.fetch = async () => { throw Object.assign(new Error('x'), { name: 'TimeoutError' }); };
  assert.equal((await call({ image: 'AAAA' })).code, 504);
});

// ── the single retry ──
const busy = () => ({ ok: false, status: 503, json: async () => ({ error: { message: 'The model is overloaded. Please try again later.' } }) });

test('a 503 followed by a good answer returns the reading, after exactly one retry', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return calls === 1 ? busy() : reply([{ text: 'x = 6', readable: true, box: [0.1, 0.2, 0.4, 0.3] }]); };
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760 });
  assert.equal(calls, 2, 'it must try twice and no more');
  assert.equal(r.code, 200);
  assert.equal(r.body.lines[0].text, 'x = 6');
});

test('two 503s give the mapped error, not a loop', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return busy(); };
  const r = await call({ image: 'AAAA' });
  assert.equal(calls, 2, 'two attempts maximum');
  assert.equal(r.code, 502);
  assert.match(r.body.error, /busy/, r.body.error);
});

test('a 400 is permanent and is not retried', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return { ok: false, status: 400, json: async () => ({ error: { message: 'API key not valid' } }) }; };
  const r = await call({ image: 'AAAA' });
  assert.equal(calls, 1, 'a 400 must not be retried');
  assert.equal(r.code, 502);
});

test('a network failure is retried once, then reported', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('socket hang up'); };
  const r = await call({ image: 'AAAA' });
  assert.equal(calls, 2);
  assert.equal(r.code, 502);
  assert.match(r.body.error, /could not be reached/);
});

// ── the targeted call that places one line ──
const boxReply = box => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ box }) }] } }] }) });

test('the box call asks about one line and normalises what comes back', async () => {
  let sent, calls = 0;
  globalThis.fetch = async (_u, init) => { calls += 1; sent = JSON.parse(init.body); return boxReply({ x1: 203, y1: 258, x2: 524, y2: 456 }); };
  const r = await call({ mode: 'box', image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760, text: 'x = 6' });
  assert.equal(calls, 1, 'one attempt, no retry');
  assert.equal(r.code, 200);
  // named fields on the 0..1000 scale, turned into [x0, y0, x1, y1] fractions
  assert.ok(close(r.body.box, [0.203, 0.258, 0.524, 0.456]), JSON.stringify(r.body.box));
  const prompt = sent.contents[0].parts[1].text;
  assert.match(prompt, /x = 6/, 'the prompt names the one line');
  assert.match(prompt, /x1/, 'and asks for named fields, not an array');
  assert.equal(sent.contents[0].parts[0].inlineData.data, 'AAAA');
});

test('the box call answers null rather than guessing', async () => {
  globalThis.fetch = async () => boxReply(null);
  assert.equal((await call({ mode: 'box', image: 'AAAA', width: 1100, height: 760, text: 'x = 6' })).body.box, null);
  globalThis.fetch = async () => boxReply({ x1: 0.9, y1: 0.9, x2: 0.9005, y2: 0.9006 });   // too small to circle
  assert.equal((await call({ mode: 'box', image: 'AAAA', width: 1100, height: 760, text: 'x = 6' })).body.box, null);
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  assert.equal((await call({ mode: 'box', image: 'AAAA', width: 100, height: 100, text: 'x = 6' })).body.box, null);
  globalThis.fetch = async () => { throw new Error('down'); };
  assert.equal((await call({ mode: 'box', image: 'AAAA', width: 100, height: 100, text: 'x = 6' })).body.box, null);
});

test('the box call without a line is a bad request', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return boxReply(null); };
  assert.equal((await call({ mode: 'box', image: 'AAAA' })).code, 400);
  assert.equal(calls, 0, 'nothing is sent to the model');
});

test('an ordinary error is not reported as a spent quota', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'generateContent: bad request, the model name is wrong' } }) });
  const r = await call({ image: 'AAAA' });
  assert.equal(r.code, 502);
  assert.doesNotMatch(r.body.error, /quota/, r.body.error);
  globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'You exceeded your current quota' } }) });
  assert.equal((await call({ image: 'AAAA' })).code, 429);
});

test('a line the reader could not make out is kept, not dropped', async () => {
  globalThis.fetch = async () => reply([
    { text: '3x = 15', readable: true, box: [0.1, 0.2, 0.4, 0.28] },
    { text: '', readable: false, box: [0.1, 0.4, 0.4, 0.48] },
  ]);
  const r = await call({ image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760 });
  assert.equal(r.body.lines.length, 2, JSON.stringify(r.body.lines));
  assert.equal(r.body.lines[1].readable, false);
});

/* ── the wider second reading pass ── */
const rereadReply = (text, readable = true) => ({ ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ text, readable }) }] } }] }) });

test('the second reading pass answers with one line and nothing else', async () => {
  let sent;
  globalThis.fetch = async (_url, init) => { sent = JSON.parse(init.body); return rereadReply('2x = 17 + 5'); };
  const r = await call({ mode: 'reread', image: 'AAAA', mimeType: 'image/jpeg', width: 1100, height: 760, text: '2x = 1? + 5', box: [0.1, 0.2, 0.9, 0.3] });
  assert.equal(r.code, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['readable', 'text'], 'a second read never carries a verdict');
  assert.equal(r.body.text, '2x = 17 + 5');
  assert.equal(r.body.readable, true);
  const prompt = sent.contents[0].parts[1].text;
  assert.match(prompt, /1100 pixels wide and 760 pixels tall/, 'the image size is supplied');
  assert.match(prompt, /x1=0\.100/, 'and the box, when there is one');
  assert.match(prompt, /2x = 1\? \+ 5/, 'and the reading it is being asked about');
  assert.equal(sent.generationConfig.temperature, 0);
});

test('a second read without a box still sends the image and the line', async () => {
  let sent;
  globalThis.fetch = async (_url, init) => { sent = JSON.parse(init.body); return rereadReply('x = 6'); };
  const r = await call({ mode: 'reread', image: 'AAAA', mimeType: 'image/jpeg', text: 'x = 6' });
  assert.equal(r.body.text, 'x = 6');
  assert.doesNotMatch(sent.contents[0].parts[1].text, /x1=/);
  assert.equal(sent.contents[0].parts[0].inlineData.data, 'AAAA');
});

test('a refused or failed second read is an empty answer, not an error', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  let r = await call({ mode: 'reread', image: 'AAAA', text: 'x = 6' });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { text: null, readable: false });
  globalThis.fetch = async () => { throw new Error('down'); };
  r = await call({ mode: 'reread', image: 'AAAA', text: 'x = 6' });
  assert.deepEqual(r.body, { text: null, readable: false });
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) });
  r = await call({ mode: 'reread', image: 'AAAA', text: 'x = 6' });
  assert.deepEqual(r.body, { text: null, readable: false });
});

test('a second read with no line to read is refused before the model is called', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return rereadReply('x = 6'); };
  assert.equal((await call({ mode: 'reread', image: 'AAAA' })).code, 400);
  assert.equal((await call({ mode: 'reread', image: 'AAAA', text: '   ' })).code, 400);
  assert.equal(calls, 0, 'nothing is sent to the model');
});

test('a second read that still cannot be read says so rather than inventing a line', async () => {
  globalThis.fetch = async () => rereadReply('', false);
  const r = await call({ mode: 'reread', image: 'AAAA', text: 'x = ?' });
  assert.deepEqual(r.body, { text: null, readable: false });
});

test('the minute allowance is counted per visitor, and a different visitor is not punished', async () => {
  globalThis.fetch = async () => reply([{ text: 'x = 6', readable: true, box: [0.1, 0.2, 0.4, 0.3] }]);
  const who = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  const ask = ip => { const r = res(); return handler({ method: 'POST', body: { image: 'AAAA' }, headers: { 'x-forwarded-for': ip } }, r).then(() => r); };
  // twelve in the minute are allowed, the thirteenth is refused
  for (let i = 0; i < 12; i += 1) assert.equal((await ask(who)).code, 200, `request ${i + 1}`);
  assert.equal((await ask(who)).code, 429);
  assert.match((await ask(who)).body.error, /Too many checks in a minute/);
  // a second visitor is counted separately, so a shared address does not lock everyone out
  assert.equal((await ask(`${who}-other`)).code, 200);
});
