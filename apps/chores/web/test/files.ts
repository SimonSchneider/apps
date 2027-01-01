// What tests/app needs to know about Chores's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { copying } from "../src/files.ts";

export const files: FilesTest = {
  copying,
  examples(store) {
    const list = store.createRoot("list", { name: "Home", key: "old-list" });
    const bins = store.create("chore", list, { name: "Bins", repeat: "on", on: "week 1 4", createdOn: "2026-12-01", link: "example.com", key: "old-chore" });
    const plants = store.create("chore", list, { name: "Plants", repeat: "days", interval: 7, createdOn: "2026-12-02", movedTo: "2027-01-03", movedFrom: "2026-12-20" });
    store.create("chore", list, { name: "Taxes", date: "2027-05-02", times: 1, createdOn: "2026-12-03" });
    for (const day of ["2026-12-07", "2026-12-10"]) store.put("done", `${bins}-${day}`, list, { chore: bins, day, due: day, name: "Anna" });
    store.put("done", `${plants}-2026-12-20`, list, { chore: plants, day: "2026-12-20", due: "2026-12-19", name: "Bert" });
    const cabin = store.createRoot("list", { name: "Cabin" });
    store.create("chore", cabin, { name: "Gutters", repeat: "on", on: "year 10-15", createdOn: "2026-12-04" });
  },
};
