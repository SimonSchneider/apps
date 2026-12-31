# Pefi

Personal finances for a household: what every account holds, what comes in and goes out each month, and a forecast of where it is heading. It works offline, and an economy can be shared.

It replaces pefigo, an older app, whose data it imports: under More, choose "Import from pefigo" and the file that pefigo's Settings export, or `tools/export-pefigo.py`, wrote. A newer export can be imported later. It replaces what the older one brought and leaves alone what was changed here since.

Under More, "Export in pefigo's format" saves everything in an economy as a file that can be imported again, here or into another economy.

## Run it on Cloudflare

GitHub deploys it with the other apps, see [Deploying](../../README.md#deploying). Then open its address, choose "Sign in", and create the first account with the setup code. Others get in with an invitation to an economy, under More and Sharing.

If you lose every passkey, set a variable `PEFI_RECOVER` to the name of the account. A link that lets you add a new one shows up in the Worker's logs. Remove the variable afterwards.

## Run it on a server

You need https, because browsers only allow offline apps and passkeys there (or on localhost).

```sh
make image
docker run -d --name pefi -p 127.0.0.1:8080:8080 -v pefi:/data \
  -e PEFI_URL=https://pefi.example.com \
  -e PEFI_PASSKEYS=on \
  -e PEFI_SETUP_CODE=... \
  pefi
```

Then point a reverse proxy at port 8080.

| Variable | Meaning | Default |
| --- | --- | --- |
| `PEFI_URL` | Address people open in the browser | required |
| `PEFI_PASSKEYS` | `on` to let people sign in with passkeys | `off`, on Cloudflare `on` without a login provider |
| `PEFI_SETUP_CODE` | A secret of 16 characters or more, for creating the first account | |
| `PEFI_OIDC_ISSUER` | Address of an OpenID Connect provider, to use instead of passkeys or next to them. Its callback URL is `/auth/callback`. | |
| `PEFI_OIDC_CLIENT_ID`, `PEFI_OIDC_CLIENT_SECRET` | | |
| `PEFI_DB` | Database file | `pefi.db`, in Docker `/data/pefi.db` |
| `PEFI_ADDR` | Address to listen on | `:8080` |
| `PEFI_SESSION_TTL` | How long a device stays signed in | `2160h` (90 days) |

The secrets can be read from files instead, with `_FILE` after the name.

- **Lost every passkey?** `docker exec pefi /pefi recover Anna` prints a link that lets Anna add a new one.
- **Back up** the whole server with `docker exec pefi /pefi backup /data/backup.db`. Don't copy the live file.

## Develop

`make dev` runs it on http://localhost:8080, with `make dev-login` next to it. [The README at the top](../../README.md#work-on-it) has the rest.

| | |
| --- | --- |
| `internal/schema` | The synced types, one for each of pefigo's tables |
| `web/src/model` | Reads an economy as a Book, and imports pefigo's exports |
| `web/src/calc` | Every number, without UI. Its README lists them. |
| `web/src/forecast`, `web/src/worker.ts` | The forecast, worked out on the device in a Web Worker, and kept there |
| `web/src/ui` | What screens are built from: `base.css`, the form kit in `fields`, the charts in `charts` |
| `web/src/screens` | The five places, and a folder for what belongs to each: `overview`, `balances`, `accounts`, `money`, `future`, `settings` |
| `e2e` | Browser tests. They reach nothing but the app: the rate server and Skatteverket are served by the tests, and the browser refuses every other address (`playwright.config.ts`). `whole.spec.ts` imports an export with every kind of entry and follows every link. |
| `testdata/reference` | What pefigo answers for 476 made-up households |
