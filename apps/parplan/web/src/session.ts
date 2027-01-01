// The plan that was open last on this device.
const PLAN = "parplan.plan";
// What the calendar of a plan was on, for as long as the app is open.
const CALENDAR = "parplan.calendar.";

export const savedPlan = (): string | null => localStorage.getItem(PLAN);

export function forgetPlan(): void {
  localStorage.removeItem(PLAN);
  for (const key of Object.keys(sessionStorage)) if (key.startsWith(CALENDAR)) sessionStorage.removeItem(key);
}

export const savePlan = (id: string): void => localStorage.setItem(PLAN, id);

/** The year that a plan's calendar showed, and whose days of which kind were being changed. */
export interface CalendarChoice {
  year?: number;
  parent?: number;
  kind?: string;
}

export function savedCalendar(plan: string): CalendarChoice {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(CALENDAR + plan) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

export const saveCalendar = (plan: string, choice: CalendarChoice): void => sessionStorage.setItem(CALENDAR + plan, JSON.stringify(choice));
