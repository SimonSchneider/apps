import { useMedia } from "platform/ui/hooks.ts";

// The same width as in style.css, where the layout for computers starts.
const query = matchMedia("(min-width: 60rem)");

/** Whether there's room for the layout for computers. Smaller screens get the one for phones. */
export const useWide = (): boolean => useMedia(query);
