// What tests/app needs to know about Homestead's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { copying } from "../src/files.ts";
import { setTick } from "../src/guides.ts";

export const files: FilesTest = {
  copying,
  // Which a guide that still is its steps doesn't have.
  unfilled: ["guide.text"],
  /** Something of every type. */
  examples(store) {
    const property = store.createRoot("property", { name: "The cottage" });
    const house = store.create("place", property, { name: "Main house", kind: "building", note: "Built in 1921", createdAt: 1, x: 10, y: 8.5, length: 9, width: 6, walls: 3, roof: "gable", roofHeight: 2.4, turned: 15, paint: "red", roofPaint: "black", footprint: "box" });
    store.create("opening", property, { place: house, kind: "window", wall: "front", x: 2, y: 6, width: 1.2, height: 1.1, up: 3.5, floor: 1, createdAt: 10 });
    store.create("opening", property, { place: house, kind: "stairs", x: 5, y: 1.5, width: 0.9, length: 2.5, turned: 90, floor: 1, createdAt: 13 });
    const hall = store.create("place", property, { name: "Hall", inside: house, kind: "room", createdAt: 2, outline: "0,0 4,0 4,6 0,6", floor: 1 });
    const garden = store.create("place", property, { name: "Garden", kind: "outdoors", createdAt: 11 });
    store.create("ground", property, { kind: "field", points: "0,0 5,0 5,4 0,4", size: 1, name: "Potatoes", place: garden, createdAt: 12 });
    const pump = store.create("thing", property, { name: "Heat pump", place: hall, make: "Nibe", model: "F2040-8", serial: "0123", bought: "2021-06-14", warrantyUntil: "2026-06-14", note: "Serviced every other year", createdAt: 3, x: 1, y: 2.5, floor: 1, spotIn: house });
    store.create("fact", property, { about: pump, label: "Filter", value: "G4, 250 × 300 mm", createdAt: 4 });
    store.create("fact", property, { about: house, label: "Wall paint", value: "Falu red", guests: true, createdAt: 5 });
    store.create("file", property, { about: pump, upload: "11111111-2222-4333-8444-555555555555", name: "The rating plate", format: "image/jpeg", createdAt: 9 });
    const manual = store.create("file", property, { about: pump, upload: "33333333-4444-4555-8666-777777777777", name: "Installation and care", format: "application/pdf", words: "44444444-5555-4666-8777-888888888888", createdAt: 13 });
    const filter = store.create("task", property, { name: "Change the filter", about: pump, note: "From the shop in the village", repeat: "months", interval: 3, createdOn: "2026-09-01", createdAt: 10 });
    store.create("record", property, { text: "Change the filter", about: pump, task: filter, day: "2026-12-01", due: "2026-12-01", by: "Anna", cost: 249.5, note: "The old one was black", createdAt: 11 });
    const karin = store.create("contact", property, { name: "Karin Berg", role: "Plumber", phone: "070-123 45 67", email: "karin@example.com", about: pump, note: "Installed it", guests: true, createdAt: 8 });
    // A guide's text links to what's on the property, which is something else in a copy.
    const winter = store.create("guide", property, { name: "Closing for winter", about: house, occasion: "Winter", guests: true, createdAt: 6 });
    const valve = store.create("file", property, { about: winter, upload: "22222222-3333-4444-8555-666666666666", format: "image/jpeg", createdAt: 10 });
    const text = `## Water\n- [ ] Close the main valve in the [hall](place:${hall})\n  ![the valve](file:${valve})\n- [ ] Set the [heat pump](thing:${pump}) to 8°\n\nCall [Karin](contact:${karin}) if it leaks. The [manual](file:${manual}) has more.`;
    store.update(store.get("guide", winter)!, { text });
    store.create("record", property, { text: "Closing for winter", about: house, guide: winter, day: "2026-10-20", by: "Anna", createdAt: 12 });
    setTick(store, store.get("guide", winter)!, "close the main valve in the hall the valve", true, 7);
    // One from before guides had a text.
    const spring = store.create("guide", property, { name: "Opening for spring", createdAt: 11 });
    store.create("step", property, { guide: spring, position: 0, text: "Open the main valve", about: pump, doneAt: 12 });
    store.update(store.get("guide", winter)!, { text: `${text}\n\nSee also [opening](guide:${spring}).` });
    store.create("report", property, { text: "The tap drips", from: "Elsa", createdAt: 10 });
  },
};
