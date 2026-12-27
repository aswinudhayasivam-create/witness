# Witness

Reads a student's handwritten working, proves which line does not follow, and draws the correction beside it.

**Live:** https://witness-aswinudhayasivam-create.vercel.app · **Built:** December 2026 · MIT licence

## The problem

A student works a linear equation down the page, one line under the last, and gets the wrong answer at the bottom. The page shows every line but not the one thing that matters: where the working stopped being true. Which single line does not follow from the line above it.

Telling a student the final answer is wrong does not help them find that line. Redoing the whole question hides it, because the same mistake tends to happen again. Asking someone to read it works, and it does not scale: a teacher with forty pages reads them at a glance, and a student at midnight has nobody to ask.

## What it does

Photograph a page of working. The app:

1. **Reads** every line of handwriting, top to bottom, and shows the student exactly what it read so they can fix it before anything is checked.
2. **Checks** the arithmetic line by line. Two consecutive lines follow when the same value satisfies both. The first line that does not is the break.
3. **Shows the proof.** It circles that line on the photograph and draws the correction on a whiteboard beside the student's steps: the value that disproves the line, substituted into both lines in real numbers.

It never marks the work and never says an answer is correct. When the check cannot prove a line wrong, it circles nothing and says so.

## How it works

The two halves are deliberately split, and the rest of the design follows from that:

- **The model reads.** `api/analyze.js` sends the photo to Google's Gemini API and asks for one thing: the text of each line, and where that line sits on the page. Its guess at the kind of mistake is carried along but shown as a guess, never as a finding. The model is not asked to solve anything, and its arithmetic is never used.
- **Code decides.** `lib/linear.js` parses each line as a one-variable linear equation in exact fractions, solves it and compares consecutive lines. The verdict, the break and every number on the correction board are computed here, in the browser. "Every figure on this board is computed by the checker, not written by the model" is printed under the board because it is true.
- **Refusing to guess.** If a line cannot be parsed, the app says it could not check that line. That is a different statement from "nothing is wrong", and the page keeps them visibly apart.
- **Headings, notes and check lines are not steps.** Numbering counts equations only, so a heading or a note stays context and does not shift the line numbers a student sees.
- **The photo is shrunk to 1400 px in the browser** before it is sent, and the request is capped on the server.

## Stack

| Layer | What it is |
| --- | --- |
| Page | Plain HTML, CSS and JavaScript. No framework, no build step. The served build is `public/`; `public/checker.js` is a thin adapter over `lib/linear.js`, so the rules that are tested are the rules that run. |
| Server | One serverless function on Vercel (Node). It holds the API key, builds the request and validates the model's JSON. |
| Model | Google Gemini, `gemini-3.5-flash-lite` by default, set with `MODEL_NAME`. Used for transcription only. |
| Checker | `lib/linear.js`, a plain ES module with exact fraction arithmetic, running in the browser. No dependency. |
| Storage | None. No database, no accounts, no analytics, no log of photos. |
| Licence | MIT. The whiteboard player is reused from an MIT project; `NOTICE.md` lists exactly what was copied and what was changed. |

## Run it

```bash
npm test          # 27 tests: 22 for the checker, 5 for the box maths
npx vercel dev    # local; needs MODEL_API_KEY in the environment
```

Environment:

- `MODEL_API_KEY` — a Gemini API key (the free tier is enough). Server side only; it never reaches the browser.
- `MODEL_NAME` — optional, defaults to `gemini-3.5-flash-lite`.

## What is verified, and how

- **27 automated tests, all passing** (`npm test`, Node 22): 22 for the checker and 5 for the pixel-box normalisation that the model's line boxes go through. They cover exact fraction arithmetic, including decimals that drift in floating point; implicit multiplication, brackets, negative and divided terms; a genuine slip being caught and the line above it named; working that hangs together not being called wrong; a line it cannot read being reported instead of guessed at; a heading, a note and a check line not being counted as steps and not breaking the numbering; the drawn correction matching the arithmetic; and randomised equations and randomised pairs of lines checked against an independent oracle, so a break is reported when, and only when, the roots differ.
- **The live build was run end to end on the sample page** before this README was written, and again after the last change.
- **What is not verified: the reading.** The transcription is a model's. The tests cover the checker, not the handwriting. That is why the app shows what it read before it checks anything.

## What it does not do

- **One variable, linear equations only.** Quadratics, simultaneous equations, a variable in a denominator, and anything with two unknowns are out of scope. The app says it cannot check a line rather than pretend.
- **It does not read handwriting reliably.** Crumpled paper, pencil, shadow and cramped writing produce wrong transcriptions, and a wrong transcription can produce a wrong verdict. The readable flag is a warning, not a guarantee.
- **"No break found" is not "the answer is right."** The app proves where a line stops following. It does not grade, and a page can be internally consistent and still be the wrong method for the question.
- **Nothing is saved.** No accounts, no history, no stored pages. Reload and the working is gone.
- **The photo leaves the device.** It goes to Google's Gemini API on the free tier, and Google states that free-tier content is used to improve its products and that human reviewers may read it. The page says this next to the photo button, and it asks for the working rather than a name or a face. It is built for users 18 and over, per Google's API terms.
- **The correction is drawn on a whiteboard beside the photograph,** not written onto the paper itself.

## AI, licences and data

- **In the product:** a hosted model transcribes the handwriting. The arithmetic, the verdict and every number shown are code.
- **In the build:** an AI coding assistant was used while writing the app. The design decisions, the split between reading and checking, the checker and its tests are the author's, and every claim in this README was checked by running the thing it describes.
- **Third-party:** the whiteboard player and the drawing protocol are reused under MIT from `molly554/whiteboard-ai-tutor`; the licence and copyright notice are kept unchanged, and `NOTICE.md` lists the copied files and the changes. The handwriting font is Patrick Hand, SIL OFL 1.1, bundled in `fonts/`.
