import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { goAside, keep, kept, Link } from "platform/ui/router.tsx";
import { useToday } from "platform/ui/today.ts";
import { formatDay } from "platform/days.ts";
import { byName, placesIn } from "../places.ts";
import { cost } from "../say.ts";
import { useStore } from "../ui/context.tsx";
import { EntryRows, EntrySheet, TaskRows, TaskSheet } from "../ui/upkeep.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { byYear, currencyOf, idsIn, planned, upkeepOf } from "../upkeep.ts";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** What both have around them: the tabs, and the buttons for something new. */
function Around(props: { scope: string; tab: "upkeep" | "log"; children: ComponentChildren }) {
  const { scope } = props;
  const [adding, setAdding] = useState<"task" | "entry">();
  const canEdit = useStore().can("editor", scope);
  const close = () => setAdding(undefined);
  return (
    <Screen title={words.upkeep.title} back={`/p/${scope}`}>
      <nav class="tabs">
        {(["upkeep", "log"] as const).map((tab) => (
          <Link key={tab} href={`/p/${scope}/${tab}`} aria-current={tab === props.tab ? "page" : undefined} onFollow={goAside}>
            {tab === "log" ? words.log.title : words.upkeep.due}
          </Link>
        ))}
      </nav>
      {props.children}
      {canEdit && (
        <>
          <button type="button" class="primary wide" onClick={() => setAdding(props.tab === "log" ? "entry" : "task")}>
            <Icon name="plus" /> {props.tab === "log" ? words.log.new : words.upkeep.new}
          </button>
          {props.tab === "upkeep" && (
            <button type="button" class="wide below" onClick={() => setAdding("entry")}>
              <Icon name="check" /> {words.log.new}
            </button>
          )}
        </>
      )}
      {adding === "task" && <TaskSheet scope={scope} about={null} onClose={close} />}
      {adding === "entry" && <EntrySheet scope={scope} about={null} onClose={close} />}
    </Screen>
  );
}

/** What there's left to do on a property, by when. */
export function Upkeep({ id }: { id: string }) {
  const store = useStore();
  const now = useToday();
  if (!store.get("property", id)) return <Missing thing />;
  const t = words.upkeep;
  const all = upkeepOf(store, id);
  const { late, month, later } = planned(all, now);
  const today = store.all("record", id).filter((entry) => entry.day === now);
  const name = formatDay(now, words.locale, { month: "long" });
  return (
    <Around scope={id} tab="upkeep">
      {all.length === 0 ? (
        <p class="lead below">{t.text}</p>
      ) : (
        <>
          {late.length > 0 && <h2>{t.late}</h2>}
          <TaskRows tasks={late} where />
          <h2>{name.charAt(0).toLocaleUpperCase(words.locale) + name.slice(1)}</h2>
          {month.length === 0 && <p class="lead">{t.nothing}</p>}
          <TaskRows tasks={month} where />
          {later.length > 0 && <h2>{t.later}</h2>}
          <TaskRows tasks={later} where />
        </>
      )}
      {/* To open and say what it cost, or to add a photo. */}
      {today.length > 0 && <h2>{t.doneToday}</h2>}
      <EntryRows entries={today} where />
    </Around>
  );
}

/** What was done on a property, by year, for all of it or for one of its buildings. */
export function Log({ id }: { id: string }) {
  const store = useStore();
  // What was chosen is there again after a look at a line.
  const [chosen, setChosen] = useState(() => {
    const was = kept();
    return typeof was === "string" ? was : "";
  });
  const property = store.get("property", id);
  if (!property) return <Missing thing />;
  const t = words.log;
  const entries = store.all("record", id);
  const places = byName(placesIn(store.all("place", id), null), words.locale)
    .map((place) => ({ place, ids: idsIn(store, place) }))
    .filter(({ ids }) => entries.some((entry) => ids.has(entry.about ?? "")));
  const only = places.find(({ place }) => place.id === chosen);
  const choose = (place: string) => {
    setChosen(place);
    keep(place);
  };
  const currency = currencyOf(property);
  return (
    <Around scope={id} tab="log">
      {entries.length === 0 && <p class="lead below">{t.text}</p>}
      {places.length > 0 && (
        <div class="chips below">
          <button type="button" aria-pressed={!only} onClick={() => choose("")}>
            {t.all}
          </button>
          {places.map(({ place }) => (
            <button key={place.id} type="button" aria-pressed={place === only?.place} onClick={() => choose(place.id)}>
              {place.name}
            </button>
          ))}
        </div>
      )}
      {byYear(only ? entries.filter((entry) => only.ids.has(entry.about ?? "")) : entries).map((year) => (
        <section key={year.year}>
          <div class="year">
            <h2>{year.year}</h2>
            <span>{[t.entries(year.entries.length), year.cost !== undefined && cost(year.cost, currency)].filter((part) => !!part).join(" · ")}</span>
          </div>
          <EntryRows entries={year.entries} where />
        </section>
      ))}
    </Around>
  );
}
