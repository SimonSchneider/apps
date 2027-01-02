// What tests/app needs to know about Homestead's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { copying } from "../src/files.ts";

export const files: FilesTest = {
  copying,
  /** Something of every type. */
  examples(store) {
    const property = store.createRoot("property", { name: "The cottage" });
    const house = store.create("place", property, { name: "Main house", kind: "building", note: "Built in 1921", createdAt: 1 });
    const hall = store.create("place", property, { name: "Hall", inside: house, kind: "room", createdAt: 2 });
    const pump = store.create("thing", property, { name: "Heat pump", place: hall, make: "Nibe", model: "F2040-8", serial: "0123", bought: "2021-06-14", warrantyUntil: "2026-06-14", note: "Serviced every other year", createdAt: 3 });
    store.create("fact", property, { about: pump, label: "Filter", value: "G4, 250 × 300 mm", createdAt: 4 });
    store.create("fact", property, { about: house, label: "Wall paint", value: "Falu red", createdAt: 5 });
  },
};
