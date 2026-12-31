import { paint, type Paint } from "../charts/colors.ts";

/** What has a color that someone may choose: an Account Type, a category, a Special Date. */
export interface Colored {
  id: string;
  /** #rrggbb, or "" for none of its own. */
  color: string;
}

/**
 * Which color an Account Type, a category or a Special Date has: the one
 * chosen for it, or else the charts' color of its place among all of its kind
 * as the Book lists them, which is by id and so the same on every device.
 * This is the only place that says so. A ring, a list and the settings all
 * draw what it gives (`painted` of ui/charts/colors.ts makes a mark of it), so
 * that one thing has one color everywhere. Adding one of the kind can move
 * the others to another automatic color, on every screen together.
 *
 * `all` is the Book's list, such as `book.accountType`. One that isn't in it,
 * as it isn't made yet, has the place after the last.
 */
export function paintOf(all: readonly Colored[], row: Colored): Paint {
  const place = all.findIndex((other) => other.id === row.id);
  return paint(place < 0 ? all.length : place, row.color);
}

/** The color it has while none is chosen, as CSS, for ColorField's `automatic`. Without a row, that of the next one to be made. */
export function automaticOf(all: readonly Colored[], row?: Colored): string {
  return paintOf(all, { id: row?.id ?? "", color: "" }).color;
}

/**
 * The eight colors to choose from first: the charts' own, as they are in
 * light mode, in the charts' order. A chosen color is stored as it is in
 * light mode, and dark mode lightens it (charts.css). The test
 * fields-palette.test.ts holds them against charts.css.
 */
export const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] as const;

export const COLOR_NAMES = ["Blue", "Orange", "Teal", "Yellow", "Pink", "Green", "Purple", "Red"] as const;

/** A color as it is stored: #rrggbb in lower case, or "" for none of its own. */
export function readColor(text: string): string {
  const typed = text.trim().toLowerCase();
  if (typed === "") return "";
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(typed);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  if (!/^#[0-9a-f]{6}$/.test(typed)) throw new Error("A color is # and six digits, such as #257de0.");
  return typed;
}
