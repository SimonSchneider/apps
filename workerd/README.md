# Several apps at home

Runs any of the apps on a computer of your own, in one container and on one port. They run in [workerd](https://github.com/cloudflare/workerd), which is what runs them on Cloudflare too. For a single app, its own image is smaller and has all you need: see the app's README.

## Start

You need Docker, a domain, and a reverse proxy that adds https, as browsers only allow offline apps and passkeys there (or on localhost).

1. Say in [compose.yaml](compose.yaml) which apps to run. Each that has an address runs, such as `PARPLAN_URL`, and the others don't.
2. Put a secret for creating the first account in a file `.env` next to it. In this folder:

   ```sh
   echo "SETUP_CODE=$(openssl rand -hex 16)" > .env
   docker compose up -d --build
   ```

3. Point the proxy at port 8080 for all addresses. Apps are told apart by the name that people open, so the proxy has to pass that on in the header `Host`. Caddy does by itself:

   ```
   food.example.com, chores.example.com, parplan.example.com {
     reverse_proxy 127.0.0.1:8080
   }
   ```

   nginx needs `proxy_set_header Host $host;`, and `proxy_buffering off;` for live updates.
4. Open each app, choose to sign in, and create the first account with the setup code. Others get in with an invitation.

**Don't change an address later.** Passkeys belong to it.

## Settings

They're the same as in each app's README, without those for the database and the address to listen on. Each also works with `_FILE` after its name, to read it from a file. Passkeys are on, unless there's a login provider.

A login provider may be in your home network. Nothing else there can be reached by the apps, so nobody can use Butterbean's recipe import to look around in it. If the provider's certificate is from an authority of your own, mount a list with that authority over `/etc/ssl/certs/ca-certificates.crt`.

`APPS_DATA` is the folder for the databases, in Docker `/data`. `APPS_ADDR` is the address to listen on, `0.0.0.0:8080`.

## Back up

```sh
docker compose exec apps apps backup /data/backup
docker compose cp apps:/data/backup ./backup
```

That copies the database of each app, also while they run, and replaces the copies from before. Don't copy the files in `/data` themselves, as the latest changes may be in others next to them. Backups hold everyone's data, so keep them private.

The photos that people added, as in Homestead, aren't in the database. They're copied to a folder next to it, such as `backup/homestead-files`: only the new ones each time, and those that were deleted go.

To put one back:

```sh
docker compose stop
docker compose run --rm -T apps restore parplan - < backup/parplan.db
docker compose up -d
```

On a new computer, start the apps first and wait until they're healthy, so that there's a database to replace. What the database had until then stays next to it, in a file that ends in `.replaced`.

Photos go back by copying them, while the apps run or not:

```sh
docker compose cp backup/homestead-files/. apps:/data/homestead/files
```

`backup/backup` at the top of the repository also works, for what each person can see.

## Move here

From Cloudflare or from an app's own image, use the export and import in the app. Everyone needs a new account here. The database files of an app's own image don't fit.

## More

- **Update:** `git pull`, then `docker compose up -d --build`. All apps restart together, which takes a moment. Phones and computers go on without them and catch up.
- **Lost every passkey?** Set `PARPLAN_RECOVER` to the name of the account, and start again with `docker compose up -d`. Once someone opens the app, `docker compose logs` has a link that lets them add a new one. Remove the setting afterwards.
- **Does it all work?** `docker compose ps` says whether it's healthy, and the logs which app failed and why.

## Without Docker

With Node 26, npm 12 and make, `make -C workerd build` builds all apps, and `workerd/apps` runs them:

```sh
PARPLAN_URL=http://parplan.localhost:8080 CHORES_URL=http://chores.localhost:8080 workerd/apps
```

`workerd/apps backup FOLDER` and `workerd/apps restore APP FILE` are the same as above, with `-` for what comes in on stdin. The databases are in the folder `data`.

## How it works

workerd reads the apps' `wrangler.jsonc` by itself only if there's one app. For several it wants a config of its own, so `workerd/apps` makes one from those files and the settings each time it starts ([config.mjs](config.mjs)). So `wrangler.jsonc` is the only config to maintain, and a new app is there by itself. If it says something that config.mjs doesn't know, the tests fail.

Every app is a Worker with its own settings and its own folder, and can't see the others'. [router.js](router.js) passes requests on by address.

**Never change how `uniqueKey` is made** in config.mjs, or an app's Worker name or Durable Object class: workerd finds the databases by them.
