import type { Row } from "platform/sync/store.ts";
import { SpecialDates } from "../../settings/SpecialDates.tsx";

/** The Special Dates as the Future has them: the same screen as under More, which leads back here. */
export function FutureDates({ economy }: { economy: Row<"economy"> }) {
  return <SpecialDates economy={economy} back="/future" />;
}
