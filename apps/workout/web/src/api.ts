import { HttpError } from "platform/sync/syncer.ts";

export * from "platform/api.ts";

/** Explains a failed call to the user. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.status === 401) return "Sign in again to do this.";
    if (err.status === 404) return "This isn’t there anymore.";
    if (err.status === 422) return err.message; // written for the user
    return "Something went wrong on the server. Try again in a moment.";
  }
  return "This needs a connection. Try again when you’re online.";
}
