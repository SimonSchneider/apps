# Apps

Several apps in one repository, built on a shared framework. README.md says how it's laid out, tested and deployed. Read docs/framework.md before changing how an app works, docs/adding-data.md before adding data, and the app's own CLAUDE.md, which only has what's special about it.

## Working

- Run `make -C apps/<app> check test` before every commit, for each app you change. `e2e` and `e2e-worker` too, before a pull request with something you can see or a change to the server.
- What's outside `apps` affects every app, so test them all.
- Run `make -C apps/<app> generate` after changing its `internal/schema`. Never edit `schema.gen.ts` by hand.
- Before writing something that another app has too, look in `internal/platform` and `web/platform`. If it isn't there, move it there instead of copying it.
- Avoid new dependencies.
- The repository is public. Don't commit secrets or personal data.

## Data

- Never change a Worker's name or Durable Object class, or how stored data is read, without a plan for the data that's there. Files that people exported must stay importable.
- Workers, their addresses and their databases are set up only through each app's `wrangler.jsonc` and `tools/deploy`, not in Cloudflare's dashboard. README.md says how to add an app.

## Merging

Simon doesn't review code. Merge your own pull requests, in every app, once the check `passed` is green on the latest commit and nothing is left to fix or decide. Squash. Merging to `main` deploys the apps that changed, so what's stored must keep working. Then say what changed for the people who use it.
