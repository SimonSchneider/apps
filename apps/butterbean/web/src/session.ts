import { addDays, isDay, today, weekOf } from "./plan.ts";
import type { FullRecipe, RecipeContent } from "./recipes/recipes.ts";

/** Forgets all of the below, when someone signs out. */
export function forgetPlaces(): void {
  for (const key of Object.keys(localStorage)) if (key === HIDE || key === ORDER || key === WEEK || key.startsWith(SHOP) || key.startsWith(UNFOLDED) || key.startsWith(COOKING) || key.startsWith(DRAFT)) localStorage.removeItem(key);
}

// Which shop a list was last filtered by. That depends on where this device
// is, so it isn't synced.
const SHOP = "butterbean.shop.";

export function savedShop(list: string): string | undefined {
  return localStorage.getItem(SHOP + list) ?? undefined;
}

export function saveShop(list: string, shop: string | undefined): void {
  if (shop) localStorage.setItem(SHOP + list, shop);
  else localStorage.removeItem(SHOP + list);
}

// Which stores are unfolded where a list shows all of them, on this device.
const UNFOLDED = "butterbean.unfolded.";

export const savedUnfolded = (list: string): string[] => (localStorage.getItem(UNFOLDED + list) ?? "").split(" ").filter(Boolean);

export function saveUnfolded(list: string, groups: string[]): void {
  if (groups.length > 0) localStorage.setItem(UNFOLDED + list, groups.join(" "));
  else localStorage.removeItem(UNFOLDED + list);
}

// Whether lists leave out what's crossed off, on this device.
const HIDE = "butterbean.hide-crossed-off";

export const hidesCrossedOff = (): boolean => localStorage.getItem(HIDE) !== null;

export function saveHidesCrossedOff(hide: boolean): void {
  if (hide) localStorage.setItem(HIDE, "1");
  else localStorage.removeItem(HIDE);
}

// How the recipes are sorted on this device.
const ORDER = "butterbean.recipe-order";

export const savedOrder = (): string | null => localStorage.getItem(ORDER);

export const saveOrder = (order: string): void => localStorage.setItem(ORDER, order);

// The week the meal plan showed last on this device, by its Monday, and the day
// it was opened.
const WEEK = "butterbean.plan-week";

/** The Monday of the week to return to, unless that's this week. A week that has gone by since isn't one. */
export function savedWeek(now = today()): string | undefined {
  const [monday = "", opened = ""] = (localStorage.getItem(WEEK) ?? "").split(" ");
  if (!isDay(monday) || !isDay(opened)) return undefined;
  const sunday = addDays(monday, 6);
  return sunday < now && sunday >= opened ? undefined : monday;
}

/** Remembers the week a day is in. This week is what shows anyway, also when it's another one. */
export function saveWeek(day: string, now = today()): void {
  const days = weekOf(day);
  if (days.includes(now)) localStorage.removeItem(WEEK);
  else localStorage.setItem(WEEK, `${days[0]} ${now}`);
}

// How far someone got with cooking a recipe. It's on this device only, so that
// it's still there after a look at something else.
const COOKING = "butterbean.cooking.";

/** Getting everything out, preparing it, and then the steps. */
export type Stage = "gather" | "prep" | "cook";

export interface Cooking {
  /** When it was last changed. */
  at: number;
  servings?: number | undefined;
  /** The ids of steps. */
  done: string[];
  /** Which part people are at. Without it, they've just begun. */
  stage?: Stage | undefined;
  /** The ids of ingredients that are on the counter, and of those that are washed, chopped or whatever they need. */
  gathered: string[];
  prepared?: string[] | undefined;
  timers: CookTimer[];
}

export interface CookTimer {
  id: string;
  /** The number of the step, and what it's about. */
  step: number;
  text: string;
  endsAt: number;
}

/** What was started lately. Yesterday's dinner is over, whether or not someone said so. */
export function savedCooking(recipe: string, now = Date.now()): Cooking | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(COOKING + recipe) ?? "null") as Cooking | null;
    return saved && now - saved.at < 12 * 3600_000 ? saved : undefined;
  } catch {
    return undefined;
  }
}

export function saveCooking(recipe: string, cooking: Cooking | undefined): void {
  if (cooking) localStorage.setItem(COOKING + recipe, JSON.stringify(cooking));
  else localStorage.removeItem(COOKING + recipe);
}

/** Whether a timer of any recipe is running, or went off in the last minute. */
export function timersRun(now = Date.now()): boolean {
  return Object.keys(localStorage).some((key) => key.startsWith(COOKING) && savedCooking(key.slice(COOKING.length), now)?.timers.some((t) => t.endsAt > now - 60_000));
}

// A recipe as someone is writing it, until it's saved. It's on this device
// only, so that it's still there after a swipe back, a reload or a look at
// something else. There's one for each recipe that's being changed, by its id,
// one for a new recipe and one for an imported one, and each user has their own.
const DRAFT = "butterbean.draft.";

export interface RecipeDraft {
  /** The fields that are edited as text. */
  text: Record<string, string>;
  tags: string[];
  photo: string;
  book?: string | undefined;
  /** The saved recipe that they started from. Saving writes only what they changed about it. */
  before?: FullRecipe | undefined;
  /** What was imported, and the address that another app shared to import it. */
  start?: RecipeContent | undefined;
  from?: string | undefined;
}

export function savedDraft(user: string, recipe: string): RecipeDraft | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(`${DRAFT}${user}.${recipe}`) ?? "null") as RecipeDraft | null;
    return saved && typeof saved.text === "object" && Array.isArray(saved.tags) && typeof saved.photo === "string" ? saved : undefined;
  } catch {
    return undefined;
  }
}

export function saveDraft(user: string, recipe: string, draft: RecipeDraft | undefined): void {
  try {
    if (draft) localStorage.setItem(`${DRAFT}${user}.${recipe}`, JSON.stringify(draft));
    else localStorage.removeItem(`${DRAFT}${user}.${recipe}`);
  } catch {
    // No room for it. It's then only kept while the form is open.
  }
}

/** The photos of recipes that are being written, which no saved recipe may have. */
export function draftPhotos(user: string): string[] {
  const prefix = `${DRAFT}${user}.`;
  return Object.keys(localStorage).flatMap((key) => (key.startsWith(prefix) && savedDraft(user, key.slice(prefix.length))?.photo) || []);
}
