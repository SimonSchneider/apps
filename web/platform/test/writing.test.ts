import assert from "node:assert/strict";
import { test } from "node:test";
import { addLine, insert, insertLine, linkTo, mark, newLine, startLines, type Writing } from "../writing.ts";

/** A text with the selection between | and |, or a cursor at one |. */
function at(marked: string): Writing {
  const start = marked.indexOf("|");
  const rest = marked.slice(0, start) + marked.slice(start + 1);
  const end = rest.indexOf("|", start);
  return end < 0 ? { text: rest, start, end: start } : { text: rest.slice(0, end) + rest.slice(end + 1), start, end };
}

function shown(writing: Writing | undefined): string | undefined {
  if (!writing) return undefined;
  const { text, start, end } = writing;
  return start === end ? `${text.slice(0, start)}|${text.slice(start)}` : `${text.slice(0, start)}|${text.slice(start, end)}|${text.slice(end)}`;
}

test("bold goes around the selected words, and comes off again", () => {
  assert.equal(shown(mark(at("Close |the valve| now"), "**")), "Close **|the valve|** now");
  assert.equal(shown(mark(at("Close **|the valve|** now"), "**")), "Close |the valve| now");
  assert.equal(shown(mark(at("Close |**the valve**| now"), "**")), "Close |the valve| now");
  // Spaces stay outside, or it wouldn't be bold.
  assert.equal(shown(mark(at("Close| the valve |now"), "**")), "Close **|the valve|** now");
  // With nothing selected, the next words are written between the marks.
  assert.equal(shown(mark(at("Close |"), "**")), "Close **|**");
  assert.equal(shown(mark(at("Close **|**"), "**")), "Close |");
});

test("lines become a list, a list with boxes or a heading, and back", () => {
  assert.equal(shown(startLines(at("Valve|"), "- [ ] ")), "- [ ] Valve|");
  assert.equal(shown(startLines(at("- [ ] Va|lve"), "- [ ] ")), "Va|lve");
  assert.equal(shown(startLines(at("- Va|lve"), "- [ ] ")), "- [ ] Va|lve");
  assert.equal(shown(startLines(at("1. Va|lve"), "- ")), "- Va|lve");
  assert.equal(shown(startLines(at("- [x] Valve|"), "## ")), "## Valve|");
  assert.equal(shown(startLines(at("a\n|"), "- ")), "a\n- |");
  assert.equal(shown(startLines(at("|"), "## ")), "## |");
  // In a list that's inside another, it stays inside.
  assert.equal(shown(startLines(at("- a\n  - b|"), "- [ ] ")), "- a\n  - [ ] b|");
  // Where the cursor was in what's taken away, it ends up at the start of the words.
  assert.equal(shown(startLines(at("- [|x] Valve"), "- ")), "- |Valve");
});

test("several lines change together, and empty ones among them are left alone", () => {
  assert.equal(shown(startLines(at("Before\n|Valve\n\n- Taps\n|After"), "- [ ] ")), "Before\n|- [ ] Valve\n\n- [ ] Taps|\nAfter");
  assert.equal(shown(startLines(at("|- [ ] Valve\n- [ ] Taps|"), "- [ ] ")), "|Valve\nTaps|");
  // Only when all of them have it is it taken away.
  assert.equal(shown(startLines(at("|- Valve\nTaps|"), "- ")), "|- Valve\n- Taps|");
});

test("Enter goes on with the list, and ends it on an empty item", () => {
  assert.equal(shown(newLine(at("- [ ] Valve|"))), "- [ ] Valve\n- [ ] |");
  assert.equal(shown(newLine(at("- [x] Valve|"))), "- [x] Valve\n- [ ] |");
  assert.equal(shown(newLine(at("  * Val|ve"))), "  * Val\n  * |ve");
  assert.equal(shown(newLine(at("9. Valve|\nMore"))), "9. Valve\n10. |\nMore");
  assert.equal(shown(newLine(at("- [ ] Valve\n- [ ] |"))), "- [ ] Valve\n|");
  assert.equal(shown(newLine(at("- [ ]|"))), "|");
  assert.equal(shown(newLine(at("- |\nMore"))), "|\nMore");
  // Anywhere else, Enter is Enter.
  assert.equal(newLine(at("Valve|")), undefined);
  assert.equal(newLine(at("## Valve|")), undefined);
  assert.equal(newLine(at("-| Valve")), undefined);
  assert.equal(newLine(at("- |Val|ve")), undefined);
  assert.equal(newLine(at("-Valve|")), undefined);
});

test("what's added takes the place of the selection", () => {
  assert.equal(shown(insert(at("See |this| now"), "[the pump](thing:1)")), "See [the pump](thing:1)| now");
  assert.equal(shown(insertLine(at("Valve|"), "![](file:1)")), "Valve\n![](file:1)\n|");
  assert.equal(shown(insertLine(at("Valve\n|\nTaps"), "![](file:1)")), "Valve\n![](file:1)|\nTaps");
  assert.equal(shown(insertLine(at("|"), "![](file:1)")), "![](file:1)\n|");
  assert.equal(shown(insertLine(at("Val|ve"), "![](file:1)")), "Val\n![](file:1)\n|ve");
});

test("a line at the end goes on with the list that's there, or starts apart", () => {
  assert.equal(addLine("", "- [ ] Valve"), "- [ ] Valve");
  assert.equal(addLine("  \n", "- [ ] Valve"), "- [ ] Valve");
  assert.equal(addLine("- [ ] Valve\n", "- [ ] Taps"), "- [ ] Valve\n- [ ] Taps");
  assert.equal(addLine("- Valve\n  see the photo", "- [ ] Taps"), "- Valve\n  see the photo\n- [ ] Taps");
  assert.equal(addLine("# Winter\nBefore the frost.\n\n", "- [ ] Taps"), "# Winter\nBefore the frost.\n\n- [ ] Taps");
});

test("a link's words can't end it early", () => {
  assert.equal(linkTo("Pump [old]\nin the cellar", "thing:1"), "[Pump old in the cellar](thing:1)");
  assert.equal(linkTo(" ", "thing:1"), "[thing:1](thing:1)");
});
