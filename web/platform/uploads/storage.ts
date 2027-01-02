import { LOCAL } from "../sync/local.ts";
import { finished, result } from "../sync/storage.ts";

/** A photo, a manual or another file, as a device keeps it. */
export interface StoredUpload {
  id: string;
  /** A MIME type. */
  type: string;
  data: ArrayBuffer;
  /** 1 while the server doesn't have it. A number, as indexes can't hold booleans. */
  waiting: 0 | 1;
  addedAt: number;
}

const databaseName = (app: string, owner: string): string => `${app}-${owner}-uploads`;

/**
 * The files on this device. They have a database of their own, so that they
 * can't get in the way of the one with people's edits.
 *
 * An app that keeps more there, as Butterbean does, extends this and says so
 * when it opens the database.
 */
export class UploadStorage {
  protected readonly db: IDBDatabase;
  private readonly name: string;

  /** @param name the object store with the files, which `openDatabase` made */
  constructor(db: IDBDatabase, name = "uploads") {
    this.db = db;
    this.name = name;
    db.onversionchange = () => db.close();
  }

  /** Opens a database for files, and makes it if it's new. more adds what else the app keeps there. */
  static async openDatabase(database: string, name = "uploads", more: (db: IDBDatabase) => void = () => {}): Promise<IDBDatabase> {
    const req = indexedDB.open(database, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(name, { keyPath: "id" }).createIndex("waiting", "waiting");
      more(req.result);
    };
    return result(req);
  }

  /** The files of an app that one person has on this device, or those that nobody has signed in for. */
  static async open(app: string, owner: string): Promise<UploadStorage> {
    return new UploadStorage(await UploadStorage.openDatabase(databaseName(app, owner)));
  }

  static delete(app: string, owner: string): Promise<void> {
    return UploadStorage.deleteDatabase(databaseName(app, owner));
  }

  /**
   * Gives someone who signed in the files that were added on this device
   * before that, to be sent. If it's cut short, doing it again is harmless.
   */
  static async adopt(app: string, to: UploadStorage): Promise<void> {
    const local = await UploadStorage.open(app, LOCAL);
    for (const id of await local.ids()) {
      const file = await local.get(id);
      if (file) await to.put({ ...file, waiting: 1 });
    }
    local.close();
    await UploadStorage.delete(app, LOCAL);
  }

  static async deleteDatabase(database: string): Promise<void> {
    await result(indexedDB.deleteDatabase(database));
  }

  close(): void {
    this.db.close();
  }

  get(id: string): Promise<StoredUpload | undefined> {
    return result(this.uploads().get(id));
  }

  async ids(): Promise<string[]> {
    return (await result(this.uploads().getAllKeys())) as string[];
  }

  /** Those that the server doesn't have yet. */
  async waiting(): Promise<string[]> {
    return (await result(this.uploads().index("waiting").getAllKeys(1))) as string[];
  }

  put(upload: StoredUpload): Promise<void> {
    return this.write(this.name, (s) => s.put(upload));
  }

  remove(ids: string[]): Promise<void> {
    return this.write(this.name, (s) => ids.forEach((id) => s.delete(id)));
  }

  private uploads(): IDBObjectStore {
    return this.db.transaction(this.name).objectStore(this.name);
  }

  protected async write(name: string, f: (store: IDBObjectStore) => void): Promise<void> {
    const tx = this.db.transaction(name, "readwrite");
    f(tx.objectStore(name));
    await finished(tx);
  }
}
