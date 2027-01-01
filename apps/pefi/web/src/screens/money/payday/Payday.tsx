// Payday: everything to do on the day money comes in, on one screen. First
// what to move between the accounts, and then what every account holds, which
// is Balances' own check-in: a balance is what an account held after its day's
// transfers, and the forecast goes on from the day after.
// It is made for a phone held next to a bank's app: each move has its amount
// large, a button that copies it, and a tick for when it is made. pefigo's
// Transfer Calculator shows its result only after an amount was typed. This
// always shows one.
import { useMemo, useRef } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link, navigate, useSearch } from "platform/ui/router.tsx";
import { type Day, dateOf, parseDate } from "../../../calc/day.ts";
import { type Household, type Payday as Result, type PaydayTransfer, chargedDay, payday, startSkipped, suggestedBalances } from "../../../calc/plans/index.ts";
import { answer, useHousehold } from "../../../model/useHousehold.ts";
import { useApp, useCurrency } from "../../../ui/context.tsx";
import { DayPicker, WHOLE_DATE } from "../../../ui/DayPicker.tsx";
import { AmountField } from "../../../ui/fields/index.ts";
import { amount, num, percent, shortDate, signedAmount } from "../../../ui/format.ts";
import { Icon, Screen, count } from "../../../ui/widgets.tsx";
import { CheckInDay } from "../../balances/CheckIn.tsx";
import { moneyPlace, sourceHref } from "../links.ts";
import { Unworked } from "../parts.tsx";
import { routeSaid } from "../transfers/said.ts";
import { type Keeping, type Kept, moveKey, useKept } from "./kept.ts";

const HERE = "/money/payday";

/** The day in the address, if it has one that is a day. */
function asked(search: string): Day | undefined {
  const date = new URLSearchParams(search).get("day");
  if (date === null || !WHOLE_DATE.test(date)) return undefined;
  try {
    return parseDate(date);
  } catch {
    return undefined;
  }
}

export function Payday({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const app = useApp();
  const search = useSearch();
  const day = asked(search) ?? h?.today;
  const date = day === undefined ? "" : dateOf(day);
  const [kept, keeping] = useKept(economy.id, date);
  const balances = useRef<HTMLElement>(null);
  const transfers = useRef<HTMLElement>(null);
  const result = useMemo(() => (h && day !== undefined ? answer(() => payday(h, day, kept.entered)) : undefined), [h, day, kept]);
  const suggested = useMemo(() => (h && day !== undefined ? answer(() => suggestedBalances(h, day, kept.entered)).value : undefined), [h, day, kept]);
  if (!h || day === undefined || !result) return null;
  const skipped = answer(() => startSkipped(h, day)).value;
  // The day is in the address, so that it stays when the page is loaded again. Today has none.
  const go = (to: Day) => navigate(to === h.today ? HERE : `${HERE}?day=${dateOf(to)}`, { replace: true });
  const step = (by: 1 | -1) => {
    const found = answer(() => chargedDay(h, day, by));
    if (found.value !== undefined) go(found.value);
    else app.toast({ text: found.error ?? `No transfer is charged in the two years ${by > 0 ? "after" : "before"} this day.` });
  };
  const names = new Map(h.book.account.map((a) => [a.id, a.name]));
  const name = (id: string) => names.get(id) || "An account without a name";
  const copy = (value: number) =>
    navigator.clipboard.writeText(String(value)).then(
      () => app.toast({ text: `Copied ${value}` }),
      () => app.toast({ text: "Couldn’t copy. Select the amount instead." }),
    );
  return (
    <Screen title="Payday" back="/money" roomy>
      <DayPicker
        class="payday-day"
        date={date}
        today={dateOf(h.today)}
        onPick={(picked) => go(parseDate(picked))}
        steps={{ before: "The day with transfers before", after: "The day with transfers after", onStep: step }}
      />
      {day !== h.today && (
        <p class="payday-today">
          <button type="button" class="text-button" onClick={() => go(h.today)}>
            Back to today
          </button>
        </p>
      )}
      {result.value?.transfers.length === 0 ? (
        <Nothing h={h} day={day} onGo={go} />
      ) : (
        <>
          {/* On a phone one is below the other, and there may be many accounts. */}
          <div class="payday-parts" role="group" aria-label="Go to">
            <button type="button" onClick={() => transfers.current?.scrollIntoView()}>
              1. Transfers
            </button>
            <button type="button" onClick={() => balances.current?.scrollIntoView()}>
              2. Balances
            </button>
          </div>
          <div class="payday">
            <section ref={transfers} aria-labelledby="payday-transfers">
              <h2 id="payday-transfers" class="payday-part">
                1. Make the transfers
              </h2>
              {result.error !== undefined ? (
                <Unworked what={{ name: "The day’s transfers", several: true }} error={result.error} />
              ) : (
                <Day result={result.value} kept={kept} keeping={keeping} name={name} onCopy={copy} />
              )}
            </section>
            <section ref={balances} aria-labelledby="payday-balances">
              <h2 id="payday-balances" class="payday-part">
                2. Record balances
              </h2>
              <p class="hint">What each account holds once the day’s transfers are made, so also what you moved for bills and cards to come. The forecast goes on from the day after.</p>
              {skipped !== undefined && (
                <p class="note">
                  <Icon name="warning" />
                  <span>
                    The forecast will start on {shortDate(skipped)} with these balances, as <Link href="/more/forecast">its settings</Link> say which days it may start on. What happens before that is left out.
                  </span>
                </p>
              )}
              <CheckInDay economy={economy} date={date} suggested={suggested} />
            </section>
          </div>
        </>
      )}
    </Screen>
  );
}

/** A day without transfers leads on to the next one that has some. */
function Nothing({ h, day, onGo }: { h: Household; day: Day; onGo: (day: Day) => void }) {
  const next = useMemo(() => answer(() => chargedDay(h, day, 1)).value, [h, day]);
  return (
    <div class="empty">
      <p>No transfer is charged on this day, so there is nothing to move.</p>
      {next !== undefined && (
        <button type="button" class="primary" onClick={() => onGo(next)}>
          Go to {shortDate(dateOf(next))}
        </button>
      )}
    </div>
  );
}

interface DayProps {
  result: Result;
  kept: Kept;
  keeping: Keeping;
  name: (accountId: string) => string;
  onCopy: (amount: number) => void;
}

function Day({ result, kept, keeping, name, onCopy }: DayProps) {
  const currency = useCurrency();
  const typed = result.transfers.filter((t) => t.kind === "typed");
  const waiting = typed.filter((t) => t.entered === undefined).length;
  const made = result.moves.filter((move) => kept.done.includes(moveKey(move))).length;
  return (
    <>
      {typed.length > 0 && (
        <section class="card payday-typed" aria-label="Amounts to type in">
          <h2>Amounts to type in</h2>
          <p class="hint">These aren’t known for certain. Until you type what they really are, they count as expected.</p>
          {typed.map((t) => (
            <AmountField
              key={t.id}
              label={t.name || "No name"}
              value={t.entered ?? null}
              optional
              placeholder={`${num(t.expected)} expected`}
              onSave={(value: number | null) => keeping.enter(t.id, value ?? undefined)}
              hint={routeSaid(t.from, t.to, name)}
            />
          ))}
        </section>
      )}

      <section class="card payday-moves" aria-label="To move">
        <h2>
          <span>To move between your accounts</span>
          {result.moves.length > 0 && <small>{made === result.moves.length ? "All done" : `${made} of ${result.moves.length} done`}</small>}
        </h2>
        {result.moves.length === 0 ? (
          <p class="hint">Nothing: no money goes from one of your accounts to another on this day.</p>
        ) : (
          <ul>
            {result.moves.map((move) => {
              const id = moveKey(move);
              const done = kept.done.includes(id);
              return (
                <li key={id} class={done ? "done" : undefined}>
                  <p class="payday-route">
                    <span>{name(move.from)}</span>
                    <span aria-hidden="true"> → </span>
                    <span class="sr-only">to </span>
                    <span>{name(move.to)}</span>
                  </p>
                  <p class="payday-amount amount">{amount(move.amount, currency)}</p>
                  <div class="payday-actions">
                    <button type="button" onClick={() => onCopy(move.amount)} aria-label={`Copy ${move.amount}`}>
                      Copy
                    </button>
                    <label class="payday-done">
                      <input type="checkbox" checked={done} onChange={(e) => keeping.tick(id, e.currentTarget.checked)} />
                      Done
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {waiting > 0 && result.moves.length > 0 && (
          <p class="note">
            <Icon name="warning" />
            <span>Worked out with what is expected for {count(waiting, "amount")} that {waiting === 1 ? "isn’t" : "aren’t"} typed in yet.</span>
          </p>
        )}
        {result.incomplete && (
          <p class="note">
            <Icon name="warning" />
            <span>A transfer is left out, as what it moves isn’t one number: it goes into an account with an upper limit that the balance or the amount leaves uncertain.</span>
          </p>
        )}
      </section>

      {result.accounts.length > 0 && (
        <section class="card" aria-label="Each account">
          <h2>Each account, on this day</h2>
          <table class="figures payday-accounts">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">In</th>
                <th scope="col">Out</th>
              </tr>
            </thead>
            <tbody>
              {result.accounts.map((account) => (
                <tr key={account.id}>
                  <th scope="row">{name(account.id)}</th>
                  <td class={account.in !== 0 ? "up" : "none"}>{account.in !== 0 ? signedAmount(account.in, currency) : "–"}</td>
                  <td class={account.out !== 0 ? "down" : "none"}>{account.out !== 0 ? signedAmount(0 - account.out, currency) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section class="card payday-charged" aria-label="Transfers of the day">
        <h2>The day’s transfers, in the order they are made</h2>
        <ol>
          {result.transfers.map((t) => (
            <li key={t.id}>
              <ChargedRow transfer={t} name={name} />
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

/** How a transfer's amount of the day is known, in a word or two. */
function knownBy(t: PaydayTransfer, name: (accountId: string) => string): string | undefined {
  if (t.amount === null) return "not one number";
  if (t.kind === "percent") return `${percent(t.percent, 2)} of what ${t.from === null ? "nothing" : name(t.from)} holds`;
  if (t.kind === "typed") return t.entered === undefined ? "expected" : "typed in";
  return undefined;
}

function ChargedRow({ transfer: t, name }: { transfer: PaydayTransfer; name: (accountId: string) => string }) {
  const currency = useCurrency();
  const how = knownBy(t, name);
  const href = t.source ? sourceHref(t.source) : moneyPlace.transfer(t.id);
  const inside = (
    <>
      <span class="payday-what">
        <span>{t.name || "No name"}</span>
        <small>
          {routeSaid(t.from, t.to, name)}
          {how !== undefined && ` · ${how}`}
        </small>
      </span>
      <span class="amount">{t.amount === null ? "–" : amount(t.amount, currency)}</span>
      <Icon name="next" />
    </>
  );
  return href !== undefined ? (
    <Link href={href} class="payday-transfer">
      {inside}
    </Link>
  ) : (
    <div class="payday-transfer">{inside}</div>
  );
}
