import { useApp, useStore } from "../ui/context.tsx";
import { currentBook, type Book } from "./book.ts";

/**
 * The Book of the economy that is open, rendering again when anything in it
 * changes. Every screen that asks gets the same one, built once per change.
 */
export function useBook(): Book | undefined {
  const store = useStore();
  const { economy } = useApp();
  return economy && currentBook(store, economy.id);
}
