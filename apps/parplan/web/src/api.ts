import { HttpError } from "platform/sync/syncer.ts";

export * from "platform/api.ts";

/** Explains a failed call to the user. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpError) {
    if (err.status === 401) return "Logga in igen för att göra det här.";
    if (err.status === 403) return "Bara ägare kan göra det här.";
    if (err.status === 404) return "Det här finns inte längre, eller så har du inte tillgång till det.";
    if (err.status === 409) return "Det måste finnas minst en ägare.";
    if (err.status === 422) return err.message; // written for the user
    return "Något gick fel på servern. Försök igen om en stund.";
  }
  return "Det här kräver kontakt med servern. Försök igen när du är uppkopplad.";
}
