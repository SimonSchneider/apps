import { useMedia } from "platform/ui/hooks.ts";

const query = matchMedia("(min-width: 1000px)"); // same width as in styles/dashboard.css

export const isWide = (): boolean => query.matches;

/** Whether there's room for the sidebar, and for lists next to their details. */
export const useWide = (): boolean => useMedia(query);
