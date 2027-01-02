# Chores

What's special about this app. The top of the repository says how to work on every app, and docs/framework.md what they're built on.

- Everything belongs to a `list`, which is also what is shared. It works without an account.
- **When a chore is due is never stored.** It follows from the chore and its `done` entries, so that two people can do things offline and none of it gets lost. `web/platform/due.ts` works it out, for the app and for the server's calendars. Homestead has the same rules, so add a case to `web/platform/test/testdata/due.json` before changing them.
- A `done` has an id made of the chore's and the day, so a chore is done at most once a day.
- Moving a chore to another day is `movedTo`, which only counts until the chore is done, see `web/src/schema.ts`.
- **Doing and moving a chore take one tap, without questions.** Other choices are behind holding the button, and on the chore's own screen for those who can't hold. After a tap, everything stays in its place for a moment, so that the next tap doesn't hit another chore (`screens/Chores.tsx`). The chore changes at once, says where it goes and counts down, as the wait feels like a slow app otherwise. Then it glides there (`ui/glide.ts`).
- `web/src/old.ts` reads exports of the older app, Chore Tracker, which `tools/export-chores.py` makes. They must stay importable. Never commit one: tests make their own.
