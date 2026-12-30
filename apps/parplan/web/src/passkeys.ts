import * as passkeys from "platform/passkeys.ts";
import { errorMessage, type Entitlement } from "./api.ts";

export { canUsePasskeys, signInWithPasskey } from "platform/passkeys.ts";

export const createPasskey = (by: Entitlement) => passkeys.createPasskey(by, "Parplan", "Nyckel");

/** Explains to the user why it didn't work. */
export function passkeyError(err: unknown): string {
  switch (passkeys.passkeyProblem(err)) {
    case "cancelled":
      return "Det avbröts, eller tog för lång tid. Försök igen.";
    case "exists":
      return "Den här enheten har redan en nyckel till ditt konto.";
    case "unsupported":
      return "Den här enheten kan inte skapa nycklar. Ställ in ett skärmlås först, eller använd telefonen.";
    case "failed":
      return "Webbläsaren kunde inte använda en nyckel. Prova en annan.";
    default:
      return errorMessage(err);
  }
}
