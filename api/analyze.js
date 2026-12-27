// The only serverless function. It reads handwriting and nothing else.
// It never decides that a line is wrong: the checker in lib/linear.js does that, in the browser.
import { normaliseBox } from '../public/lib/boxes.js';

export const config = { maxDuration: 30 };

const MODEL = process.env.MODEL_NAME || 'gemini-3.5-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_BASE64 = 3_500_000; // ~2.6 MB of image; the browser shrinks photos well below this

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
            type: 'ARRAY',
            description: 'Tight bounding box of this line, as fractions of image width and height: [x0, y0, x1, y1].',
            items: { type: 'NUMBER' },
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
- The box must cover that line only, as fractions of the image size: [left, top, right, bottom], each between 0 and 1.
- hypothesis is one short sentence naming the kind of mistake you suspect, or an empty string. It is a guess for the student to consider, never a verdict.

Return JSON only.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }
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

  let upstream, payload;
  try {
    upstream = await fetch(`${ENDPOINT}/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(25_000),
    });
    payload = await upstream.json().catch(() => null);
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError';
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'Reading the photo took too long. Try again, or use a smaller photo.' : 'The reading service could not be reached.' });
  }

  if (!upstream.ok) {
    const message = payload?.error?.message || `The reading service answered ${upstream.status}.`;
    const quota = upstream.status === 429 || /quota|rate/i.test(message);
    return res.status(upstream.status === 429 ? 429 : 502).json({
      error: quota ? 'The free reading quota is used up for now. Try again in a minute.' : `The reading service refused the request: ${message}`,
    });
  }

  const text = payload?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('') || '';
  let parsed;
  try { parsed = JSON.parse(text); } catch { return res.status(502).json({ error: 'The reading came back in a shape I could not use. Try again.' }); }

  const lines = (Array.isArray(parsed.lines) ? parsed.lines : [])
    .map(l => ({
      text: typeof l?.text === 'string' ? l.text.trim() : '',
      readable: l?.readable !== false,
      // The model is asked for fractions and sometimes answers in pixels; both are
      // accepted here so that a real position is never thrown away over its units.
      box: normaliseBox(l?.box, width, height),
    }))
    .filter(l => l.text);

  if (!lines.length) return res.status(200).json({ lines: [], hypothesis: '', model: MODEL, empty: true });

  return res.status(200).json({
    lines,
    hypothesis: typeof parsed.hypothesis === 'string' ? parsed.hypothesis.trim().slice(0, 240) : '',
    model: MODEL,
  });
}
