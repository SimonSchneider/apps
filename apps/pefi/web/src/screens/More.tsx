import type { Row } from "platform/sync/store.ts";
import { economies } from "../model/economy.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Card, count, RowLink, Screen } from "../ui/widgets.tsx";
import { ExportFileRow } from "./settings/ExportFile.tsx";

/**
 * What an economy is set up with, each on a screen of its own. One without an
 * address isn't built yet, and says so.
 */
const settings: { name: string; text: string; href?: string }[] = [
  { name: "Account types", text: "The groups that accounts are in, and their colors", href: "/more/account-types" },
  { name: "Categories", text: "What the budget is divided into", href: "/more/categories" },
  { name: "Special Dates", text: "Days to see in the charts, and where the forecast ends", href: "/more/special-dates" },
  { name: "Yearly parameters", text: "Prisbasbelopp, inkomstbasbelopp and the ISK rates of each year", href: "/more/yearly-parameters" },
  { name: "Currency", text: "The currency of the economy, and exchange rates for bills in others", href: "/more/currency" },
  { name: "Forecast settings", text: "How many samples, and which days are worked out", href: "/more/forecast" },
  { name: "Export", text: "How a program fetches everything as a file", href: "/more/export" },
];

/** Everything that isn't looked at every day: who takes part, the account, moving data in and out, and the settings. */
export function More({ economy }: { economy: Row<"economy"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const all = economies(store).length;
  const members = store.scope(economy.id)?.members ?? 1;
  return (
    <Screen title="More">
      <Card title={economy.name}>
        <ul class="rows">
          <RowLink href="/more/sharing" name="Sharing" text={status === "local" ? "Only on this device" : members > 1 ? `${count(members, "person", "people")} take part` : "Only you"} />
          <RowLink href="/more/economies" name="Economies" text={all > 1 ? `Switch between your ${all} economies, or start another` : "Start another one"} />
          {store.can("editor", economy.id) && <RowLink href="/more/import" name="Import from pefigo" text="Bring over an export, or a newer one" />}
          <ExportFileRow economy={economy} />
        </ul>
      </Card>
      <Card title="You">
        <ul class="rows">
          <RowLink href="/account" name="Account" text={status === "local" || !user ? "Sign in to sync and to share" : user.name} />
        </ul>
      </Card>
      <Card title="Settings">
        <ul class="rows">
          {settings.map((s) =>
            s.href ? (
              <RowLink key={s.name} href={s.href} name={s.name} text={s.text} />
            ) : (
              <li key={s.name}>
                <span>
                  {s.name}
                  <small>{s.text}</small>
                </span>
                <span class="hint">Not built yet</span>
              </li>
            ),
          )}
        </ul>
      </Card>
    </Screen>
  );
}
