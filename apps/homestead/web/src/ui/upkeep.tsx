// Tasks and the log: their rows on every screen that has them, and the sheets
// in which they're made and changed.
import { useState } from "preact/hooks";
import { add, between } from "platform/days.ts";
import { Link, navigate } from "platform/ui/router.tsx";
import { useToday } from "platform/ui/today.ts";
import type { Place, Thing } from "../places.ts";
import { cost as costText, inLine, near, partsOf, repeats, short, weekday, type Unit } from "../say.ts";
import { maxLength } from "../schema.ts";
import { change, complete, currencyOf, idsIn, laterDays, latestFirst, move, newTask, parseCost, planned, upkeepOf, type Entry, type Expected, type TaskValues, type Upkeep } from "../upkeep.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { changedIn, Text } from "./forms.tsx";
import { AboutChoice, entryUrl, taskUrl, useAbout } from "./parts.tsx";
import { Icon, Sheet } from "./widgets.tsx";

/** What people do with a task, each with a message that offers to undo it. */
export function useActions() {
  const store = useStore();
  const { user, toast } = useApp();
  const now = useToday();
  return {
    done(upkeep: Upkeep, day = now) {
      const { task } = upkeep;
      const undo = complete(store, upkeep, user?.name ?? "", day);
      const next = upkeepOf(store, task.scope).find((u) => u.task.id === task.id)?.due;
      toast({ text: words.upkeep.didIt(task.name, next && near(next, now)), action: { label: words.undo, run: undo } });
    },
    move(upkeep: Upkeep, day: string) {
      toast({ text: words.upkeep.moved(upkeep.task.name, near(day, now)), action: { label: words.undo, run: move(store, upkeep, day) } });
    },
  };
}

/** "12 days late", or the day it's due. */
export function When({ due, now }: { due: string; now: string }) {
  return due < now ? <strong class="late">{words.days.late(between(due, now))}</strong> : <>{near(due, now)}</>;
}

function TaskRow({ upkeep, where, now }: { upkeep: Upkeep; where: boolean; now: string }) {
  const { task, due } = upkeep;
  const about = useAbout(task.scope, task.about);
  const actions = useActions();
  const canEdit = useStore().can("editor", task.scope);
  const how = repeats(task);
  return (
    <li class="task">
      <button type="button" class="tick" aria-label={words.upkeep.tick(task.name)} disabled={!canEdit || due === undefined} onClick={() => actions.done(upkeep)} />
      <Link href={taskUrl(task)} class="row-link">
        <span>
          {task.name}
          <small>
            {where && about ? `${about.name} · ${inLine(how)}` : how} · {due === undefined ? inLine(words.upkeep.finished) : <When due={due} now={now} />}
          </small>
        </span>
      </Link>
    </li>
  );
}

/** Tasks to tick off and to open. where says what each is about, for a list across the property. */
export function TaskRows({ tasks, where = false }: { tasks: readonly Upkeep[]; where?: boolean }) {
  const now = useToday();
  if (tasks.length === 0) return null;
  return (
    <ul class="rows">
      {tasks.map((upkeep) => (
        <TaskRow key={upkeep.task.id} upkeep={upkeep} where={where} now={now} />
      ))}
    </ul>
  );
}

function EntryRow({ entry, where, year, photos, currency }: { entry: Entry; where: boolean; year: boolean; photos: number; currency: string }) {
  const about = useAbout(entry.scope, entry.about);
  const details = [year && entry.day.slice(0, 4), where && about?.name, entry.by].filter((part) => !!part).join(" · ");
  return (
    <li>
      <Link href={entryUrl(entry)} class="row-link entry">
        <span class="date">{short(entry.day)}</span>
        <span>
          {entry.text}
          {(details || photos > 0) && (
            <small>
              {details}
              {photos > 0 && (
                <span class="count" role="img" aria-label={words.log.photos(photos)}>
                  <Icon name="camera" /> {photos}
                </span>
              )}
            </small>
          )}
        </span>
        {entry.cost !== null && <span class="cost">{costText(entry.cost, currency)}</span>}
      </Link>
    </li>
  );
}

/** Lines of the log to open. year says which one each is from, for a list that isn't by year. */
export function EntryRows({ entries, where = false, year = false }: { entries: readonly Entry[]; where?: boolean; year?: boolean }) {
  const store = useStore();
  if (entries.length === 0) return null;
  const { scope } = entries[0]!;
  const photos = new Map<string, number>();
  for (const { about } of store.all("file", scope)) if (about) photos.set(about, (photos.get(about) ?? 0) + 1);
  const currency = currencyOf(store.get("property", scope));
  return (
    <ul class="rows">
      {entries.map((entry) => (
        <EntryRow key={entry.id} entry={entry} where={where} year={year} photos={photos.get(entry.id) ?? 0} currency={currency} />
      ))}
    </ul>
  );
}

function ExpectedRow({ expected: { upkeep, day } }: { expected: Expected }) {
  const { task } = upkeep;
  const about = useAbout(task.scope, task.about);
  return (
    <li>
      <Link href={taskUrl(task)} class="row-link entry">
        <span class="date">{short(day)}</span>
        <span>
          {task.name}
          <small>{about ? `${about.name} · ${inLine(repeats(task))}` : repeats(task)}</small>
        </span>
      </Link>
    </li>
  );
}

/** Tasks on the days they're expected, which may be long from now, so they can't be ticked off. */
export function ExpectedRows({ expected }: { expected: readonly Expected[] }) {
  if (expected.length === 0) return null;
  return (
    <ul class="rows">
      {expected.map((e) => (
        <ExpectedRow key={e.upkeep.task.id} expected={e} />
      ))}
    </ul>
  );
}

/** How the whole property stands, which leads to all of it. */
export function UpkeepLink({ scope }: { scope: string }) {
  const store = useStore();
  const now = useToday();
  const t = words.upkeep;
  const { late, month } = planned(upkeepOf(store, scope), now);
  return (
    <ul class="rows">
      <li>
        <Link href={`/p/${scope}/upkeep`} class="row-link">
          <span class="tile">
            <Icon name="upkeep" />
          </span>
          <span>
            {t.title}
            <small>
              {late.length > 0 && <strong class="late">{t.countLate(late.length)}</strong>}
              {late.length > 0 && month.length > 0 && " · "}
              {month.length > 0 ? t.countMonth(month.length) : late.length === 0 && t.nothing}
            </small>
          </span>
          <Icon name="next" />
        </Link>
      </li>
    </ul>
  );
}

/** How many of the latest lines a place or a thing shows. */
const SHOWN = 5;

/** What a place or a thing needs, and what was done to it. For a place, that's with everything in it. */
export function UpkeepHere({ about }: { about: Place | Thing }) {
  const store = useStore();
  const [adding, setAdding] = useState<"task" | "entry">();
  const { scope } = about;
  const ids = about.type === "place" ? idsIn(store, about as Place) : new Set([about.id]);
  const tasks = upkeepOf(store, scope).filter(({ task, due }) => due !== undefined && ids.has(task.about ?? ""));
  const entries = latestFirst(store.all("record", scope).filter((entry) => ids.has(entry.about ?? "")));
  const canEdit = store.can("editor", scope);
  const where = ids.size > 1;
  const close = () => setAdding(undefined);
  if (tasks.length === 0 && entries.length === 0 && !canEdit) return null;
  return (
    <section>
      <h2>{words.upkeep.title}</h2>
      {tasks.length === 0 && entries.length === 0 && <p class="lead">{words.upkeep.text}</p>}
      <TaskRows tasks={tasks} where={where} />
      {entries.length > 0 && <h2>{words.log.title}</h2>}
      <EntryRows entries={entries.slice(0, SHOWN)} where={where} year />
      {entries.length > SHOWN && (
        <p class="more">
          <Link href={`/p/${scope}/log`}>{words.log.seeAll}</Link>
        </p>
      )}
      {canEdit && (
        <div class="buttons more">
          <button type="button" onClick={() => setAdding("task")}>
            <Icon name="plus" /> {words.upkeep.new}
          </button>
          <button type="button" onClick={() => setAdding("entry")}>
            <Icon name="check" /> {words.log.new}
          </button>
        </div>
      )}
      {adding === "task" && <TaskSheet scope={scope} about={about.id} onClose={close} />}
      {adding === "entry" && <EntrySheet scope={scope} about={about.id} onClose={close} />}
    </section>
  );
}

/** Which day a task was done, or moves to. */
export function ChooseDay(props: { what: "done" | "move"; name: string; onChoose: (day: string) => void; onClose: () => void }) {
  const now = useToday();
  const [day, setDay] = useState("");
  const t = words.upkeep;
  const done = props.what === "done";
  const allowed = !!day && (done ? day <= now : day >= now);
  const days = done ? [0, -1, -2, -7].map((n) => add(now, n)) : laterDays(now);
  const choose = (day: string) => {
    props.onChoose(day);
    props.onClose();
  };
  return (
    <Sheet title={done ? t.doneWhen(props.name) : t.moveTo(props.name)} onClose={props.onClose}>
      <div class="chips days">
        {days.map((day) => (
          <button key={day} type="button" onClick={() => choose(day)}>
            {near(day, now)}
          </button>
        ))}
      </div>
      <form
        class="add"
        onSubmit={(e) => {
          e.preventDefault();
          if (allowed) choose(day);
        }}
      >
        <input type="date" aria-label={t.otherDay} value={day} {...(done ? { max: now } : { min: now })} onInput={(e) => setDay(e.currentTarget.value)} />
        <button type="submit" disabled={!allowed}>
          {words.save}
        </button>
      </form>
    </Sheet>
  );
}

const UNITS = ["days", "weeks", "months", "years"] as const;
const PATTERNS = ["week", "month", "year"] as const;

/** A new task about a place, a thing or the whole property. Or an existing one, to change or delete. */
export function TaskSheet(props: { scope: string; about: string | null; upkeep?: Upkeep; onDelete?: () => void; onClose: () => void }) {
  const store = useStore();
  const now = useToday();
  const t = words.upkeep;
  const task = props.upkeep?.task;
  const [name, setName] = useState(task?.name ?? "");
  const [about, setAbout] = useState(task ? task.about : props.about);
  const [kind, setKind] = useState<keyof typeof t.kinds>(!task || task.repeat === "days" || task.repeat === "months" ? "after" : task.repeat === "on" ? "on" : "once");
  const was = task && kind === "after" ? partsOf(task) : { n: 1, unit: "years" as const };
  const [n, setN] = useState(String(was.n));
  const [unit, setUnit] = useState<Unit>(was.unit);
  const [onKind = "", ...onValues] = (task?.on ?? "").split(" ");
  const [pattern, setPattern] = useState(PATTERNS.find((p) => p === onKind) ?? "year");
  const [week, setWeek] = useState(onKind === "week" ? onValues : []);
  const [monthday, setMonthday] = useState(onKind === "month" ? (onValues[0] ?? "") : "");
  const [yearday, setYearday] = useState(onKind === "year" ? `${now.slice(0, 4)}-${onValues[0]}` : "");
  const [date, setDate] = useState(task?.date ?? "");
  // The first time only matters until it was done.
  const starts = !props.upkeep || props.upkeep.done.length === 0;

  const size = { days: 1, weeks: 7, months: 1, years: 12 }[unit];
  const interval = /^[1-9]\d{0,3}$/.test(n.trim()) ? Number(n) * size : undefined;
  const on =
    pattern === "week"
      ? week.length > 0 && `week ${week.toSorted().join(" ")}`
      : pattern === "month"
        ? /^([1-9]|[12]\d|3[01])$/.test(monthday) && `month ${monthday}`
        : /^\d{4}-\d\d-\d\d$/.test(yearday) && `year ${yearday.slice(5)}`;
  const schedule: Omit<TaskValues, "name" | "about"> | undefined =
    kind === "after"
      ? interval === undefined ? undefined : { repeat: unit === "days" || unit === "weeks" ? "days" : "months", interval, on: "", date }
      : kind === "on"
        ? on ? { repeat: "on", interval: null, on, date: "" } : undefined
        : { repeat: "", interval: null, on: "", date };
  const ok = !!name.trim() && !!schedule;

  const save = () => {
    if (!ok) return;
    const values = { name: name.trim(), about, ...schedule };
    if (props.upkeep) change(store, props.upkeep, values);
    else newTask(store, props.scope, values, now);
    props.onClose();
  };
  return (
    <Sheet title={task ? t.editing : t.new} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Text label={words.name} value={name} max={maxLength.task.name} hint={t.nameHint} onInput={setName} />
        <AboutChoice label={words.guides.about} none={words.guides.wholeProperty} scope={props.scope} value={about} onChange={setAbout} />
        <label class="field">
          <span>{t.repeat}</span>
          <select value={kind} onChange={(e) => setKind(e.currentTarget.value as typeof kind)}>
            {(["after", "on", "once"] as const).map((k) => (
              <option key={k} value={k}>
                {t.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        {kind === "after" && (
          <div class="field">
            <span>{t.between}</span>
            <div class="interval">
              <input aria-label={t.between} inputMode="numeric" value={n} maxLength={4} autocomplete="off" onInput={(e) => setN(e.currentTarget.value)} />
              <select aria-label={t.unit} value={unit} onChange={(e) => setUnit(e.currentTarget.value as Unit)}>
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t.units[u]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        {kind === "on" && (
          <>
            <label class="field">
              <span>{t.pattern}</span>
              <select value={pattern} onChange={(e) => setPattern(e.currentTarget.value as typeof pattern)}>
                {PATTERNS.map((p) => (
                  <option key={p} value={p}>
                    {t.patterns[p]}
                  </option>
                ))}
              </select>
            </label>
            {pattern === "week" && (
              <div class="chips" role="group" aria-label={t.weekdays}>
                {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                  const chosen = week.includes(String(day));
                  return (
                    <button key={day} type="button" aria-label={weekday(day)} aria-pressed={chosen} onClick={() => setWeek(chosen ? week.filter((w) => w !== String(day)) : [...week, String(day)])}>
                      {weekday(day, "short")}
                    </button>
                  );
                })}
              </div>
            )}
            {pattern === "month" && (
              <label class="field">
                <span>{t.monthday}</span>
                <input inputMode="numeric" value={monthday} maxLength={2} autocomplete="off" onInput={(e) => setMonthday(e.currentTarget.value.trim())} />
                <span class="hint">{t.monthdayHint}</span>
              </label>
            )}
            {pattern === "year" && <Text label={t.yearday} kind="date" value={yearday} max={10} onInput={setYearday} />}
          </>
        )}
        {(kind === "once" || (kind === "after" && starts)) && (
          <label class="field">
            <span>{kind === "once" ? t.once : t.first}</span>
            <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
            <span class="hint">{t.firstHint}</span>
          </label>
        )}
        <button type="submit" class="primary wide" disabled={!ok}>
          {task ? words.save : t.create}
        </button>
        {props.onDelete && (
          <button type="button" class="danger wide below" onClick={props.onDelete}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** Something that was done, for the log. Or a line that's there, to change or delete. */
export function EntrySheet(props: { scope: string; about: string | null; entry?: Entry; onDelete?: () => void; onClose: () => void }) {
  const store = useStore();
  const { user } = useApp();
  const now = useToday();
  const t = words.log;
  const { entry, scope } = props;
  const [fields, setFields] = useState({
    text: entry?.text ?? "",
    about: entry ? entry.about : props.about,
    day: entry?.day ?? now,
    by: entry ? entry.by : (user?.name ?? ""),
  });
  const before = entry?.cost == null ? "" : new Intl.NumberFormat(words.locale, { useGrouping: false }).format(entry.cost);
  const [typed, setTyped] = useState(before);
  const set = (changed: Partial<typeof fields>) => setFields({ ...fields, ...changed });
  const text = fields.text.trim();
  const amount = typed.trim() ? parseCost(typed) : null;
  const ok = !!text && !!fields.day && amount !== undefined;
  // Those who did something before, and who there is to call.
  const people = [...new Set([...store.all("record", scope).map((e) => e.by), ...store.all("contact", scope).map((c) => c.name)])].filter((name) => name).sort(new Intl.Collator(words.locale).compare);

  const save = () => {
    if (!ok) return;
    const written = { ...fields, text, by: fields.by.trim(), cost: typed === before && entry ? entry.cost : amount };
    if (entry) {
      const changed = changedIn(written, entry);
      if (Object.keys(changed).length > 0) store.update(entry, changed);
      props.onClose();
    } else navigate(entryUrl({ scope, id: store.create("record", scope, { ...written, createdAt: Date.now() }) })); // for its photos and a note
  };
  return (
    <Sheet title={entry ? t.editing : t.new} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Text label={t.what} value={fields.text} max={maxLength.record.text} hint={t.whatHint} onInput={(text) => set({ text })} />
        <Text label={t.day} kind="date" value={fields.day} max={10} onInput={(day) => set({ day })} />
        <AboutChoice label={t.about} none={words.guides.wholeProperty} scope={scope} value={fields.about} onChange={(about) => set({ about })} />
        <label class="field">
          <span>{t.by}</span>
          <input value={fields.by} maxLength={maxLength.record.by} list="people" autocomplete="off" onInput={(e) => set({ by: e.currentTarget.value })} />
          <datalist id="people">
            {people.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label class="field">
          <span>{t.cost(currencyOf(store.get("property", scope)))}</span>
          <input inputMode="decimal" value={typed} maxLength={15} autocomplete="off" onInput={(e) => setTyped(e.currentTarget.value)} />
          {amount === undefined && <span class="error">{t.costWrong}</span>}
        </label>
        <button type="submit" class="primary wide" disabled={!ok}>
          {entry ? words.save : t.create}
        </button>
        {props.onDelete && (
          <button type="button" class="danger wide below" onClick={props.onDelete}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}
