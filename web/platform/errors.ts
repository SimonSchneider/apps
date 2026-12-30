import { app } from "./app.ts";
import { passkeyProblem } from "./passkeys.ts";
import { HttpError } from "./sync/syncer.ts";

/** Explains a failed call to the user. */
export function errorMessage(err: unknown): string {
  const { errors } = app.texts;
  if (!(err instanceof HttpError)) return errors.offline;
  if (err.status === 401) return errors.signedOut;
  if (err.status === 403) return errors.forbidden;
  if (err.status === 404) return errors.missing;
  if (err.status === 409) return errors.conflict;
  if (err.status === 422) return err.message; // written for the user
  return errors.server;
}

/** Explains to the user why a passkey didn't work. */
export function passkeyError(err: unknown): string {
  const problem = passkeyProblem(err);
  return problem ? app.texts.passkeyErrors[problem] : errorMessage(err);
}
