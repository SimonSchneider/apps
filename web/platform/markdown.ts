// Reads the Markdown that people write in an app: headings, lists, boxes to
// tick, bold, links and pictures. It's the part of Markdown that one types on a
// phone, and nothing in it is ever HTML: ui/markdown.tsx shows what this finds.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong" | "emphasis"; children: Inline[] }
  | { kind: "code"; text: string }
  /** To an address as written, which whoever shows it has to check. */
  | { kind: "link"; href: string; children: Inline[] }
  | { kind: "image"; src: string; alt: string }
  /** Where a line ended. People expect their lines to stay apart. */
  | { kind: "break" };

export interface Item {
  children: Inline[];
  /** For a box to tick: what's written next to it, as written. */
  task?: string;
  /** Lists inside it. */
  inside: Block[];
}

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "list"; ordered: boolean; items: Item[] };

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*$/;
const ITEM = /^([ \t]*)(?:([-*+•])|(\d{1,9})[.)])[ \t]+(.*)$/;
const BOX = /^\[([ xX])\](?:[ \t]+(.*))?$/;

/** How far in a line starts, with a tab as four spaces. */
const indentOf = (space: string): number => [...space].reduce((n, c) => n + (c === "\t" ? 4 : 1), 0);

/** What a text says, as blocks in the order in which they're written. */
export function readMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  /** The lists that are open, the outermost first, each with how far in its items start. */
  let open: { indent: number; list: Extract<Block, { kind: "list" }> }[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", children: readLines(paragraph) });
    paragraph = [];
  };
  /** The lines of the item that's being read, which is the last of the innermost list. */
  let lines: string[] | undefined;
  const endItem = () => {
    const item = open.at(-1)?.list.items.at(-1);
    if (item && lines) {
      const box = BOX.exec(lines[0]!);
      if (box) {
        lines[0] = box[2] ?? "";
        item.task = lines.join(" ").trim();
      }
      item.children = readLines(lines);
    }
    lines = undefined;
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim()) {
      endParagraph();
      endItem();
      open = [];
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      endParagraph();
      endItem();
      open = [];
      blocks.push({ kind: "heading", level: Math.min(heading[1]!.length, 3) as 1 | 2 | 3, children: readInline(heading[2]!) });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      endParagraph();
      endItem();
      const indent = indentOf(item[1]!);
      const ordered = item[3] !== undefined;
      // It belongs to the innermost open list that starts as far in or less. Further in than that one's items, it's a list inside its last item.
      while (open.length > 0 && indent < open.at(-1)!.indent - 1) open.pop();
      let at = open.at(-1);
      if (!at || indent > at.indent + 1 || at.list.ordered !== ordered) {
        const list: Extract<Block, { kind: "list" }> = { kind: "list", ordered, items: [] };
        const parent = at && indent > at.indent + 1 ? at.list.items.at(-1) : undefined;
        if (parent) parent.inside.push(list);
        else {
          // Another kind of list at the same depth takes the place of the one before it.
          if (at) open.pop();
          const outer = open.at(-1)?.list.items.at(-1);
          if (outer) outer.inside.push(list);
          else blocks.push(list);
        }
        at = { indent, list };
        open.push(at);
      }
      at.list.items.push({ children: [], inside: [] });
      lines = [item[4]!];
      continue;
    }
    // More of the item above, if it's written under it and further in. Other lines are outside the list,
    // as people who end a list and go on writing expect.
    if (lines && /^[ \t]/.test(line)) lines.push(line.trim());
    else {
      endItem();
      open = [];
      paragraph.push(line.trim());
    }
  }
  endParagraph();
  endItem();
  return blocks;
}

/** Lines that stay apart. */
function readLines(lines: string[]): Inline[] {
  return lines.flatMap((line, i): Inline[] => (i === 0 ? readInline(line) : [{ kind: "break" }, ...readInline(line)]));
}

// In the order in which they're tried where they start at the same place.
const MARKS: { pattern: RegExp; read: (match: RegExpExecArray) => Inline }[] = [
  // A backslash before a sign makes it only a sign.
  { pattern: /\\([!-/:-@[-`{-~])/y, read: (m) => ({ kind: "text", text: m[1]! }) },
  { pattern: /`([^`\n]+)`/y, read: (m) => ({ kind: "code", text: m[1]! }) },
  { pattern: /!\[([^\]\n]*)\]\(([^()\s]+)\)/y, read: (m) => ({ kind: "image", alt: m[1]!, src: m[2]! }) },
  { pattern: /\[([^\]\n]+)\]\(([^()\s]+)\)/y, read: (m) => ({ kind: "link", href: m[2]!, children: readInline(m[1]!) }) },
  { pattern: /\*\*(?=\S)([^\n]*?\S)\*\*/y, read: (m) => ({ kind: "strong", children: readInline(m[1]!) }) },
  { pattern: /__(?=\S)([^\n]*?\S)__(?![\p{L}\p{N}])/uy, read: (m) => ({ kind: "strong", children: readInline(m[1]!) }) },
  { pattern: /\*(?=[^\s*])([^*\n]*?[^\s*])\*/y, read: (m) => ({ kind: "emphasis", children: readInline(m[1]!) }) },
  { pattern: /_(?=[^\s_])([^_\n]*?[^\s_])_(?![\p{L}\p{N}])/uy, read: (m) => ({ kind: "emphasis", children: readInline(m[1]!) }) },
  // An address by itself. What ends a sentence after it isn't part of it.
  { pattern: /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/y, read: (m) => ({ kind: "link", href: m[0], children: [{ kind: "text", text: m[0] }] }) },
];

/** Where a mark can start. */
const START = /[\\`![*_h]/g;

/** What's in a line: text, and what's bold, a link and so on. */
export function readInline(line: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const endText = () => {
    if (text) out.push({ kind: "text", text });
    text = "";
  };
  let at = 0;
  while (at < line.length) {
    START.lastIndex = at;
    const next = START.exec(line)?.index ?? line.length;
    text += line.slice(at, next);
    at = next;
    if (at >= line.length) break;
    // An underscore or an address inside a word is part of the word: snake_case, and "with".
    const inWord = /[\p{L}\p{N}]/u.test(line[at - 1] ?? "") && /[_h]/.test(line[at]!);
    let found: Inline | undefined;
    if (!inWord) {
      for (const { pattern, read } of MARKS) {
        pattern.lastIndex = at;
        const match = pattern.exec(line);
        if (!match) continue;
        found = read(match);
        at += match[0].length;
        break;
      }
    }
    if (found?.kind === "text") text += found.text;
    else if (found) {
      endText();
      out.push(found);
    } else text += line[at++];
  }
  endText();
  return out;
}

/** The text alone, as for a name or for reading aloud. */
export function plainText(inline: readonly Inline[]): string {
  return inline
    .map((part): string => {
      switch (part.kind) {
        case "text":
        case "code":
          return part.text;
        case "image":
          return part.alt;
        case "break":
          return " ";
        default:
          return plainText(part.children);
      }
    })
    .join("");
}

/** What a text says in plain words, with a line for each heading, paragraph and item. For search, for one. */
export function linesOf(blocks: readonly Block[]): string[] {
  return blocks.flatMap((block) => (block.kind === "list" ? block.items.flatMap((item) => [plainText(item.children), ...linesOf(item.inside)]) : [plainText(block.children)]));
}

/** Every item of every list, in the order in which they're written. */
export function itemsOf(blocks: readonly Block[]): Item[] {
  return blocks.flatMap((block) => (block.kind === "list" ? block.items.flatMap((item) => [item, ...itemsOf(item.inside)]) : []));
}

/** Everything that's in the lines of a text, also inside lists. */
export function inlineOf(blocks: readonly Block[]): Inline[] {
  const deep = (parts: readonly Inline[]): Inline[] => parts.flatMap((part) => ("children" in part ? [part, ...deep(part.children)] : [part]));
  return blocks.flatMap((block) => (block.kind === "list" ? block.items.flatMap((item) => [...deep(item.children), ...inlineOf(item.inside)]) : deep(block.children)));
}
