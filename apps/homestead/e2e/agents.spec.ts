import { expect, test } from "@playwright/test";
import { connect } from "platform/e2e/agents.ts";
import { newPlace, newProperty, signIn, synced, unique } from "./helpers.ts";

test("an assistant fills in a property while someone looks at it, and can be removed", async ({ browser }) => {
  const name = unique("Anna");
  const phone = await signIn(browser, name);
  await newProperty(phone, "The cottage");
  await newPlace(phone, "Barn");
  await synced(phone);

  const other = await phone.context().newPage();
  const use = await connect(other, `Claude wants to use Homestead as ${name}`);
  const { properties } = await use("list_properties");
  expect(properties).toMatchObject([{ name: "The cottage", places: 1 }]);
  const property = properties[0].id;
  const { places } = await use("read_property", { property });
  expect(places).toMatchObject([{ name: "Barn", kind: "building" }]);
  // Without doing anything on the phone, which shows the barn.
  await use("set_things", { property, things: [{ name: "Mower", place: places[0].id, make: "Stiga", facts: [{ label: "Oil", value: "SAE 30, 0.6 l" }] }] });
  await phone.getByRole("link", { name: /^Mower/ }).click();
  await expect(phone.getByRole("definition").filter({ hasText: "SAE 30, 0.6 l" })).toBeVisible();
  expect(await use("delete_items", { property, ids: ["no-such-thing"] })).toContain("Nothing was deleted");

  // It draws, and the phone shows it.
  const house = places[0].id;
  const drawn = await use("draw_buildings", { property, buildings: [{ place: house, length: 10, width: 6, paint: "red", openings: [{ kind: "gate", wall: "front", x: 5 }] }] });
  expect(drawn.doesnt_fit).toBeUndefined();
  const { places: rooms } = await use("set_places", { property, places: [{ name: "Workshop", inside: house }] });
  expect(await use("draw_floor", { property, building: house, floor: 0, rooms: [{ place: rooms[0].id, corners: [[0, 0], [11, 0], [11, 6], [0, 6]] }] })).toMatchObject({ doesnt_fit: ['"Workshop" on floor 0 sticks out of the building by 1 m.'] });
  await use("draw_floor", { property, building: house, floor: 0, rooms: [{ place: rooms[0].id, corners: [[0, 0], [10, 0], [10, 6], [0, 6]] }] });
  await phone.goto(`/p/${property}`);
  await phone.getByRole("group", { name: "Map of The cottage" }).getByRole("link", { name: "Barn" }).click();
  await phone.getByRole("link", { name: "Floor plans 1 floor · 0 things placed" }).click();
  await expect(phone.getByRole("group", { name: "Plan of Barn, ground floor" }).getByRole("link", { name: "Workshop" })).toBeVisible();

  await phone.goto("/account");
  await phone.getByRole("link", { name: "AI assistants" }).click();
  await phone.getByRole("button", { name: "Remove Claude" }).click();
  await phone.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(phone.getByRole("button", { name: "Remove Claude" })).toBeHidden();
  await expect(use("list_properties")).rejects.toThrow();
});
