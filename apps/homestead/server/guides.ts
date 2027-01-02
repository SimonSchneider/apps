// What AI agents can do with guides. A guide's text is read and saved as the
// app's own screens do it.
import { Problem } from "../../../server/mcp.ts";
import type { Tool } from "../../../server/tools.ts";
import { hash } from "platform/hash.ts";
import { inlineOf, itemsOf, plainText, type Inline } from "platform/markdown.ts";
import type { Store } from "platform/sync/store.ts";
import { blocksOf, photosIn, readAddress, readGuide, saveText, setTick, startOver, withText, type Guide } from "../web/src/guides.ts";
import { maxLength } from "../web/src/schema.ts";
import { different, existing, filled, idOf, line, nameOf, object, property, toChange, upTo } from "./common.ts";

interface GuideChange {
  id?: string;
  version?: string;
  name?: string;
  occasion?: string;
  /** "" for the whole property. */
  about?: string;
  text?: string;
}

export function guideInShort(data: Store, { id, name, occasion, about, scope }: Guide) {
  const subject = data.get("place", about ?? "") ?? data.get("thing", about ?? "");
  return { id, name, ...filled({ occasion }), ...(subject?.scope === scope && { about: { id: subject.id, name: subject.name } }) };
}

/** Changes with the text, so that an agent doesn't write over what someone else wrote since. */
const versionOf = (text: string) => hash(text);

function show(data: Store, guide: Guide) {
  const { text, blocks, boxes } = readGuide(data, guide);
  const said = itemsOf(blocks).filter((item) => item.task !== undefined);
  return {
    property: guide.scope,
    ...guideInShort(data, guide),
    version: versionOf(text),
    text,
    steps: boxes.map(({ done }, i) => ({ number: i + 1, step: plainText(said[i]!.children).trim(), done })),
  };
}

function readGuides(data: Store, ids: string[]) {
  const found = [...new Set(ids)].map((id) => data.get("guide", id) ?? id);
  const missing = found.filter((row) => typeof row === "string");
  return { guides: found.filter((row) => typeof row !== "string").map((row) => show(data, row)), ...(missing.length > 0 && { not_found: missing }) };
}

/** Every address that a text links to or shows, also of links in bold words. */
function addressesIn(text: string): string[] {
  const all = (parts: readonly Inline[]): string[] =>
    parts.flatMap((part) => (part.kind === "link" ? [part.href, ...all(part.children)] : part.kind === "image" ? [part.src] : "children" in part ? all(part.children) : []));
  return all(inlineOf(blocksOf(text)));
}

/** Turns down links that an agent got wrong. Those that were there may lead to something that's gone. */
function checkText(data: Store, guide: Guide, text: string, before: string): void {
  const old = new Set(addressesIn(before));
  for (const address of addressesIn(text)) {
    const to = old.has(address) ? undefined : readAddress(address);
    if (to?.kind === "file") {
      // A manual can be linked to. A photo is only shown, and only the user can add one.
      const file = data.get("file", to.id);
      if (file?.scope === guide.scope && file.format === "application/pdf" && !photosIn(text).includes(to.id)) continue;
      throw new Problem("Only the user can add photos to a guide, in the app. A link to a manual is [its name](file:<id>), with its id from read_details.");
    }
    if (to && data.get(to.kind, to.id)?.scope !== guide.scope) throw new Problem(`The text links to ${address}, but there's no ${to.kind} with that id in this property.`);
  }
  const left = new Set(photosIn(text));
  const gone = photosIn(before).filter((id) => !left.has(id));
  if (gone.length > 0) throw new Problem(`This would delete photos. Keep the lines that show them, with ${gone.map((id) => `file:${id}`).join(", ")}. The user can take photos out in the app.`);
}

function setGuides(data: Store, scope: string, changes: GuideChange[]) {
  toChange(data, scope);
  const ids = changes.map((change) => {
    const guide = existing(data, "guide", scope, change.id);
    if (change.about && (data.get("place", change.about) ?? data.get("thing", change.about))?.scope !== scope) throw new Problem(`There's no place or thing "${change.about}" in this property.`);
    const fields = different(guide, {
      name: nameOf("guide", change.name, guide),
      occasion: line(change.occasion),
      about: change.about === undefined ? undefined : change.about || null,
    });
    const id = guide?.id ?? data.create("guide", scope, { ...fields, createdAt: Date.now() });
    if (guide && Object.keys(fields).length > 0) data.update(guide, fields);
    if (change.text === undefined) return id;
    const now = data.get("guide", id)!;
    const before = readGuide(data, now).text;
    const text = change.text.trim();
    if (text === before) return id;
    if (before && change.version !== versionOf(before)) throw new Problem(`"${now.name}" has a text, and it isn't the version that you gave. Read the guide again, and make the change to that.`);
    if (before && !text) throw new Problem("This would take away all of the text. delete_items deletes a guide.");
    checkText(data, now, text, before);
    saveText(data, withText(data, now), text);
    return id;
  });
  return { guides: ids.map((id) => show(data, data.get("guide", id)!)) };
}

function tickSteps(data: Store, scope: string, { guide: id, steps, done }: { guide: string; steps?: { number: number; step: string }[]; done: boolean }) {
  toChange(data, scope);
  const guide = existing(data, "guide", scope, id)!;
  const all = show(data, guide).steps;
  const { boxes } = readGuide(data, guide);
  if (!steps) {
    if (done) throw new Problem("Say which steps are done.");
    startOver(data, guide);
  }
  for (const { number, step } of steps ?? []) {
    // With its words too, as someone may have written other steps before it since.
    if (all[number - 1]?.step !== step.trim()) throw new Problem(`Step ${number} isn't "${step}". These are the steps: ${JSON.stringify(all)}`);
    setTick(data, data.get("guide", id)!, boxes[number - 1]!.key, done);
  }
  return show(data, data.get("guide", id)!);
}

export const guideTools: Tool[] = [
  {
    name: "read_guides",
    title: "Read guides",
    readOnly: true,
    description: "What guides say, with the version that changing the text takes, and which of their steps are done in the round that's under way.",
    input: object({ ids: { type: "array", minItems: 1, maxItems: 20, items: { type: "string" }, description: "Ids of guides, from read_property" } }, ["ids"]),
    call: ({ data }, { ids }: { ids: string[] }) => readGuides(data, ids),
  },
  {
    name: "set_guides",
    title: "Write or change guides",
    destructive: true,
    description: "Adds guides, or changes those whose id you give. Then only give what changes. Saves all of them or none, and returns them.",
    input: object(
      {
        property,
        guides: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: object({
            id: idOf("guide"),
            name: upTo(maxLength.guide.name, "Such as Closing for winter"),
            occasion: upTo(maxLength.guide.occasion, "When it's for, such as Winter. Guides with the same one are shown together. Empty for none"),
            about: { type: "string", description: "The id of the place or thing that it's about. Empty for the whole property" },
            text: upTo(maxLength.guide.text, "All of the text, in Markdown, in place of the one that's there. Start below the name, which is shown above it. Keep the lines with photos, ![…](file:…)"),
            version: { type: "string", description: "From read_guides. Needed to change a text that's there" },
          }),
        },
      },
      ["property", "guides"],
    ),
    call: ({ data }, args: { property: string; guides: GuideChange[] }) => setGuides(data, args.property, args.guides),
  },
  {
    name: "tick_steps",
    title: "Tick off steps of a guide",
    idempotent: true,
    description: "Says that steps of a guide are done in the round that's under way, or that they aren't. To start over, leave out steps and say that they aren't done. Returns the guide.",
    input: object(
      {
        property,
        guide: { type: "string", description: "The guide's id" },
        steps: { type: "array", minItems: 1, maxItems: 200, items: object({ number: { type: "integer", minimum: 1 }, step: { type: "string" } }, ["number", "step"]), description: "The steps, as read_guides has them" },
        done: { type: "boolean" },
      },
      ["property", "guide", "done"],
    ),
    call: ({ data }, args: { property: string; guide: string; steps?: { number: number; step: string }[]; done: boolean }) => tickSteps(data, args.property, args),
  },
];
