// How wide a text is, to know which labels fit.

/** The width of a text in pixels at a font size. */
export type Measure = (text: string, size: number) => number;

/** Without a browser, as in tests: a little more than half the font size per letter. */
export const estimate: Measure = (text, size) => text.length * size * 0.58;

/** Measures with the font of an element. */
export function measureIn(el: Element): Measure {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return estimate;
  const { fontFamily, fontWeight } = getComputedStyle(el);
  const cache = new Map<string, number>();
  return (text, size) => {
    const key = `${size}|${text}`;
    let width = cache.get(key);
    if (width === undefined) {
      context.font = `${fontWeight} ${size}px ${fontFamily}`;
      width = context.measureText(text).width;
      cache.set(key, width);
    }
    return width;
  };
}
