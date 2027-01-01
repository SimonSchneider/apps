import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { chores } from "../chores.ts";
import { show } from "../days.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { count, Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** How many to show at a time, as a daily chore gets hundreds every year. */
const SOME = 50;

/** Every time that one chore was done, by year. */
export function ChoreHistory({ id }: { id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [most, setMost] = useState(SOME);
  const chore = chores(store).get(id);
  if (!chore) return <Missing chore />;
  const { row, dones } = chore;
  const canEdit = store.can("editor", row.scope);
  const years = new Map<string, Row<"done">[]>();
  for (const d of dones.slice(0, most)) {
    const year = d.day.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), d]);
  }
  return (
    <Screen title="History" back={`/chores/${id}`}>
      <p class="lead">
        {row.name}: {dones.length === 0 ? "not done yet" : `done ${count(dones.length, "time")}`}.
      </p>
      {[...years].map(([year, some]) => (
        <section key={year}>
          <h2>{year}</h2>
          <ul class="rows">
            {some.map((d) => (
              <li key={d.id}>
                <span>
                  {show(d.day, { weekday: "short", day: "numeric", month: "long" })}
                  {d.name && <small>{d.name}</small>}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    class="icon-button quiet"
                    aria-label={`Remove ${show(d.day)} ${year}`}
                    onClick={() => {
                      store.remove(d);
                      toast({ text: `${show(d.day)} is removed`, action: { label: "Undo", run: () => store.restore(d) } });
                    }}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {dones.length > most && (
        <button type="button" class="wide" onClick={() => setMost(most + SOME)}>
          Show earlier
        </button>
      )}
    </Screen>
  );
}
