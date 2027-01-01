import { useEffect, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { dateOf, today } from "../../calc/day.ts";
import { DEFAULT_CURRENCY } from "../../calc/plans/given.ts";
import { useStore } from "../../ui/context.tsx";
import { AmountField, CurrencyPicker } from "../../ui/fields/index.ts";
import { shortDate } from "../../ui/format.ts";
import { Card, Screen } from "../../ui/widgets.tsx";
import { countIn, foreign, putRate, refreshRates, stale, storedRate, unfetchedSaid } from "./rates.ts";

/** The currency that the economy counts in, and what the others cost in it. */
export function Currency({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const can = store.can("editor", economy.id);
  const own = economy.currency || DEFAULT_CURRENCY;
  const [fetching, setFetching] = useState(false);
  const [failed, setFailed] = useState<{ why: string; which: string[] }>();
  const now = dateOf(today());

  const refresh = async (all: boolean) => {
    setFetching(true);
    setFailed(undefined);
    const { failed, unfetched } = await refreshRates(store, economy, own, all ? undefined : (_, stored) => stale(stored, now));
    setFetching(false);
    setFailed(failed === undefined ? undefined : { why: failed, which: unfetched });
  };
  // Rates of an earlier day are fetched again when the screen opens, and after another currency is chosen. Not those typed by hand.
  useEffect(() => {
    if (can && foreign(own).some((code) => stale(storedRate(store, economy.id, code), now))) void refresh(false);
  }, [own]);

  return (
    <Screen title="Currency" back="/more">
      <Card>
        <CurrencyPicker
          label="Default Currency"
          value={own}
          disabled={!can}
          onSave={(currency) => countIn(store, economy, own, currency)}
          hint="What every amount is in. Choosing another one converts nothing: the amounts keep their numbers, and only bills in other currencies are converted."
        />
      </Card>
      <h2>Exchange rates</h2>
      <p class="lead">What one of each other currency costs, for bills that are paid in it. They are the European Central Bank’s, fetched from frankfurter.dev, and the same on every device.</p>
      {failed !== undefined && (
        <p class="note" role="alert">
          <span>
            {unfetchedSaid(failed.which, foreign(own).length)} couldn’t be fetched. {failed.why} The ones below go on counting, and you can type them by hand.
          </span>
        </p>
      )}
      <Card>
        {foreign(own).map((code) => {
          const stored = storedRate(store, economy.id, code);
          const none = !stored || stored.rate === null;
          return (
            <AmountField
              key={code}
              label={`1 ${code} costs`}
              value={stored?.rate ?? null}
              currency={own}
              optional
              disabled={!can}
              placeholder="No rate"
              hint={none ? `Without a rate, bills in ${code} can’t be counted.` : stored.date === "" ? "Typed by hand. It stays until you fetch the rates." : `The rate of ${shortDate(stored.date)}.`}
              onSave={(rate) => {
                if (rate === null) {
                  if (stored) store.remove(stored);
                } else putRate(store, economy.id, code, rate, "");
              }}
            />
          );
        })}
      </Card>
      {can && (
        <button type="button" class="wide" disabled={fetching} onClick={() => void refresh(true)}>
          {fetching ? "Fetching…" : "Fetch the latest rates"}
        </button>
      )}
    </Screen>
  );
}
