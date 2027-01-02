# Workout

A strength workout log that works offline: everything is on the device, with or
without an account. With an account, a server keeps several devices in step. It's
one file with the web app inside, a SQLite file for storage, and
sign-in with passkeys or through any OpenID Connect provider.
[It runs on Cloudflare](#running-it-on-cloudflare) too, database included.

## Using it

1. **Start workout**, pick an exercise.
2. Set weight and reps with the big − / + buttons (or tap the number to type), then **Log set**.
3. Repeat. **Finish** when done.

Everything else is inferred:

- **Next set**: prefilled from the same set last time. If you add weight, the following sets repeat the new weight.
- **Warm-up or working set**: guessed from the weight (clearly below last time's working weight, and before the first working set). One tap on *Warm-up* overrides it.
- **Next exercise**: the app figures out which workout is due (A/B/A/B → the one you didn't do last) and offers the next exercise as one button.
- **Alternating exercises** (squats with rows in between): *Previous* and *Next* below *Log set* switch between neighbouring exercises. Each keeps its own sets, and the weight and reps you had dialled in.
- **Your own plan**, if you want one: see *Routines* below.
- **Rest timer**: starts on its own when a set is logged, and beeps/vibrates at the target (adjust with − / + on the timer).
- Logged one too many? For ten seconds the rest timer says what was logged, with **Undo**. A second tap on *Log set* right after the first does nothing.
- **PR** badge when a working set is heavier than anything in earlier workouts.
- Started one by mistake? **Discard workout** under *Resume workout* throws it away. For ten seconds **Undo** brings it back as it was, sets included.
- A workout left open is closed automatically after 4 hours without a set.

Tap any logged set to correct or delete it. Closing the app or loading the page
again in the middle of a workout loses nothing: it opens on the same exercise,
with the weight and reps you had dialled in.

*Export backup* / *Import backup*, under *Account*, save and restore all data as
a JSON file.

### Apple Health and Apple Watch

A web app can't reach Apple Health. [The app for iPhone](../../ios/README.md), a
prototype, shows Workout inside it and can. You sign in there with the same
passkey. Under Account, *Save workouts to
Apple Health* saves every workout you finish from then on as strength training,
with when it began and ended. What you lifted stays in Workout, as Health has
no place for it.

With an Apple Watch, a workout you start on the phone starts on the watch too.
The watch measures your heart rate and calories, the phone shows the heart rate
next to the time, and when you finish, the watch saves the workout to Health
with what it measured. The phone then saves none of its own. The watch has a
button to end the workout as well, for when the two don't reach each other.

### Let an assistant help

Workout is an [MCP](https://modelcontextprotocol.io) server, so you can ask an
AI assistant how your training goes, and have it add and correct workouts and
make routines. It takes an account. Under Account, then *AI assistants*, is the
address to add in the assistant as a custom connector, and what's connected.
What the assistant reads goes to whoever runs it. Its changes can't be undone.

### Routines

Working out what is due from past workouts needs a few of them to go by. If
you would rather say it yourself, make routines: a name and a list of
exercises in order, such as Push, Pull and Legs.

- Make one from scratch (under *Routines*), or open a workout you did and pick *Save as routine*.
- The start button offers the routine you did longest ago, beginning with those you never did, in the order you made them. Any other one, or none, is one tap away below it.
- During the workout, **Next** walks through the routine. Tap it without logging a set to skip an exercise; skipped ones are offered again at the end. *Change* on an exercise you have not started does another one in its place, just for today. *Other exercise* adds one.
- Workouts started without a routine count for the one they look most like.

Without routines, nothing changes.

### Getting around

A phone has the same parts in its tabs as a computer has in the sidebar:

- **Overview**, where the app opens: starting a workout (in the sidebar on a computer), this week, training days, progress per exercise, what is next, and the latest records.
- **Workouts**: every workout, filtered by exercise if you like.
- **Exercises**: top set, estimated one-rep max (Epley) and volume over time, full history, and the heaviest set by reps. Exercises can be renamed, merged (rename one to the other's name) and deleted.
- **Routines**: see above.
- **Account**: signing in, other devices and backups.

While a workout is going on, *Resume workout* is on every one of them.

An earlier workout can be changed: its date, start, length, sets and exercises.
*Add past workout*, under *Workouts*, is for one you didn't log when you did it,
optionally with the sets of a recent one.

On a phone a workout's sets are corrected by tapping them. Tap a training day or a point in a chart to see what it is,
and tap it again to open that workout.

Windows of 1000 px and wider have sets in editable tables. Up, Down and Enter
move between sets; type `BW` or 0 for bodyweight.

Deletes, merges and moved workouts can be undone for ten seconds, on a phone
too. Lime marks the main action and records, nothing else.

Weights are in kg; a weight of 0 is shown as bodyweight (BW).

*Sign in to sync* is at the end of the overview, and in the sidebar. Once signed in, changes are sent a
moment after you make them, and show up on your other devices at once. Two
devices can change different things about the same set. Without a connection the
app works as usual and catches up later. When a sign-in has ended, every screen
says so, as what you log then stays on the device until you sign in again. Only
the screen where you log a workout on a phone doesn't, where nothing may move
the Log button.

On a phone the overview appears at once when the app is opened: it is kept
as it was last seen, and shown until the app has loaded.

A new version loads by itself when nothing is going on, and otherwise the app
offers it. It never does that in the middle of a workout.

## Running the server

To run several of the apps together, see [Several apps at home](../../workerd/README.md).

```sh
make build                # one file, dist/server.js, web app included
node dist/server.js       # or with Bun or Deno
```

It needs Node 26 and no packages.

It is configured with environment variables:

| Variable | Meaning |
| --- | --- |
| `WORKOUT_URL` | Public address, e.g. `https://workout.example.com` (required) |
| `WORKOUT_OIDC_ISSUER` | Issuer URL of your OpenID Connect provider (required without passkeys) |
| `WORKOUT_OIDC_CLIENT_ID` | Client id registered there (required without passkeys) |
| `WORKOUT_OIDC_CLIENT_SECRET` | Client secret; leave empty for a public client (PKCE only). `WORKOUT_OIDC_CLIENT_SECRET_FILE` can name a file with it instead |
| `WORKOUT_PASSKEYS` | `off` to turn [passkeys](#passkeys) off. Default `on` where the address starts with `https` and isn't an IP address |
| `WORKOUT_SETUP_CODE` | A secret of 16 characters or more, for creating the first account with a passkey |
| `WORKOUT_APPLE_APPS` | The [apps for iPhone](../../ios/README.md) that may use the passkeys, each as the id of its team at Apple, a dot, and its own: `ABCDE12345.com.example.workout` |
| `WORKOUT_ADDR` | Listen address, default `:8080` |
| `WORKOUT_DB` | Database file, default `workout.db` |

At the provider (Pocket ID, Authelia, Keycloak, Google, ...) register
`<WORKOUT_URL>/auth/callback` as the redirect URI. Put the server behind a
reverse proxy that provides HTTPS.

Everyone the provider lets through gets their own, separate account, so
limit who may use the client at the provider.

### Passkeys

With passkeys, people sign in with their face, finger or screen
lock, and no provider is needed. `WORKOUT_SETUP_CODE` lets you create the first
account, in the app under *Sign in to sync*. Everyone else needs an invitation
from someone who has one, made under *Account*. Everyone's workouts stay separate.

- **Another device** often has the passkey already, as Apple, Google and password managers copy them. If not, make a link under *Account*, *Sign in on another device*.
- **Lost every passkey?** `workout recover NAME` prints a link that lets whoever opens it into that account and add a new one.
- **Keep the address.** Passkeys belong to the host name in `WORKOUT_URL` and stop working if it changes. It needs HTTPS, and an IP address doesn't work.
- **With a provider as well**, people who sign in through it can add a passkey to the same account. It keeps working if you block them at the provider.

### Backup and restore

```sh
WORKOUT_DB=/path/to/workout.db node dist/server.js backup workout-backup.db
```

This writes everything in the database to one file, and is safe while the
server is running. An existing file of that name is replaced once the new
backup is complete. Keep backups private: they hold everyone's workouts and
sign-ins.

Do not copy `workout.db` itself while the server runs. Recent workouts can
still be in `workout.db-wal` next to it, and the copy would lack them.

To restore, or to move all accounts to another host:

1. Stop the server.
2. Delete `workout.db-wal` and `workout.db-shm` if they exist. They belong to the old database and can damage the restored one.
3. Copy the backup to `workout.db` (or wherever `WORKOUT_DB` points). The user the server runs as must be able to read and write it.
4. Start the server.

That is a copy of the whole server, for whoever runs it.

### Automatic backups of your own workouts

Anyone with an account can have a program download their workouts, wherever
the server runs. Under *Account*, *Automatic backups*, create a token. Then:

```sh
curl --fail -H "Authorization: Bearer $TOKEN" https://workout.example.com/api/backup -o workout.json
```

The file is the same as from *Export backup*: every record of that account as
JSON. *Import backup* reads it, on any server and in any account. The newest
version of each record wins, so importing does not undo later changes.

A token can only do this. It works until it is removed, also under *Account*.
The file has no passkeys, and nothing of other accounts.

### Docker

```sh
docker build -t workout --build-arg APP=workout ../..
docker run -d --name workout -p 8080:8080 -v workout-data:/data \
  -e WORKOUT_URL=https://workout.example.com \
  -e WORKOUT_OIDC_ISSUER=https://id.example.com \
  -e WORKOUT_OIDC_CLIENT_ID=... \
  workout
```

Every push to `main` also runs the tests and, if they pass, builds this image
for amd64 and arm64 and publishes it as `ghcr.io/simonschneider/apps/workout`,
tagged `latest` and with the commit id (`.github/workflows/app.yml`). Pull
requests run the tests without publishing. `ghcr.io/simonschneider/workout` is
from the repository that Workout had before, and gets no new versions.

The image is empty apart from Node and the server, so there is no operating
system in it to keep patched. It runs as user 65532 and keeps the database in `/data`: a named
volume works as is, a host directory must be writable by that user. If your
sign-in provider uses a certificate from a private authority, mount that
authority's certificate and point `NODE_EXTRA_CA_CERTS` at it.

To back up the running container, write the backup to the volume and copy it
out:

```sh
docker exec workout /workout backup /data/backup.db
docker cp workout:/data/backup.db workout-backup.db
```

To restore `workout-backup.db` from the current folder (the image has no shell,
so a small one is borrowed to put the file in place):

```sh
docker stop workout
docker run --rm -v workout-data:/data -v "$PWD":/backup:ro busybox sh -c '
  rm -f /data/workout.db-wal /data/workout.db-shm &&
  cp /backup/workout-backup.db /data/workout.db &&
  chown 65532:65532 /data/workout.db'
docker start workout
```

## Running it on Cloudflare

The same server also runs on [Cloudflare Workers](https://workers.cloudflare.com),
with its database in a Durable Object. One person's or
a family's use should fit in the free plan.

If you've never used Workers, open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages)
in Cloudflare first and choose a subdomain. The address will be
`https://workout.<your subdomain>.workers.dev`, and passkeys stop working if it
changes.

A copy (fork) of this repository on GitHub does the rest, without a terminal.
[Deploying](../../README.md#deploying) says which secrets it needs. After that,
GitHub deploys every change to `main` once its tests pass.

Then open the address, choose *Sign in to sync*, and create your account. On an
iPhone, add the app to the home screen from Safari's share menu. The installed
app keeps its own data, so sign in once more there.

- **Bringing your workouts along:** in the old app choose *Export backup*, and in the new one, once signed in, *Import backup*. Do this once per person.
- **Settings** are the variables above, except `WORKOUT_ADDR` and `WORKOUT_DB`. Put them under `vars` in `server/wrangler.jsonc`, or in the dashboard if they're secret. Passkeys are on by default.
- **Your setup code** is the secret `SETUP_CODE` of the repository. What everyone stores counts towards your Cloudflare plan. On the free plan, syncing stops until the next day if the daily limit is used up; the app itself keeps working.
- **Your own domain:** set it up before anyone opens the app, or set `WORKOUT_URL` to it before anyone creates a passkey. Otherwise the first address that is opened is the one that's kept.
- **Lost every passkey?** Set `WORKOUT_RECOVER` to the person's name and open the app. The link is then in the Worker's logs. Remove the setting afterwards, as it makes a new link every time the server starts.
- **Backups:** Cloudflare can take the database back to any moment in the last 30 days, but there is no `backup` command. [Automatic backups](#automatic-backups-of-your-own-workouts) work here too, for each account.

`make e2e-worker` runs the browser tests against the Worker, locally.

## Developing

You need Node 26 and make. From this folder:

```sh
make check test   # types and unit tests
make e2e          # browser tests against the server in Node
make e2e-worker   # the same against the version for Cloudflare
```

To try it:

```sh
make dev-login    # a login provider that lets you in under any name
make dev          # in another terminal: the app on http://localhost:8080
```

[The framework](../../docs/framework.md) describes what it's built on, and
[CLAUDE.md](CLAUDE.md) what's special about it.

## Files and data

*Export backup* and the automatic backups have the same format, and it stays:

```js
{ "app": "workout", "version": 1, "records": [{ id, type, updatedAt, deleted, ...fields }] }

session  { startedAt, endedAt, routineId?, plan? }
set      { sessionId, exerciseId, weight, reps, warmup, at }
exercise { name }
routine  { name, exercises, createdAt }
```

`exercises` and `plan` are lists of exercise ids. A workout started from a
routine gets a copy of its list as `plan`, so swapping an exercise during the
workout leaves the routine alone, and editing the routine leaves the workout
alone.

The app and the server keep each field with the time it was last changed, and the
last change of a field wins. Exercise ids come from the name (`ex-bench-press`),
so the same exercise made offline on two devices is one. Renaming an exercise
therefore gives it a new id and moves its sets there. Sets that another device
logged under the old name meanwhile keep showing under that name, and can be
merged the same way.

Each account has a database of its own on a device. What was logged there before
anyone signed in goes to the first who does. Signing out removes the account's
workouts from the device, and asks first if some haven't reached the server.
