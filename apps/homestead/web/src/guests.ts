// What guests see of a property: what's marked for them, and nothing else. The
// server picks it here, and the screen where people choose it goes by the same.
import { photosIn, readGuide, type Contact, type Guide, type Reads } from "./guides.ts";
import { inOrder, pathName, type Fact } from "./places.ts";

/** All that a guest's phone gets. Say here what it is, one by one, so that a new field isn't for guests until someone decides so. */
export interface GuestView {
  property: string;
  /** Each with its text, and the photos in it that guests can fetch. A link in it to what isn't for guests leads nowhere, as its page only knows what's here. */
  guides: { id: string; name: string; text: string; photos: string[] }[];
  facts: { about: string; label: string; value: string }[];
  contacts: { name: string; role: string; phone: string }[];
}

/** The lines that can be shown, each with what it's about. If that's gone, nobody finds the line any more, so guests shouldn't either. */
export function factsAbout(rows: Reads): { fact: Fact; about: string }[] {
  const places = rows.all("place");
  const names = new Map<string, string>([...places.map((place) => [place.id, pathName(places, place)] as const), ...rows.all("thing").map((thing) => [thing.id, thing.name] as const)]);
  return inOrder(rows.all("fact")).flatMap((fact) => {
    const about = names.get(fact.about ?? "");
    return about === undefined ? [] : [{ fact, about }];
  });
}

/** Someone without a number is no help to a guest. */
export const callable = (rows: Reads): Contact[] => inOrder(rows.all("contact")).filter((contact) => contact.phone.trim());

/** The photos in the text of a guide. Only its own: a guide can mention the id of any other, which isn't meant for guests by that. */
function photosOf(rows: Reads, guide: Guide, text: string) {
  const shown = new Set(photosIn(text));
  return rows.all("file").filter((file) => shown.has(file.id) && file.about === guide.id && file.format.startsWith("image/"));
}

const guidesFor = (rows: Reads) =>
  inOrder(rows.all("guide").filter((guide) => guide.guests)).map((guide) => {
    const { text } = readGuide(rows, guide);
    return { guide, text, photos: photosOf(rows, guide, text) };
  });

/** The photos that guests can fetch: by the id of each file, that of the photo itself. */
export const photosForGuests = (rows: Reads): Map<string, string> => new Map(guidesFor(rows).flatMap(({ photos }) => photos.map((file) => [file.id, file.upload] as const)));

export function forGuests(rows: Reads): GuestView {
  return {
    property: rows.all("property")[0]?.name ?? "",
    guides: guidesFor(rows).map(({ guide: { id, name }, text, photos }) => ({ id, name, text, photos: photos.map((file) => file.id) })),
    facts: factsAbout(rows)
      .filter(({ fact }) => fact.guests)
      .map(({ fact: { label, value }, about }) => ({ about, label, value })),
    contacts: callable(rows)
      .filter((contact) => contact.guests)
      .map(({ name, role, phone }) => ({ name, role, phone })),
  };
}
