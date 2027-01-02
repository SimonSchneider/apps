import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineOf, itemsOf, linesOf, plainText, readInline, readMarkdown, type Block, type Inline } from "../markdown.ts";

/** Short for what was read: text as it is, and the rest by what it is. */
const brief = (parts: readonly Inline[]): unknown[] =>
  parts.map((part) => {
    switch (part.kind) {
      case "text":
        return part.text;
      case "break":
        return "/";
      case "code":
        return { code: part.text };
      case "image":
        return { image: part.src, alt: part.alt };
      case "link":
        return { link: part.href, of: brief(part.children) };
      default:
        return { [part.kind]: brief(part.children) };
    }
  });

const outline = (blocks: readonly Block[]): unknown[] =>
  blocks.map((block) => {
    if (block.kind === "heading") return `h${block.level} ${plainText(block.children)}`;
    if (block.kind === "paragraph") return plainText(block.children);
    return { [block.ordered ? "ol" : "ul"]: block.items.map((item) => [`${item.task === undefined ? "" : "[] "}${plainText(item.children)}`, ...outline(item.inside)]) };
  });

test("a guide is read as people write it: sections, lists, boxes and plain lines", () => {
  const blocks = readMarkdown(
    ["# Closing for winter", "", "Do this before the first frost.", "It takes an hour.", "", "## Water", "- [ ] Close the main valve", "- [x] Open every tap", "  and leave them open", "- Tell the neighbour", "", "1. First", "2) Then", "####### Not a heading", "and not in the list"].join("\r\n"),
  );
  assert.deepEqual(outline(blocks), [
    "h1 Closing for winter",
    "Do this before the first frost. It takes an hour.",
    "h2 Water",
    { ul: [["[] Close the main valve"], ["[] Open every tap and leave them open"], ["Tell the neighbour"]] },
    { ol: [["First"], ["Then"]] },
    "####### Not a heading and not in the list",
  ]);
  assert.deepEqual(itemsOf(blocks).map((item) => item.task), ["Close the main valve", "Open every tap and leave them open", undefined, undefined, undefined]);
  // Lines stay apart.
  assert.deepEqual(brief((blocks[1] as { children: Inline[] }).children), ["Do this before the first frost.", "/", "It takes an hour."]);
});

test("lists can be in lists, and another kind of list is a list of its own", () => {
  const blocks = readMarkdown(["- Water", "  - [ ] Valve", "  - [ ] Taps", "    1. Kitchen", "- Power", "\t* Fuses", "1. One", "- Loose"].join("\n"));
  assert.deepEqual(outline(blocks), [
    { ul: [["Water", { ul: [["[] Valve"], ["[] Taps", { ol: [["Kitchen"]] }]] }], ["Power", { ul: [["Fuses"]] }]] },
    { ol: [["One"]] },
    { ul: [["Loose"]] },
  ]);
  assert.deepEqual(itemsOf(blocks).map((item) => plainText(item.children)), ["Water", "Valve", "Taps", "Kitchen", "Power", "Fuses", "One", "Loose"]);
});

test("a box needs its brackets, and can be empty", () => {
  assert.deepEqual(itemsOf(readMarkdown("- [ ]\n- [] not one\n- [x]done\n- [X] Done")).map((item) => item.task), ["", undefined, undefined, "Done"]);
});

test("words can be bold, slanted, code, links and pictures", () => {
  assert.deepEqual(brief(readInline("Turn **the red** valve *slowly*, see [the pump](thing:abc) and ![the plate](file:xyz).")), [
    "Turn ",
    { strong: ["the red"] },
    " valve ",
    { emphasis: ["slowly"] },
    ", see ",
    { link: "thing:abc", of: ["the pump"] },
    " and ",
    { image: "file:xyz", alt: "the plate" },
    ".",
  ]);
  assert.deepEqual(brief(readInline("__Bold__ and _slanted_ and `a*b*c`, **[bold link](https://example.com/a_b)**")), [
    { strong: ["Bold"] },
    " and ",
    { emphasis: ["slanted"] },
    " and ",
    { code: "a*b*c" },
    ", ",
    { strong: [{ link: "https://example.com/a_b", of: ["bold link"] }] },
  ]);
});

test("what only looks like a mark is text", () => {
  for (const line of ["2 * 3 * 4", "snake_case_name and file_name", "a * b", "**", "[not a link]", "[no address]()", "![](", "5 _ 6", "\\", "with https", "*", "_"]) {
    assert.deepEqual(brief(readInline(line)), [line], line);
  }
  assert.deepEqual(brief(readInline("\\*not slanted\\* and \\[no link\\](x)")), ["*not slanted* and [no link](x)"]);
});

test("an address by itself is a link, without what ends the sentence", () => {
  assert.deepEqual(brief(readInline("See https://example.com/a?b=1, or http://x.se.")), ["See ", { link: "https://example.com/a?b=1", of: ["https://example.com/a?b=1"] }, ", or ", { link: "http://x.se", of: ["http://x.se"] }, "."]);
});

test("everything in a text can be found, also in lists", () => {
  const blocks = readMarkdown("See [a](thing:1).\n\n- **[b](place:2)**\n  - ![c](file:3)\n\n# [d](guide:4)");
  assert.deepEqual(inlineOf(blocks).flatMap((part) => (part.kind === "link" ? [part.href] : part.kind === "image" ? [part.src] : [])), ["thing:1", "place:2", "file:3", "guide:4"]);
});

test("a text is its plain words, line by line, without the addresses of its links", () => {
  const text = "## Water\nClose the **main** valve in the [hall](place:abc).\n- [ ] Stop the [pump](thing:def)\n  - It's ![the red one](file:ghi)\n1. Lock up";
  assert.deepEqual(linesOf(readMarkdown(text)), ["Water", "Close the main valve in the hall.", "Stop the pump", "It's the red one", "Lock up"]);
});

test("nothing that people write makes it hang or fail", () => {
  for (const text of ["*".repeat(5000), "[".repeat(5000), "_a".repeat(5000), "- ".repeat(3000), " ".repeat(3000) + "- x", "**a" + " b".repeat(5000), "\t".repeat(2000) + "1. x\n".repeat(50), "](".repeat(3000)]) {
    const started = Date.now();
    readMarkdown(text);
    assert.ok(Date.now() - started < 1000, text.slice(0, 10));
  }
});
