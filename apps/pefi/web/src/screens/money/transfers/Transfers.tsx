// The Transfer Templates: pefigo's list, in its order. Rows that recur alike
// stand under their recurrence in words. A group, such as a Bill account with
// its Bills or the amounts a transfer had over time, opens to its members.
import { useMemo, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { goBack, keep, kept, Link, usePath } from "platform/ui/router.tsx";
import { answer, useHousehold } from "../../../model/useHousehold.ts";
import { painted } from "../../../ui/charts/colors.ts";
import { useCurrency, useStore } from "../../../ui/context.tsx";
import { amount, shortDate, signedAmount } from "../../../ui/format.ts";
import { Icon, Screen, count } from "../../../ui/widgets.tsx";
import { Month, Unworked } from "../parts.tsx";
import { type LeftOutLine, type Line, type StoredSection, type UnavailableLine, listOf, stateNames, storedOf } from "./list.ts";
import { NewTransfer } from "./NewTransfer.tsx";

const LIST = "/money/transfers";
const NEW = "/money/transfers/new";

export function Transfers({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const store = useStore();
  const adding = usePath() === NEW;
  const listed = useMemo(() => h && answer(() => listOf(h)), [h]);
  const stored = useMemo(() => (h && listed?.error !== undefined ? storedOf(h.book) : undefined), [h, listed]);
  // The groups that are open, which coming back from one of their members finds as they were.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(Array.isArray(kept()) ? (kept() as string[]) : []));
  if (!h || !listed) return null;
  const can = store.can("editor", economy.id);
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
    keep([...next]);
  };
  const add = can && (
    <Link href={NEW} class="icon-button" aria-label="Add a transfer">
      <Icon name="plus" />
    </Link>
  );
  const list = listed.value;
  return (
    <Screen title="Transfers" back="/money" roomy action={add}>
      {listed.error !== undefined ? (
        <>
          <Unworked what={{ name: "The transfers", several: true }} error={listed.error} />
          <Stored sections={stored ?? []} />
        </>
      ) : list!.sections.length === 0 && list!.leftOut.length === 0 && list!.unavailable.length === 0 ? (
        <div class="empty">
          <p>There are no transfers yet. A transfer moves money on the days of its recurrence: into an account as income, out of one as an expense, or from one to another.</p>
          {can && (
            <Link href={NEW} class="button primary">
              Add a transfer
            </Link>
          )}
        </div>
      ) : (
        <div class="transfers">
          <Month income={list!.monthlyIncome} expenses={list!.monthlyExpenses} left={list!.monthlyLeft}>
            <dt>Transfers</dt>
            <dd class="amount">{list!.count}</dd>
          </Month>
          <div class="transfer-list">
            {list!.sections.map((section, i) => (
              <section key={`${i} ${section.heading}`} class="card transfer-section" aria-label={section.heading}>
                <h2>{section.heading}</h2>
                <ul>
                  {section.lines.map((line) => (
                    <LineRow key={line.id} line={line} open={open} onToggle={toggle} />
                  ))}
                </ul>
              </section>
            ))}
            {(list!.leftOut.length > 0 || list!.unavailable.length > 0) && <LeftOut lines={list!.leftOut} unavailable={list!.unavailable} />}
          </div>
        </div>
      )}
      {adding && can && <NewTransfer economy={economy} book={h.book} onClose={() => goBack(LIST)} />}
    </Screen>
  );
}

/**
 * What a row does to the accounts together: income adds its amount and an
 * expense takes it, and a move between two of them does neither. A share of
 * an account that is below zero is an amount below zero, as in pefigo, so an
 * expense can add.
 */
function moved(line: Line, currency: string | undefined): { text: string; class: string } {
  if (line.direction === "move") return { text: amount(line.amount, currency), class: "" };
  const change = line.direction === "income" ? line.amount : 0 - line.amount;
  return { text: signedAmount(change, currency), class: change > 0 ? " up" : change < 0 ? " down" : "" };
}

/** What a group is made by, for the link to it. */
const sourceNames = { salary: "the Salary", bill: "the Bill account" } as const;

function LineRow({ line, open, onToggle }: { line: Line; open: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const currency = useCurrency();
  const group = line.members.length > 0;
  const isOpen = open.has(line.id);
  const facts: string[] = [];
  // One that is charged once says its day once: "Starts 2 Aug 2027" has it already.
  if (line.once !== undefined && !line.when?.endsWith(shortDate(line.once))) facts.push(shortDate(line.once));
  if (line.when !== undefined) facts.push(line.when);
  if (line.priority !== 0) facts.push(`Priority ${line.priority}`);
  if (group) facts.push(count(line.members.length, line.id.startsWith("bill-account-") ? "bill" : "part"));
  const does = moved(line, currency);
  const inside = (
    <>
      <span class="transfer-who">
        <span class="transfer-name">
          <span class={`transfer-state ${line.state}`} aria-hidden="true" />
          <span>{line.name}</span>
          {line.state !== "active" ? <span class="mark">{stateNames[line.state]}</span> : <span class="sr-only">{stateNames[line.state]}</span>}
        </span>
        <small class="transfer-route">{line.route}</small>
        {(facts.length > 0 || line.source || line.event || line.category) && (
          <small class="transfer-facts">
            {line.source && <span class="mark">{line.source === "salary" ? "Salary" : line.id.startsWith("bill-account-") ? "Bill account" : "Bill"}</span>}
            {line.event && <span class="mark">{line.event}</span>}
            {line.category && (
              <span class="transfer-category">
                <span {...painted(line.category.paint, "swatch")} /> {line.category.name}
              </span>
            )}
            {facts.length > 0 && <span>{facts.join(" · ")}</span>}
          </small>
        )}
      </span>
      <span class="transfer-moves">
        <span class={`amount${does.class}`}>{does.text}</span>
        {line.configured !== undefined && <small class="amount">{line.configured}</small>}
      </span>
      <Icon name="next" />
    </>
  );
  return (
    <li>
      {group ? (
        <button type="button" class="transfer-row" aria-expanded={isOpen} onClick={() => onToggle(line.id)}>
          {inside}
        </button>
      ) : line.href !== undefined ? (
        <Link href={line.href} class="transfer-row">
          {inside}
        </Link>
      ) : (
        <div class="transfer-row">{inside}</div>
      )}
      {group && isOpen && (
        <ul class="transfer-members" aria-label={`Parts of ${line.name}`}>
          {line.href !== undefined && line.source && (
            <li>
              <Link href={line.href} class="transfer-source">
                Open {sourceNames[line.source]} {line.name}
                <Icon name="next" />
              </Link>
            </li>
          )}
          {line.members.map((member) => (
            <LineRow key={member.id} line={member} open={open} onToggle={onToggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** What is stored, without amounts, while the list can't be worked out: the way to the one that is wrong stays open. */
function Stored({ sections }: { sections: StoredSection[] }) {
  if (sections.length === 0) return null;
  return (
    <div class="transfer-list">
      <p class="hint">Here is what is stored, without amounts, until they can be worked out.</p>
      {sections.map((section) => (
        <section key={section.heading} class="card transfer-section" aria-label={section.heading}>
          <h2>{section.heading}</h2>
          <ul>
            {section.lines.map((line) => (
              <li key={line.id}>
                <Link href={line.href} class="transfer-row">
                  <span class="transfer-who">
                    <span class="transfer-name">
                      <span>{line.name}</span>
                      {line.disabled && <span class="mark">{stateNames.disabled}</span>}
                    </span>
                    <small class="transfer-route">{line.route}</small>
                    <small class="transfer-facts">
                      {line.event && <span class="mark">{line.event}</span>}
                      <span>{line.when}</span>
                    </small>
                  </span>
                  <Icon name="next" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** pefigo's "Left out of the Baseline": what the Events that aren't planned would add, which counts in nothing. */
function LeftOut({ lines, unavailable }: { lines: LeftOutLine[]; unavailable: UnavailableLine[] }) {
  return (
    <section class="card transfer-section transfer-left-out" aria-label="Left out of the Baseline">
      <h2>Left out of the Baseline</h2>
      <p class="hint">What the Events that aren’t planned would add. None of it counts in the numbers above, in the budget or in a forecast.</p>
      <ul>
        {lines.map((line) => {
          const inside = (
            <>
              <span class="transfer-who">
                <span class="transfer-name">{line.name}</span>
                <small class="transfer-route">{line.route}</small>
                <small class="transfer-facts">
                  <span class="mark left-out">{line.why}</span>
                </small>
              </span>
              <span class="transfer-moves">
                <small>{line.does}</small>
              </span>
              <Icon name="next" />
            </>
          );
          return (
            <li key={line.id}>
              {line.href !== undefined ? (
                <Link href={line.href} class="transfer-row">
                  {inside}
                </Link>
              ) : (
                <div class="transfer-row">{inside}</div>
              )}
            </li>
          );
        })}
        {unavailable.map((u, i) => {
          const inside = (
            <>
              <span class="transfer-who">
                <span class="transfer-name">{u.name}</span>
                <small class="transfer-route">{u.what}</small>
                <small class="transfer-facts field-error">Unavailable: {u.reason}</small>
              </span>
              <Icon name="next" />
            </>
          );
          return (
            <li key={`unavailable ${i}`}>
              {u.href !== undefined ? (
                <Link href={u.href} class="transfer-row">
                  {inside}
                </Link>
              ) : (
                <div class="transfer-row">{inside}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
