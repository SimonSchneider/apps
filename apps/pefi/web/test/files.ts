// What tests/app needs to know about Pefi's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { currentBook } from "../src/model/book.ts";
import { economies } from "../src/model/economy.ts";
import { openSaved, readSaved, savedFile } from "../src/model/file.ts";
import { madeInApp } from "./file-made.ts";

export const files: FilesTest = {
  examples: (store) => madeInApp(store),
  save: (store) => JSON.stringify(savedFile(currentBook(store, economies(store)[0]!.id)!)),
  open(store, text) {
    const saved = readSaved(text);
    if (!saved) throw new Error("not a file of Pefi");
    openSaved(store, saved);
  },
  changes: ["economy.createdAt"], // it's a new one
};
