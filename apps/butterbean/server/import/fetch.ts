// Gets recipes and photos from websites. Their addresses come from users, so
// this only uses fetchPublic, see server/outside.ts.
import { Refusal } from "../../../../server/errors.ts";
import { readBytes } from "../../../../server/http.ts";
import { follow, isWebAddress, type FetchPublic } from "../../../../server/outside.ts";
import { pictureType } from "../../../../server/uploads.ts";
import type { WebRecipe } from "../../web/src/api.ts";
import { readPage } from "./page.ts";

// What the user can do something about. The texts are shown as they are. They
// don't say why a connection failed, or the server could be used to look around
// in its network.
const problem = (text: string) => () => new Refusal(422, text);
const notAnAddress = problem("That isn’t a web address.");
const unreachable = problem("Couldn’t open that page. Check the address, or try again later.");
const refused = problem("That website doesn’t let Butterbean in. You can paste the page instead.");
const noPhoto = problem("There’s no photo at that address.");
const noRecipe = problem("There’s no recipe on that page that Butterbean can read. You can paste the page instead.");

const TIMEOUT = 15_000;
const MAX_PAGE = 5 << 20;
const MAX_PHOTO = 15 << 20;

/** Fetches a page and reads the recipe in it. */
export async function importRecipe(fetchPublic: FetchPublic, address: string): Promise<WebRecipe> {
  address = address.trim();
  const { res, url } = await get(fetchPublic, address.includes("://") ? address : `https://${address}`, "text/html,application/xhtml+xml");
  const type = res.headers.get("Content-Type")?.split(";")[0]!.trim().toLowerCase();
  if (type && type !== "text/html" && type !== "application/xhtml+xml") {
    await res.body?.cancel();
    throw noRecipe();
  }
  // Recipes tend to be near the top, so a page that's cut off is still useful.
  const { data } = await readBytes(res, MAX_PAGE).catch(() => {
    throw unreachable();
  });
  const recipe = readPage(new TextDecoder().decode(data), url);
  if (!recipe) throw noRecipe();
  return recipe;
}

export async function importPhoto(fetchPublic: FetchPublic, address: string): Promise<{ data: Uint8Array<ArrayBuffer>; type: string }> {
  // Some servers refuse a request that doesn't end with "anything".
  const { res } = await get(fetchPublic, address, "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.5,*/*;q=0.1");
  const { data, more } = await readBytes(res, MAX_PHOTO).catch(() => {
    throw unreachable();
  });
  const type = pictureType(data);
  if (!type || more) throw noPhoto();
  return { data, type };
}

/** Gets the photo at an address, or the one of the recipe on the page there. */
export async function findPhoto(fetchPublic: FetchPublic, address: string): Promise<{ data: Uint8Array<ArrayBuffer>; type: string }> {
  try {
    return await importPhoto(fetchPublic, address);
  } catch (err) {
    if (!(err instanceof Refusal) || err.message !== noPhoto().message) throw err;
    const { photoUrl } = await importRecipe(fetchPublic, address).catch(() => ({ photoUrl: "" }));
    if (!photoUrl) throw err;
    return importPhoto(fetchPublic, photoUrl);
  }
}

/** Makes a request, and goes where it's sent on to. */
async function get(fetchPublic: FetchPublic, address: string, accept: string): Promise<{ res: Response; url: URL }> {
  const url = URL.parse(address);
  if (!url || !isWebAddress(url)) throw notAnAddress();
  const headers = { "User-Agent": "Mozilla/5.0 (compatible; Butterbean recipe import)", Accept: accept, "Accept-Language": "sv, en;q=0.8, *;q=0.5" };
  const got = await follow(fetchPublic, url, headers, AbortSignal.timeout(TIMEOUT)).catch((err: unknown) => {
    console.info("import failed", url.host, String(err));
    throw unreachable();
  });
  if (got.res.status === 200) return got;
  await got.res.body?.cancel();
  throw [401, 403, 429].includes(got.res.status) ? refused() : unreachable();
}
