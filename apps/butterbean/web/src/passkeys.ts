import * as passkeys from "platform/passkeys.ts";
import { errorMessage, type Entitlement } from "./api.ts";

export { canUsePasskeys, signInWithPasskey } from "platform/passkeys.ts";

export const createPasskey = (by: Entitlement) => passkeys.createPasskey(by, "Butterbean", "Passkey");

/** Explains to the user why it didn't work. */
export function passkeyError(err: unknown): string {
  switch (passkeys.passkeyProblem(err)) {
    case "cancelled":
      return "That was cancelled, or took too long. Try again.";
    case "exists":
      return "This device already has a passkey for your account.";
    case "unsupported":
      return "This device can’t make passkeys. Set up a screen lock first, or use your phone.";
    case "failed":
      return "This browser couldn’t use a passkey. Try another one.";
    default:
      return errorMessage(err);
  }
}
