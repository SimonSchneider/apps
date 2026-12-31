// Which economy is open is up to each device: someone with two of them may
// look at one on the phone and at the other on the computer.
const KEY = "pefi.economy";

export const chosen = (): string | undefined => localStorage.getItem(KEY) ?? undefined;

export const choose = (economyId: string): void => localStorage.setItem(KEY, economyId);

/** For when the user signs out. */
export const forgetChosen = (): void => localStorage.removeItem(KEY);
