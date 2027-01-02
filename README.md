# Witness

A tool for teachers and tutors. Photograph a student's handwritten working, one page or a whole stack: Witness finds the lines that do not follow from the one above it, circles each on the photo, shows the steps that should be there, and prints the marked page. Live at **https://witness-aswinudhayasivam-create.vercel.app**. Demo video: **https://youtu.be/TYdr-RwUefY**.

![The break state on the live app: line 2 is circled on a real handwritten page, and the slip is named](docs/break.png)

![The start: a photo, the sample, and the privacy warning](docs/idle.png)

Both screenshots are captures of the live app running its bundled sample; nothing in them is staged.

It checks one linear equation per photo, in one letter, with no powers. Where it cannot check a line it says so and circles nothing, rather than guessing.

## Why it exists

A wrong answer tells a student that something went wrong, not where. A tutor's "look at line three" costs a tutor. Most checkers ask for the working to be typed in, which loses the thing a teacher actually wants looked at: the paper itself, in the student's own handwriting.

Witness reads the photo and then checks the working the way a careful person would: it works out the value that balances one line, puts that same value into the next line, and sees whether it still balances. If it does not, the line is wrong, and that is a fact about arithmetic rather than an opinion.

## The rule the app is built around

**The model reads. Code decides.**

The handwriting model is asked for the text of each line, whether it could read it confidently, and roughly where the line sits on the page. It is also asked for one short guess at the kind of mistake, which the page shows only when the code has proved a break, and always labelled as a guess. Nothing it says can cause a circle.

The verdict comes from `public/lib/linear.js`, which parses each line as a one-variable linear equation in exact fractions and compares consecutive lines by substitution. That gives three visibly different states:

| State | What the page says |
| --- | --- |
| A break is proved | "Line 3 does not follow from line 2", the line circled on the photo, the substitution shown, and the corrected step drawn beside the working. With two mistakes, both are proved, each with its own substitution, its own named slip and its own correction table |
| A step cannot be checked | "I couldn't check every step", with the reason for each line it could not test, and no circle |
| Nothing is wrong | "Every line follows", with the value it substituted, and the honest caveat that the first line cannot be checked against anything |

"Couldn't check" never reads as "your working is fine", and no state claims more than it proves.

## Using it

1. Photograph the working. The photo is turned the right way up and re-encoded as JPEG in the browser; if it is larger than 1600px on its longest side it is shrunk to that first. It is then sent to the server, so a photo already under 1600px goes at its original size.
2. Confirm the reading. Every line the model returned is listed, in order, and each one can be corrected by typing. The check re-runs a moment after you stop typing, so fixing one misread character is cheaper than re-photographing the page.
3. Read the verdict. A heading, or a note in brackets at the end of a line such as `(+3)`, is treated as context: the heading is listed and left unnumbered, and the bracketed note is set aside before the line is read. Equations are numbered consecutively, so a note in the middle of the working does not shift the numbers.
4. A stack, if there is one. Choose several photos at once, or drop them together, and each is read and checked in turn, with the count shown as it goes. One request per page, plus up to two second reads and up to three placement calls, and the requests are spaced out to stay inside the server's twelve-a-minute allowance, so a class set is paced rather than refused. Choosing or pasting another photo while a stack exists adds it to the stack rather than starting again. The run ends in three groups rather than one list: pages with a proved break, pages with a step that could not be checked, and pages where every line follows. A page the reader could not read, or a page that looks like two problems in one photo, is listed separately and never counted as clean. Everything stays in the browser: no accounts, no server storage. Twenty pages is the cap for one run, and the page says at least how long the rest will take.
5. Print the page, or the stack. One page per photograph: the photo with the proved line circled, the substitution, the named slip and the correction, with the reading underneath so a tutor can see what was read. It is a normal print, so it saves as a PDF from the print dialog, and it works from a phone.

There is a bundled sample, a real handwritten page cropped to one problem ("or try the sample" under the photo button). It goes through the same path as a real upload, except that it runs the check on the click, since there is nothing to confirm in a page the app ships itself.

## How it works

```
public/lib/linear.js   the engine: parse, compare, decide, correct
public/lib/boxes.js    turn a line's position into fractions of the image
public/lib/batch.js    the stack: which group a page belongs to, and the sentence that says so
public/lib/report.js   the printed report, as escaped HTML, from a page already checked
public/lib/board.js    the geometry of the board and the ring, shared by the page and the report
public/checker.js      adapter: engine output → what the page draws
public/app.js          the interface; shows the verdict, never decides it
public/player.js       draws the circle with a moving pen
api/analyze.js         the only server code: photo in, lines out
```

- **What counts as a step.** A line is a step only when it is an equation in the letter. A line with no letter in it, such as `3(5) + 5 = 20`, is a check: it confirms the step above, it is left out of the numbering, and the next line is compared with the last real step rather than with the check. A check that does not come out true is reported as something the app could not resolve, never circled. Arithmetic that is not a whole equation, such as `x - 6`, is reported as not checkable instead of quietly disappearing.
- **Corrections agree with their own diagnosis.** Where a slip is named, the sentence says what the student did and what to do instead in the same words as the correction table beside it (`Both sides were multiplied by 1/3; instead, multiply both sides by 3.`), and a constant beside the x term is named as the move it is (`Subtract 3 from both sides.`). A test pins the two against each other for every rule that names an action.
- **Margin notes.** Each line gets one reading, and the page decides its readings once, as a whole, before any two lines are compared. A line that parses as written is used as written; a note written tight against its number - `(+3)`, `/4`, `+3`, `×2` - may be set aside, because that is how a note looks and `12 / 4` with the space is how arithmetic looks. Where a page carries such a guess, the page tries the coherent combinations and uses the one under which the whole working holds together. If no combination holds, or more than one does, the lines from the first guess down are reported as ones that could not be checked, with the reason, rather than being called right or wrong: a page never turns on a guess, and the reader can tap a line to correct it.
- **Brackets.** A bracket is expanded before anything is compared, so `4(x + 2)` is `4x + 8` and `3(x - 2)` is `3x - 6`; nested brackets, a minus in front and a bracket divided by a number all work. `4(x + 2) = 20` followed by `4x + 2 = 20` is therefore a proved break, and the page names the slip. A bracket the parser cannot expand, such as `x(x + 1)` or `2x(x + 1)`, is refused rather than guessed.
- **Engine.** Each line is parsed into a linear equation with exact fractions (no floating point), so `3x = 15` and `x = 5` are compared exactly. A line that cannot be parsed is reported as unchecked, never as wrong. When a break is proved, the correction is generated by code too: clear fractions, gather letters on one side, then the value, with every generated line re-checked against the one before it.
- **Positions.** The model is asked for a box as four named fractions (`x1, y1, x2, y2`), because a bare four-number array can be transposed and nothing in it says which way round it is. Replies still arrive in two scales, so there are three rules and no others: every value between 0 and 1 is a fraction and is used as it is; any value above 1 with everything at 1000 or below is a 0..1000 grid, and every value is divided by 1000; anything else is refused. The image size is never used to scale a box, which is what once turned a correct 0.601 into 0.791 on a 760-pixel-tall page. A box that is out of order, or taller than it is wide, is refused too: a refused box means no circle and the honest message, never a guess. Asking one model call for the boxes of every line at once is the least reliable part of the pipeline, so there is a second, targeted call: when the checker proves a break and the line it proved wrong has no usable box, the app asks once more about that single line, by its text, with the image size supplied. One line, two attempts at most (the second repeats the request with a firmer reminder about the named fields), and only ever for the line that was proved wrong. If that also comes back unusable, nothing is circled and the page says it could not place the line.
- **Server.** One serverless function sends the image to Gemini with a response schema and returns the reading. It holds no rules and no secrets in the repository: the key comes from an environment variable. If the service is busy (`429`, `5xx`) or the connection drops, it makes one more attempt after a short pause with a shorter timeout; a permanent refusal is not retried, and the page keeps its Try again button for the case where both attempts fail.

### A stack of pages

The grouping lives in `public/lib/batch.js`, away from the interface, because it is the part that has to be right: a page whose reading failed, or whose request never came back, must never land in "every line follows". The order is fixed and tested: failed, unreadable, two problems, break, unchecked, clean. A break outranks an unchecked line on the same page, because the break is the news. The stack keeps the photos in the order they arrived, and a row opens that page's own verdict, with its circle and its print button.

### The printed report

`public/lib/report.js` builds the report as a string of HTML rather than touching the document, so the shape of a report and its escaping can be tested without a browser. Everything that came off the paper is escaped before it goes on the page: a reading is text from outside. A circle is drawn only where a break was proved and that line has a position; where no slip can be proved, the report carries the reader's guess labelled as a guess, exactly as the page does. On screen the report is hidden; under `@media print` it is the only thing on the page.

### A second reading pass

Any line the first pass flagged as unreadable is asked for once more on its own: the same photo, the line's box when it has one, the image size, and the reading that was unsure. It comes back as text and nothing else, and it is offered, never applied: the page shows "Read again: …" with a button, and the line changes only when a person presses it. A second read that fails, or that comes back with the same words, offers nothing at all, and at most two lines per page are asked about.

## Run it locally

You need Node 20 or later, and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).

```bash
echo "MODEL_API_KEY=your-key" > .env.local     # git ignores this file
npx vercel dev                                  # first run asks you to sign in and link a project
```

Open the address it prints. The front end is plain ES modules with no build step and no dependencies, so any static server will serve `public/`, but `/api/analyze` needs the Vercel dev server or another host for the function.

## Deploy it

1. Push the folder to a GitHub repository.
2. In Vercel, add a new project and import it. Leave the framework as "Other" and the build settings empty.
3. Add an environment variable `MODEL_API_KEY` with your key, then deploy. Changing the key later needs a redeploy.

If the page reports that the handwriting reader is not working, check the function logs. `400` or `403` usually means the key, `404` the model name.

## Tests

```bash
npm test
```

127 tests, no key and no network needed: the engine, the box normaliser, the server function with a stubbed model, the interface's contract (including 5,000 randomised steps), fifteen cases taken from an outside audit of the live app, the bracket and two-mistake cases added afterwards, the stack's grouping and summary, the report's escaping and its four shapes, and the second reading pass on both sides of the wire.

The page itself is tested with Playwright at 1440 and 390 pixels wide, against a stubbed reader:

```bash
npm install --no-save playwright && npx playwright install chromium
npm run test:ui
```

It checks all three verdict states at both widths, that the sample runs the check on a single click, that editing a line re-runs the check and moves the verdict, that a heading edited into an equation is numbered like one, that a tapped row takes focus on a phone viewport (which is what raises the keyboard), the targeted call that places a single line, and the failure paths (a refused reading, an unreadable page, a line that cannot be placed even after the second ask). It also drives a three-page stack through to its groups and back into a page, checks that a page nobody could read is not counted as clean, that the printed report carries the circle and hides the app under print media, and that a second reading is offered and changes nothing until it is pressed.

## The model, and its limits

The default model is `gemini-3.5-flash-lite`, set in `api/analyze.js`; set `MODEL_NAME` to use another Gemini model without editing code.

What it does not do:

- Only one-variable linear equations. No powers, no letters in denominators, no simultaneous equations, no inequalities, no line with two equals signs.
- It cannot tell whether the first line was copied correctly from the question: there is nothing above it to check against, and the page says so.
- It proves things about what the model read, not about the paper. A confident misreading can circle a correct line or miss a wrong one, which is why the reading is always shown and always editable.
- The second reading pass is one more request per unreadable line, at most two per page, and it is offered rather than applied: a tutor still has to look at it. It can be wrong in the same way the first reading was.
- The position of the circle comes from the model and can be off; a line it cannot place even on a second, single-line request is not circled at all. A second problem in one photo is recognised only when the line above it had already reached an answer such as `x = 5`, or when the new line is labelled `Q2`; otherwise a slip carried forward is called a slip, which is the safer mistake.
- A wrong method that happens to produce an equivalent line is not caught. Close decimals are treated as possible rounding and left unchecked. The sentence naming the kind of mistake is the model's guess and is labelled as one.

Real handwriting: one photographed page, in blue pen on ruled paper, with three problems on it. The live reader copied every character of it correctly, including an `x` written like a cursive `n`, and it copied the student's actual slips exactly rather than tidying them. The page holds two problems side by side, and the reader merged each pair of columns into a single line, so the page as a whole could not be checked as one equation; a crop of one problem is the bundled sample and is read line for line without a single wrong character. One page is evidence, not a measurement: it says the reader can follow this hand, not that it can follow any hand. Measured on the live service over ten runs of the sample, the reading came back with usable positions eight times out of ten; the two failures lost every box at once, which is why the placement above has a second, single-line call behind it. A busy model service can still fail twice in a row, in which case the page says the reading did not go through and offers to try again. The per-visitor limit is held in memory by each server instance, so it slows a determined visitor rather than stopping one. A stack paces itself to stay inside that allowance and waits out a refusal rather than dropping a page.

## Privacy

Photos are sent to Google's Gemini API for transcription. On the free tier, Google states that content may be used to improve its products and that human reviewers may read it, so the page says so beside the photo button and warns against photographing a name or a school. The shrunk photo passes through this app's server function on Vercel on its way to Google. If a line cannot be placed, the same photo is sent a second time; if a line could not be read, the same photo is sent up to two more times on that page, once per unreadable line, for the second reading pass, and up to three more times to place a proved line on the page. A stack sends the photo once per page, plus those follow-ups. This app keeps no copy: there are no accounts, no database and no logging of images.

Witness is for adults: teachers and tutors checking a student's work. It is not aimed at students using it themselves, which is also what Google's free-tier terms require.

## Licence and attribution

MIT. The code that draws handwriting with a moving pen (`public/player.js`, used here to draw the circle) is cut down from [whiteboard-ai-tutor](https://github.com/molly554/whiteboard-ai-tutor), MIT licensed, at commit `e38eb8b`; its licence is kept in `LICENSE`. The rest of the code was written for this project, with AI assistance.

The fonts are Besley, Hanken Grotesk, Caveat and Kalam, all under the SIL Open Font License, with each licence in `public/fonts/`.
