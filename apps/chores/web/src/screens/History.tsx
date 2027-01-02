import { useState } from "preact/hooks";
import { keep, kept, Link } from "platform/ui/router.tsx";
import { chores } from "../chores.ts";
import { add, toNumber, weekday, within } from "platform/days.ts";
import { near, show } from "../say.ts";
import { useStore } from "../ui/context.tsx";
import { useToday } from "platform/ui/today.ts";
import { count, Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** A calendar of how much was done each day, and by whom. */
export function History(props: { list?: string }) {
  const store = useStore();
  const now = useToday();
  // The day that was chosen is there again after a look at a chore.
  const [day, choose] = useState(() => {
    const was = kept();
    return typeof was === "string" && /^\d{4}-\d\d-\d\d$/.test(was) && was <= now ? was : now;
  });
  const [month, setMonth] = useState(day.slice(0, 7));
  const setDay = (to: string) => {
    choose(to);
    keep(to);
  };
  const list = props.list ? store.get("list", props.list) : undefined;
  if (props.list && !list) return <Missing list />;

  const all = chores(store);
  const byDay = new Map<string, { id: string; chore: string; name: string; by: string }[]>();
  for (const { row, dones } of all.values()) {
    if (list && row.scope !== list.id) continue;
    for (const d of dones) {
      const same = byDay.get(d.day);
      const entry = { id: d.id, chore: row.id, name: row.name, by: d.name };
      if (same) same.push(entry);
      else byDay.set(d.day, [entry]);
    }
  }
  const most = Math.max(1, ...[...byDay.values()].map((d) => d.length));
  const [year, number] = month.split("-").map(Number) as [number, number];
  const first = `${month}-01`;
  const days = Array.from({ length: toNumber(within(year, number, 31)) - toNumber(first) + 1 }, (_, i) => add(first, i));
  const total = days.reduce((sum, d) => sum + (byDay.get(d)?.length ?? 0), 0);
  const go = (to: string) => {
    setMonth(to.slice(0, 7));
    setDay(to.slice(0, 7) === now.slice(0, 7) ? now : to);
  };
  const done = (byDay.get(day) ?? []).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Screen title={list ? `History of ${list.name}` : "History"} back={list ? `/lists/${list.id}` : "/"}>
      <div class="month">
        <button type="button" class="icon-button" aria-label="Earlier" onClick={() => go(add(first, -1).slice(0, 8) + "01")}>
          <Icon name="back" />
        </button>
        <h2>
          {show(first, { month: "long", year: "numeric" })}
          <small>{count(total, "time")} done</small>
        </h2>
        <button type="button" class="icon-button" aria-label="Later" disabled={month >= now.slice(0, 7)} onClick={() => go(add(days.at(-1)!, 1))}>
          <Icon name="next" />
        </button>
      </div>
      <div class="calendar">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span key={d} aria-hidden="true">
            {d}
          </span>
        ))}
        {days.map((d, i) => {
          const n = byDay.get(d)?.length ?? 0;
          return (
            <button
              key={d}
              type="button"
              class={`level-${n === 0 ? 0 : Math.ceil((4 * n) / most)}${i === 0 ? ` starts-${weekday(d)}` : ""}`}
              disabled={d > now}
              aria-pressed={d === day}
              aria-label={`${show(d)}, ${n === 0 ? "nothing" : n} done`}
              onClick={() => setDay(d)}
            >
              {i + 1}
              {n > 0 && <small>{n}</small>}
            </button>
          );
        })}
      </div>
      <h2>{near(day, now)}</h2>
      {done.length === 0 && <p class="hint">Nothing was done</p>}
      <ul class="rows">
        {done.map((d) => (
          <li key={d.id}>
            <Link href={`/chores/${d.chore}`} class="row-link">
              <span>
                {d.name}
                {d.by && <small>{d.by}</small>}
              </span>
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
