# Witness

A witness, in maths, is the value that proves a statement false. Photograph handwritten working and this app finds that value, uses it to prove the first line that does not follow from the one above, circles that line on your own paper, and draws the correction beside your steps.

One-variable linear equations only. It never marks work and never says an answer is correct.

## How the two halves are split

- **The model reads.** `api/analyze.js` sends the photo to Gemini and gets back the text of each line and where it sits on the page. That is all it is asked for. Its guess at the kind of mistake is shown as a guess.
- **Code decides.** `lib/linear.js` parses each line as a one-variable linear equation in exact fractions, solves it, and compares consecutive lines. Two lines follow when the same value satisfies both. When the same value does not, that line is the one that does not follow, and the app shows the substitution in numbers.

If a line cannot be parsed, the app says it could not check that line. That is a different statement from "nothing is wrong", and the page keeps them visibly apart.

## Run it

```bash
npm test                 # the checker's tests
npx vercel dev           # local, needs MODEL_API_KEY in the environment
```

Environment:

- `MODEL_API_KEY` — a Gemini API key (free tier is enough). Server side only.
- `MODEL_NAME` — optional, defaults to `gemini-3.5-flash-lite`.

## Who it is for, and what the terms say

For university students, 18 and over. Google's Gemini API terms (effective 23 March 2026) require the API user to be 18 or older and say the API must not be part of a service "directed towards or is likely to be accessed by individuals under the age of 18". They also describe the API as being for developers building for professional or business purposes rather than consumer use, which is why this is presented as a student prototype rather than a product for children.

On the free tier Google states that content sent to the API is used to improve its products, and that human reviewers may read API input and output. The page says this next to the photo button, and the app asks for a photo of the working rather than of a name or a face.

## Notes

- Photos are shrunk to 1400 px in the browser before upload, because the host caps request size.
- `samples/wrong-working.jpg` is a rendered sample page, not a photograph, so the demo works without a camera.
- Built on whiteboard-ai-tutor (MIT). See `NOTICE.md` for exactly what was copied and what was added.
