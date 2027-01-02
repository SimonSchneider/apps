import { call, id } from "platform/api.ts";

export * from "platform/api.ts";
export { errorMessage } from "platform/errors.ts";

/** The icon of the website with this name, as a data: address. null if it has none. */
export const siteIcon = async (host: string): Promise<string | null> => (await call<{ icon: string | null }>("GET", `/api/icons/${id(host)}`)).icon;
