# Workout

See README.md for what the app does, how it is laid out and how to run it.

## Pull requests

- Merge your own pull requests, without waiting for Simon, who doesn't review
  them. Don't request a review or ask for approval to merge.
- Squash merge, and only once the check `passed` is green on the latest commit.
  Merging to `main` publishes the server image and deploys to Cloudflare.

## How it's put together

`web/` is the app, in Preact and TypeScript on `web/platform`. `internal` is its
server, on `internal/platform`. Both replaced an older app, whose data they still
take over:

- At its first start, the server moves the older app's data to new tables
  (`internal/store/before.go`), all or nothing, and keeps the old ones as
  `old_*`. `testdata/before.sql` is a database from before.
- On a phone, `web/src/sync/before.ts` reads the older app's databases and adds
  what never reached the server. It never changes them. `screens/Brought.tsx`
  says what came along. `web/test/old` is that app's own code for storing, for the
  tests.
- Exports and backups have records, as the old app stores them. Entities have
  other ids and field-by-field times. `web/src/log/records.ts` and
  `internal/store/records.go` turn one into the other: keep them in step, with
  `testdata/records.json`.
- Screens use `web/src/log/log.ts`, which has everything by the ids of records.
  `web/src/training.ts` has the workout that's going on, and `log/edits.ts` the
  changes to earlier ones, which can all be undone.
- Phones have tabs or a screen of its own, and windows from 1000 px a sidebar,
  with lists next to their details: `ui/frame.tsx` and `ui/wide.ts`.
- The server allows no scripts or style attributes in HTML. `static/start.js`
  shows the home screen as it was until the app has started, so what `Home`
  renders can't have a `style`.
- The page never loads a new version by itself during a workout: `main.tsx`.
