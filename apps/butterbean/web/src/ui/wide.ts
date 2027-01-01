import { useMedia } from "platform/ui/hooks.ts";
import { match, usePath } from "platform/ui/router.tsx";

// The same width as in style.css, where the layout for computers starts.
const query = matchMedia("(min-width: 60rem)");

/** Whether there's room for the layout for computers. Smaller screens get the one for phones. */
export const useWide = (): boolean => useMedia(query);

/** Whether the sidebar shows. There's nothing else to look at while cooking. */
export function useSidebar(): boolean {
  const path = usePath();
  return useWide() && !match("/recipes/:id/cook", path);
}
