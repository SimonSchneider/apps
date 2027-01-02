// What's open while someone uses the app: besides what every app has, photos.
import { api, type User } from "./api.ts";
import { openSession as openShared, type Session as Shared } from "platform/session.ts";
import { HttpError } from "platform/sync/syncer.ts";
import { UploadStorage } from "platform/uploads/storage.ts";
import { Uploads, type UploadTransport } from "platform/uploads/uploads.ts";

export interface Session extends Shared {
  uploads: Uploads;
}

/** Without an account there's no server to send photos to. They stay here until someone signs in. */
const nowhere: UploadTransport = {
  getUpload: () => Promise.reject(new HttpError(401, "nobody is signed in")),
  putUpload: () => Promise.reject(new HttpError(401, "nobody is signed in")),
};

/** Opens the on-device data, and syncs it if someone is signed in. Works offline. */
export async function openSession(user: User | undefined): Promise<Session> {
  let storage: UploadStorage | undefined;
  const session = await openShared(user, {
    async prepare(owner) {
      storage = await UploadStorage.open("homestead", owner);
      // What was added before signing in becomes theirs, like everything else.
      if (user) await UploadStorage.adopt("homestead", storage);
    },
    async forget(user) {
      storage?.close();
      await UploadStorage.delete("homestead", user);
    },
  });
  const { store } = session;
  const uploads = new Uploads(storage!, user ? api : nowhere, { used: () => store.all("file").flatMap((file) => (file.words ? [file.upload, file.words] : [file.upload])) });
  await uploads.check();
  session.onSynced = () => {
    // What has a photo comes before the photo, in both directions.
    if (document.visibilityState === "visible") void uploads.sync();
  };
  return Object.assign(session, { uploads });
}
