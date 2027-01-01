// The moment a Bill is in a currency that has no exchange rate, which is how
// things are when one is first used: nothing can be counted until there is one. It
// is fetched right here, without being asked the first time, and the way to
// type one by hand is one step away.
import { useEffect, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { DEFAULT_CURRENCY } from "../../../calc/plans/given.ts";
import { useStore } from "../../../ui/context.tsx";
import { Icon } from "../../../ui/widgets.tsx";
import { refreshRates } from "../../settings/rates.ts";
import { missingSaid } from "./list.ts";

export const CURRENCY_PLACE = "/more/currency";

/** Says which currencies have no rate, fetches them, and leads to where one is typed. Nothing while every currency has one. */
export function RateNotice({ economy, missing, can }: { economy: Row<"economy">; missing: readonly string[]; can: boolean }) {
  const store = useStore();
  const own = economy.currency || DEFAULT_CURRENCY;
  const [fetching, setFetching] = useState(false);
  const [failed, setFailed] = useState<string>();
  const wanted = missing.join(" ");
  const refresh = async () => {
    setFetching(true);
    setFailed(undefined);
    const result = await refreshRates(store, economy, own, (code) => missing.includes(code));
    setFetching(false);
    setFailed(result.failed);
  };
  // Asked once for each set of currencies. After that it is up to the person, as the reason may be one that stays.
  useEffect(() => {
    if (can && wanted !== "") void refresh();
  }, [wanted, can]);
  if (missing.length === 0) return null;
  return (
    <div class="note rate-notice" role={failed === undefined ? "status" : "alert"}>
      <Icon name="warning" />
      <div>
        <p>{missingSaid(missing, own)}</p>
        {fetching ? (
          <p>Fetching {missing.length === 1 ? "it" : "them"}…</p>
        ) : (
          <>
            {failed !== undefined && <p>It couldn’t be fetched. {failed}</p>}
            {!can && <p>Someone who can change this economy can fetch it, or type it.</p>}
            <p class="rate-ways">
              {can && (
                <button type="button" class="primary" onClick={() => void refresh()}>
                  Fetch the {missing.length === 1 ? "rate" : "rates"}
                </button>
              )}
              <Link href={CURRENCY_PLACE} class="button">
                {can ? "Type it under Currency" : "See the rates under Currency"}
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
