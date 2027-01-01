// The types of the small app, with something of everything that types can have.
// They're the same as in internal/platform/platformtest/types.go.
import { bool, define, number, ref, text } from "../../../web/platform/define.ts";

export const schema = define({
  household: { root: true, fields: { name: text(100) } },
  list: { root: true, fields: { name: text(100) } },
  listItem: { fields: { name: text(200, { merge: "words" }), checked: bool(), createdAt: number(), quantity: text(100, { merge: "amounts" }), shop: ref() } },
  book: { root: true, fields: { name: text(100) } },
  recipe: { fields: { title: text(200, { merge: "words" }), servings: number({ merge: "keep" }), notes: text(10000, { merge: "prose" }) } },
  ingredient: {
    partOf: "recipe",
    fields: { recipe: ref(), text: text(500, { merge: "words" }), quantity: number({ from: "text" }), name: text(200, { from: "text" }), preparation: text(200, { merge: "words" }) },
  },
  step: { partOf: "recipe", fields: { recipe: ref(), text: text(5000, { merge: "words" }) } },
  // Edits that couldn't be combined.
  overwritten: { fields: { about: ref(), entity: ref(), kind: text(50), field: text(50), value: text(10000), at: number() } },
});
