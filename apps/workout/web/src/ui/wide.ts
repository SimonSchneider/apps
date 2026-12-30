import { useEffect, useState } from "preact/hooks";

const query = matchMedia("(min-width: 1000px)"); // same width as in styles/dashboard.css

export const isWide = (): boolean => query.matches;

/** Whether there's room for the sidebar, and for lists next to their details. */
export function useWide(): boolean {
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}
