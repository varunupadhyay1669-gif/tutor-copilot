# Tutor Co-Pilot

A floating glass teaching co-pilot for 1-on-1 online tutoring. It listens to the tutor mic, listens to student/tab audio through screen share, captures the shared screen, and turns the last moments of the lesson into short suggestions the tutor can use immediately.

## Live App

Production web app:

https://tutor-copilot-rosy.vercel.app

## How It Works

1. Paste an LLM provider key and a Deepgram key in Setup.
2. Start `Tutor mic` so the app transcribes the teacher.
3. Start `Screen + student audio` and pick the lesson tab with tab audio enabled.
4. Click `Suggest now`, or enable auto-suggest every 30 seconds.
5. The app sends recent transcript, lesson context, and an optional screenshot to the selected LLM provider and shows concise coaching cards.

Keys are stored in browser localStorage and are sent only to this app's API routes when the app calls Deepgram or the selected LLM provider.

## Local Development

```bash
npm install
npm run dev
```

Open http://127.0.0.1:3000.

## Checks

```bash
npm run lint
npm run build
```

## Desktop Apps

The Tauri desktop shell loads the production Vercel app so the same UI works as a floating desktop overlay.

See `DESKTOP_BUILD.md` for macOS and Windows packaging steps.

## YouTube Opportunity Radar

An isolated evidence-first YouTube channel research workflow is available at
`/youtube-opportunities`. It uses official YouTube data plus a multi-agent
analysis and audit pipeline. See
[`docs/YOUTUBE_OPPORTUNITY_RADAR.md`](docs/YOUTUBE_OPPORTUNITY_RADAR.md).
