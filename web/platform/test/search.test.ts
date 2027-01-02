import assert from "node:assert/strict";
import { test } from "node:test";
import { excerpt, has, lower, marked, wordsOf } from "../search.ts";

const shown = (parts: { text: string; found: boolean }[]) => parts.map((part) => (part.found ? `[${part.text}]` : part.text)).join("");

test("a text is found by all of the words, whatever their case, also inside longer words", () => {
  assert.deepEqual(wordsOf("  Filter   G4 filter "), ["filter", "g4"]);
  const text = lower("Particle filters are G4, 250 × 300 mm. Värmepumpen står i Hallen.");
  assert.equal(has(text, wordsOf("FILTER g4")), true);
  assert.equal(has(text, wordsOf("filter g5")), false);
  assert.equal(has(text, wordsOf("värmepump hall")), true);
  // Å, ä and ö are letters of their own.
  assert.equal(has(text, wordsOf("varmepump")), false);
  assert.equal(has(text, wordsOf("  ")), false);
});

test("the words are marked where they are, once where they overlap", () => {
  assert.equal(shown(marked("Heat pump F2040", wordsOf("pump heat"))), "[Heat] [pump] F2040");
  assert.equal(shown(marked("Pumpump", wordsOf("pump ump"))), "[Pumpump]");
  assert.equal(shown(marked("Filter", wordsOf("pump"))), "Filter");
  assert.equal(shown(marked("", wordsOf("pump"))), "");
  // The Turkish İ is two letters in lower case, so where a word is can't be told.
  assert.equal(shown(marked("İstanbul pump", wordsOf("pump"))), "İstanbul pump");
});

test("an excerpt is a few lines around the first word, cut between words", () => {
  const text = `Before anything else, read all of this manual.\n\n${"Keep the pump free of snow. ".repeat(6)}Alarm 220 means high pressure: clean the particle filter and start again. ${"Call the installer if it comes back. ".repeat(6)}`;
  const cut = shown(excerpt(text, wordsOf("alarm 220"), 120));
  assert.match(cut, /^… .*\[Alarm\] \[220\] means high pressure: clean the particle filter.* …$/);
  // No longer than asked for, besides the marks and the dots.
  assert.ok(cut.replace(/[[\]…]/g, "").trim().length <= 120, cut);
  assert.ok(!cut.includes("\n"));
  // It starts and ends with whole words.
  assert.match(cut, /^… (Keep|the|pump|free|of|snow\.) /);
  // A short text is all there, and one where the word is at the start starts there.
  assert.equal(shown(excerpt("G4, 250 × 300 mm", wordsOf("g4"))), "[G4], 250 × 300 mm");
  assert.equal(shown(excerpt(text, wordsOf("before"), 40)), "[Before] anything else, read all of this …");
  // One near the end shows as much as one in the middle.
  assert.equal(shown(excerpt("Alarm 220 means high pressure. Rengör filtret och starta om värmepumpen.", wordsOf("pump"), 50)), "… Rengör filtret och starta om värme[pump]en.");
  // Without the words in it, it's the start.
  assert.equal(shown(excerpt(text, wordsOf("nothing-like-it"), 40)), "Before anything else, read all of this …");
});
