# Apps

Several apps in one repository. README.md says how it's laid out, tested and deployed. Each app has a CLAUDE.md of its own: read it before working on that app.

- Run `make -C apps/<app> check test` before every commit, for each app you change. `e2e` and `e2e-worker` too, before a pull request with something you can see or a change to the server.
- What's outside `apps` affects every app, so test them all.
- Merge only when the check `passed` is green, and squash. Merging to `main` deploys the apps that changed. An app's CLAUDE.md says whether to wait for Simon.
- Never change a Worker's name or Durable Object class, or how stored data is read, without a plan for the data that's there. Files that people exported must stay importable.
- Cloudflare is set up only through each app's `wrangler.jsonc` and `tools/deploy`, not in its dashboard. README.md says how to add an app.
- Avoid new dependencies.
- Don't commit secrets or personal data. The repository is private, but its history came from public ones and may be public again.
