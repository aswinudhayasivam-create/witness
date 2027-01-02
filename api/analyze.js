// The only serverless function. It reads handwriting and nothing else.
// It never decides that a line is wrong: the checker in lib/linear.js does that, in the browser.
import { normaliseBox } from '../public/lib/boxes.js';

export const config = { maxDuration: 30 };

const MODEL = process.env.MODEL_NAME || 'gemini-3.5-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_BASE64 = 3_500_000; // ~2.6 MB of image; the browser shrinks photos well below this
// One retry, never more: a live run met a 503 "high demand" and the visitor saw a failure.
// 12 s then 8 s, plus the pause, stays inside the 30 s function cap.
const ATTEMPT_TIMEOUTS = [20_000, 7_000];   // a slow-but-fine read must not be cut off
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);   // 400 and 413 are permanent
const BACKOFF_MS = 500;
// The follow-up that places one line. One attempt, short: the main read may already have
// used 20.7 s of the function's 30 s, and a missing circle is not worth a timeout.
const BOX_TIMEOUT = 4_000;   // two attempts, plus the pause, still well inside the cap

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    lines: {
      type: 'ARRAY',
      description: 'One entry per line of handwritten working, top to bottom.',
      items: {
        type: 'OBJECT',
        properties: {
          text: { type: 'STRING', description: 'The line transcribed exactly as written.' },
          readable: { type: 'BOOLEAN', description: 'false only when some character could not be read with confidence.' },
          box: {
            type: 'OBJECT',
            description: 'Tight box around this one line, as fractions of the image width and height.',
            properties: {
              x1: { type: 'NUMBER', description: 'Left edge, 0 to 1.' },
              y1: { type: 'NUMBER', description: 'Top edge, 0 to 1.' },
              x2: { type: 'NUMBER', description: 'Right edge, 0 to 1.' },
              y2: { type: 'NUMBER', description: 'Bottom edge, 0 to 1.' },
            },
            required: ['x1', 'y1', 'x2', 'y2'],
            propertyOrdering: ['x1', 'y1', 'x2', 'y2'],
          },
        },
        required: ['text', 'readable', 'box'],
        propertyOrdering: ['text', 'readable', 'box'],
      },
    },
    hypothesis: {
      type: 'STRING',
      description: 'One short sentence naming the kind of mistake you suspect, if any. Empty string if you cannot tell. This is only a guess and will not be shown as a finding.',
    },
  },
  required: ['lines'],
  propertyOrdering: ['lines', 'hypothesis'],
};

const PROMPT = `You transcribe handwritten school mathematics. You are not a tutor and you do not mark anything.

For every line of handwriting in the image, top to bottom, write what the line says, character by character.

Rules:
- Transcribe only what is written. Do not solve, simplify, correct, complete or tidy anything. If a line is wrong, copy the wrong line exactly.
- Keep digits, signs, letters, brackets, subscripts and exponents exactly as written. If the paper says 2x, write 2x. Never write 2*x, and never add spaces inside a number.
- Use a single letter for each variable exactly as written. Do not turn a digit into a letter or a letter into a digit. If you are unsure whether a mark is a letter or a digit, set readable to false and put your best reading in text.
- Ignore crossed-out work unless it is the only thing on the line. Ignore the page, the pen, the lighting and any printed text.
- The box must cover that line only, as four named numbers between 0 and 1: x1 is the left edge, y1 the top, x2 the right, y2 the bottom, all as fractions of the image width and height. x1 is always less than x2, and y1 always less than y2. A line of writing is wider than it is tall.
- hypothesis is one short sentence naming the kind of mistake you suspect, or an empty string. It is a guess for the student to consider, never a verdict.

Return JSON only.`;

// One attempt at the model, with its own timeout. Never throws.
async function askGemini(request, key, ms) {
  try {
    const upstream = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(ms),
    });
    const payload = await upstream.json().catch(() => null);
    return { upstream, payload };
  } catch (err) {
    return { error: err?.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}

// What a visitor is told, by status. Never Google's text, and never a guess at the cause.
function refusal(status) {
  if (status === 429) return 'The free reading quota is used up for now. Try again in a minute.';
  if (status >= 500) return 'The handwriting reader is busy. Try again in a minute.';
  if (status === 401 || status === 403 || status === 404) return 'The handwriting reader is not set up correctly. This is not a problem with your photo.';
  return 'The handwriting reader refused the request. If another photo fails too, the problem is on our side.';
}

const BOX_PROMPT = (text, again) => `This image contains handwritten school mathematics. Exactly one line of the working reads: ${text}

Give the tight box around that one line as four named numbers between 0 and 1: x1 (left edge), y1 (top edge), x2 (right edge), y2 (bottom edge), each a fraction of the image width and height. x1 is always less than x2 and y1 always less than y2. A line of writing is wider than it is tall. Do not include any other line.${again ? ' Answer with the four named fields, never with a bare array.' : ''} If you cannot find that line, return {"box": null}.

Return JSON only.`;

const BOX_SCHEMA = {
  type: 'OBJECT',
  properties: {
    box: {
      type: 'OBJECT',
      nullable: true,
      description: 'Tight box of the one line as four named fractions of the image width and height, or null when the line cannot be found.',
      properties: {
        x1: { type: 'NUMBER', description: 'Left edge, 0 to 1.' },
        y1: { type: 'NUMBER', description: 'Top edge, 0 to 1.' },
        x2: { type: 'NUMBER', description: 'Right edge, 0 to 1.' },
        y2: { type: 'NUMBER', description: 'Bottom edge, 0 to 1.' },
      },
      required: ['x1', 'y1', 'x2', 'y2'],
      propertyOrdering: ['x1', 'y1', 'x2', 'y2'],
    },
  },
};

// One line, one box. Never a verdict, and never more than one attempt.
async function placeLine({ image, mimeType, width, height, text }, key) {
  // Two attempts at most, and the second asks a slightly different way (a 0..1000 grid rather
  // than fractions), because asking the same question twice the same way rarely helps.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const request = {
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: image } }, { text: BOX_PROMPT(text, attempt > 0) }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: BOX_SCHEMA },
    };
    const call = await askGemini(request, key, BOX_TIMEOUT);
    if (call.error || !call.upstream?.ok) { if (attempt === 0) await new Promise(d => setTimeout(d, 300)); continue; }
    const said = call.payload?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('') || '';
    let box = null;
    try { box = normaliseBox(JSON.parse(said)?.box, width, height); } catch { box = null; }
    if (box) return box;
    if (attempt === 0) await new Promise(d => setTimeout(d, 300));
  }
  return null;
}

// The wider second reading pass: one line the first read was unsure of, asked for again on its
// own, with the image size supplied. One attempt and a short timeout, because the page already
// shows the line as a best guess: a slow second read is worse than the honest guess it replaces.
const REREAD_TIMEOUT = 8_000;

const REREAD_PROMPT = (text, box, width, height) => `This image contains handwritten school mathematics${width > 1 && height > 1 ? `, ${width} pixels wide and ${height} pixels tall` : ''}. One line of the working was read as: ${text}${box
  ? `, and that line sits inside the box x1=${box[0].toFixed(3)}, y1=${box[1].toFixed(3)}, x2=${box[2].toFixed(3)}, y2=${box[3].toFixed(3)} as fractions of the image width and height`
  : ''}. The reader was not sure of it.

Read that one line again, character by character, and answer with the line as it is written.

Rules:
- Transcribe only what is written. Do not solve, simplify, correct, complete or tidy anything. If the line is wrong, copy the wrong line exactly.
- Keep digits, signs, letters, brackets and spaces exactly as written. Never add a multiplication sign or a space inside a number.
- Use the box above to find the line when it is given, and answer with that line only, never with the rest of the page.
- If a character still cannot be read with confidence, set readable to false and put your best reading in text.

Return JSON only.`;

const REREAD_SCHEMA = {
  type: 'OBJECT',
  properties: {
    text: { type: 'STRING', description: 'The one line, transcribed exactly as written.' },
    readable: { type: 'BOOLEAN', description: 'false only when some character still could not be read with confidence.' },
  },
  required: ['text', 'readable'],
  propertyOrdering: ['text', 'readable'],
};

// One line, read once more. Never a verdict: it answers with text and nothing else.
async function rereadLine({ image, mimeType, text, box, width, height }, key) {
  const request = {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: image } }, { text: REREAD_PROMPT(text, box, width, height) }] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: REREAD_SCHEMA },
  };
  const call = await askGemini(request, key, REREAD_TIMEOUT);
  if (call.error || !call.upstream?.ok) return null;
  const said = call.payload?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('') || '';
  let out;
  try { out = JSON.parse(said); } catch { return null; }
  const line = typeof out?.text === 'string' ? out.text.trim().slice(0, 120) : '';
  if (!line) return null;
  return { text: line, readable: out.readable !== false };
}

// A brake on one visitor using up the free quota. Memory is per server instance, so this slows
// abuse rather than stopping it: also set a rate limit rule in the Vercel firewall.
const seen = new Map();
const LIMIT = 12, WINDOW_MS = 60_000;
function tooMany(req) {
  const who = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  if (!who) return false;
  const now = Date.now(), recent = (seen.get(who) ?? []).filter(t => now - t < WINDOW_MS);
  recent.push(now);
  if (seen.size > 5000) seen.clear();
  seen.set(who, recent);
  return recent.length > LIMIT;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }
  // Browsers send this header themselves, so another site cannot use this page's key.
  const from = req.headers?.['sec-fetch-site'];
  if (from && from !== 'same-origin') return res.status(403).json({ error: 'This only works from the Witness page.' });
  if (tooMany(req)) return res.status(429).json({ error: 'Too many checks in a minute. Wait a moment and try again.' });
  const key = process.env.MODEL_API_KEY;
  if (!key) return res.status(500).json({ error: 'The server has no model key configured, so nothing can be read. This is a setup problem, not a problem with your photo.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'The request was not valid JSON.' }); } }
  const image = body?.image;
  const mimeType = body?.mimeType || 'image/jpeg';
  const width = Number(body?.width) || 0;      // the size the browser actually sent
  const height = Number(body?.height) || 0;
  if (typeof image !== 'string' || !image) return res.status(400).json({ error: 'No image arrived. Choose a photo and try again.' });
  if (image.length > MAX_BASE64) return res.status(413).json({ error: 'That photo is still too large after shrinking. Try again, or crop it to the working.' });
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(mimeType)) return res.status(415).json({ error: 'That file type cannot be read. Use a JPEG or PNG photo.' });

  // The follow-up that places the one line the checker proved wrong. It answers with a box or
  // with null; a failure here only costs the circle, never the verdict.
  if (body?.mode === 'box') {
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 120) : '';
    if (!text) return res.status(400).json({ error: 'No line to place.', box: null });
    if (image.length > MAX_BASE64) return res.status(413).json({ error: 'That photo is still too large after shrinking.', box: null });
    return res.status(200).json({ box: await placeLine({ image, mimeType, width, height, text }, key) });
  }

  // The wider second reading pass. A failure here costs nothing: the page keeps the line flagged
  // as a best guess, which is what it was already showing.
  if (body?.mode === 'reread') {
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 120) : '';
    if (!text) return res.status(400).json({ error: 'No line to read again.', text: null });
    const box = normaliseBox(body?.box, width, height);
    const again = await rereadLine({ image, mimeType, text, box, width, height }, key);
    return res.status(200).json(again ?? { text: null, readable: false });
  }

  const request = {
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { mimeType, data: image } },
        { text: PROMPT },
      ],
    }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
      // No thinkingConfig here: gemini-3.5-flash-lite rejects thinkingBudget with
      // 400 INVALID_ARGUMENT, which turned every live request into a 502.
    },
  };

  let upstream, payload, failure;
  for (let attempt = 0; attempt < ATTEMPT_TIMEOUTS.length; attempt += 1) {
    const call = await askGemini(request, key, ATTEMPT_TIMEOUTS[attempt]);
    if (call.error) {
      failure = call.error;                       // a timeout counts as a network failure
    } else {
      upstream = call.upstream;
      payload = call.payload;
      failure = null;
      // A permanent answer (400, 413, a good reply) ends it here; a busy service gets one more go.
      if (call.upstream.ok || !RETRY_STATUS.has(call.upstream.status)) break;
    }
    if (attempt < ATTEMPT_TIMEOUTS.length - 1) await new Promise(done => setTimeout(done, BACKOFF_MS));
  }
  if (!upstream) {
    return res.status(failure === 'timeout' ? 504 : 502).json({
      error: failure === 'timeout' ? 'Reading the photo took too long. Try again, or use a smaller photo.' : 'The reading service could not be reached.',
    });
  }

  if (!upstream.ok) {
    // Google's own wording stays in the log: "generateContent" contains "rate", and raw provider
    // text in front of a student is both confusing and a way to leak configuration.
    console.error('Gemini refused:', upstream.status, payload?.error?.status || '');
    return res.status(upstream.status === 429 ? 429 : 502).json({ error: refusal(upstream.status) });
  }

  const text = payload?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('') || '';
  let parsed;
  try { parsed = JSON.parse(text); } catch { return res.status(502).json({ error: 'The reading came back in a shape I could not use. Try again.' }); }

  const lines = (Array.isArray(parsed?.lines) ? parsed.lines : [])
    .map(l => ({
      text: typeof l?.text === 'string' ? l.text.trim() : '',
      readable: l?.readable !== false,
      // The model is asked for fractions and sometimes answers in pixels; both are
      // accepted here so that a real position is never thrown away over its units.
      box: normaliseBox(l?.box, width, height),   // named fields, or a bare array read x-first only
    }))
    .filter(l => l.text || !l.readable);   // a line nobody could read is still a line

  if (!lines.length) return res.status(200).json({ lines: [], hypothesis: '', model: MODEL, empty: true });

  return res.status(200).json({
    lines,
    hypothesis: typeof parsed?.hypothesis === 'string' ? parsed.hypothesis.trim().slice(0, 240) : '',
    model: MODEL,
  });
}
