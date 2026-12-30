import { api as shared, call, id } from "platform/api.ts";

export * from "platform/api.ts";
export { errorMessage } from "platform/errors.ts";

/** Lets a calendar read a list. */
export interface CalendarLink {
  id: string;
  createdAt: number;
  usedAt: number | null;
}

export const api = {
  ...shared,
  calendars: (list: string) => call<CalendarLink[]>("GET", `/api/lists/${id(list)}/calendars`),
  createCalendar: (list: string) => call<{ token: string }>("POST", `/api/lists/${id(list)}/calendars`),
  removeCalendar: (list: string, link: string) => call<void>("DELETE", `/api/lists/${id(list)}/calendars/${id(link)}`),
};
