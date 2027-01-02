// What guests see of a property: what's marked for them, and nothing else. The
// server picks it here, and the screen where people choose it goes by the same.
import type { TypeName } from "platform/schema.ts";
import type { Row } from "platform/sync/store.ts";
import type { Contact } from "./guides.ts";
import { inOrder, pathName, type Fact } from "./places.ts";

/** All that a guest's phone gets. Say here what it is, one by one, so that a new field isn't for guests until someone decides so. */
export interface GuestView {
  property: string;
  facts: { about: string; label: string; value: string }[];
  contacts: { name: string; role: string; phone: string }[];
}

/** What's in one property. */
export interface Rows {
  all<T extends TypeName>(type: T): Row<T>[];
}

/** The lines that can be shown, each with what it's about. If that's gone, nobody finds the line any more, so guests shouldn't either. */
export function factsAbout(rows: Rows): { fact: Fact; about: string }[] {
  const places = rows.all("place");
  const names = new Map<string, string>([...places.map((place) => [place.id, pathName(places, place)] as const), ...rows.all("thing").map((thing) => [thing.id, thing.name] as const)]);
  return inOrder(rows.all("fact")).flatMap((fact) => {
    const about = names.get(fact.about ?? "");
    return about === undefined ? [] : [{ fact, about }];
  });
}

/** Someone without a number is no help to a guest. */
export const callable = (rows: Rows): Contact[] => inOrder(rows.all("contact")).filter((contact) => contact.phone.trim());

export function forGuests(rows: Rows): GuestView {
  return {
    property: rows.all("property")[0]?.name ?? "",
    facts: factsAbout(rows)
      .filter(({ fact }) => fact.guests)
      .map(({ fact: { label, value }, about }) => ({ about, label, value })),
    contacts: callable(rows)
      .filter((contact) => contact.guests)
      .map(({ name, role, phone }) => ({ name, role, phone })),
  };
}
