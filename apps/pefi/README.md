# Pefi

Personal finances for a household: what every account holds, what comes in and goes out each month, and a forecast of where it is heading. It works offline, and an economy can be shared.

Bills with a link show the icon of the website. Your own server gets it straight from the website, so no one else learns which ones your bills are from. It takes an account.

Under More, "Save as a file" saves everything in an economy. "Open a saved file", on the start screen and under Economies, makes a new economy of such a file, and changes nothing that is there.

## Let an assistant help

Pefi is an [MCP](https://modelcontextprotocol.io) server, so you can ask an AI assistant about your economy, have it work out forecasts with events on other dates, and have it record balances. It can't change anything else. It takes an account.

Under Account, then AI assistants, is the address to add in the assistant as a custom connector, and what's connected. What it reads, your balances and salaries included, goes to whoever runs it.

## Run it on Cloudflare

GitHub deploys it with the other apps, see [Deploying](../../README.md#deploying). Then open its address, choose "Sign in", and create the first account with the setup code. Others get in with an invitation to an economy, under More, in Economy and sharing.

If you lose every passkey, set a variable `PEFI_RECOVER` to the name of the account. A link that lets you add a new one shows up in the Worker's logs. Remove the variable afterwards.

## Run it on a server

To run several of the apps together, see [Several apps at home](../../workerd/README.md).

You need https, because browsers only allow offline apps and passkeys there (or on localhost).

```sh
make image
docker run -d --name pefi -p 127.0.0.1:8080:8080 -v pefi:/data \
  -e PEFI_URL=https://pefi.example.com \
  -e PEFI_SETUP_CODE=... \
  pefi
```

Then point a reverse proxy at port 8080.

| Variable | Meaning | Default |
| --- | --- | --- |
| `PEFI_URL` | Address people open in the browser | required |
| `PEFI_PASSKEYS` | `off` to let people sign in only through the login provider | `on` where the address starts with `https` and isn't an IP address |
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
| `web/src/schema.ts` | The synced types |
| `web/src/model` | Reads an economy as a Book, and saves and opens it as a file |
| `web/src/calc` | Every number, without UI. Its README lists them. |
| `web/src/forecast`, `web/src/worker.ts` | The forecast, worked out on the device in a Web Worker, and kept there |
| `server/icons.ts`, `web/src/icons` | The icons of websites: getting them, and keeping them on the device |
| `web/src/ui` | What screens are built from: `base.css`, the form kit in `fields`, the charts in `charts` |
| `web/src/screens` | The five places, and a folder for what belongs to each: `overview`, `balances`, `accounts`, `money`, `future`, `settings` |
| `e2e` | Browser tests. They reach nothing but the app: the rate server and Skatteverket are served by the tests, and the browser refuses every other address (`playwright.config.ts`). `whole.spec.ts` opens a file with every kind of entry and follows every link. |
| `testdata/reference` | What pefigo, the app that Pefi replaced, answered for 476 made-up households. The calculations are tested against it. |
