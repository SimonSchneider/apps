// What AI agents can do with upkeep and the log. When a task is due, and what
// doing or moving it means, comes from the app's own code.
import { Problem, type Input } from "../../../server/mcp.ts";
import { around, checkDay, dayInput, repeatsInput, repeatsOf, scheduleOf, type Repeats } from "../../../server/schedule.ts";
import type { Tool } from "../../../server/tools.ts";
import type { Store } from "platform/sync/store.ts";
import { maxLength } from "../web/src/schema.ts";
import { byYear, change, complete, currencyOf, finish, idsIn, latestFirst, move, movedFrom, newTask, timesDone, upkeepOf, type Entry, type Upkeep } from "../web/src/upkeep.ts";
import { aboutOf, different, existing, filled, findProperty, findSubject, idOf, line, nameOf, object, property, toChange, upTo } from "./common.ts";

interface TaskChange extends Repeats {
  id?: string;
  name?: string;
  /** "" for the whole property. */
  about?: string;
  note?: string;
  first_due?: string;
}

interface EntryChange {
  id?: string;
  day?: string;
  text?: string;
  /** "" for the whole property. */
  about?: string;
  by?: string;
  cost?: number;
  note?: string;
}

function showTask(data: Store, upkeep: Upkeep) {
  const { task, done, due } = upkeep;
  const before = movedFrom(upkeep);
  return {
    id: task.id,
    name: task.name,
    ...aboutOf(data, task),
    ...(due && { due }),
    ...(before && { moved_from: before }),
    repeats: task.repeat ? repeatsOf(task) : false,
    ...(done[0] && { last_done: done[0].day, ...filled({ last_done_by: done[0].by }) }),
    times_done: done.length,
    ...filled({ note: task.note }),
  };
}

const showEntry = (data: Store, entry: Entry) => ({
  id: entry.id,
  day: entry.day,
  text: entry.text,
  ...aboutOf(data, entry),
  ...filled({ task: entry.task, guide: entry.guide, by: entry.by, cost: entry.cost, note: entry.note }),
});

function findTask(data: Store, scope: string, id: string): Upkeep {
  const found = upkeepOf(data, scope).find(({ task }) => task.id === id);
  if (!found) throw new Problem(`There's no task "${id}" in this property. list_tasks has those that there are.`);
  return found;
}

/** Whether something is about a place, with everything in it, or about a thing. Everything is, if nobody asks for one. */
function within(data: Store, scope: string, id: string | undefined): (row: { about: string | null }) => boolean {
  if (!id) return () => true;
  const subject = findSubject(data, scope, id);
  const ids = subject.type === "place" ? idsIn(data, subject) : new Set([id]);
  return (row) => ids.has(row.about ?? "");
}

function listTasks(data: Store, a: { property: string; within?: string; due_by?: string; finished?: boolean }) {
  findProperty(data, a.property);
  checkDay(a.due_by);
  const here = within(data, a.property, a.within);
  return {
    tasks: upkeepOf(data, a.property)
      .filter(({ task, due }) => here(task) && (due ? !a.due_by || due <= a.due_by : a.finished && !a.due_by))
      .map((upkeep) => showTask(data, upkeep)),
  };
}

function setTasks(data: Store, scope: string, today: string, changes: TaskChange[]) {
  toChange(data, scope);
  if (checkDay(today) < around(-1) || today > around(1)) throw new Problem(`It isn't ${today} anywhere. Say what day it is where the user is.`);
  const ids = changes.map((a) => {
    const known = a.id === undefined ? undefined : findTask(data, scope, a.id);
    let schedule = scheduleOf(a) ?? (known && { repeat: known.task.repeat, interval: known.task.interval, on: known.task.on, date: known.task.date });
    if (!schedule) throw new Problem("Say when a new task is due: days_between, months_between, weekdays, day_of_month, day_of_year or once_on.");
    if (a.first_due !== undefined) {
      if (schedule.repeat !== "days" && schedule.repeat !== "months") throw new Problem("first_due is only for a task with days_between or months_between.");
      schedule = { ...schedule, date: checkDay(a.first_due) };
    }
    const values = {
      name: nameOf("task", a.name, known?.task),
      about: a.about === undefined ? (known?.task.about ?? null) : a.about ? findSubject(data, scope, a.about).id : null,
      ...schedule,
    };
    if (known) change(data, known, values);
    const id = known?.task.id ?? newTask(data, scope, values, today);
    const task = data.get("task", id)!;
    const note = a.note?.trim();
    if (note !== undefined && note !== task.note) data.update(task, { note });
    return id;
  });
  return { tasks: ids.map((id) => showTask(data, findTask(data, scope, id))) };
}

/** A day on which something was done, so not one that hasn't come. */
function checkDone(day: string): string {
  if (checkDay(day) > around(1)) throw new Problem(`${day} hasn't come yet.`);
  return day;
}

/** In hundredths, as the app shows it. */
const costOf = (cost: number | undefined) => (cost === undefined ? undefined : Math.round(cost * 100) / 100);

function completeTask(data: Store, name: string, a: { property: string; task: string; day: string; by?: string; cost?: number; note?: string }) {
  toChange(data, a.property);
  const found = findTask(data, a.property, a.task);
  complete(data, found, line(a.by) ?? name, checkDone(a.day));
  const entry = findTask(data, a.property, a.task).done.find(({ day }) => day === a.day)!;
  // Also if it was done that day already, as when the invoice comes later.
  const fields = different(entry, { by: line(a.by), cost: costOf(a.cost), note: a.note?.trim() });
  if (Object.keys(fields).length > 0) data.update(entry, fields);
  return { task: showTask(data, findTask(data, a.property, a.task)), log: showEntry(data, data.get("record", entry.id)!) };
}

interface Filter {
  property: string;
  within?: string;
  task?: string;
  from?: string;
  to?: string;
  limit?: number;
}

function readLog(data: Store, { property: scope, within: place, task, from, to, limit = 100 }: Filter) {
  const root = findProperty(data, scope);
  checkDay(from);
  checkDay(to);
  const here = within(data, scope, place);
  const found = latestFirst(data.all("record", scope)).filter((entry) => here(entry) && (!task || entry.task === task) && (!from || entry.day >= from) && (!to || entry.day <= to));
  return {
    total: found.length,
    currency: currencyOf(root),
    // Of all that was found, also what's past the limit.
    years: byYear(found).map(({ year, entries, cost }) => ({ year, entries: entries.length, ...(cost !== undefined && { cost }) })),
    log: found.slice(0, limit).map((entry) => showEntry(data, entry)),
  };
}

function setLog(data: Store, scope: string, changes: EntryChange[]) {
  toChange(data, scope);
  const ids = changes.map((a, i) => {
    const entry = existing(data, "record", scope, a.id);
    const fields = different(entry, {
      text: a.text === undefined && entry ? undefined : line(a.text),
      day: a.day === undefined ? undefined : checkDone(a.day),
      about: a.about === undefined ? undefined : a.about ? findSubject(data, scope, a.about).id : null,
      by: line(a.by),
      cost: costOf(a.cost),
      note: a.note?.trim(),
    });
    if (!(fields.text ?? entry?.text) || !(fields.day ?? entry?.day)) throw new Problem("A line in the log needs a text and a day.");
    const same = (other: Entry) => !!entry && (entry.task ? other.task === entry.task : !!entry.guide && other.guide === entry.guide);
    if (fields.day && data.all("record", scope).some((other) => same(other) && other.day === fields.day)) throw new Problem(`The log says already that this was done on ${fields.day}.`);
    if (entry && Object.keys(fields).length > 0) data.update(entry, fields);
    return entry?.id ?? data.create("record", scope, { ...fields, createdAt: Date.now() + i });
  });
  return { log: ids.map((id) => showEntry(data, data.get("record", id)!)) };
}

const task: Input = { type: "string", description: "The task's id, from list_tasks" };
const about: Input = { type: "string", description: "The id of the place or thing that it's about. Empty for the whole property" };
const inside: Input = { type: "string", description: "Only what's about this place and everything in it, or about this thing, by its id" };
const by = upTo(maxLength.record.by, "Who did it, such as the user's name or the chimney sweep's");
const cost: Input = { type: "number", minimum: 0, maximum: 1e9, description: "What it cost, in the property's currency, which read_log has" };

export const upkeepTools: Tool[] = [
  {
    name: "list_tasks",
    title: "List tasks",
    readOnly: true,
    description: "What has to be done on a property, by when it's due, with how it repeats and when it was last done.",
    input: object(
      {
        property,
        within: inside,
        due_by: dayInput("Only what's due on this day or before it. Today's date gives what there is to do today, with what's late"),
        finished: { type: "boolean", description: "Also those with nothing left to do" },
      },
      ["property"],
    ),
    call: ({ data }, args: Parameters<typeof listTasks>[1]) => listTasks(data, args),
  },
  {
    name: "set_tasks",
    title: "Add or change tasks",
    destructive: true,
    description:
      "Adds tasks, or changes those whose id you give. Then only give what changes. Say when one is due with one of days_between, months_between, weekdays, day_of_month, day_of_year and once_on. Another schedule also ends a move. Saves all of them or none, and returns them.",
    input: object(
      {
        property,
        today: dayInput("What day it is where the user is"),
        tasks: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: object({
            id: idOf("task"),
            name: upTo(maxLength.task.name, "Such as Sweep the chimney"),
            about,
            note: upTo(maxLength.task.note, "The whole note, in place of the one that's there"),
            ...repeatsInput({ months: true }),
            first_due: dayInput("When it's due for the first time, with days_between or months_between"),
          }),
        },
      },
      ["property", "today", "tasks"],
    ),
    call: ({ data }, args: { property: string; today: string; tasks: TaskChange[] }) => setTasks(data, args.property, args.today, args.tasks),
  },
  {
    name: "complete_task",
    title: "Say that a task is done",
    destructive: true,
    idempotent: true,
    description: "Writes in the log that a task was done on a day, today or earlier. If it was done that day already, it changes what the log says about it. Returns the task, with when it's due again, and the line in the log.",
    input: object({ property, task, day: dayInput("When it was done"), by, cost, note: upTo(maxLength.record.note, "How it went") }, ["property", "task", "day"]),
    call: ({ data, name }, args: Parameters<typeof completeTask>[2]) => completeTask(data, name, args),
  },
  {
    name: "move_task",
    title: "Move a task to another day",
    idempotent: true,
    description: "Moves when a task is due this time. After it's done, it repeats as before. Returns the task.",
    input: object({ property, task, day: dayInput("The day to move it to, today or later") }, ["property", "task", "day"]),
    call({ data }, { property: scope, task: id, day }: { property: string; task: string; day: string }) {
      toChange(data, scope);
      const found = findTask(data, scope, id);
      if (found.due === undefined) throw new Problem("There's nothing left to do of this task.");
      if (checkDay(day) < around(-1)) throw new Problem("That day is over.");
      if (day !== found.due) move(data, found, day);
      return showTask(data, findTask(data, scope, id));
    },
  },
  {
    name: "finish_guide",
    title: "Say that a guide was done",
    idempotent: true,
    description: "Writes in the log that someone did all of a guide on a day, such as closing the house for winter. A day has it once. It doesn't tick anything: tick_steps does, and starts over for the next time. Returns the line in the log.",
    input: object({ property, guide: { type: "string", description: "The guide's id" }, day: dayInput("When it was done"), by }, ["property", "guide", "day"]),
    call({ data, name }, a: { property: string; guide: string; day: string; by?: string }) {
      toChange(data, a.property);
      const guide = existing(data, "guide", a.property, a.guide)!;
      finish(data, guide, line(a.by) ?? name, checkDone(a.day));
      return showEntry(data, timesDone(data, guide).find(({ day }) => day === a.day)!);
    },
  },
  {
    name: "read_log",
    title: "Read the log",
    readOnly: true,
    description: "What was done on a property, the latest first: when, by whom and at what cost, with what each year cost.",
    input: object(
      {
        property,
        within: inside,
        task: { type: "string", description: "Only when this task was done, by its id" },
        from: dayInput("The first day"),
        to: dayInput("The last day"),
        limit: { type: "integer", minimum: 1, maximum: 1000, description: "100 if left out" },
      },
      ["property"],
    ),
    call: ({ data }, args: Filter) => readLog(data, args),
  },
  {
    name: "set_log",
    title: "Add to or change the log",
    destructive: true,
    description: "Adds lines to the log for what was done and isn't a task, such as a repair, or changes those whose id you give. Then only give what changes. For a task, use complete_task, and for a guide finish_guide. Saves all of them or none, and returns them.",
    input: object(
      {
        property,
        log: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: object({
            id: idOf("line"),
            day: dayInput("When it was done"),
            text: upTo(maxLength.record.text, "What was done, in a few words"),
            about,
            by,
            cost,
            note: upTo(maxLength.record.note, "The whole note, in place of the one that's there"),
          }),
        },
      },
      ["property", "log"],
    ),
    call: ({ data }, args: { property: string; log: EntryChange[] }) => setLog(data, args.property, args.log),
  },
];
