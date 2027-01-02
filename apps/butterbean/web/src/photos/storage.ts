import { result } from "platform/sync/storage.ts";
import { UploadStorage, type StoredUpload } from "platform/uploads/storage.ts";

export type StoredPhoto = StoredUpload;

/** A photo to fetch from the web for a recipe that was imported on this device. */
export interface PhotoImport {
  recipe: string;
  /** Where it may be, the best first. */
  urls: string[];
}

function databaseName(userId: string): string {
  return `butterbean-${userId}-photos`;
}

/**
 * The photos on this device, and those that are still to be fetched from the
 * web. platform/uploads/storage.ts has what every app's files share. The names
 * are from before that, and stay, as devices have photos there.
 */
export class PhotoStorage extends UploadStorage {
  static async open(userId: string): Promise<PhotoStorage> {
    const db = await UploadStorage.openDatabase(databaseName(userId), "photos", (db) => void db.createObjectStore("imports", { keyPath: "recipe" }));
    return new PhotoStorage(db, "photos");
  }

  static async delete(userId: string): Promise<void> {
    await UploadStorage.deleteDatabase(databaseName(userId));
  }

  imports(): Promise<PhotoImport[]> {
    return result(this.db.transaction("imports").objectStore("imports").getAll());
  }

  addImports(imports: PhotoImport[]): Promise<void> {
    return this.write("imports", (s) => imports.forEach((i) => s.put(i)));
  }

  removeImport(recipe: string): Promise<void> {
    return this.write("imports", (s) => s.delete(recipe));
  }
}
