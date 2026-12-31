// The kit's plain functions: what a calculation of a screen, a list or a test
// needs of it without its components. Import from here where there is
// nothing to draw. index.ts has all of these too.
export { automaticOf, paintOf, type Colored } from "./palette.ts";
export { onceDate, readPattern, type Choice, type ChoiceKind } from "./pattern.ts";
export { amountSaid, inSentence, percentSaid, recurrenceSaid, restingAmount, UNCATEGORIZED } from "./said.ts";
export { readAmount, shownDay, storedValue, type Dated } from "./stored.ts";
