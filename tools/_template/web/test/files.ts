// What tests/app needs to know about New app's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { copying } from "../src/files.ts";

export const files: FilesTest = {
  copying,
  /** Something of every type. */
  examples(store) {
    const list = store.createRoot("list", { name: "Groceries" });
    store.create("item", list, { text: "Milk", done: true, createdAt: 1 });
    store.create("item", list, { text: "Bread", createdAt: 2 });
  },
};
