# The framework

What every app here is built on. An app adds its data, its rules, its screens and its look, and gets the rest: offline storage, sync, sharing, sign-in, backups, updates and deployment. [Adding data](adding-data.md) is where most features start.

| Shared | |
| --- | --- |
| `internal/platform` | Go: how types are declared (`schema`), users, sharing and sync (`store`), sign-in (`auth`, `passkey`), the HTTP API (`server`), settings (`config`), the main program with its command line (`run`), the database on a server and on Cloudflare (`database`), requests to other websites (`outbound`) |
| `web/platform` | TypeScript: the on-device database, merging and syncing (`sync`), addresses and unstyled parts of screens, such as dialogs, messages with a way to undo, and the banner for being offline (`ui`), starting the app (`start.tsx`) with someone's data (`session.ts`), signing in, passkeys, invitations and backup tokens (`ui/signin.tsx`, `ui/account.tsx`), new versions (`updates.ts`, `sw.ts`), work off the page in a Web Worker (`worker.ts`), the build (`build.mjs`), what browser tests need (`e2e`), Skatteverket's tax rates and tables (`swe`) |
| `cloudflare/app.js` | Runs an app in a Durable Object |
| `tests/server` | Tests of the shared server over HTTP, written in TypeScript, with a small app, a login provider and passkeys of their own, and a small web app (`page`) for what a browser does with what it serves |
| `tools`, `.github`, `Dockerfile` | Building, testing and deploying. An app's Makefile only includes `tools/app.mk`. `tools/new-app` makes a new app from `tools/_template`, which CI tests whenever something shared changes. |

| In an app | |
| --- | --- |
| `internal/schema` | Its synced types, declared once |
| `internal/store` | Its migrations, and anything the server itself does with the data |
| `internal/auth` | Its name, and what it says when signing in fails |
| `internal/server`, `internal/app` | Its own endpoints and settings, if any, and how it starts |
| `cmd` | The program, for a server and for Cloudflare, and the schema generator |
| `web/src` | The app. `data.ts` tells the shared code about its types, and `shared.tsx` what to say and how to look. |
| `web/src/screens`, `web/src/ui` | One file per screen, and what they're built from |
| `e2e` | Browser tests, which run against the binary and against Cloudflare's runtime |

## Rules

- **Everything works offline** except what can't, such as signing in and sharing. Write through the store, not through new endpoints.
- **Stored data stays readable.** Add types and fields, but never rename or remove them, or change what one means. Devices may hold offline edits from months ago. A migration that has run is never edited.
- **Shared code knows no app.** It has no texts for users, no colors and no names of types. The app passes those in, as `web/platform/app.ts` lists. If two apps need the same thing, it belongs here. If one does, it stays there.
- **Each app keeps its own** types, screens, look and language.
- **Test shared code next to it**, and in an app only what's the app's own. `internal/platform/platformtest` has a small app for that, with a database, a server, devices and browsers. The apps' tests use its helpers too, and check that their migrations make the same tables. `tests/server` tests the shared server only by its HTTP interface, both the binary and the version for Cloudflare, so its tests hold for any implementation. Say there what the server answers and refuses.
- **Few dependencies.** Use the standard library, the browser and what's already here.
- **Phones first**, held in one hand, and wide windows too. Light and dark, unless the app has only one look.
- **Ask only when it can't be undone.** Otherwise do it, and offer to undo it.
- **Dates are local days**, `YYYY-MM-DD`. `toISOString` gives the day in UTC, which is another one at night.

## Entities and scopes

All synced data consists of **entities**: an id, a type, and fields with simple values. The server stores them in one table, with the fields as JSON, so a new type needs no migration.

Every entity belongs to one **scope**, the unit of sharing. A scope is created by its **root entity** and has the same id. In Butterbean a list is a root entity, and its items are in its scope. Entities never move to another scope: to move something, create a copy and delete the original.

A **grant** gives a user, or everyone in a household, a role in a scope:

| Role | May |
| --- | --- |
| viewer | read |
| editor | read and write, including the root entity's fields |
| owner | also share and delete the scope |

Households are optional, and only Butterbean has them. An app with a root type called `household` can share other scopes with everyone in one. A household is a scope too. Through it, nobody gets a higher role than they have in the household itself, and households can't be members of households.

The SQL view `access`, in each app's migrations, is the one definition of who can see what.

A scope always keeps at least one user as an owner. Deleting a scope can't be undone.

## Sync

There is one endpoint, `POST /api/sync`. The device sends its edits and a cursor per scope. The answer has:

- a result for every edit: accepted, or why it was rejected
- all scopes the user can see now
- the entities in those scopes that changed since the cursors

**Merging.** Each edit carries a stamp: time, counter and device id, in a form that sorts as text. The server remembers the stamp of every field and, for most fields, keeps the value with the greatest one. So the order in which edits arrive doesn't matter, and sending one twice is harmless. Devices correct their clocks by the server's time, and the server brings back stamps from more than a minute in the future. Deleting is a write to the field `deleted`.

**Combining edits.** For what people write, the last one shouldn't just win. The schema says with `Merge` how two changes to such a field are combined. Their edits also say what the value was before (`was`), so the server can tell what each one changed.

- If nobody else changed the field, the edit simply counts, even if it arrives late.
- If someone did, text is merged word by word ([words.go](../internal/platform/store/words.go), [words.ts](../web/platform/sync/words.ts)): "3 dl grädde" and "2 dl vispgrädde" become "3 dl vispgrädde". Changes to the same words or to neighbours can't be combined, so an amount never gets someone else's unit. In notes, what both add at the end is kept.
- Relative changes to quantities (`Amounts`) carry `add` or `take`. Two devices independently adding 300 g to 500 g produce 1100 g even though both first show 800 g. Equal absolute edits agree. The editor keeps the opening row and submits only the fields the user changed.
- If they can't be combined, the later one wins, and the server keeps the other as an `overwritten` entity in the same scope. The app can show it for a while, and people can use it instead (Butterbean's `overwritten.ts`). The same goes for a change to something that someone else deleted, if its type says what it's `PartOf`.
- What's worked out from a field (`From`) goes with it, and is cleared if the text is a new one.
- The server uses the operation stamp to recognize retries. It prunes stamps older than 90 days from `merged_edits` as new mergeable edits arrive.
- The server decides, in the order in which edits arrive. The device uses the same rules to show its outbox on top of what the server confirmed. An edit without `was`, as from an older version of the app, is merged by its stamp alone.

**Revoking access.** A device deletes everything in scopes that the answer doesn't mention. Getting access (again) starts with an empty cursor, which fetches the whole scope.

**On the device.** [store.ts](../web/platform/sync/store.ts) keeps what the server confirmed apart from the outbox of edits it hasn't. Screens see the outbox merged onto the confirmed state. Edits therefore show immediately, and undo themselves if the server rejects them. A failed IndexedDB write leaves the batch in memory, out of the next sync. `saved()` reports failure until Retry or a subsequent edit persists that batch and any later edits together. The banner stays visible across navigation and automatic reload waits. Manually closing or reloading the tab can still lose those changes.

[storage.ts](../web/platform/sync/storage.ts) keeps entities as JSON in bundles, about 16 for each scope, because browsers read thousands of small records slowly. When changing what's on the device, raise its `VERSION` and convert what's there: it may include edits that were never sent.

**Live updates.** `GET /api/events` is a server-sent event stream that only says "sync now". It never carries data, so access is checked in one place. When several tabs are open, one visible tab syncs, and the others follow through the shared database. Offline retries back off from a base of two seconds to a minute, with 25% jitter in either direction. At the cap that’s 45–75 seconds. The browser’s online event triggers an immediate attempt and resets the base to two seconds.

**Order and recovery.** Each changed entity gets a sequence number under SQLite’s write lock. Clients echo an opaque numeric cursor per scope. [sync.go](../internal/platform/store/sync.go) looks it up in `sync_cursors` to find the sequence reached on the last page. Positions shared by several scopes reuse one cursor. A restored database can reuse a sequence number, but a newly issued cursor has a random value. Unknown cursors, including pre-migration sequence numbers, cause a fresh snapshot of that scope. The client clears confirmed rows and keeps its unsent edits. New checkpoints prune entries issued more than 90 days ago.

## Signing in

The OIDC provider is only involved in signing in. After that the device has the app's own session cookie, valid for 90 days by default. The app opens with the on-device data without asking the server at all. If the session has ended, the app keeps working and holds on to edits until the user signs in again.

Each user has a separate on-device database. The device names its user in every sync, and the server refuses if the session is someone else's, so edits can't end up in the wrong account.

**Passkeys** are the other way to sign in, for servers without a provider or next to one. [passkeys.ts](../web/platform/passkeys.ts) talks to the browser, [passkey.go](../internal/platform/passkey/passkey.go) checks its answers with the standard library, and [store/passkeys.go](../internal/platform/store/passkeys.go) decides who may have one.

- Creating or using a passkey takes a challenge from the server, which works once and for five minutes. A challenge for a new passkey also remembers what entitles someone to it: the setup code while there are no users, an invitation, a link, or being signed in.
- An invitation is used up in the same transaction that creates the account, so it never makes two. Joining and creating the account are one step.
- A link adds a passkey to an account that exists. People make one for their other device, and `<app> recover` makes one for someone who lost theirs.
- A session remembers its passkey. Removing the passkey ends the session.
- `/signin` and `/passkey/…` are shown before anyone's data is opened, as whoever signs in may be someone else than the device's last user.

## The app shell

[sw.ts](../web/platform/sw.ts) caches the app's own files, never data. A new version is fetched in the background. [updates.ts](../web/platform/updates.ts) then loads the page again as soon as that disturbs nobody: on a screen where nothing has been done yet, such as right after opening the app or going to another screen, and only after pending edits are saved locally, timers stop and messages close. So a screen has to keep whatever should survive that in the store, the address or the history.

### A Web Worker

Work that would keep the page waiting, such as a long calculation, goes in `web/src/worker.ts`. An app that has that file gets it built as a second script, with a hash in its name like the first, which the service worker keeps for offline as well. An app without it is built as before.

[worker.ts](../web/platform/worker.ts) is both ends of it. In the worker, `work` takes the input and sends what it likes, such as progress and results. On the page, `startWork` starts a worker for one piece of work and passes on what it sends, and `cancel` ends it at once. Say what the two send each other with types that both import:

```ts
// web/src/worker.ts
work<Input, Update>((input, send) => {
  for (const part of parts(input)) send({ done: calculate(part) });
});

// on the page
const work = startWork<Input, Update>(input, (update) => show(update));
work.cancel(); // or: await work.finished
```

- **A page runs its own version's worker.** The page takes a copy of the script when it starts, and every worker runs from that copy. A page that stays open while a new version arrives would otherwise have no worker, as the server and the service worker only have the newest one, which may not understand it.
- **The server's policy has to allow it**: `worker-src 'self' blob:`, where `'self'` is for the service worker. `tests/server/web.test.ts` has a browser start a worker online, offline and across a new version, with the binary and in Cloudflare's runtime.
- **A worker has no address of its own**, so if it fetches, it needs the whole address: `self.origin + "/api/…"`. It can read the on-device database, but it shouldn't write there: the page's store wouldn't know.

## The TypeScript server

It's taking the Go one's place, one app at a time (issue #32). It's in `server`, and every app can run on it. On Cloudflare, an app without `cloudflare/wrangler.jsonc` has moved: `tools/deploy` then takes `server/wrangler.jsonc` instead. Both servers use the same database.

- An app's part is `apps/<app>/server/app.ts`: its name, texts, policy and types, and what only that app answers. The shared server has all the rest.
- The types are declared once, in `web/src/schema.ts` with `web/platform/define.ts`, for the server and the web app.
- `make build-ts` makes `dist/server.js` for Node, Bun or Deno, and `dist/worker.js` for Cloudflare Workers and workerd. Each has the web app and the migrations inside, and no packages.
- `tools` in `app.ts` are what AI agents can do over MCP. They run the web app's own code, with the same `Store` that the screens use and everything that the user can see in it. Edits go through the same checks as a device's, all or none of them.
- `routes` in `app.ts` adds what only this app answers, and can set `server.work`: what the app does in the background, a small part at a time. On Cloudflare each part is an alarm, as the program doesn't keep running there. `server.wake()` asks for the next part soon.
- Use `server.fetchPublic` for addresses that people give. It never connects to private ones: in Node it checks what a name leads to, and workerd by itself only connects to public addresses.
- `server/testing.ts` starts an app's server inside a test. Such tests are in `apps/<app>/server/test`, for what only that app answers.
- When it first starts with an app's database on Cloudflare, it notes under `before-typescript` in the object's storage, and in the logs, what Cloudflare calls a bookmark. `onNextSessionRestoreBookmark` can take the whole database back to there for 30 days. That loses later edits, so first try bringing the Go server back, which can go on with the same database.
- It passes the tests in `tests/server` and the app's browser tests: `E2E_RUNTIME=node` picks it. `node tests/server/compare.ts` sends the same random edits to both servers.

## On Cloudflare Workers

The same Go code also runs on Cloudflare, compiled to WebAssembly. Every request goes to one Durable Object, which holds the database and keeps live updates open. One object is enough for a household, and it means there's still a single place that decides the order of edits. [app.js](../cloudflare/app.js), which all apps share, starts the program and passes requests on to it. It also has defaults for settings, so that a new installation needs only a setup code.

What differs is in files that end in `_js.go`:

- [durable_js.go](../internal/platform/database/durable_js.go) is a `database/sql` driver for the object's SQLite. It has no `PRAGMA`s for migrations to use, always enforces foreign keys and takes at most 100 parameters in a query. Transactions can't be nested and run one at a time, so don't make requests to other websites in one.
- [outbound_js.go](../internal/platform/outbound/outbound_js.go) makes requests with `fetch`. It can't check what a name leads to, but nothing private can be reached from there.

While nobody has the app open, the object sleeps and the program is gone. So nothing may rely on being remembered between requests, and work in the background goes by the object's alarm: each one does a small part, as a Worker may only make so many requests at a time, and then sets the next. Butterbean reads offers that way.

There's no command line and there are no files. The setting `<APP>_RECOVER` replaces `recover`, and there's no `backup`. `make e2e-worker` runs the browser tests against it, in Cloudflare's own runtime on your computer. Wrangler, the tool for that and for deploying, comes with the other npm packages.

## Settings

They're environment variables that start with the app's name, such as `MY_APP_URL`. Any secret can be read from a file instead, with `_FILE` after the name. `internal/platform/config` has the ones that every app has, and an app's README lists them.

On Cloudflare, those that aren't secret go under `vars` in the app's `wrangler.jsonc`. Set secrets, and `<APP>_RECOVER`, which is only there for a moment, in the dashboard under the Worker's settings. Deploying leaves them alone.
