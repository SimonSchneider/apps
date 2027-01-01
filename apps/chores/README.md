# Chores

Lists of chores that work offline and that you can share. A chore comes back a while after it was last done, on certain days, or never.

- **A tap on the circle** says that it's done today. **A tap on the other side** moves it to tomorrow, or to today if it's for later. Both can be undone. Hold either button, or click it with the right mouse button, for other days.
- **Time between** is typed as `2w4d`: `d`, `w`, `m` and `y` are days, weeks, 30 days and 365 days.
- **AI assistants** such as Claude can [look after your chores](#let-an-assistant-look-after-your-chores), if you let them.
- **Calendars** can subscribe to a list, with a link from its settings. The link works until someone turns it off, or until who made it leaves the list.

## Let an assistant look after your chores

Chores is an [MCP](https://modelcontextprotocol.io) server, so you can ask an AI assistant what's due, have it tick off what you did, and have it add, change, move and delete chores. It can't make, share or delete lists. It takes an account.

Under Account, then AI assistants, is the address to add in the assistant, as a custom connector. In Claude that's under Settings, then Connectors. Chores then asks you to allow it. What the assistant reads goes to whoever runs it. The same place shows what's connected, and lets you remove it.

## Move from Chore Tracker

It takes over the lists, chores and history of [the older app](https://github.com/SimonSchneider/chore-tracker), except who has access to which list.

1. On the server with the old database, run `python3 tools/export-chores.py /path/to/chores.sqlite chores-export.json`, from this folder. It only reads the database, and leaves out passwords.
2. Choose "Import from the old app" on the start page or under Account. Importing a newer file later only adds what's new.

The file says what people do at home, so keep it out of the repository.

## Run it on Cloudflare

GitHub deploys it with the other apps, see [Deploying](../../README.md#deploying). Then open its address, choose "Sign in", and create the first account with the setup code. Others get in with an invitation to a list.

If you lose every passkey, set a variable `CHORES_RECOVER` to the name of the account. A link that lets you add a new one shows up in the Worker's logs. Remove the variable afterwards.

## Run it on a server

To run several of the apps together, see [Several apps at home](../../workerd/README.md).

You need https, because browsers only allow offline apps and passkeys there (or on localhost).

```sh
make image
docker run -d --name chores -p 127.0.0.1:8080:8080 -v chores:/data \
  -e CHORES_URL=https://chores.example.com \
  -e CHORES_SETUP_CODE=... \
  chores
```

Then point a reverse proxy at port 8080.

| Variable | Meaning | Default |
| --- | --- | --- |
| `CHORES_URL` | Address people open in the browser | required |
| `CHORES_PASSKEYS` | `off` to let people sign in only through the login provider | `on` where the address starts with `https` and isn't an IP address |
| `CHORES_SETUP_CODE` | A secret of 16 characters or more, for creating the first account | |
| `CHORES_OIDC_ISSUER` | Address of an OpenID Connect provider, to use instead of passkeys or next to them. Its callback URL is `/auth/callback`. | |
| `CHORES_OIDC_CLIENT_ID`, `CHORES_OIDC_CLIENT_SECRET` | | |
| `CHORES_DB` | Database file | `chores.db`, in Docker `/data/chores.db` |
| `CHORES_ADDR` | Address to listen on | `:8080` |
| `CHORES_SESSION_TTL` | How long a device stays signed in | `2160h` (90 days) |

The secrets can be read from files instead, with `_FILE` after the name.

- **Lost every passkey?** `docker exec chores /chores recover Anna` prints a link that lets Anna add a new one.
- **Back up your own lists** from anywhere with a token from the account page. [The script](../../README.md#back-up) does it for all apps. The account page can also save them in a file, without a token or an account, and opens both kinds.
- **Back up** the whole server with `docker exec chores /chores backup /data/backup.db`. Don't copy the live file.

## Develop

`make dev` runs it on http://localhost:8080, with `make dev-login` next to it. [The README at the top](../../README.md#work-on-it) has the rest.
