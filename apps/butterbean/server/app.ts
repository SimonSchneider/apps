// What Butterbean's server adds to the one that all apps share: photos, recipes
// from websites, the stores' offers, and tools for AI agents.
import type { App, Server } from "../../../server/app.ts";
import { Invalid } from "../../../server/errors.ts";
import { json, nothing, readBytes, readJson, textIn } from "../../../server/http.ts";
import { DAY } from "../../../server/store.ts";
import { schema } from "../web/src/schema.ts";
import { backup } from "./backup.ts";
import { importPhoto, importRecipe, photoType } from "./import/fetch.ts";
import { Client } from "./offers/client.ts";
import { coop, COOP_IMAGES } from "./offers/coop.ts";
import { lidl, LIDL_IMAGES } from "./offers/lidl.ts";
import { Primat } from "./offers/primat.ts";
import { Service } from "./offers/service.ts";
import { addPhoto, deleteUnusedPhotos, readPhoto, type Photo } from "./photos.ts";
import { tools } from "./tools.ts";

/** Devices make photos much smaller than this. */
const MAX_PHOTO = 3 << 20;
const MAX_NAMES = 100;

const show = ({ type, data }: Photo): Response => new Response(data as Uint8Array<ArrayBuffer>, { headers: { "Content-Type": type, "Content-Length": `${data.length}` } });

function routes(server: Server): void {
  const { store, config, fetchPublic } = server;

  server.signedIn("GET /api/photos/:id", (_session, _, { id }) => show(readPhoto(store, id!)));
  // A program that backs up gets the export first, and then each photo that it
  // doesn't have yet. Photos never change, and asking for them one by one keeps
  // every answer small. docs/architecture.md says how to make an export file.
  server.routes.add("GET /api/backup/photos/:id", server.withBackupToken((_user, _, { id }) => show(readPhoto(store, id!))));
  server.signedIn("PUT /api/photos/:id", async (_session, request, { id }) => {
    const { data, more } = await readBytes(request, MAX_PHOTO);
    const type = photoType(data);
    if (more || !type) throw new Invalid(more ? "too large" : "not a photo");
    server.notify(addPhoto(store, id!, { type, data }));
    return nothing();
  });

  // This saves nothing: the web app does that, like with every other recipe. It
  // also makes photos smaller and adds them, but the browser wouldn't let it
  // read those of other websites.
  server.signedIn("POST /api/import", async (_session, request) => json(await importRecipe(fetchPublic, textIn(await readJson(request), "url"))));
  server.signedIn("POST /api/import/photo", async (_session, request) => show(await importPhoto(fetchPublic, textIn(await readJson(request), "url"))));

  const on = config.setting("OFFERS") || "on";
  if (on !== "on" && on !== "off") throw new Error(`BUTTERBEAN_OFFERS must be on or off, got "${on}"`);
  const key = on === "on" && config.setting("PRIMAT_KEY");
  const primat = key ? new Primat(key) : undefined;
  const chains = on === "on" ? [coop, lidl, ...(primat?.chains() ?? [])] : [];
  const offers = new Service(store, new Client(), chains, () => server.wake(), primat);
  server.signedIn("GET /api/chains/:chain/branches", (_session, _, { chain }) => json(offers.branches(chain!)));
  server.signedIn("GET /api/chains/:chain/branches/:branch/offers", (_session, _, { chain, branch }) => json(offers.offers(chain!, branch!)));
  server.signedIn("GET /api/prices", (_session, request) => {
    const names = new URL(request.url).searchParams.getAll("name");
    if (names.length > MAX_NAMES) throw new Invalid("too many names");
    return json(offers.pricesOf(names));
  });

  server.work = { step: async () => (on === "on" ? offers.step() : DAY), tidy: () => deleteUnusedPhotos(store) };
}

export const app: App = {
  id: "butterbean",
  name: "Butterbean",
  schema,
  policy: `img-src 'self' data: blob: ${COOP_IMAGES} ${LIDL_IMAGES}`,
  backup,
  tools,
  routes,
  texts: {
    failed: "Couldn’t sign you in",
    back: "Back to Butterbean",
    unreachable: "The login provider can't be reached right now. Try again in a moment.",
    expired: "This login attempt has expired.",
    refused: "The login provider turned down the request.",
    incomplete: "The login could not be completed.",
    unnamed: "Unnamed",
    unknownPasskey: "This passkey isn’t known here, or it took too long. If you removed it from your account, delete it from this device too.",
    setupCode: "That isn’t the setup code.",
    late: "This took too long, or the link was already used. Try again.",
    lastPasskey: "This is your only way to sign in. Add another passkey first.",
    badPasskey: "That passkey couldn’t be checked. Try again.",
  },
};
