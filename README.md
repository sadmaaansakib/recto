# Recto

Handwritten notes, problem practice and study circles in one app. It runs in the browser on a tablet, laptop or phone, installs to the home screen, and works offline.

## What it does

- **Notes.** A case of up to eight pens (ballpoint, fountain, pencil, brush) in any colour and thickness, with adjustable pressure. Highlighter, 17 shapes, typed text, stickers and pictures. Rub out whole lines, only the part you touch, or only highlighter, or scribble over something to erase it. The lasso can pick by type. Eleven papers, including planners, music and isometric, in four colours. Night mode. Import a PDF and write on it.
- **PDFs.** Turn a whole notebook, one page or a range into a PDF, with or without paper lines and tape, then save or share it.
- **Google Drive.** Keeps a PDF of every notebook in your Drive, sorted by course, and updates it after you write.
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

## Connect Google Drive

This is optional. The person who made the first account opens their account page, presses **Set up Google Drive** and follows the steps to create a free Google client. After that, anyone using this copy can connect their own Drive. Recto asks for the `drive.file` permission, so it can only see files it made. The client secret and sign-ins are stored in the directory Durable Object and never sent to a browser. Don't put them in this repository.

## Install on a tablet

Open the address in Chrome (Android) or Safari (iPad) and choose **Add to Home screen**. The first time you use a pen, fingers switch to moving the page, so a resting palm leaves no marks. Touches made while you write are ignored. If your hand still moves the page, turn off **Scroll with one finger** in Pen settings and use two fingers.

## Shortcuts

`P` pen, `H` highlighter, `E` eraser, `L` lasso, `S` shapes, `T` text, `K` stickers, `C` tape, `Q` cut out a problem, `V` move. `Ctrl+Z` undo, `Ctrl+K` search, hold `Space` to drag the page.

## How it's built

| Path | What's there |
|---|---|
| `shared/protocol.ts` | The sync format, merge rule and sealing rules, used by both sides |
| `worker/space.ts` | One syncing space: stores records and files, relays changes live |
| `worker/directory.ts` | Accounts, circles and access |
| `worker/google.ts` | Google sign-in for Drive |
| `src/lib/drive.ts` | Copies notebooks to Drive |
| `src/lib/space.ts` | The local-first store and sync client |
| `src/ink/` | The writing surface |
| `src/screens/` | The pages of the app |

Everything is a record in a space. Changes save to the device first (IndexedDB), then sync. The newest version of a record wins.

## Test it

```bash
npm test
```

`e2e/run.mjs` drives two people through the whole app, `e2e/device.mjs` covers pen, touch and offline, `e2e/phone.mjs` checks phone layouts, and `e2e/notes.mjs` covers the writing tools, PDFs and Drive with a stand-in for Google. Each says at the top how to start it. Both need Playwright.

## Known limits

- Drive holds PDFs to read, print or share. They can't be turned back into editable notes.
- Night mode turns over pictures and stickers along with the page. PDFs always come out in normal colours.
- Passwords can't be reset, because the app never asks for an email.
- Handwriting isn't searchable. Typed text and PDF text are.
- A notebook opens offline only after you have opened it once on that device.
- Deleting a notebook removes it from your library but not its stored pages on the server.
