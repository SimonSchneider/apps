import { useRef, useState } from "preact/hooks";
import type { Store } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { address, complete, laterDays, move, type Chore } from "../chores.ts";
import { add, between, today } from "platform/days.ts";
import { near, show } from "../say.ts";
import { useApp } from "./context.tsx";
import { hint, HoldButton } from "./hold.tsx";
import { Icon, Sheet } from "./widgets.tsx";

/**
 * What people do with a chore, with a message that offers to undo it.
 * A list can follow along, to show it.
 */
export function useActions(store: Store, follow?: { changed: (id: string, done: boolean, undo: () => void) => void; undoing: (id: string) => void }) {
  const { user, toast } = useApp();
  /** The chore that the message on screen is about. */
  const about = useRef<string>(undefined);
  const change = ({ row }: Chore, done: boolean, text: string, make: () => () => void) => {
    const undo = make();
    follow?.changed(row.id, done, undo);
    const run = () => {
      follow?.undoing(row.id);
      undo();
    };
    about.current = row.id;
    toast({ text: `${row.name}: ${text}`, action: { label: "Undo", run } });
  };
  return {
    done: (chore: Chore, day = today()) => change(chore, true, day === today() ? "done" : `done ${lower(near(day, today()))}`, () => complete(store, chore, user?.name ?? "", day)),
    move: (chore: Chore, day: string) => change(chore, false, `moved to ${lower(near(day, today()))}`, () => move(store, chore, day)),
    /** Takes the message about a chore away, as what it says was undone without it. */
    undone: (id: string) => {
      if (about.current !== id) return;
      about.current = undefined;
      toast(undefined);
    },
  };
}

const lower = (text: string) => (/^(To|Yes)/.test(text) ? text.toLowerCase() : text);

/** "3 days late", or undefined if it isn't. */
export function lateBy(due: string, now: string): string | undefined {
  const days = between(due, now);
  return days > 0 ? (days === 1 ? "1 day late" : `${days} days late`) : undefined;
}

/** How late or how soon, in as little room as possible. */
function when(due: string, now: string): string {
  const days = between(now, due);
  if (days < 0) return lateBy(due, now)!;
  if (days === 0) return "Today";
  return days < 7 ? near(due, now) : show(due, { day: "numeric", month: "short", ...(due.slice(0, 4) !== now.slice(0, 4) && { year: "numeric" }) });
}

/** What just happened to a chore that is about to go to its new place. */
export interface Leaving {
  done: boolean;
  undo: () => void;
}

export function ChoreRow(props: {
  chore: Chore;
  now: string;
  /** Which list it's in, if that isn't clear. */
  list?: string | undefined;
  canEdit: boolean;
  /** It stays in its place for a moment, and says where it goes. */
  leaving: (Leaving & { wait: number; turn: number }) | undefined;
  onUndo: () => void;
  onDone: () => void;
  onMove: (day: string) => void;
  onChoose: (what: "done" | "move") => void;
}) {
  const { chore, now, leaving } = props;
  const { row, due } = chore;
  const late = !leaving && due !== undefined && due < now;
  const waits = due !== undefined && due > now;
  const link = address(row.link);
  const done = leaving?.done;
  const next = due && lower(when(due, now));
  const text = !leaving ? (due ? when(due, now) : "Finished") : !done ? `Moves to ${next}` : next ? `Done, next ${next}` : "Done";
  return (
    <li class={leaving ? `chore leaving${done ? " ticked" : ""}` : "chore"} data-chore={row.id}>
      <HoldButton
        label={done ? `${row.name} is done, undo` : `Done: ${row.name}`}
        class="tick"
        pressed={done}
        disabled={!props.canEdit}
        onTap={done ? props.onUndo : props.onDone}
        onHold={() => (done ? props.onUndo() : props.onChoose("done"))}
      >
        <Icon name="check" />
      </HoldButton>
      <Link href={`/chores/${row.id}`} class="chore-name">
        <span>{row.name}</span>
        <small class={late ? "late" : ""}>{[text, props.list].filter(Boolean).join(" · ")}</small>
      </Link>
      {link && (
        <a class="icon-button quiet" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Open the link of ${row.name}`} title={hint(`Open the link of ${row.name}`)}>
          <Icon name="link" />
        </a>
      )}
      {props.canEdit && !done && due && (
        <HoldButton
          label={leaving ? `${row.name} moves to ${next}, undo` : waits ? `Do ${row.name} today` : `Move ${row.name} to tomorrow`}
          class="icon-button move"
          pressed={leaving && true}
          onTap={() => (leaving ? props.onUndo() : props.onMove(waits ? now : add(now, 1)))}
          onHold={() => props.onChoose("move")}
        >
          <Icon name={leaving ? "undo" : waits ? "early" : "snooze"} />
        </HoldButton>
      )}
      {leaving && <span key={leaving.turn} class="countdown" style={{ animationDuration: `${leaving.wait}ms` }} />}
    </li>
  );
}

/** Which day a chore was done, or moves to. */
export function ChooseDay(props: { what: "done" | "move"; chore: Chore; now: string; onChoose: (day: string) => void; onClose: () => void }) {
  const { now } = props;
  const [day, setDay] = useState("");
  const done = props.what === "done";
  const days = done
    ? // The days before yesterday by their weekday, as the line under it has the date.
      [0, 1, 2, 3].map((n) => ({ label: n < 2 ? near(add(now, -n), now) : show(add(now, -n), { weekday: "long" }), day: add(now, -n) }))
    : [...(props.chore.due && props.chore.due !== now ? [{ label: "Today", day: now }] : []), ...laterDays(now)];
  const allowed = day && (done ? day <= now : day >= now);
  return (
    <Sheet title={done ? `When was ${props.chore.row.name} done?` : `Move ${props.chore.row.name} to`} onClose={props.onClose}>
      <div class="days">
        {days.map((d) => (
          <button key={d.day} type="button" onClick={() => props.onChoose(d.day)}>
            {d.label}
            <small>{show(d.day, { weekday: "short", day: "numeric", month: "short" })}</small>
          </button>
        ))}
      </div>
      <form
        class="add"
        onSubmit={(e) => {
          e.preventDefault();
          if (allowed) props.onChoose(day);
        }}
      >
        <input type="date" aria-label="Another day" value={day} {...(done ? { max: now } : { min: now })} onInput={(e) => setDay(e.currentTarget.value)} />
        <button type="submit" disabled={!allowed}>
          {done ? "Done then" : "Move"}
        </button>
      </form>
    </Sheet>
  );
}
