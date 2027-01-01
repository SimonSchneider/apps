# New app

Lists that work offline and that you can share.

## Run it on Cloudflare

GitHub deploys it with the other apps, see [Deploying](../../README.md#deploying). Then open its address, choose "Sign in", and create the first account with the setup code. Others get in with an invitation to a list.

If you lose every passkey, set a variable `NEW_APP_RECOVER` to the name of the account. A link that lets you add a new one shows up in the Worker's logs. Remove the variable afterwards.

## Run it on a server

To run several of the apps together, see [Several apps at home](../../workerd/README.md).

You need https, because browsers only allow offline apps and passkeys there (or on localhost).

```sh
make image
docker run -d --name newapp -p 127.0.0.1:8080:8080 -v newapp:/data \
  -e NEW_APP_URL=https://newapp.example.com \
  -e NEW_APP_SETUP_CODE=... \
  newapp
```

Then point a reverse proxy at port 8080.

| Variable | Meaning | Default |
| --- | --- | --- |
| `NEW_APP_URL` | Address people open in the browser | required |
| `NEW_APP_PASSKEYS` | `off` to let people sign in only through the login provider | `on` where the address starts with `https` and isn't an IP address |
| `NEW_APP_SETUP_CODE` | A secret of 16 characters or more, for creating the first account | |
| `NEW_APP_OIDC_ISSUER` | Address of an OpenID Connect provider, to use instead of passkeys or next to them. Its callback URL is `/auth/callback`. | |
| `NEW_APP_OIDC_CLIENT_ID`, `NEW_APP_OIDC_CLIENT_SECRET` | | |
| `NEW_APP_DB` | Database file | `newapp.db`, in Docker `/data/newapp.db` |
| `NEW_APP_ADDR` | Address to listen on | `:8080` |
| `NEW_APP_SESSION_TTL` | How long a device stays signed in | `2160h` (90 days) |

The secrets can be read from files instead, with `_FILE` after the name.

- **Lost every passkey?** `docker exec newapp /newapp recover Anna` prints a link that lets Anna add a new one.
- **Back up your own lists** from anywhere with a token from the account page. [The script](../../README.md#back-up) does it for all apps. The account page can also save them in a file, without a token or an account, and opens both kinds.
- **Back up** the whole server with `docker exec newapp /newapp backup /data/backup.db`. Don't copy the live file.

## Develop

`make dev` runs it on http://localhost:8080, with `make dev-login` next to it. [The README at the top](../../README.md#work-on-it) has the rest.
