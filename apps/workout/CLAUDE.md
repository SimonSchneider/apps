# Workout

See README.md for what the app does, how it is laid out and how to run it.

## Pull requests

- Merge your own pull requests, without waiting for Simon, who doesn't review
  them. Don't request a review or ask for approval to merge.
- Squash merge, and only once the check `passed` is green on the latest commit.
  Merging to `main` publishes the server image and deploys to Cloudflare.

## The new frontend

It's being written in `web/`, in Preact and TypeScript on `web/platform`, next
to the app in `src/`, which stays in use until Simon says to switch. Don't
change what the old app stores or sends meanwhile. Simon has to export a backup
before the switch.

- `internal` is its server, on `internal/platform`, and `cmd/next` starts it.
  They replace `cmd/workout` at the switch.
- At its first start, the new server moves the data to new tables
  (`internal/store/before.go`), all or nothing, and keeps the old ones as
  `old_*`. `testdata/before.sql` is a database from before.
- Exports and backups have records, as the old app stores them. Entities have
  other ids and field-by-field times. `web/src/log/records.ts` and
  `internal/store/records.go` turn one into the other: keep them in step, with
  `testdata/records.json`.
- Screens use `web/src/log/log.ts`, which has everything by the ids of records.
- `make e2e-worker` also moves a database to the new version, in Cloudflare's
  own runtime.
