// The accounts: what they add up to, a ring of the assets by Account Type, and
// every account with what it holds and how it went over the last year.
import { useMemo, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { goBack, Link, usePath } from "platform/ui/router.tsx";
import { dateOf, today as todayIs } from "../../calc/day.ts";
import { useHousehold } from "../../model/useHousehold.ts";
import { Ring, type RingPart } from "../../ui/charts/Ring.tsx";
import { Sparkline } from "../../ui/charts/Sparkline.tsx";
import { useCurrency, useStore } from "../../ui/context.tsx";
import { amount, dayMonth, percent, shortDate } from "../../ui/format.ts";
import { Icon, Screen } from "../../ui/widgets.tsx";
import { type Group, groupsOf, swatchOf, unplannedEvents } from "../balances/order.ts";
import { type Household, accountSpark, recordedOn, worthOf } from "../../calc/plans/index.ts";
import { Tabs } from "../balances/Tabs.tsx";
import { type Current, currentOf } from "./current.ts";
import { NewAccount } from "./NewAccount.tsx";

const NEW = "/balances/accounts/new";

/** A group's id in the ring, where the accounts without a type need one too. */
const partId = (group: Group): string => group.id || "none";

export function Accounts({ economy }: { economy: Row<"economy"> }) {
  const currency = useCurrency();
  const h = useHousehold();
  const store = useStore();
  const adding = usePath() === NEW;
  const [picked, setPicked] = useState<string | null>(null);
  const shown = useMemo(() => (h ? listOf(h) : undefined), [h]);
  if (!h || !shown) return null;
  const { book } = h;
  const can = store.can("editor", economy.id);
  const { now, groups } = shown;
  // The ring is of the Assets: of each type, what its accounts hold above zero.
  const parts: RingPart[] = groups.map(({ group, assets }) => ({ id: partId(group), name: group.name, value: assets, paint: group.paint })).filter((part) => part.value > 0);
  const only = groups.find(({ group }) => partId(group) === picked);
  const add = can && (
    <Link href={NEW} class="icon-button" aria-label="Add an account">
      <Icon name="plus" />
    </Link>
  );
  return (
    <Screen title="Balances" roomy action={add}>
      <Tabs />
      {book.account.length === 0 ? (
        <div class="empty">
          <p>There are no accounts yet. Add the first one, and record what it holds.</p>
          {can && (
            <Link href={NEW} class="button primary">
              Add an account
            </Link>
          )}
        </div>
      ) : (
        <div class="accounts">
          <section class="card accounts-worth" aria-label="Net worth">
            <div class="accounts-sums">
              <h2>Net worth</h2>
              <p class="figure amount">{amount(now.worth.total, currency)}</p>
              <dl class="facts">
                <dt>Assets</dt>
                <dd class="amount">{amount(now.worth.assets, currency)}</dd>
                <dt>Liabilities</dt>
                <dd class="amount">{amount(now.worth.liabilities, currency)}</dd>
              </dl>
              {now.error !== undefined && (
                <p class="field-error" role="alert">
                  The balances couldn’t be added up: {now.error}
                </p>
              )}
            </div>
            {parts.length > 0 && <Ring label="Assets" parts={parts} selected={picked} onSelect={setPicked} currency={currency} />}
          </section>
          <div class="accounts-list">
            {only && (
              <p class="only">
                Only {only.group.name}.{" "}
                <button type="button" class="text-button" onClick={() => setPicked(null)}>
                  Show every account
                </button>
              </p>
            )}
            {(only ? [only] : groups).map(({ group, rows, total }) => (
              <section key={group.id} class="card account-group" aria-label={group.name}>
                <h2>
                  <span {...swatchOf(group)} /> {group.name}
                  <span class="amount">{amount(total, currency)}</span>
                </h2>
                <ul>
                  {rows.map((row) => (
                    <AccountRow key={row.current.account.id} row={row} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
      {adding && can && <NewAccount economy={economy} onClose={() => goBack("/balances/accounts")} />}
    </Screen>
  );
}

interface Listed {
  current: Current;
  /** What says more about it under its name. */
  facts: string[];
  spark: ReturnType<typeof accountSpark>;
}

interface ListedGroup {
  group: Group;
  rows: Listed[];
  total: number;
  assets: number;
}

function listOf(h: Household): { now: ReturnType<typeof currentOf>; groups: ListedGroup[] } {
  const { book, today } = h;
  const now = currentOf(h);
  const current = new Map(now.accounts.map((c) => [c.account.id, c]));
  const unplanned = unplannedEvents(book);
  const events = new Map(book.event.map((event) => [event.id, event]));
  const groups = groupsOf(book).map((group): ListedGroup => {
    const rows = group.accounts.map((account): Listed => {
      const c = current.get(account.id) ?? { account, balance: undefined, date: undefined, byRound: false, growth: undefined };
      const facts: string[] = [];
      if (account.startup) facts.push("Startup shares");
      if (account.isk) facts.push("ISK");
      if (c.growth) facts.push(`${c.growth.uncertain ? "about " : ""}${percent(c.growth.rate, 1)} a year`);
      if (account.event !== null && unplanned.has(account.event)) facts.push(`if ${events.get(account.event)?.name || "an Event"} happens`);
      return { current: c, facts, spark: accountSpark(recordedOn(book, account.id), today) };
    });
    const { total, assets } = worthOf(rows.map((row) => row.current.balance));
    return { group, rows, total, assets };
  });
  return { now, groups };
}

/** A date of this year without the year, which every row would repeat. */
const when = (date: string): string => (date.slice(0, 4) === dateOf(todayIs()).slice(0, 4) ? dayMonth(date) : shortDate(date));

function AccountRow({ row }: { row: Listed }) {
  const currency = useCurrency();
  const { account, balance, date } = row.current;
  return (
    <li>
      <Link href={`/balances/accounts/${account.id}`} class="account-row">
        <span class="account-who">
          <span class="account-name">{account.name || "No name"}</span>
          {row.facts.length > 0 && <small>{row.facts.join(" · ")}</small>}
        </span>
        <Sparkline points={row.spark} width={64} height={28} />
        <span class="account-holds">
          <span class="amount">{balance === undefined ? "–" : amount(balance, currency)}</span>
          <small>{date === undefined ? (account.startup ? "No round yet" : "No balance yet") : when(date)}</small>
        </span>
      </Link>
    </li>
  );
}
