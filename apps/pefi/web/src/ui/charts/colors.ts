// Which color a series has. An account type, a category and a Special Date
// have the color that was chosen for them. Without one, a series takes the next
// of eight colors in a fixed order, which were checked to be told apart with
// the common kinds of color blindness when they are next to each other
// (charts.css has them, for light and dark).

export const SLOTS = 8;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export interface Paint {
  /** The color, for the custom property `--c` of the mark. */
  color: string;
  /** A color that someone chose, which dark mode lightens a little. */
  own: boolean;
  /**
   * A ninth series and later has the color of the first and later, and is
   * told apart by dashes on a line and hatching on an area.
   */
  second: boolean;
}

/** The paint of the series at a place in its chart. The place is that among all series, hidden ones too, so that hiding one doesn't recolor the others. */
export function paint(index: number, color?: string | null): Paint {
  if (color && HEX.test(color)) return { color, own: true, second: false };
  return { color: `var(--chart-${(index % SLOTS) + 1})`, own: false, second: index >= SLOTS };
}

/** The class and the style of a mark with a paint. */
export function painted(p: Paint, name: string): { class: string; style: Record<string, string> } {
  return { class: `${name} chart-c${p.own ? " chart-own" : ""}${p.second ? " chart-second" : ""}`, style: { "--c": p.color } };
}

/**
 * The class and the style of a mark that has a color only if one was chosen
 * for it, such as an account in the cashflow diagram. Without one it is drawn
 * in the color of quiet text.
 */
export function ownColor(color?: string | null): { class: string; style: Record<string, string> | undefined } {
  return color && HEX.test(color) ? { class: " chart-c chart-own", style: { "--c": color } } : { class: "", style: undefined };
}
