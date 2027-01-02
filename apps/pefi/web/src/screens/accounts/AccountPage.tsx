// One account: what it is, how it grows, what it held, and what uses it.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { goUp, Link, match, usePath, useSearch } from "platform/ui/router.tsx";
import type { Household } from "../../calc/plans/index.ts";
import { useHousehold } from "../../model/useHousehold.ts";
import { maxLength } from "../../schema.ts";
import { useApp, useCurrency } from "../../ui/context.tsx";
import { alsoRemoved, deleteWithUndo, make, makeWithUndo, moving, toOrdinary } from "../../ui/edit.ts";
import { AccountPicker, AccountTypePicker, AmountField, CategoryPicker, ChoiceField, EventPicker, PatternField, Switch, TextField, UNCATEGORIZED, useFields } from "../../ui/fields/index.ts";
import { amount, percent, shortDate } from "../../ui/format.ts";
import { Card, Confirm, Icon, Screen } from "../../ui/widgets.tsx";
import { useHidden } from "../balances/hidden.ts";
import { unplannedEvents } from "../balances/order.ts";
import { STARTUP_DEFAULTS, eventError, payoutError } from "./checks.ts";
import { currentOf } from "./current.ts";
import { Growth } from "./Growth.tsx";
import { History } from "./History.tsx";
import { kindHints, kinds } from "./NewAccount.tsx";
import { RoundsSharesOptions, StartupHolding, StartupSettings } from "./StartupShares.tsx";
import { usesOf } from "./uses.ts";
import { aboveEntry } from "../../ui/above.ts";

/** Where Back leads: where the account was opened from. */
const cameFrom: Record<string, string> = { "?from=checkin": "/balances", "?from=table": "/balances/table" };

export function AccountPage({ economy }: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const id = match("/balances/accounts/:id", usePath())?.["id"];
  const back = aboveEntry(cameFrom[useSearch()] ?? "/balances/accounts");
  if (!h) return null;
  const account = h.book.account.find((a) => a.id === id);
  if (!account) {
    return (
      <Screen title="Account" back={back}>
        <div class="empty">
          <p>This account isn’t here. It may have been deleted.</p>
          <Link href="/balances/accounts" class="button">
            Every account
          </Link>
        </div>
      </Screen>
    );
  }
  return <Page economy={economy} household={h} account={account} back={back} />;
}

function Page({ economy, household, account, back }: { economy: Row<"economy">; household: Household; account: Row<"account">; back: string }) {
  const { book } = household;
  const app = useApp();
  const currency = useCurrency();
  const f = useFields(account);
  const [hidden, hide] = useHidden(economy.id);
  const now = currentOf(household);
  const current = now.accounts.find((c) => c.account.id === account.id);
  const type = book.accountType.find((t) => t.id === account.accountType);
  const event = book.event.find((e) => e.id === account.event);
  const unplanned = account.event !== null && unplannedEvents(book).has(account.event);
  // Shares with a balance of their own are worth that balance, as in pefigo, and not what their rounds say.
  const recorded = account.startup && current?.date !== undefined && !current.byRound;
  const uses = usesOf(book, account.id);
  const remove = () => {
    deleteWithUndo(app, book, account, account.name || "The account");
    goUp(back);
  };
  // Shares that become money lose their rounds, share changes and options: with any of them, that is asked first.
  const [asking, setAsking] = useState(false);
  const goes = account.startup ? alsoRemoved(toOrdinary(book, account), []) : "";
  const holdMoney = () => {
    const step = toOrdinary(book, account);
    if (goes === "") make(app.store, step);
    else makeWithUndo(app, step, `${account.name || "The account"} holds money now, without its ${goes}`);
    setAsking(false);
  };
  return (
    <Screen title={account.name || "Account"} back={back} roomy>
      <div class="account-page">
        <div class="account-main">
          <section class="card account-now" aria-label="Now">
            <h2>{account.startup && !recorded ? "Worth today" : "Latest balance"}</h2>
            <p class="figure amount">{current?.balance === undefined ? "–" : amount(current.balance, currency)}</p>
            <p class="hint">
              {current?.date === undefined
                ? account.startup
                  ? "No investment round values it yet."
                  : "No balance yet."
                : current.byRound
                  ? `By the round of ${shortDate(current.date)}`
                  : `On ${shortDate(current.date)}${recorded ? " · a recorded balance, which counts instead of the rounds" : ""}`}
              {current?.growth && ` · grows by ${current.growth.uncertain ? "about " : ""}${percent(current.growth.rate, 1)} a year`}
              {unplanned && ` · counts only if ${event?.name || "its Event"} happens`}
            </p>
            {account.startup && <StartupHolding shares={now.shares.get(account.id)} />}
            {now.error !== undefined && (
              <p class="field-error" role="alert">
                {now.error}
              </p>
            )}
          </section>

          {!account.startup && (
            <Card title="Balances">
              <History book={book} account={account} can={f.can} color={type?.color || null} />
            </Card>
          )}

          {account.startup ? (
            <RoundsSharesOptions
              account={account}
              counts={{
                rounds: book.round.filter((r) => r.account === account.id).length,
                changes: book.shareChange.filter((c) => c.account === account.id).length,
                options: book.option.filter((o) => o.account === account.id).length,
              }}
            />
          ) : (
            <Card title="Growth">
              <Growth book={book} account={account} can={f.can} />
            </Card>
          )}
        </div>

        <div class="account-side">
          <Card title="About">
            <TextField label="Name" {...f.field("name")} maxLength={maxLength.account.name} required />
            <AccountTypePicker label="Account type" {...f.field("accountType")} none={UNCATEGORIZED} />
            <ChoiceField
              label="What it holds"
              value={account.startup ? "shares" : "money"}
              disabled={!f.can}
              options={kinds}
              hint={kindHints[account.startup ? "shares" : "money"]}
              // As pefigo: an account that stops being Startup Shares loses their settings, and one that becomes it starts from the usual ones.
              onSave={(holds) => (holds === "shares" ? f.save({ startup: true, ...STARTUP_DEFAULTS }) : goes === "" ? holdMoney() : setAsking(true))}
            />
            {account.startup ? (
              <StartupSettings account={account} />
            ) : (
              <>
                <Switch label="ISK" {...f.field("isk")} hint="An investeringssparkonto: a forecast takes its yearly tax from it." />
                <AmountField label="Upper limit" {...f.field("upperLimit")} optional placeholder="None" hint="Transfers into it stop where it would go above this." />
                <PatternField
                  label="Pays its growth out"
                  {...f.field("payoutPattern")}
                  recurring
                  optional
                  // Never takes the account it paid to with it, which can't be without the days.
                  check={(days) => (days === "" ? undefined : payoutError(days, account.payoutTo))}
                  onSave={(days) => f.save(days === "" ? { payoutPattern: "", payoutTo: null } : { payoutPattern: days })}
                  hint="On these days, what it grew by since the last time is paid out. Otherwise it stays and grows on."
                />
                {account.payoutPattern !== "" && (
                  <AccountPicker label="Pays out to" {...f.field("payoutTo")} none="This account" only={(other) => other.id !== account.id && !other.startup} />
                )}
                <CategoryPicker label="Budget category" {...f.field("category")} hint="Puts its interest in the budget." />
              </>
            )}
            <EventPicker
              label="Event"
              value={account.event}
              disabled={!f.can}
              check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
              onSave={(to) => make(app.store, moving(book, account, book.event.find((e) => e.id === to)))}
              hint="In an Event, the account is there only if the Event happens."
            />
          </Card>

          <Card title="Used by">
            {uses.length === 0 ? (
              <p class="hint">No transfer, salary or bill uses it.</p>
            ) : (
              <ul class="uses" aria-label="Used by">
                {uses.map((use) => (
                  <li key={`${use.id} ${use.how}`}>
                    <Link href={use.href} class="row-link">
                      <span>
                        {use.name}
                        <small>
                          {use.what}, {use.how}
                        </small>
                      </span>
                      <Icon name="next" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <section class="card account-end" aria-label="More">
            {!account.startup && (
              <Switch
                label="In the check-in"
                value={!hidden.has(account.id) && !unplanned}
                disabled={unplanned}
                onSave={(shown) => hide(account.id, !shown)}
                hint={unplanned ? "Out of the way, as its Event isn’t planned." : "On this device. Turn it off for an account that is closed."}
              />
            )}
            {f.can && (
              <button type="button" class="danger wide" onClick={remove}>
                Delete the account
              </button>
            )}
          </section>
        </div>
      </div>
      {asking && (
        <Confirm
          title={`Change ${account.name || "the account"} to one that holds money?`}
          text={`Its ${goes} will be removed: only a Startup Share account has them. You can undo it right after.`}
          action="Change and remove them"
          onConfirm={holdMoney}
          onClose={() => setAsking(false)}
        />
      )}
    </Screen>
  );
}
