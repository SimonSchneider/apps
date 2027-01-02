import type { Store } from "platform/sync/store.ts";
import { isFinal, Uploads } from "platform/uploads/uploads.ts";
import type { PhotoImport, PhotoStorage } from "./storage.ts";

/** The parts of the server's API that photos need. */
export interface PhotoTransport {
  getPhoto(id: string): Promise<Blob>;
  putPhoto(id: string, photo: Blob): Promise<void>;
  importPhoto(url: string): Promise<Blob>;
}

/**
 * Recipe photos, for use without a connection. platform/uploads/uploads.ts
 * keeps them on the device and on the server. This adds making them small, and
 * fetching those of recipes that came from the web.
 */
export class Photos extends Uploads {
  declare protected readonly storage: PhotoStorage;
  private readonly store: Store;
  private readonly web: Pick<PhotoTransport, "importPhoto">;
  private readonly shrink: (photo: Blob) => Promise<Blob>;

  /** @param drafts the photos of recipes that are being written, which stay on the device until those are saved */
  constructor(store: Store, storage: PhotoStorage, transport: PhotoTransport, shrink: (photo: Blob) => Promise<Blob> = shrinkPhoto, drafts: () => string[] = () => []) {
    super(
      storage,
      { getUpload: (id) => transport.getPhoto(id), putUpload: (id, photo) => transport.putPhoto(id, photo) },
      { used: () => store.all("recipe").map((r) => r.photo), drafts },
    );
    this.store = store;
    this.web = transport;
    this.shrink = shrink;
  }

  /** Has photos from the web fetched for recipes, now or when there's a connection. */
  async import(imports: PhotoImport[]): Promise<void> {
    const some = imports.filter((i) => i.urls.length > 0);
    if (some.length === 0) return;
    await this.storage.addImports(some);
    void this.sync();
  }

  /** Fetches the photos of imported recipes. */
  protected override async first(): Promise<void> {
    for (const { recipe: id, urls } of await this.storage.imports()) {
      const wantsPhoto = () => {
        const recipe = this.store.get("recipe", id);
        return recipe && !recipe.photo && this.store.can("editor", recipe.scope) ? recipe : undefined;
      };
      for (const url of urls) {
        if (!wantsPhoto()) break;
        try {
          const photo = await this.save(await this.web.importPhoto(url));
          const recipe = wantsPhoto(); // it took a while
          if (recipe) this.store.update(recipe, { photo });
        } catch (err) {
          if (!isFinal(err) && !(err instanceof NotAPhoto)) throw err;
        }
      }
      await this.storage.removeImport(id);
      await this.count();
    }
  }

  protected override async alsoWaiting(): Promise<number> {
    return (await this.storage.imports()).length;
  }

  /** Made small first. Fails if it isn't an image. */
  protected override async save(photo: Blob): Promise<string> {
    return super.save(await this.shrink(photo));
  }
}

export class NotAPhoto extends Error {}

const MAX_SIDE = 1200;

/** Reads an image that a pasted page brought along, at a blob: or data: address. */
export async function toBlob(address: string): Promise<Blob> {
  // Not with fetch, which the content security policy keeps to the server.
  const image = new Image();
  image.src = address;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new NotAPhoto("the image couldn't be read")))));
}

/** Makes a photo small enough to keep hundreds of them on a phone. */
async function shrinkPhoto(photo: Blob): Promise<Blob> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(photo);
  } catch {
    throw new NotAPhoto("this isn't an image the browser can read");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white"; // for transparent images, as JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((small) => (small ? resolve(small) : reject(new NotAPhoto("the image couldn't be converted"))), "image/jpeg", 0.8),
  );
}
