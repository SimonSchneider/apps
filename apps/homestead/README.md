# Homestead

Everything about a property with several buildings in one place, for those who look after it: what's there, how it works and what's good to know. It works offline, and you can share a property with others.

- **Places** are the buildings, their rooms, and the areas outdoors. A place can be in another one.
- **Things** are what's worth knowing about, such as the heat pump or the mower: make, model, serial number, when it was bought and how long its warranty lasts.
- **Good to know** are lines of your own on a thing or a place, such as the size of a filter or the code of a paint.
- **Photos** of a thing or a place, such as the rating plate or where the valve is. Every device keeps all of them, so they're there without a connection, also on a screen that it never opened.
- **Manuals** of a thing or a place, and drawings and other papers, as PDFs of up to 25 MB. They're read in the app, page under page, and every device keeps them like the photos. "Save a copy" gives the file itself, to print or send on.
- **Guides** say how something is done: closing for winter, lighting the stove. A guide can be a short list of steps, or a text of your own with headings, lists, photos and links to the things, places, contacts, manuals and other guides that it's about. Tick the steps off while doing it, and everyone in the property sees how far it's come. It's written in [Markdown](#writing-a-guide), with buttons for what's awkward to type.
- **Upkeep** is what has to be done again and again, such as sweeping the chimney: some time after it was last done, on certain days, or once. Tick it off, and it's due again when it's time. A building shows what it and everything in it needs. The year at a glance has a mark for each thing that was done and each that's to come, month by month.
- **The log** is what was done, when, by whom and at what cost, with photos. Ticking off a task or the last step of a guide writes a line, and you can add others. It's by year, with what each year cost.
- **The map** draws the buildings as a model from their measurements: how long, wide and high they are, the kind of roof, doors, windows and chimneys, and where they stand. A house with a floor plan gets its walls from it, so one with wings or an extension looks like it does. Water, grass, paths and trees go around them. A dot marks what has upkeep this month, and a red one what's late. Tap a building to open it, and turn the map to see it from another side. In a wide window it stays next to what's open.
- **Floor plans** show a building's rooms, doors and stairs, a floor at a time, with a dot for each thing that has a spot there, so that anyone can find the main valve or the fuse box. Things outdoors have their spot on the map.
- **Contacts** are who to call, such as the plumber, with a button that calls them.
- **Guests** scan a QR code that an owner prints, and see what was chosen for them: guides, where the fire extinguisher is, and who to call. They need no account, and can report a problem, which everyone in the property then sees. The code can be turned off at any time.
- **Search** finds all of it by the words you type: a name, a serial number, a line of a guide or of the log, and what a manual says, with the page to open it at. It works without a connection, also in manuals that the device never opened.
- **AI assistants** such as Claude can [fill in your property](#let-an-assistant-fill-it-in), if you let them.
- It's in **English and Swedish**. It follows the phone's language, and Account has the choice.

A few PDFs don't look right yet: scans in the formats JBIG2 and JPEG 2000 come out without their pictures, and text in a font that the PDF doesn't carry is shown in another one. Save a copy and open it in another app. A scan is pictures of pages, so search finds it by its name only.

## Writing a guide

"Next step" adds a step to tick off at the end. "Edit the text" opens all of it:

```markdown
Do this before the first frost.

## Water
- [ ] Close the main valve under the sink
- [ ] Open every tap
  - [ ] Kitchen
  - [ ] Bathroom
- [ ] Empty the [heat pump](thing:…)
  ![Where the drain cock is](file:…)

## Indoors
1. Empty the fridge
2. Take out **all** the rubbish
```

A line that starts with `#` is a heading, with `-` or `1.` an item of a list, and with `- [ ]` a step to tick off. Two spaces in front put a line under the one above. `**Bold**`, `*slanted*`, and addresses on the web work too. The buttons for a link and a photo write those lines, with the id of what they lead to.

What's ticked isn't in the text. It stays with a step when lines move or others are written around it, and a step that's reworded is to be done again. "Start over" unticks everything for the next time.

## Let an assistant fill it in

Homestead is an [MCP](https://modelcontextprotocol.io) server, so you can tell an AI assistant what's on your property and have it write that down: places, things, what's good to know about them, contacts, guides, and upkeep. Tell it that the chimney was swept and what it cost, and it writes that in the log. It can draw too. Give it the buildings' measurements, a sketch or a photo of an old floor plan, and it draws the map, the floor plans and where things are. It sees what doesn't fit, such as two rooms that overlap, and corrects it. It can also answer questions about what's there, say what's due and what guests have reported, tick off the steps of a guide, and change and delete what's there. It sees what the photos and manuals of something are called, but not what's in them. It can't add photos or manuals, choose what guests see, or share or delete a property. It takes an account.

Under Account, then AI assistants, is the address to add in the assistant, as a custom connector. In Claude that's under Settings, then Connectors. Homestead then asks you to allow it. What the assistant reads goes to whoever runs it. The same place shows what's connected, and lets you remove it. What it changes can't be undone, so save a file first if it's going to change a lot.

## Run it on Cloudflare

GitHub deploys it with the other apps, see [Deploying](../../README.md#deploying). Then open its address, choose "Sign in", and create the first account with the setup code. Others get in with an invitation to a property.

Photos and manuals are in a bucket in R2 called `homestead-files`, which deploying makes. So the account needs R2, and the token to deploy with may edit it, as the template "Edit Cloudflare Workers" lets it.

If you lose every passkey, set a variable `HOMESTEAD_RECOVER` to the name of the account. A link that lets you add a new one shows up in the Worker's logs. Remove the variable afterwards.

## Run it on a server

To run several of the apps together, see [Several apps at home](../../workerd/README.md).

You need https, because browsers only allow offline apps and passkeys there (or on localhost).

```sh
make image
docker run -d --name homestead -p 127.0.0.1:8080:8080 -v homestead:/data \
  -e HOMESTEAD_URL=https://homestead.example.com \
  -e HOMESTEAD_SETUP_CODE=... \
  homestead
```

Then point a reverse proxy at port 8080.

| Variable | Meaning | Default |
| --- | --- | --- |
| `HOMESTEAD_URL` | Address people open in the browser | required |
| `HOMESTEAD_PASSKEYS` | `off` to let people sign in only through the login provider | `on` where the address starts with `https` and isn't an IP address |
| `HOMESTEAD_SETUP_CODE` | A secret of 16 characters or more, for creating the first account | |
| `HOMESTEAD_OIDC_ISSUER` | Address of an OpenID Connect provider, to use instead of passkeys or next to them. Its callback URL is `/auth/callback`. | |
| `HOMESTEAD_OIDC_CLIENT_ID`, `HOMESTEAD_OIDC_CLIENT_SECRET` | | |
| `HOMESTEAD_DB` | Database file | `homestead.db`, in Docker `/data/homestead.db` |
| `HOMESTEAD_FILES` | Folder for photos and manuals | next to the database: `homestead-files`, in Docker `/data/homestead-files` |
| `HOMESTEAD_ADDR` | Address to listen on | `:8080` |
| `HOMESTEAD_SESSION_TTL` | How long a device stays signed in | `2160h` (90 days) |

The secrets can be read from files instead, with `_FILE` after the name.

- **Lost every passkey?** `docker exec homestead /homestead recover Anna` prints a link that lets Anna add a new one.
- **Back up your own properties** from anywhere with a token from the account page. [The script](../../README.md#back-up) does it for all apps. The account page can also save them in a file, photos, manuals and all, without a token or an account, and opens both kinds.
- **Back up** the whole server with `docker exec homestead /homestead backup /data/backup.db`. Don't copy the live file. Photos and manuals aren't in the database: copy the folder `/data/homestead-files` as it is, after the database. A file there never changes.

## Develop

`make dev` runs it on http://localhost:8080, with `make dev-login` next to it. [The README at the top](../../README.md#work-on-it) has the rest.
