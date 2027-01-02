import { above } from "platform/ui/router.tsx";

/**
 * Above the page of a transfer, a salary, a bill or an account: its own list,
 * or else the other list of them that it was opened from. What only uses it,
 * such as the account that a transfer takes from, isn't above it.
 */
export const aboveEntry = (list: string, ...others: string[]): string =>
  above(list, "/money/transfers", "/money/budget", "/money/cashflows", "/future/events/:id", ...others);
