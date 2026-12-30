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
