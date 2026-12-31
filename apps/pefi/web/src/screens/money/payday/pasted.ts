/** The amount of a move as someone pastes it into a bank: digits with a decimal comma, and no spaces or currency. */
export function pasted(amount: number): string {
  const cents = Math.round(amount * 100);
  const whole = Math.trunc(cents / 100);
  const rest = Math.abs(cents % 100);
  return rest === 0 ? String(whole) : `${whole},${String(rest).padStart(2, "0")}`;
}
