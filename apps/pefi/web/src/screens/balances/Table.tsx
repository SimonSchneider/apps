// The table of Balances, as pefigo has it: a row for every date with a
// balance, newest first, a column for every account, and every cell a field.
// A cell is a button until it has the focus, and a field while it does, so
// that a table of two thousand cells has one input.
import { Component } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { dateOf, dayOf, today as todayIs } from "../../calc/day.ts";
import { record } from "../../model/balances.ts";
import { useBook } from "../../model/useBook.ts";
import { useApp, useCurrency } from "../../ui/context.tsx";
import { AmountCell, restingAmount } from "../../ui/fields/index.ts";
import { amount, shortDate } from "../../ui/format.ts";
import { Icon } from "../../ui/widgets.tsx";
import { useHidden } from "./hidden.ts";
import { swatchOf, unplannedEvents } from "./order.ts";
import { type Mark, type TableRow, columnsOf, tableOf } from "./table.ts";
import { changeDate, clear, removeDate } from "./write.ts";

/** A year that someone is still typing is below this: 2, 20, 202. */
const WHOLE = /^[1-9]\d{3}-\d\d-\d\d$/;

/** What a row does, the same object for as long as the table is there, so that a row is drawn again only when it changed. */
interface Actions {
  save: (account: Row<"account">, row: TableRow, stored: string) => void;
  /** Moves the row's balances to another date. Gives the reason if it can't. */
  move: (row: TableRow, to: string) => string | undefined;
  remove: (row: TableRow) => void;
  down: (from: HTMLElement) => void;
}

export function BalanceTable({ economy }: { economy: Row<"economy"> }) {
  const book = useBook();
  const { store, toast } = useApp();
  const currency = useCurrency();
  const [hidden] = useHidden(economy.id);
  const [all, setAll] = useState(false);
  // A date that has no balance yet: the row for a new date.
  const [fresh, setFresh] = useState<string>();
  const wrap = useRef<HTMLDivElement>(null);
  const editable = store.can("editor", economy.id);
  const { table, quiet } = useMemo(() => {
    if (!book) return { table: undefined, quiet: 0 };
    const unplanned = unplannedEvents(book);
    const columns = columnsOf(book);
    const shown = columns.filter((account) => !hidden.has(account.id) && !(account.event !== null && unplanned.has(account.event)));
    return { table: tableOf(book, all ? columns : shown), quiet: columns.length - shown.length };
  }, [book, hidden, all]);

  const latest = useRef({ book, store, toast, economy });
  latest.current = { book, store, toast, economy };
  const actions = useMemo<Actions>(
    () => ({
      save(account, row, stored) {
        const { store, toast, economy } = latest.current;
        const cell = row.cells.find((c) => c?.account === account.id)?.balance;
        if (stored !== "") record(store, economy.id, account.id, row.date, stored);
        else if (cell) clear({ store, toast }, cell, account.name);
      },
      move(row, to) {
        const { book, store, toast, economy } = latest.current;
        if (row.cells.every((cell) => !cell)) {
          setFresh(to);
          return undefined;
        }
        const error = book ? changeDate({ store, toast }, book, economy.id, row.date, to) : undefined;
        if (error === undefined) setFresh(undefined);
        return error;
      },
      remove(row) {
        const { book, store, toast } = latest.current;
        if (row.cells.every((cell) => !cell)) setFresh(undefined);
        else if (book) removeDate({ store, toast }, book, row.date);
      },
      down(from) {
        const cell = from.closest("td");
        const beneath = cell?.parentElement?.nextElementSibling?.children[cell.cellIndex];
        const next = beneath?.querySelector<HTMLElement>("button[data-cell], input[data-cell-field]");
        if (next) next.focus();
        else from.blur();
      },
    }),
    [],
  );

  // A new date's row starts with the focus in its first cell.
  useEffect(() => {
    if (fresh) wrap.current?.querySelector<HTMLElement>(`tr[data-date="${fresh}"] button[data-cell]`)?.focus();
  }, [fresh]);

  if (!book || !table) return null;
  const rows = [...table.rows];
  if (fresh && !rows.some((row) => row.date === fresh)) {
    const empty: TableRow = { date: fresh, day: dayOf(fresh), cells: table.accounts.map(() => undefined), marks: table.accounts.map(() => "same"), held: NaN };
    rows.push(empty);
    rows.sort((a, b) => b.day - a.day);
  }
  if (table.accounts.length === 0) {
    return (
      <div class="empty">
        <p>There are no accounts yet. Add the first one, and record what it holds.</p>
        {editable && (
          <Link href="/balances/accounts/new" class="button primary">
            Add an account
          </Link>
        )}
      </div>
    );
  }
  return (
    <div class="balance-table">
      <div class="table-tools">
        {editable && (
          <button type="button" onClick={() => setFresh(dateOf(todayIs()))}>
            <Icon name="plus" />
            Add a date
          </button>
        )}
        {quiet > 0 && (
          <label class="check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} />
            <span>Also the {quiet} out of the way</span>
          </label>
        )}
        <span class="hint">
          {rows.length} dates, {table.accounts.length} accounts
        </span>
      </div>
      <div class="table-wrap" ref={wrap} tabIndex={-1}>
        <table class="figures">
          <thead>
            <tr>
              <th rowSpan={2} scope="col" class="corner">
                Date
              </th>
              <th rowSpan={2} scope="col" class="held">
                Together
              </th>
              {table.groups.map((group) => (
                <th key={group.id} colSpan={group.accounts.length} scope="colgroup" class="type">
                  <span {...swatchOf(group)} /> {group.name}
                </th>
              ))}
            </tr>
            <tr>
              {table.accounts.map((account) => (
                <th key={account.id} scope="col">
                  <Link href={`/balances/accounts/${account.id}?from=table`}>{account.name}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <RowView key={row.date} row={row} accounts={table.accounts} editable={editable} fresh={row.date === fresh} actions={actions} currency={currency} />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p class="hint">No balances yet. Start with a new date.</p>}
    </div>
  );
}

interface RowProps {
  row: TableRow;
  accounts: Row<"account">[];
  editable: boolean;
  fresh: boolean;
  actions: Actions;
  currency: string | undefined;
}

/** Whether two rows show the same. A Book has the same balance for as long as nothing about it changed. */
function sameRow(a: RowProps, b: RowProps): boolean {
  return (
    a.row.date === b.row.date &&
    Object.is(a.row.held, b.row.held) &&
    a.editable === b.editable &&
    a.fresh === b.fresh &&
    a.currency === b.currency &&
    a.accounts.length === b.accounts.length &&
    a.accounts.every((account, i) => account === b.accounts[i]) &&
    a.row.cells.every((cell, i) => cell?.balance === b.row.cells[i]?.balance && a.row.marks[i] === b.row.marks[i])
  );
}

class RowView extends Component<RowProps> {
  override shouldComponentUpdate(next: RowProps): boolean {
    return !sameRow(this.props, next);
  }

  render() {
    const { row, accounts, editable, fresh, actions, currency } = this.props;
    return (
      <tr data-date={row.date} class={fresh ? "fresh" : undefined}>
        <th scope="row">
          <DateCell row={row} editable={editable} actions={actions} />
        </th>
        <td class="held">{Number.isNaN(row.held) ? "" : amount(row.held, currency)}</td>
        {accounts.map((account, i) => (
          <td key={account.id}>
            <Cell
              label={`${account.name}, ${shortDate(row.date)}`}
              stored={row.cells[i]?.balance.amount ?? ""}
              mark={row.marks[i]!}
              editable={editable}
              onSave={(stored) => actions.save(account, row, stored)}
              onDown={actions.down}
            />
          </td>
        ))}
      </tr>
    );
  }
}

const signs: Record<Mark, string> = { up: "↑", down: "↓", same: "" };
const words: Record<Mark, string> = { up: ", up", down: ", down", same: "" };

/** One balance: a button that shows it, and its field while it has the focus. */
function Cell(props: { label: string; stored: string; mark: Mark; editable: boolean; onSave: (stored: string) => void; onDown: (from: HTMLElement) => void }) {
  const [editing, setEditing] = useState(false);
  const shown = restingAmount(props.stored);
  if (editing) return <AmountCell label={props.label} value={props.stored} optional focus onSave={props.onSave} onNext={props.onDown} onDone={(saved) => saved && setEditing(false)} />;
  const content = (
    <>
      {props.mark !== "same" && (
        <span class="cell-mark" aria-hidden="true">
          {signs[props.mark]}
        </span>
      )}
      {shown}
    </>
  );
  if (!props.editable) return <span class={`cell ${props.mark}`}>{content}</span>;
  return (
    <button type="button" class={`cell ${props.mark}`} data-cell="" aria-label={`${props.label}: ${shown === "" ? "no balance" : shown}${words[props.mark]}`} onFocus={() => setEditing(true)}>
      {content}
    </button>
  );
}

/** A date as everything says it, with its year apart: on the smallest phones the year is on a line of its own. */
function DateSaid({ date }: { date: string }) {
  const said = shortDate(date);
  const year = said.lastIndexOf("\u00a0");
  if (year < 0) return <span>{said}</span>;
  return (
    <span>
      {said.slice(0, year)} <span class="date-year">{said.slice(year + 1)}</span>
    </span>
  );
}

/** The date of a row. Changing it moves every balance of the date, and the button next to it deletes them. */
function DateCell({ row, editable, actions }: { row: TableRow; editable: boolean; actions: Actions }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);
  if (!editable)
    return (
      <span class="date">
        <DateSaid date={row.date} />
      </span>
    );
  const pick = (to: string) => {
    if (!WHOLE.test(to)) return;
    const why = to === row.date ? undefined : actions.move(row, to);
    setError(why);
    if (why === undefined) setEditing(false);
  };
  return (
    <span class="date-cell">
      {editing ? (
        <input
          ref={input}
          type="date"
          aria-label={`Date of the balances of ${shortDate(row.date)}`}
          aria-invalid={error !== undefined}
          defaultValue={row.date}
          onChange={(e) => pick(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Escape" && (setError(undefined), setEditing(false))}
          onBlur={() => error === undefined && setEditing(false)}
        />
      ) : (
        <button type="button" class="date" aria-label={`${shortDate(row.date)}, change the date`} onClick={() => setEditing(true)}>
          <DateSaid date={row.date} />
        </button>
      )}
      <button type="button" class="icon-button quiet" aria-label={`Delete the balances of ${shortDate(row.date)}`} onClick={() => actions.remove(row)}>
        <Icon name="close" />
      </button>
      {error !== undefined && (
        <small class="field-error" role="alert">
          {error}
        </small>
      )}
    </span>
  );
}
