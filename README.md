# Recto

Handwritten notes, problem practice and study circles in one app. It runs in the browser on a tablet, laptop or phone, installs to the home screen, and works offline.

## What it does

- **Notes.** Ballpoint, fountain and brush pens with adjustable pressure, shapes, highlighter, eraser, lasso, typed text, pictures, and ruled, grid, dot, Cornell or blank paper. Hold still at the end of a stroke to tidy it into a line, box, triangle or oval. Import a PDF and write on it. Save any notebook as a PDF.
- **Tape.** Cover part of a page, then tap it to test yourself.
- **Problems.** Cut a question out of any page. Solve it on a clean sheet, check it against the answer, and grade yourself. It comes back for a redo on a schedule that always fits in before your exam.
- **Circles.** Share notebooks with friends and write in them together. Send a problem as a challenge: each person's solution stays sealed until you hand in your own.

## Run it

Needs Node 22 or later.

```bash
npm install
```
```bash
npm run dev
```

## Put it online

It runs on Cloudflare Workers and fits the free plan. Sign in once, then deploy:

```bash
npx cf auth login
```
```bash
npm run deploy
```

Anyone who finds the address can create an account. To stop that, set `SIGNUP_CODE` in `cloudflare.config.ts` to a phrase and tell it to your friends. It is stored as plain text, so don't reuse a password.

## Install on a tablet

Open the address in Chrome (Android) or Safari (iPad) and choose **Add to Home screen**. The first time you use a pen, fingers switch to moving the page, so a resting palm leaves no marks.

## Shortcuts

`P` pen, `H` highlighter, `E` eraser, `L` lasso, `S` shapes, `T` text, `C` tape, `Q` cut out a problem, `V` move. `Ctrl+Z` undo, `Ctrl+K` search, hold `Space` to drag the page.

## How it's built

| Path | What's there |
|---|---|
| `shared/protocol.ts` | The sync format, merge rule and sealing rules, used by both sides |
| `worker/space.ts` | One syncing space: stores records and files, relays changes live |
| `worker/directory.ts` | Accounts, circles and access |
| `src/lib/space.ts` | The local-first store and sync client |
| `src/ink/` | The writing surface |
| `src/screens/` | The pages of the app |

Everything is a record in a space. Changes save to the device first (IndexedDB), then sync. The newest version of a record wins.

## Test it

```bash
npm test
```

`e2e/run.mjs` drives two people through the whole app, and `e2e/device.mjs` covers pen, touch and offline. Each says at the top how to start it. Both need Playwright.

## Known limits

- Passwords can't be reset, because the app never asks for an email.
- Handwriting isn't searchable. Typed text and PDF text are.
- A notebook opens offline only after you have opened it once on that device.
- Deleting a notebook removes it from your library but not its stored pages on the server.
