# Apps

Small web apps that work offline and sync, and that you can host yourself. Each is one Go binary with the web app inside and a SQLite file for the data, and also runs on Cloudflare Workers.

| | |
| --- | --- |
| [Butterbean](apps/butterbean) | Shopping lists, recipes and meal plans |
| [Parplan](apps/parplan) | Plans Swedish parental leave |
| [Workout](apps/workout) | A strength workout log |

Each app's README says how to run it.

## Work on it

You need Go, Node 22 and make. Every app has the same targets:

```sh
make -C apps/parplan check test  # formatting, types and unit tests
make -C apps/parplan e2e         # browser tests against the binary
make -C apps/parplan e2e-worker  # tests in Cloudflare's own runtime
make check test                  # the same for every app
```

A pull request runs the tests of the apps it changes, and those of every app if it changes something outside `apps`. The check called `passed` covers them all.

## Deploying

GitHub Actions deploys an app's changes on `main` to Cloudflare once its tests pass. It needs:

- **A secret** called `CLOUDFLARE_API_TOKEN`, made from Cloudflare's template "Edit Cloudflare Workers"
- **A variable** called `DEPLOY` with the names of the apps to deploy, such as `parplan workout`

Both are under Settings, then Secrets and variables, then Actions. To deploy without a change, run the workflow CI by hand.

The Worker is created by the first deploy. Its settings and secrets, such as the setup code, are in Cloudflare's dashboard and stay when a new version is deployed.

**Keep an app's Worker name and Durable Object class** in `cloudflare/wrangler.jsonc`, as its data belongs to them. Passkeys stop working if the address changes.

## Add an app

Make a folder in `apps` with a Makefile that has the targets above, plus `worker` and `image`. CI finds it by itself. Then add it to `DEPLOY`.
