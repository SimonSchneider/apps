import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { goAside, keep, kept, Link } from "platform/ui/router.tsx";
import { useToday } from "platform/ui/today.ts";
import { byName, placesIn } from "../places.ts";
import { cost, monthName } from "../say.ts";
import { useStore } from "../ui/context.tsx";
import { EntryRows, EntrySheet, ExpectedRows, TaskRows, TaskSheet } from "../ui/upkeep.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { YearChart } from "../ui/year.tsx";
import { byYear, currencyOf, idsIn, monthsOf, planned, upkeepOf } from "../upkeep.ts";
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

/** What there's left to do on a property: the year at a glance, and by when. */
export function Upkeep({ id }: { id: string }) {
  const store = useStore();
  const now = useToday();
  // "2027", or "2027-03" for a month of it that was tapped. It's there again after a look at a task.
  const [chosen, setChosen] = useState(() => {
    const was = kept();
    return typeof was === "string" && /^\d{4}(-\d\d)?$/.test(was) ? was : now.slice(0, 4);
  });
  if (!store.get("property", id)) return <Missing thing />;
  const t = words.upkeep;
  const all = upkeepOf(store, id);
  const entries = store.all("record", id);
  const { late, month, later } = planned(all, now);
  const today = entries.filter((entry) => entry.day === now);
  const year = chosen.slice(0, 4);
  const months = monthsOf(year, all, entries, now);
  const only = months.find((m) => m.month === chosen);
  const choose = (chosen: string) => {
    setChosen(chosen);
    keep(chosen);
  };
  if (all.length === 0 && entries.length === 0) {
    return (
      <Around scope={id} tab="upkeep">
        <p class="lead below">{t.text}</p>
      </Around>
    );
  }
  const first = entries.reduce((first, { day }) => (day < first ? day : first), now).slice(0, 4);
  return (
    <Around scope={id} tab="upkeep">
      <YearChart year={year} months={months} chosen={only?.month} now={now} first={first} onChoose={choose} />
      {only ? (
        <>
          <div class="year">
            <h2>{monthName(only.month)}</h2>
            <button type="button" class="plain" onClick={() => choose(year)}>
              {t.everything}
            </button>
          </div>
          {only.expected.length + only.done.length === 0 && <p class="lead">{t.nothingIn}</p>}
          {only.expected.length > 0 && <h3 class="part">{t.marks.expected}</h3>}
          <ExpectedRows expected={only.expected} />
          {only.done.length > 0 && <h3 class="part">{t.marks.done}</h3>}
          <EntryRows entries={only.done} where />
        </>
      ) : (
        <>
          {late.length > 0 && <h2>{t.late}</h2>}
          <TaskRows tasks={late} where />
          <h2>{monthName(now)}</h2>
          {month.length === 0 && <p class="lead">{t.nothing}</p>}
          <TaskRows tasks={month} where />
          {later.length > 0 && <h2>{t.later}</h2>}
          <TaskRows tasks={later} where />
          {/* To open and say what it cost, or to add a photo. */}
          {today.length > 0 && <h2>{t.doneToday}</h2>}
          <EntryRows entries={today} where />
        </>
      )}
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
