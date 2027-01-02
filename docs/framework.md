# The framework

What every app here is built on. An app adds its data, its rules, its screens and its look, and gets the rest: offline storage, sync, sharing, sign-in, backups, updates and deployment. [Adding data](adding-data.md) is where most features start.

| Shared | |
| --- | --- |
| `server` | The HTTP API (`app.ts`), users, sharing and sync (`store.ts`, `users.ts`, `sharing.ts`), sign-in (`auth.ts`, `oidc.ts`, `passkey.ts`), tools for AI agents (`mcp.ts`, `tools.ts`, `agents.ts`, and `schedule.ts` for days and what comes back), settings (`config.ts`), requests to other websites (`outside.ts`) and reading their pages (`markup.ts`), and what runs it: `light.ts` for one app in Node, Bun or Deno, and `cloudflare.ts` for a Durable Object |
| `web/platform` | How types are declared (`define.ts`), the on-device database, merging and syncing (`sync`), addresses and unstyled parts of screens, such as dialogs, messages with a way to undo, and the banner for being offline (`ui`), saving everything in a file and opening it (`transfer.ts`, `ui/files.tsx`), starting the app (`start.tsx`) with someone's data (`session.ts`), signing in and invitations (`ui/signin.tsx`), the account with its passkeys and backup tokens (`ui/account.tsx`), who takes part in something shared (`ui/people.tsx`), what to say in English and in Swedish (`english.tsx`, `swedish.tsx`), which language to show (`language.ts`), an order that people choose (`order.ts`), ids that follow from what something is about (`hash.ts`), text that people write in Markdown, which is read (`markdown.ts`), shown (`ui/markdown.tsx`) and changed by buttons (`writing.ts`), finding the words that someone types in a text and marking them (`search.ts`), days (`days.ts`) and when something that comes back is due (`due.ts`), photos and other files that a device keeps and sends (`uploads`) and shows (`ui/photo.tsx`), new versions (`updates.ts`, `sw.ts`), work off the page in a Web Worker (`worker.ts`), the build (`build.mjs`), what browser tests need (`e2e`), Skatteverket's tax rates and tables (`swe`) |
| `workerd` | Runs several apps in one container at home, from their `wrangler.jsonc` ([README](../workerd/README.md)) |
| `ios` | A prototype of apps for iPhone that show a web app in a web view, and do what it asks through `web/platform/native.ts`, such as to save something in Apple Health or to record a workout on Apple Watch. What's decided stays in the web app, where it's tested ([README](../ios/README.md)) |
| `tests/server` | Tests of the shared server over HTTP, with a small app, a login provider and passkeys of their own, and a small web app (`page`) for what a browser does with what it serves |
| `tests/app` | Tests that run for every app, of what each of them has to do |
| `tools`, `.github`, `Dockerfile` | Building, testing and deploying. An app's Makefile only includes `tools/app.mk`. `tools/new-app` makes a new app from `tools/_template`, which CI tests whenever something shared changes. |

| In an app | |
| --- | --- |
| `web/src/schema.ts` | Its synced types, declared once, for the server and the web app |
| `server/app.ts` | What it adds to the shared server: its name, texts and policy, and its own endpoints, settings and tools for AI agents, if any |
| `server/migrations` | Its database |
| `server/wrangler.jsonc` | Its Worker on Cloudflare |
| `web/src` | The app. `data.ts` tells the shared code about its types, `files.ts` how to copy what's in a file, and `shared.tsx` what to say and how to look. |
| `web/src/screens`, `web/src/ui` | One file per screen, and what they're built from |
| `e2e` | Browser tests, which run against the server in Node and in Cloudflare's runtime |

## Rules

- **Everything works offline** except what can't, such as signing in and sharing. Write through the store, not through new endpoints.
- **Stored data stays readable.** Add types and fields, but never rename or remove them, or change what one means. Devices may hold offline edits from months ago. A migration that has run is never edited.
- **Shared code knows no app.** It has no colors and no names of types. The app passes those in, with what to say, as `web/platform/app.ts` lists. `english.tsx` has the words for apps in English and `swedish.tsx` for apps in Swedish, and an app only passes those that differ. If two apps need the same thing, it belongs here. If one does, it stays there.
- **Each app keeps its own** types, screens, look and language.
- **Test shared code next to it**, and in an app only what's the app's own. `tests/server` has a small app for that, and tests the shared server only by its HTTP interface, in Node and in Cloudflare's runtime. Say there what the server answers and refuses. Tests of what only one app answers are in `apps/<app>/server/test`, and `server/testing.ts` starts the app's server inside them.
- **Few dependencies.** Use the standard library, the browser and what's already here.
- **Phones first**, held in one hand, and wide windows too. Light and dark, unless the app has only one look.
- **Ask only when it can't be undone.** Otherwise do it, and offer to undo it.
- **Dates are local days**, `YYYY-MM-DD`. `toISOString` gives the day in UTC, which is another one at night.

## What every app has

Some things aren't for an app to decide, so that people can count on them everywhere: signing in with a passkey, signing out their other devices, saving what they have in a file and opening that again, a token for programs that back up, and deleting their account. The shared server and account page have them, and an app that leaves something out fails its type check or `tests/app`.

**The account.** `sharedScreen` in [account.tsx](../web/platform/ui/account.tsx) answers every address that all apps have, and an app's `screens/Account.tsx` adds its own entries. What belongs there in every app goes in the shared part, so that no app can miss it. Every screen leads there: by a tab or the sidebar, or else by an `AccountLink` in its header, from which back returns to the screen. Only a form with a button that saves it has none, as a tap on it by mistake would leave the form. `reachesAccount` in `web/platform/e2e/helpers.ts` checks that, and `leavesAccount` what the account's screens look like and say in each app. The shared screens take their classes from the app's `look`, and write dates with its `date`.

**Back.** The arrow at the top of a screen is a `BackLink` ([router.tsx](../web/platform/ui/router.tsx)). It leads up, to the place above the screen, which is its address, and not to whatever was open before: that's what the device's own way back is for. If the user came through that place, it is as it was left: as far down, and with what it kept (`keep`), such as a search or an opened group. Otherwise it takes the place of the screen in the history (`goUp`). Some things are shown in several places, such as a recipe in its book and in the meal plan. `above` names them all, and Back leads to the one that the screen was opened from, or else to the one that it belongs to. A screen that only links to another one, such as a guide that mentions a thing, isn't above it. Only the account returns to whichever screen led there, as it's above and below none.

The device's own way back goes through what was open, one by one. So what isn't a step to go back through doesn't add one: a tab next to another one is opened with `goAside`, and the form that made what is shown now is replaced by it (`navigate` with `replace`). A screen whose thing was deleted is left with `goUp`, as by its arrow, or with `goBack` if the place above is gone as well. A sheet with an address of its own closes with `goBack`, to what it was opened over. And an address shows the same when it's come back to: one that only leads on, such as a start that goes right to what was open last, replaces itself with where it leads.

**Deleting an account** erases what nobody else can see ([leave.ts](../server/leave.ts)). Its screen first names the app's own button for saving a file, and where that is, which the app passes to `english` as `saving`. Everything else stays with the others. If the user was its only owner, whoever has the highest role becomes the owner, and of those whoever had an account first. Only the ids of erased scopes are kept, as ids are never used again. It takes having signed in within 10 minutes. A table of an app's own that says whose something is needs `REFERENCES users (id) ON DELETE CASCADE`, and `tests/app` checks that nothing is left.

**Files.** A file is `{app, version, entities}`, which is also what `GET /api/backup` answers, so a backup opens like a file. Opening one never changes what's there: everything becomes new, with new ids, and belongs to whoever opened it. [transfer.ts](../web/platform/transfer.ts) does that, and the app only says how each type gets its id. In an app with photos, which says so as `uploads` in `files.ts`, a file is a line with the length of that JSON, the JSON, and then the photos, which keep their ids. It also opens files that are only the JSON, such as a backup. Butterbean, Workout and Pefi open files in ways of their own, and say `files: "own"`. After saving one, every app says what it's called (`savedAs` in `english.tsx`), as a download is easy to miss on a phone.

- **Every file that an app ever saved has to open.** Files from before 2027 don't say which app they're from. `testdata/saved` in each app has old ones, which `tests/app` opens. If the format changes, add one in the format from before, and never change one.
- **`FILE_VERSION` only goes up** if older versions of the apps would misread a file. They then refuse it. A new type or field is no reason, as they leave out what they don't know.

## Languages

An app is in one language, unless it says which ones it has. Homestead is in English and Swedish.

- **Which one shows** is what was chosen on the device, or else the first of the browser's languages that the app has, or else the app's first. `currentLanguage` in [language.ts](../web/platform/language.ts) says it, before `describe`. The app passes its languages as `languages`, and the account then has the choice. Choosing starts the app again, so no screen has to follow a change.
- **The shared texts** are `english` and `swedish`. For another language, write the same as `english.tsx` and `server/english.ts` have.
- **An app's own texts** are one object per language, all of one type, so that a text missing in one fails the type check. Homestead's `web/src/words.ts` is the example.
- **The server** says little: why signing in failed. An app passes those texts by language as `languages`, and each request is answered in the language of a cookie that the web app sets with the choice, or else of the browser ([language.ts](../server/language.ts)).
- **What people write is never translated**, and tools for AI assistants are described in English, as assistants answer people in their own language.
- **Write for every language's grammar.** A text with a name or a number in it has to work for all of them: Swedish has two genders, so "togs bort" fits every name and "är borttagen" doesn't.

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

**The people.** The screen for what's shared is the app's own, with its name, deleting it and whatever else belongs there. Who takes part is the same everywhere: `People` in [people.tsx](../web/platform/ui/people.tsx) has the members with their roles, unused invitations and inviting someone, and `Leave` the way out. `useSharing` asks the server for them. What they say is `texts.people`, and they look like the account's screens.

A scope always keeps at least one user as an owner. Deleting a scope can't be undone.

## Sync

There is one endpoint, `POST /api/sync`. The device sends its edits and a cursor per scope. The answer has:

- a result for every edit: accepted, or why it was rejected
- all scopes the user can see now
- the entities in those scopes that changed since the cursors

**Merging.** Each edit carries a stamp: time, counter and device id, in a form that sorts as text. The server remembers the stamp of every field and, for most fields, keeps the value with the greatest one. So the order in which edits arrive doesn't matter, and sending one twice is harmless. Devices correct their clocks by the server's time, and the server brings back stamps from more than a minute in the future. Deleting is a write to the field `deleted`.

**Combining edits.** For what people write, the last one shouldn't just win. The schema says with `merge` how two changes to such a field are combined. Their edits also say what the value was before (`was`), so the server can tell what each one changed.

- If nobody else changed the field, the edit simply counts, even if it arrives late.
- If someone did, text is merged word by word ([words.ts](../web/platform/sync/words.ts)): "3 dl grädde" and "2 dl vispgrädde" become "3 dl vispgrädde". Changes to the same words or to neighbours can't be combined, so an amount never gets someone else's unit. In notes, what both add at the end is kept.
- Relative changes to quantities (`amounts`) carry `add` or `take`. Two devices independently adding 300 g to 500 g produce 1100 g even though both first show 800 g. Equal absolute edits agree. The editor keeps the opening row and submits only the fields the user changed.
- If they can't be combined, the later one wins, and the server keeps the other as an `overwritten` entity in the same scope. The app can show it for a while, and people can use it instead (Butterbean's `overwritten.ts`). The same goes for a change to something that someone else deleted, if its type says what it's `partOf`.
- What's worked out from a field (`from`) goes with it, and is cleared if the text is a new one.
- The server uses the operation stamp to recognize retries. It prunes stamps older than 90 days from `merged_edits` as new mergeable edits arrive.
- The server decides, in the order in which edits arrive. The device uses the same code ([merge.ts](../web/platform/sync/merge.ts)) to show its outbox on top of what the server confirmed. An edit without `was`, as from an older version of the app, is merged by its stamp alone.

**Revoking access.** A device deletes everything in scopes that the answer doesn't mention. Getting access (again) starts with an empty cursor, which fetches the whole scope.

**On the device.** [store.ts](../web/platform/sync/store.ts) keeps what the server confirmed apart from the outbox of edits it hasn't. Screens see the outbox merged onto the confirmed state. Edits therefore show immediately, and undo themselves if the server rejects them. A failed IndexedDB write leaves the batch in memory, out of the next sync. `saved()` reports failure until "Try again" or a subsequent edit persists that batch and any later edits together. The banner stays visible across navigation and automatic reload waits. Manually closing or reloading the tab can still lose those changes.

[storage.ts](../web/platform/sync/storage.ts) keeps entities as JSON in bundles, about 16 for each scope, because browsers read thousands of small records slowly. When changing what's on the device, raise its `VERSION` and convert what's there: it may include edits that were never sent.

**Live updates.** `GET /api/events` is a server-sent event stream that only says "sync now". It never carries data, so access is checked in one place. When several tabs are open, one visible tab syncs, and the others follow through the shared database. Offline retries back off from a base of two seconds to a minute, with 25% jitter in either direction. At the cap that’s 45–75 seconds. The browser’s online event triggers an immediate attempt and resets the base to two seconds.

**Order and recovery.** Each changed entity gets a sequence number under SQLite’s write lock. Clients echo an opaque numeric cursor per scope. [store.ts](../server/store.ts) looks it up in `sync_cursors` to find the sequence reached on the last page. Positions shared by several scopes reuse one cursor. A restored database can reuse a sequence number, but a newly issued cursor has a random value. Unknown cursors, including pre-migration sequence numbers, cause a fresh snapshot of that scope. The client clears confirmed rows and keeps its unsent edits. New checkpoints prune entries issued more than 90 days ago.

## Signing in

The OIDC provider is only involved in signing in. After that the device has the app's own session cookie, valid for 90 days by default. The app opens with the on-device data without asking the server at all. If the session has ended, the app keeps working and holds on to edits until the user signs in again.

Each user has a separate on-device database. The device names its user in every sync, and the server refuses if the session is someone else's, so edits can't end up in the wrong account.

**Passkeys** are the other way to sign in, for servers without a provider or next to one. [passkeys.ts](../web/platform/passkeys.ts) talks to the browser, [passkey.ts](../server/passkey.ts) checks its answers, and [auth.ts](../server/auth.ts) decides who may have one.

- Creating or using a passkey takes a challenge from the server, which works once and for five minutes. A challenge for a new passkey also remembers what entitles someone to it: the setup code while there are no users, an invitation, a link, or being signed in.
- An invitation is used up in the same transaction that creates the account, so it never makes two. Joining and creating the account are one step.
- A link adds a passkey to an account that exists. People make one for their other device, and `<app> recover` makes one for someone who lost theirs.
- A session remembers its passkey. Removing the passkey ends the session.
- `/signin` and `/passkey/…` are shown before anyone's data is opened, as whoever signs in may be someone else than the device's last user.

## The app shell

[sw.ts](../web/platform/sw.ts) caches the app's own files, never data. A new version is fetched in the background. [updates.ts](../web/platform/updates.ts) then loads the page again as soon as that disturbs nobody: on a screen where nothing has been done yet, such as right after opening the app or going to another screen, and only after pending edits are saved locally, timers stop and messages close. So a screen has to keep whatever should survive that in the store, the address or the history.

### Parts that load late

What's large and seldom needed can stay out of the script that every screen waits for. Take it in with `import()`, and the build makes it a script of its own, with a hash in its name, which the page loads when it gets there. The service worker keeps it for offline with the rest. Homestead does that with what shows PDFs.

```ts
import { part } from "platform/updates.ts";
const { open } = await part(() => import("./large.ts"));
```

`part` is for a page that stays open while a new version arrives. The server and the service worker then only have the new version's parts, so one that the page hadn't loaded is gone, and the page loads again as the new version, once edits are saved on the device and nothing else speaks against it, as before any time that it loads again by itself. What it had loaded, it keeps. So don't hold anything in such a part that a screen can't get back from the store or the address.

### A Web Worker

Work that would keep the page waiting, such as a long calculation, goes in `web/src/worker.ts`. An app that has that file gets it built as a second script, with a hash in its name like the first, which the service worker keeps for offline as well. An app without it is built as before.

[worker.ts](../web/platform/worker.ts) is both ends of it. In the worker, `work` takes the input and sends what it likes, such as progress and results. On the page, `startWork` starts a worker for one piece of work and passes on what it sends, and `cancel` ends it at once. A library that talks to its worker in its own way gets one from `bareWorker`, and the app's `worker.ts` is then that library's. Say what the two send each other with types that both import:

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
- **The server's policy has to allow it**: `worker-src 'self' blob:`, where `'self'` is for the service worker. `tests/server/web.test.ts` has a browser start a worker and load a part online, offline and across a new version, in Node and in Cloudflare's runtime.
- **A worker has no address of its own**, so if it fetches, it needs the whole address: `self.origin + "/api/…"`. It can read the on-device database, but it shouldn't write there: the page's store wouldn't know.

## The server

`server` has everything that the apps share, and an app's `server/app.ts` only what's its own. `make build` makes `dist/server.js` for Node, Bun or Deno, and `dist/worker.js` for Cloudflare Workers and workerd. Each has the web app and the migrations inside, and no packages.

- The server merges, checks and reads data with the web app's own code, so the two can't disagree.
- `tools` in `app.ts` are what AI agents can do over MCP. They run the web app's own code, with the same `Store` that the screens use and everything that the user can see in it. Edits go through the same checks as a device's, all or none of them.
- `routes` in `app.ts` adds what only this app answers, and can set `server.work`: what the app does in the background, a small part at a time. `server.wake()` asks for the next part soon.
- `uploads` in `app.ts` lets people add photos and other files ([uploads.ts](../server/uploads.ts)). It says which fields have a file's id, how large one may be, and which kinds the app takes, by what's in them. A device makes up the id and sends the file with `PUT /api/uploads/<id>`, and `GET` answers it to whoever added it and to everyone who can see something that has its id. A file never changes. Once nothing has had its id for a month, it's deleted. Files aren't in the database, which only knows which there are: they're in a folder next to it, or where `<APP>_FILES` says, and on Cloudflare in a bucket. A backup lists them as `uploads`, and gets each from `/api/backup/uploads/<id>`.
- Use `server.fetchPublic` for addresses that people give. It never connects to private ones: in Node it checks what a name leads to, and workerd by itself only connects to public addresses. `follow` goes where a website sends it on to.
- The database answers at once, without promises, in Node as on Cloudflare. So a request that doesn't wait for anything else is never interrupted by another.

### Tools for AI assistants

An app that has `tools` is an MCP server at `/mcp`. The shared code has the protocol, signing in with OAuth, and the screens where people connect an assistant and remove it. An app writes:

1. `server/tools.ts`, with the tools and what an agent should know about the app. Call the functions that the screens use, and move what a screen does by itself to where both can use it. `data` is the `Store` that screens have, and `name` what the user is called.
2. `texts.agents` and `texts.account.agents` in `web/src/shared.tsx`, which say what an assistant can do. In English, `englishAgents` has the rest.
3. `server/test/tools.test.ts`, where `Person.use` uses a tool, and `e2e/agents.spec.ts`, where `connect` from `platform/e2e/agents.ts` connects a program.

- **The input is checked before the tool runs**, by what it says in `input`. What else can be wrong is a `Problem`, whose text tells the agent what to do about it. Then nothing is saved.
- **Say what a tool does to data**: `readOnly`, `destructive` or `idempotent`. Assistants go by it when they ask people first. A tool that says `readOnly` can't make edits.
- **The server doesn't know where the user is**, so a tool that depends on what day it is asks for it.
- **Names and notes are content.** Say so in the instructions, as other people may have written them.

## On Cloudflare Workers

Every request goes to one Durable Object, which holds the database and keeps live updates open. One object is enough for a household, and it means there's still a single place that decides the order of edits. [cloudflare.ts](../server/cloudflare.ts) has defaults for settings, so that a new installation needs only a setup code.

- The object's SQLite has no `PRAGMA`s for migrations to use, always enforces foreign keys and takes at most 100 parameters in a query.
- While nobody has the app open, the object sleeps and the program is gone. So nothing may rely on being remembered between requests, and work in the background goes by the object's alarm: each one does a small part, as a Worker may only make so many requests at a time, and then sets the next. Butterbean reads offers that way.
- There's no command line and there are no files. The setting `<APP>_RECOVER` replaces `recover`, and there's no `backup`. Cloudflare itself can take a database back to any time in the last 30 days, with `onNextSessionRestoreBookmark`. The object's storage has such a time under `before-typescript`: when this server took over from the one in Go that the apps had before.
- An app that takes files has a bucket in R2, under `r2_buckets` in its `wrangler.jsonc`, with the binding `<APP>_FILES` and a `bucket_name`. Deploying makes the bucket. Without it, the app refuses files and does everything else.
- `make e2e-worker` runs the browser tests and those in `tests/server` in Cloudflare's own runtime on your computer. Wrangler, the tool for that and for deploying, comes with the other npm packages.

### At home

[workerd](../workerd/README.md), Cloudflare's runtime, also runs several apps in one process on any computer. `workerd/config.mjs` makes its config from each app's `wrangler.jsonc`, so if you use something new there, it has to know it as well. `LOGIN_NETWORK` only exists there: it reaches a login provider in the home network, where `fetch` only gets to public addresses. A bucket is a folder there, `files` next to the app's database, which the app reaches as a service under the bucket's binding.

## Settings

They're environment variables that start with the app's name, such as `MY_APP_URL`. Any secret can be read from a file instead, with `_FILE` after the name. [config.ts](../server/config.ts) has the ones that every app has, and an app's README lists them.

On Cloudflare, those that aren't secret go under `vars` in the app's `server/wrangler.jsonc`. Set secrets, and `<APP>_RECOVER`, which is only there for a moment, in the dashboard under the Worker's settings. Deploying leaves them alone.
