import type { ComponentChildren, VNode } from "preact";
import type { Block, Inline, Item } from "../markdown.ts";

export interface MarkdownProps {
  blocks: readonly Block[];
  /**
   * Shows a link to an address that isn't on the web, such as one to something
   * in the app. Returns nothing for one that leads nowhere, which is then shown
   * as its text alone.
   */
  link?: (href: string, children: ComponentChildren) => VNode | undefined;
  /** Shows a picture. Without it, or if it returns nothing, a picture is its description. */
  image?: (src: string, alt: string) => VNode | undefined;
  /** What comes before an item that has a box to tick. n counts the boxes of the text, from 1. */
  box?: (item: Item, n: number) => VNode;
}

/** Addresses that are safe to open from what anyone wrote. */
const OUTSIDE = /^(https?:\/\/|mailto:|tel:)/i;

/**
 * Shows what readMarkdown found. Nothing that people wrote becomes HTML: every
 * part is an element made here, and a link only leads to the web, to a mail or
 * a phone number, or to where the app says.
 */
export function Markdown({ blocks, link, image, box }: MarkdownProps) {
  let boxes = 0;
  const inline = (parts: readonly Inline[]): ComponentChildren =>
    parts.map((part) => {
      switch (part.kind) {
        case "text":
          return part.text;
        case "break":
          return <br />;
        case "code":
          return <code>{part.text}</code>;
        case "strong":
          return <strong>{inline(part.children)}</strong>;
        case "emphasis":
          return <em>{inline(part.children)}</em>;
        case "image":
          return image?.(part.src, part.alt) ?? part.alt;
        case "link": {
          const children = inline(part.children);
          if (OUTSIDE.test(part.href)) {
            return (
              <a href={part.href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          }
          return link?.(part.href, children) ?? children;
        }
      }
    });
  const block = (b: Block): VNode => {
    if (b.kind === "paragraph") return <p>{inline(b.children)}</p>;
    if (b.kind === "heading") {
      // Under the screen's own heading, whether people start at # or at ##.
      const Heading = (["h2", "h2", "h3"] as const)[b.level - 1]!;
      return <Heading>{inline(b.children)}</Heading>;
    }
    const List = b.ordered ? "ol" : "ul";
    return (
      <List class={b.items.some((item) => item.task !== undefined) ? "boxes" : undefined}>
        {b.items.map((item) => (
          <li class={item.task === undefined ? undefined : "box"}>
            {item.task !== undefined && box?.(item, ++boxes)}
            <div>
              {inline(item.children)}
              {item.inside.map(block)}
            </div>
          </li>
        ))}
      </List>
    );
  };
  return <>{blocks.map(block)}</>;
}
