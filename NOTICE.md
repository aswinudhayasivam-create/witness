# What was added to whiteboard-ai-tutor

This project is built on [molly554/whiteboard-ai-tutor](https://github.com/molly554/whiteboard-ai-tutor), used under the MIT licence in `LICENSE`. That licence and its copyright notice are kept unchanged.

## Copied from the upstream project

- `player/` — the player that draws a lesson on a whiteboard as handwriting. Copied: `index.html`, `player.css`, `lessons.js`.
- `protocol/` — the drawing protocol (`PROTOCOL.md`, `PROTOCOL.en.md`), used as the shape of the lesson this app generates.

Nothing else was copied. The upstream benchmark, gallery, comparison pages, PDF export, interactive widgets, accounts and the Chinese interface are not included.

## Changed in the copied player

- Its startup no longer loads the upstream benchmark's scenario index. It waits for one lesson from the page that embeds it (`postMessage`), because this app generates the lesson at run time.
- The upstream widget runtime scripts are not included, since widgets are out of scope.
- The handwriting font stack puts a bundled open font (Patrick Hand, SIL OFL 1.1, `fonts/`) ahead of the system fonts, because the Windows-only fonts it relied on are not available everywhere.

## Added

- `lib/linear.js` — a parser and an exact-fraction checker for one-variable linear equations. This is the part that decides whether a line follows from the one above it.
- `api/analyze.js` — one serverless function that reads the handwriting through Google's Gemini API and returns the lines it sees. It proposes no verdict.
- `index.html`, `app.js`, `styles.css` — the page: photo in, the reading shown for correction, the check, the circle on the photo, the generated lesson.
- `tests/linear.test.mjs` — tests for the checker.

## Checker changes made after comparing with a parallel build

A second implementation of this idea was written independently in the same session. Three of its habits were better than this one's and were taken, each with a test:

- It refuses `3/4x`, which could be `(3/4)x` or `3/(4x)`. This checker used to guess; now it refuses.
- It refuses two numbers side by side (`2 3`), which is what a misread `23` looks like. This checker used to multiply them.
- It does not accuse a student of a break when the two lines differ by less than the last decimal place either was written to, because that is rounding, not an error.

Its exact fractions use BigInt; this one uses numbers and now refuses a line whose integers would exceed the exact range rather than computing something subtly wrong.

What this checker keeps that the other does not: when the line above is true for every value and the line below names one value, the second line still does not follow from the first, and this checker says so rather than calling it unchecked.

## What this app does not do

It does not mark work, grade it, or claim an answer is right. It proves one thing: whether each line follows from the line above, for one-variable linear equations.
