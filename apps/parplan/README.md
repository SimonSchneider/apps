# Parplan

Plan Swedish parental leave (föräldrapenning) together. Everyone in a plan sees the same days, vacation and income on their own phone or computer, and changes show up as they're made.

- Works without a connection and without an account. Sign in to sync between devices and to share a plan.
- Checks the plan against the rules of Försäkringskassan, for 2026 and 2027: day pools, reserved days, double days, the 4-year and 12-year limits, weekends and SGI. The app explains them under "Så räknar vi".
- Shows the household's income month by month, before and after tax, with the tables of Skatteverket.
- One file with everything inside, and one SQLite file for the data. It also runs on Cloudflare Workers.

The app is in Swedish. It's a help for planning, and Försäkringskassan decides.

## Run it on Cloudflare

A family should fit in the free plan. If you've never used Workers, open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) in Cloudflare first and choose a subdomain. The address will be `https://parplan.<your subdomain>.workers.dev`, and passkeys stop working if it changes.

A copy (fork) of this repository on GitHub does it, without a terminal. [Deploying](../../README.md#deploying) says which two secrets it needs: a token for Cloudflare, and a setup code. After that, GitHub deploys every change to `main` once its tests pass. The copy deploys all the apps.

Then open the address, choose "Logga in", enter your name and the setup code, and create your passkey. After that the code does nothing. Others get in with an invitation to a plan, which creates their account too.

If you lose every passkey, set a variable `PARPLAN_RECOVER` to the name of the account. A link that lets you add a new one shows up in the Worker's logs. Remove the variable afterwards.

## Run it on a server

To run several of the apps together, see [Several apps at home](../../workerd/README.md).

You need https, because browsers only allow offline apps and passkeys there (or on localhost).

```sh
docker build -t parplan --build-arg APP=parplan ../..
docker run -d --name parplan -p 127.0.0.1:8080:8080 -v parplan:/data \
  -e PARPLAN_URL=https://plan.example.com \
  -e PARPLAN_SETUP_CODE=... \
  parplan
```

Then point a reverse proxy at port 8080. Older images served a static page on port 80, and needed no settings.

| Variable | Meaning | Default |
| --- | --- | --- |
| `PARPLAN_URL` | Address people open in the browser | required |
| `PARPLAN_PASSKEYS` | `off` to let people sign in only through the login provider | `on` where the address starts with `https` and isn't an IP address |
| `PARPLAN_SETUP_CODE` | A secret of 16 characters or more, for creating the first account | |
| `PARPLAN_OIDC_ISSUER` | Address of an OpenID Connect provider, to use instead of passkeys or next to them. Its callback URL is `/auth/callback`. | |
| `PARPLAN_OIDC_CLIENT_ID`, `PARPLAN_OIDC_CLIENT_SECRET` | | |
| `PARPLAN_DB` | Database file | `parplan.db`, in Docker `/data/parplan.db` |
| `PARPLAN_ADDR` | Address to listen on | `:8080` |
| `PARPLAN_SESSION_TTL` | How long a device stays signed in | `2160h` (90 days) |

The secrets can be read from files instead, with `_FILE` after the name.

- **Lost every passkey?** `docker exec parplan /parplan recover Anna` prints a link that lets Anna add a new one.
- **Back up your own plans** from anywhere with a token from the account page. [The script](../../README.md#back-up) does it for all apps. The account page can also save them in a file, without a token or an account, and reads both kinds.
- **Back up** the whole server with `docker exec parplan /parplan backup /data/backup.db`. Don't copy the live file.

## Privacy

Names, birth dates and salaries stay on the device until someone signs in. After that they're on the server, and everyone in the plan can read them. The browser fetches tax rates straight from Skatteverket's open data, which sees the municipality's tax table but nothing about the plan.

## Links from the old planner

The first version kept everything in the address. Those links still work: open them on the new address, and they become a plan.

## Develop

You need Node 26 and make.

```sh
make check test   # types and unit tests
make e2e          # browser tests against the server in Node
make e2e-worker   # the same against the version for Cloudflare
make dev          # http://localhost:8080, with `make dev-login` next to it
```

[The framework](../../docs/framework.md) describes what it's built on, and [CLAUDE.md](CLAUDE.md) which rules it follows.
