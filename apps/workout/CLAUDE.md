# Workout

A strength workout log, in English. README.md says what it does and how to run it.

## How it's put together

`web/` is the app, in Preact and TypeScript on `web/platform`. `server` is what its
server adds to the shared one. They replaced an older app:

- The server refuses a database of the older app, as `testdata/before.sql` has
  one, and leaves it as it is. Older versions moved the data.
- On a phone, `web/src/sync/before.ts` reads the older app's databases and adds
  what never reached the server. It never changes them. `screens/Brought.tsx`
  says what came along. `web/test/old` is that app's own code for storing, for the
  tests.
- Exports and backups have records, as the old app stores them. Entities have
  other ids and field-by-field times. `web/src/log/records.ts` turns
  one into the other, and `testdata/records.json` has cases for it.
- Screens use `web/src/log/log.ts`, which has everything by the ids of records.
  `web/src/training.ts` has the workout that's going on, and `log/edits.ts` the
  changes to earlier ones, which can all be undone.
- Phones have tabs or a screen of its own, and windows from 1000 px a sidebar,
  with lists next to their details: `ui/frame.tsx` and `ui/wide.ts`. The tabs
  and the sidebar have the same parts, by the same names, in the same order.
- The server allows no scripts or style attributes in HTML. `static/start.js`
  shows a phone's overview as it was until the app has started, so what
  `Overview` renders can't have a `style`.
- The page never loads a new version by itself during a workout: `main.tsx`.
- The Log button is pressed without looking, so it never moves: above it on the
  workout screen everything has a fixed height, and what can be long is cut or
  scrolls sideways. What's said there goes in the rest timer, not in a message
  at the bottom. `e2e/logging.spec.ts` has the sizes it must fit.
- What isn't logged yet (the exercise that's open, what's dialled in, what was
  picked) is in `localStorage` until the workout ends: `training.ts`.
- In the app for iPhone (`ios/`), `web/src/health.ts` keeps Apple Health as it
  should be and has Apple Watch record the workout that's going on. That app
  only does what it's asked, one thing at a time, and nothing there can be run
  or tested here. So what's decided is decided in `health.ts`, and tested with
  a stand-in for that app. In a browser there's nobody to ask, and nothing
  about it shows.
