import { useState } from "preact/hooks";
import type { Store } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { address, complete, laterDays, move, type Chore } from "../chores.ts";
import { add, between, near, show, today } from "../days.ts";
import { useApp } from "./context.tsx";
import { HoldButton } from "./hold.tsx";
import { Icon, Sheet } from "./widgets.tsx";

/**
 * What people do with a chore, with a message that offers to undo it. Before
 * is called right before each change, with the chore and whether it gets done.
 */
export function useActions(store: Store, before: (id: string, done: boolean) => void = () => {}) {
  const { user, toast } = useApp();
  const change = ({ row }: Chore, done: boolean, text: string, make: () => () => void) => {
    before(row.id, done);
    const undo = make();
    const run = () => {
      before(row.id, false);
      undo();
    };
    toast({ text: `${row.name}: ${text}`, action: { label: "Undo", run } });
  };
  return {
    done: (chore: Chore, day = today()) =>
      change(chore, true, day === today() ? "done" : `done ${near(day, today()).toLowerCase()}`, () => complete(store, chore, user?.name ?? "", day)),
    move: (chore: Chore, day: string) => change(chore, false, lower(near(day, today())), () => move(store, chore, day)),
  };
}

const lower = (text: string) => (/^(To|Yes)/.test(text) ? text.toLowerCase() : text);

/** How late or how soon, in as little room as possible. */
function when(due: string, now: string): string {
  const days = between(now, due);
  if (days < 0) return days === -1 ? "1 day late" : `${-days} days late`;
  if (days === 0) return "Today";
  return days < 7 ? near(due, now) : show(due, { day: "numeric", month: "short", ...(due.slice(0, 4) !== now.slice(0, 4) && { year: "numeric" }) });
}

export function ChoreRow(props: {
  chore: Chore;
  now: string;
  /** Which list it's in, if that isn't clear. */
  list?: string | undefined;
  canEdit: boolean;
  onDone: () => void;
  onMove: (day: string) => void;
  onChoose: (what: "done" | "move") => void;
}) {
  const { chore, now } = props;
  const { row, due } = chore;
  const late = due !== undefined && due < now;
  const waits = due !== undefined && due > now;
  const link = address(row.link);
  return (
    <li class="chore" data-chore={row.id}>
      <HoldButton label={`Done: ${row.name}`} class="tick" disabled={!props.canEdit} onTap={props.onDone} onHold={() => props.onChoose("done")}>
        <Icon name="check" />
      </HoldButton>
      <Link href={`/chores/${row.id}`} class="chore-name">
        <span>{row.name}</span>
        <small class={late ? "late" : ""}>{[due ? when(due, now) : "Finished", props.list].filter(Boolean).join(" · ")}</small>
      </Link>
      {link && (
        <a class="icon-button quiet" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Open the link of ${row.name}`}>
          <Icon name="link" />
        </a>
      )}
      {props.canEdit && due && (
        <HoldButton
          label={waits ? `Do ${row.name} today` : `Move ${row.name} to tomorrow`}
          class="icon-button move"
          onTap={() => props.onMove(waits ? now : add(now, 1))}
          onHold={() => props.onChoose("move")}
        >
          <Icon name={waits ? "early" : "snooze"} />
        </HoldButton>
      )}
    </li>
  );
}

/** Which day a chore was done, or moves to. */
export function ChooseDay(props: { what: "done" | "move"; chore: Chore; now: string; onChoose: (day: string) => void; onClose: () => void }) {
  const { now } = props;
  const [day, setDay] = useState("");
  const done = props.what === "done";
  const days = done
    ? [0, 1, 2, 3].map((n) => ({ label: near(add(now, -n), now), day: add(now, -n) }))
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
