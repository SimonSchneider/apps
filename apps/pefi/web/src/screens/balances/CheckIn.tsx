// The check-in: every account with what it held last, and a field for what
// it holds on the chosen day. Typing in a field and leaving it saves that
// account's balance of the day. A field that isn't touched writes nothing.
// Balances has it for any day, and Payday for the day that is paid.
import type { ComponentChildren } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link, navigate, useSearch } from "platform/ui/router.tsx";
import { dateOf, dayOf, today as todayIs } from "../../calc/day.ts";
import { record } from "../../model/balances.ts";
import { useBook } from "../../model/useBook.ts";
import { useApp, useCurrency } from "../../ui/context.tsx";
import { DayPicker } from "../../ui/DayPicker.tsx";
import { AmountCell, useCellKeys, useKeyboardHeight } from "../../ui/fields/index.ts";
import { amount, amountRange, dayMonth, num, shortDate, signedAmount } from "../../ui/format.ts";
import { count, Sheet } from "../../ui/widgets.tsx";
import { type CheckInRow, type Counted, NONE, type Suggested, asSuggested, checkIn, sameAsLast } from "./checkin.ts";
import { useHidden } from "./hidden.ts";
import { swatchOf, groupsOf, unplannedEvents, withBalances } from "./order.ts";
import type { Recorded } from "../../calc/plans/index.ts";
import { clear, recordAll } from "./write.ts";

const DATE = /^[1-9]\d{3}-\d\d-\d\d$/;

/** The day in the address, so that it is still the same after the page loads again. */
function dayIn(search: string): string | undefined {
  const day = new URLSearchParams(search).get("day") ?? "";
  if (!DATE.test(day)) return undefined;
  // 2026-02-31 looks like a date, and is none.
  return dateOf(dayOf(day)) === day ? day : undefined;
}

/** An amount with a sign that it is a mean: ≈ 150 000 kr. */
const about = (counted: Counted, currency: string | undefined): string => `${counted.uncertain ? "≈ " : ""}${amount(counted.mean, currency)}`;

/** The same date without its year when that is the year of the day looked at. */
const near = (date: string, day: string): string => (date.slice(0, 4) === day.slice(0, 4) ? dayMonth(date) : shortDate(date));

/** How wide an uncertain balance is, in words. */
export function spread(recorded: Pick<Recorded, "value">, currency: string | undefined): string | undefined {
  const { value } = recorded;
  if (value?.kind === "uniform") return `between ${amountRange(value.min, value.max, currency)}`;
  if (value?.kind === "normal") return `give or take ${amount(value.stddev, currency)}`;
  return undefined;
}

/** The check-in of the day in the address, which is today without one. */
export function CheckIn({ economy }: { economy: Row<"economy"> }) {
  const today = dateOf(todayIs());
  const date = dayIn(useSearch()) ?? today;
  const pick = (next: string) => navigate(next === today ? "/balances" : `/balances?day=${next}`, { replace: true });
  return (
    <CheckInDay economy={economy} date={date}>
      <DayPicker date={date} today={today} onPick={pick} />
    </CheckInDay>
  );
}

/** Every account's balance on one day, with the day's total. The children stand above the accounts. Nothing that is suggested is recorded by itself. */
export function CheckInDay({ economy, date, suggested = NONE, children }: { economy: Row<"economy">; date: string; suggested?: Suggested; children?: ComponentChildren }) {
  const currency = useCurrency();
  const book = useBook();
  const { store, toast } = useApp();
  const [hidden, setHidden] = useHidden(economy.id);
  // What is typed in a field and not saved, by account, for the day it was typed for: as it would be stored, or null for what can't be.
  const [typing, setTyping] = useState<{ date: string; values: ReadonlyMap<string, string | null> }>({ date, values: new Map() });
  const [choosing, setChoosing] = useState(false);
  const [showQuiet, setShowQuiet] = useState(false);
  // The keys that a number pad lacks are part of the total's bar here, and not a bar of their own.
  const keys = useCellKeys();
  const inset = useKeyboardHeight();
  const typed = useMemo(() => {
    const stored = new Map<string, string>();
    if (typing.date !== date) return stored;
    for (const [account, value] of typing.values) if (value !== null) stored.set(account, value);
    return stored;
  }, [typing, date]);
  const day = useMemo(() => book && checkIn(book, dayOf(date), hidden, typed), [book, date, hidden, typed]);
  if (!book || !day) return null;
  const editable = store.can("editor", economy.id);

  const setTyped = (account: string, value: string | null | undefined) => {
    const values = new Map(typing.date === date ? typing.values : []);
    if (value === undefined) values.delete(account);
    else values.set(account, value);
    setTyping({ date, values });
  };
  const save = (row: CheckInRow, stored: string) => {
    if (stored !== "") record(store, economy.id, row.account.id, date, stored);
    else if (row.entered) clear({ store, toast }, row.entered.balance, row.account.name);
  };
  const rows = day.groups.flatMap((group) => group.rows);
  const same = sameAsLast(day, suggested);
  const offered = asSuggested(day, suggested);
  const lastShown = showQuiet ? day.quiet.at(-1) : rows.at(-1);

  const rowOf = (row: CheckInRow) => (
    <li key={row.account.id} class="checkin-row">
      <Link href={`/balances/accounts/${row.account.id}?from=checkin`} class="checkin-who">
        <span class="checkin-name">{row.account.name}</span>
        <small>{said(row, date, currency, suggested.has(row.account.id))}</small>
      </Link>
      <div class="checkin-entry">
        {/* Enter and the keyboard's Next go from account to account, and put the keyboard away after the last. */}
        <AmountCell
          label={`${row.account.name}, balance on ${shortDate(date)}`}
          value={row.entered?.balance.amount ?? ""}
          optional
          placeholder={suggested.has(row.account.id) ? num(suggested.get(row.account.id)!) : row.last ? `${row.last.uncertain ? "≈ " : ""}${num(row.last.mean)}` : undefined}
          disabled={!editable}
          last={row === lastShown}
          onSave={(stored) => save(row, stored)}
          onTyping={(value) => setTyped(row.account.id, value)}
          keys={keys}
        />
        <Change row={row} />
      </div>
    </li>
  );

  return (
    <div class="checkin">
      <div class="checkin-main">
        {children}
        {editable && offered.length > 0 && (
          <div class="card checkin-offer">
            <p>
              The accounts you spend from have a suggested balance: what they held last, and what was planned since. Type over one that isn’t right.
            </p>
            <button type="button" class="primary" onClick={() => recordAll({ store, toast }, economy.id, date, offered, "as suggested")}>
              Record {count(offered.length, "suggested balance")}
            </button>
          </div>
        )}
        {rows.length === 0 && day.quiet.length === 0 && (
          <div class="empty">
            <p>There are no accounts yet. Add the first one, and record what it holds.</p>
            {editable && (
              <Link href="/balances/accounts/new" class="button primary">
                Add an account
              </Link>
            )}
          </div>
        )}
        <div class="checkin-groups" key={date}>
          {day.groups.map((group) => (
            <section key={group.id} class="card checkin-group" aria-label={group.name}>
              <h2>
                <span {...swatchOf(group)} />
                <span>{group.name}</span>
                <span class="amount">{amount(group.held, currency)}</span>
              </h2>
              <ul>{group.rows.map(rowOf)}</ul>
            </section>
          ))}
        </div>
        {(rows.length > 0 || day.quiet.length > 0) && (
          <div class="checkin-after">
            {editable && day.total.count > 0 && same.length > 0 && (
              <p>
                <button type="button" onClick={() => recordAll({ store, toast }, economy.id, date, same, "as last time")}>
                  Same as last time for the other {same.length}
                </button>
                <small>It isn’t needed: an account keeps its last balance until you record a new one. It only says that you looked.</small>
              </p>
            )}
            {day.quiet.length > 0 && (
              <section class="card checkin-group checkin-quiet" aria-label="Out of the way">
                <h2>
                  <button type="button" class="text-button" aria-expanded={showQuiet} onClick={() => setShowQuiet(!showQuiet)}>
                    {count(day.quiet.length, "account")} out of the way
                  </button>
                </h2>
                {showQuiet && <ul>{day.quiet.map(rowOf)}</ul>}
              </section>
            )}
            <button type="button" class="text-button" onClick={() => setChoosing(true)}>
              Choose the accounts to show
            </button>
          </div>
        )}
      </div>
      {/* Without an account there is nothing to sum. While a field that isn't one of these is typed in, as Payday has, the keys of that one are above the keyboard. */}
      {(rows.length > 0 || day.quiet.length > 0) && (
        <aside class="total-bar" hidden={inset > 0 && !keys.typing} aria-label="The day’s total" data-typing={keys.typing ? "" : undefined} style={inset > 0 ? { bottom: `${Math.round(inset)}px` } : undefined}>
          {keys.row}
          <dl>
            <div>
              <dt>
                Recorded {day.total.count} of {day.total.of}
              </dt>
              <dd class="amount">{amount(day.total.recorded, currency)}</dd>
            </div>
            <div>
              <dt>Change in net worth</dt>
              <dd class={`amount${day.total.change > 0 ? " up" : day.total.change < 0 ? " down" : ""}`}>{day.total.count === 0 && day.total.change === 0 ? "–" : signedAmount(day.total.change, currency)}</dd>
            </div>
          </dl>
        </aside>
      )}
      {choosing && <Choose economy={economy} hidden={hidden} onHide={setHidden} onClose={() => setChoosing(false)} />}
    </div>
  );
}

/** What stands under an account's name: what it held before, and since when. For an uncertain balance of the day, how wide it is. */
function said(row: CheckInRow, day: string, currency: string | undefined, suggested: boolean): string {
  const { last, now } = row;
  const wide = row.entered && spread(row.entered, currency);
  if (wide) return `Uncertain: ${wide}`;
  if (suggested && !now) return last ? `Suggested. ${near(last.date, day)}: ${about(last, currency)}` : "Suggested";
  if (!last) return now ? "Its first balance" : "No balance yet";
  if (!now) return `Since ${near(last.date, day)}`;
  return `${near(last.date, day)}: ${about(last, currency)}`;
}

/** What the day's balance changed, under its field. The line is there without one too, so that typing moves nothing. */
function Change({ row }: { row: CheckInRow }) {
  const currency = useCurrency();
  const { now, change } = row;
  if (!now || change === undefined) return <small class="checkin-change">&nbsp;</small>;
  if (change === 0) return <small class="checkin-change">No change</small>;
  return (
    <small class={`checkin-change ${change > 0 ? "up" : "down"}`}>
      {now.uncertain ? "≈ " : ""}
      {signedAmount(change, currency)}
    </small>
  );
}

/** Which accounts the check-in shows on this device. */
function Choose(props: { economy: Row<"economy">; hidden: ReadonlySet<string>; onHide: (accountId: string, hidden: boolean) => void; onClose: () => void }) {
  const book = useBook();
  if (!book) return null;
  const unplanned = unplannedEvents(book);
  return (
    <Sheet title="Accounts in the check-in" onClose={props.onClose}>
      <p class="hint">An account that you don’t record anymore, such as one that is closed, can be kept out of the way. This is for this device only, and changes no number.</p>
      {groupsOf(book, withBalances(book)).map((group) => (
        <fieldset key={group.id} class="choose-group">
          <legend>
            <span {...swatchOf(group)} /> {group.name}
          </legend>
          {group.accounts.map((account) => {
            const inEvent = account.event !== null && unplanned.has(account.event);
            return (
              <label key={account.id} class="check">
                <input type="checkbox" checked={!inEvent && !props.hidden.has(account.id)} disabled={inEvent} onChange={(e) => props.onHide(account.id, !e.currentTarget.checked)} />
                <span>
                  {account.name}
                  {inEvent && <small>In an Event that isn’t planned</small>}
                </span>
              </label>
            );
          })}
        </fieldset>
      ))}
      <div class="buttons">
        <button type="button" class="primary" onClick={props.onClose}>
          Done
        </button>
      </div>
    </Sheet>
  );
}
