// What tests/app needs to know about Homestead's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { copying } from "../src/files.ts";

export const files: FilesTest = {
  copying,
  /** Something of every type. */
  examples(store) {
    const property = store.createRoot("property", { name: "The cottage" });
    const house = store.create("place", property, { name: "Main house", kind: "building", note: "Built in 1921", createdAt: 1, x: 10, y: 8.5, length: 9, width: 6, walls: 3, roof: "gable", roofHeight: 2.4, turned: 15, paint: "red", roofPaint: "black" });
    store.create("opening", property, { place: house, kind: "window", wall: "front", x: 2, y: 6, width: 1.2, height: 1.1, up: 0.9, createdAt: 10 });
    const hall = store.create("place", property, { name: "Hall", inside: house, kind: "room", createdAt: 2 });
    const garden = store.create("place", property, { name: "Garden", kind: "outdoors", createdAt: 11 });
    store.create("ground", property, { kind: "field", points: "0,0 5,0 5,4 0,4", size: 1, name: "Potatoes", place: garden, createdAt: 12 });
    const pump = store.create("thing", property, { name: "Heat pump", place: hall, make: "Nibe", model: "F2040-8", serial: "0123", bought: "2021-06-14", warrantyUntil: "2026-06-14", note: "Serviced every other year", createdAt: 3 });
    store.create("fact", property, { about: pump, label: "Filter", value: "G4, 250 × 300 mm", createdAt: 4 });
    store.create("fact", property, { about: house, label: "Wall paint", value: "Falu red", createdAt: 5 });
    const winter = store.create("guide", property, { name: "Closing for winter", about: house, occasion: "Winter", createdAt: 6 });
    store.create("step", property, { guide: winter, position: 0, text: "Close the main valve", doneAt: 7 });
    store.create("step", property, { guide: winter, position: 1, text: "Set the heat pump to 8°", about: pump });
    store.create("file", property, { about: pump, upload: "11111111-2222-4333-8444-555555555555", name: "The rating plate", format: "image/jpeg", createdAt: 9 });
    const filter = store.create("task", property, { name: "Change the filter", about: pump, note: "From the shop in the village", repeat: "months", interval: 3, createdOn: "2026-09-01", createdAt: 10 });
    store.create("record", property, { text: "Change the filter", about: pump, task: filter, day: "2026-12-01", due: "2026-12-01", by: "Anna", cost: 249.5, note: "The old one was black", createdAt: 11 });
    store.create("contact", property, { name: "Karin Berg", role: "Plumber", phone: "070-123 45 67", email: "karin@example.com", about: pump, note: "Installed it", createdAt: 8 });
  },
};
