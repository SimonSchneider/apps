# Apps

Small web apps that work offline and sync, and that you can host yourself. Each is one file of TypeScript for Node, with the web app inside and a SQLite file for the data, and also runs on Cloudflare Workers.

| | |
| --- | --- |
| [Butterbean](apps/butterbean) | Shopping lists, recipes and meal plans |
| [Chores](apps/chores) | What has to be done at home, and when it's time again |
| [Homestead](apps/homestead) | A property's buildings, rooms and things, and what's good to know about them |
| [Parplan](apps/parplan) | Plans Swedish parental leave |
| [Pefi](apps/pefi) | Personal finances: accounts, budget and forecast |
| [Workout](apps/workout) | A strength workout log |

Each app's README says how to run it. [Several apps at home](workerd/README.md) says how to run any of them together, in one container.

[Apps for iPhone and Apple Watch](ios/README.md) is a prototype of Workout as an app that saves workouts to Apple Health, and records them on the watch.

## Work on it

You need Node 26, npm 12 (`npm install -g npm@12`) and make. The npm packages of all apps are installed together, at the top of the repository, which make does by itself. Every app has the same targets:

```sh
make -C apps/parplan check test  # types and unit tests
make -C apps/parplan e2e         # browser tests against the server in Node
make -C apps/parplan e2e-worker  # tests in Cloudflare's own runtime
make check test                  # the same for every app
```

A pull request runs the tests of the apps it changes, and those of every app if it changes something outside `apps`. The check called `passed` covers them all.

[The framework](docs/framework.md) says how the apps work, and [adding data](docs/adding-data.md) how most features start. What they share is in `server` and `web/platform`, which the web apps import as `platform/…`.

Building an app's image needs this folder as its context, as `make -C apps/<app> image` does.

Dependabot opens one pull request a month with the updates of all packages and actions, as `.github/dependabot.yml` says. Node and npm have their versions in `.github/actions/setup/action.yml`, and Node in the Dockerfiles too. Move those, and `@types/node`, by hand when there's a new long-term version of Node.

## Deploying

GitHub Actions deploys the apps that changed on `main` to Cloudflare, once their tests pass. If a pull request was up to date with `main` and passed, its tests don't run again. To test and deploy every app, run the workflow CI by hand.

It needs two secrets, once for all apps. They're under Settings, then Secrets and variables, then Actions:

| | |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Made from Cloudflare's template "Edit Cloudflare Workers", for your account and all your domains |
| `SETUP_CODE` | For creating the first account in an app. Make one with `openssl rand -hex 16`, and keep a copy. |

With a terminal, `tools/deploy <app>` does the same after `npx wrangler login`.

**Never change an app's Worker name or Durable Object class** in its `wrangler.jsonc`, as its data belongs to them. Passkeys stop working if the address changes.

## Back up

Every app lets a program download what you see in it, with a token from your account page. `backup/backup` does that for all apps in `backup/apps.json`, for a server at home. It needs only Python.

1. Create a backup token in each app, and save it as `tokens/<app>` in the folder for the backups: `/srv/backups/tokens/parplan`. Tokens give access to your data, so keep them out of the repository.
2. Run it every day, such as with cron: `0 4 * * * /path/to/apps/backup/backup /srv/backups`

It saves a file for each day on which something changed, and the photos of Butterbean and Homestead next to them. It never deletes anything. If an app fails it goes on with the others, and ends with an error.

To put data back:

| | |
| --- | --- |
| Butterbean | `backup/backup pack /srv/backups/butterbean/<day>.json` makes a file with the photos, which the app imports |
| Homestead | `backup/backup pack /srv/backups/homestead/<day>.json` makes a file with the photos, which the app opens under Account, as new properties that are your own |
| Workout | The app imports the JSON file |
| Chores | The app opens the JSON file under Account, as new lists that are your own |
| Parplan | The app imports the JSON file, as new plans that are your own |
| Pefi | The app opens the JSON file, as new economies that are your own |

## Add an app

1. `tools/new-app my-app "My app"` makes one that works right away, with shared lists as an example. The first name is the folder, the Worker, the command and the image, and the start of its settings: `my-app` has `MY_APP_URL`. It can't change once the app has data. The second is what people call it.
2. Replace the lists with what the app is about: [the types](docs/adding-data.md) in `web/src/schema.ts`, the screens, and the browser tests. What it says is in `web/src/shared.tsx`, `web/src/ui/widgets.tsx` and `server/app.ts`, in English. [Languages](docs/framework.md#languages) says how an app gets another one.
3. Draw `web/static/icon.svg`, and run `tools/icons my-app` for the sizes that phones want.
4. Say what the app is in its README, its CLAUDE.md, its `web/static/manifest.webmanifest` and the table above.
5. If it should have an address of its own, add it to `server/wrangler.jsonc` before the first deploy. Cloudflare then makes the DNS record and the certificate. Put the same address in `backup/apps.json`.

   ```jsonc
   "routes": [{ "pattern": "my-app.example.com", "custom_domain": true }],
   ```

6. Merge it to `main`. That creates the Worker and its database. The log of the deploy says the address.
7. Open it and create the first account with the setup code.

[Settings](docs/framework.md#settings) that aren't secret go under `vars` in `server/wrangler.jsonc`.
