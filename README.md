# Witness

A student photographs their own working for a one-variable linear equation. The app reads the handwriting, finds the first line that does not follow from the line before it, circles it on the photo and draws the correction beside it.

**The model reads. Code decides.** Gemini transcribes each line and may offer a guess at what went wrong. It is never asked for a verdict, and nothing it says can cause a circle. `public/checker.js` works out the value that balances the line before, substitutes that same value into the line after, and circles the line only if it no longer balances. If that cannot be shown, nothing is circled and the app says it could not check the step. The correction is also worked out by code, from the last good line.

## Run it

You need Node 20 or later, a free Vercel account and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

1. Make a file called `.env.local` in this folder containing `MODEL_API_KEY=your-key`. Git ignores it.
2. Run `npx vercel dev` and open the address it prints. The first run asks you to sign in and link a project.

`npm test` runs the checker's tests. They need no key.

## Deploy it

1. Put this folder in a GitHub repository.
2. In Vercel, choose Add New, then Project, and import it. Leave the framework as "Other" and the build settings empty.
3. Before deploying, add an environment variable named `MODEL_API_KEY` with your key.
4. Deploy. If you add or change the key later, redeploy.

If the page says the handwriting reader is not working, look at the function's logs in Vercel for the Gemini status: 400 or 403 usually means the key, 404 the model name, which is set with the `MODEL_NAME` variable in `api/analyze.js`.

To stay on the free tier, use a key from a Google project with no billing account.

## The interface

`public/index.html`, `public/styles.css` and `public/app.js` are the interface. They show the verdict and never decide it. There is no framework, build step or dependency.

Under the photo button there is a quieter line, "or try the sample", which runs `public/wrong-working.jpg` through the same path a real upload takes. Below the verdict, "What I read" lists each line the model returned; each line is editable, and typing in one re-runs the check after a short pause, so a student can fix a single character instead of re-photographing the page. A line that is not an equation is listed as context and is left out of the numbering.

## What it cannot do

It handles one-variable linear equations and nothing else: no powers, no letter under a fraction, no simultaneous equations, no inequalities, and no row with two equals signs. It cannot tell whether the first line was copied correctly from the question, because there is nothing before it to check against. It proves things about what the model read, not about the paper, so if the model misreads a line and is sure of itself, a correct line can be circled or a wrong one missed; that is why the reading is always shown. The place of the circle also comes from the model and can be off. Two problems in one photo will look like a mistake where the second one starts. It cannot catch a wrong method that happens to give an equivalent line, close decimals are treated as possible rounding and left unchecked, and the explanation of what went wrong is only the model's guess. It has been tested with made-up model replies, a computer-drawn page and one run against the live Gemini service on the bundled sample, not with photographs of real handwriting, so its reading accuracy is unknown. There is no limit on how often a visitor can use it, so one person could use up the day's free quota. On Gemini's free tier, Google may use uploaded photos to improve its products and people may review them, so names should be kept out of the photo.

## What was already there, and what is new

The code that draws handwriting with a moving pen (`public/player.js`, used here to draw the circle) is cut down from [whiteboard-ai-tutor](https://github.com/molly554/whiteboard-ai-tutor), MIT licensed, at commit `e38eb8b`. Its licence is in `LICENSE`. Everything else was made for ForgeHacks December 2026, with an AI coding tool: the checker, the correction, the server function, the page and the tests. The fonts (Besley, Hanken Grotesk, Caveat and Kalam) are under the SIL Open Font License, with each licence in `public/fonts`.

## How the verdict is reached

`public/lib/linear.js` is the engine, and it is the only thing that decides anything. Each line is parsed as a one-variable linear equation in exact fractions; consecutive lines are compared by asking whether the same value satisfies both. A line that cannot be parsed is reported as unchecked, never as wrong.

`public/checker.js` is an adapter: it converts the engine's answer into the shape this interface draws, and formats fractions. It holds no rules.

`api/analyze.js` is the only server code. It sends the photo to Gemini and returns what it read: the text of each line, whether it was readable, and where the line sits on the page. It never returns a verdict. Boxes may arrive as fractions of the image or as pixels; `public/lib/boxes.js` normalises both.

Tests: `npm test` runs 36 — the engine's 22, the box normaliser's 5, and 9 that pin the interface's contract (including 5,000 randomised steps).
