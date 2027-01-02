import { api as shared, call, id } from "platform/api.ts";
import type { GuestView } from "./guests.ts";

export * from "platform/api.ts";
export { errorMessage } from "platform/errors.ts";

const guestLink = (property: string) => `/api/properties/${id(property)}/guest-link`;

export const api = {
  ...shared,
  /** The secret in the address that guests open, or null while there's none. */
  guestLink: (property: string) => call<{ token: string | null }>("GET", guestLink(property)),
  createGuestLink: (property: string) => call<{ token: string }>("PUT", guestLink(property)),
  removeGuestLink: (property: string) => call<void>("DELETE", guestLink(property)),
  /** What a guest sees. */
  guest: (token: string) => call<GuestView>("GET", `/api/guest/${id(token)}`),
  /** Where a photo in a guide for guests is. */
  guestPhoto: (token: string, file: string) => `/api/guest/${id(token)}/photos/${id(file)}`,
  /** Tells everyone in the property that something is wrong. */
  report: (token: string, report: { text: string; from: string }) => call<void>("POST", `/api/guest/${id(token)}/reports`, report),
};
