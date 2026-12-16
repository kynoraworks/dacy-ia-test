# Dacy navigation test

An unmoderated test of the new Dacy navigation, by Kynora. The tester works through eight everyday jobs in the clickable prototype while we record:

- their voice (think-aloud), with a live waveform so they can see it's on
- every click, mouse movement, scroll and typed text, against the prototype's screen at that moment
- comments they pin on the screen, like in Figma
- time, outcome and an ease rating (1–7) for each task, plus four questions at the end

The results page shows, per session: tasks against the fewest clicks each takes, section switches, clicks on nothing, a replay of the session with the voice in sync, heatmaps per screen, pinned comments and the end answers.

## Pages

- `/` the test. Send this link to the tester.
- `/admin` (or `/results`) the admin page, for Kynora and the Dacy team. Asks for the password, which is the `RESULTS_KEY` you set in Vercel. From there you can open each session, try the test yourself as a marked test run (`/?run=test`), and delete one session or all of them.

Every visit to `/` starts a new session, so nothing needs resetting before you send the link: just delete your own test runs on `/admin`.

## Deploying on Vercel

1. Push this folder to its own GitHub repo and import it in Vercel. No framework, no build step: `vercel.json` serves `public/` and the two functions in `api/`.
2. In the Vercel project, open **Storage › Create › Blob** and connect the store to the project. That adds `BLOB_READ_WRITE_TOKEN` for you.
3. In **Settings › Environment Variables**, add `RESULTS_KEY`. It's the admin password you type on `/admin`. It lives only in Vercel, never in this code, so the repo being public doesn't reveal it.
4. For transcripts, add `OPENAI_API_KEY` (an OpenAI API key). Each session then gets a **Transcribe the recording** button on `/admin`. It uses OpenAI's Whisper model; a 20-minute session costs roughly £0.10.
5. Redeploy, open the site and run through it once yourself before sending the link.

The microphone only works over HTTPS, which Vercel gives you.

Recordings are stored as public blobs with random, unguessable addresses. Only `/results` (with the key) lists them. Delete a session's files in Vercel's Blob browser once you've reviewed it: the consent screen tells the tester you will.

## Changing the test

- Tasks, wording, the click targets and the end questions: `public/tasks.js`. Each task's `done` function decides when it finishes on its own; `budget` is the fewest clicks it takes.
- The prototype: replace `public/prototype/Main.dc.html` with a newer export of the design canvas file. `public/runtime.js` renders it without the canvas.
- Consent wording and the owner name: the `owner` and `keep` lines at the top of `public/tasks.js`.

## Running it on your own computer

```
node dev-server.mjs
```

Then open http://localhost:3000 (results key: `local`). It stores sessions in `.data/` instead of Vercel Blob. No install needed.

## Limits

- Desktop only. It's built for a laptop or larger screen.
- The replay is rebuilt from the prototype's own state, not a screen recording, so it's exact for the prototype but shows nothing outside it.
- If the tester scrolls inside a long page, heatmap dots lower on that page can sit slightly off.
- Transcripts are made by OpenAI's Whisper on request, not live, and can mishear names. The recording is sent to OpenAI to do this.
