import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { app } from "platform/app.ts";
import type { Row } from "platform/sync/store.ts";
import { keep, kept, Link, navigate } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { chores as allChores, grouped, type Chore } from "../chores.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { useGlide } from "../ui/glide.ts";
import { ChooseDay, ChoreRow, useActions, type Leaving } from "../ui/rows.tsx";
import { useToday } from "platform/ui/today.ts";
import { Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";
import { NewList } from "./NewList.tsx";

/**
 * How long chores stay in their places after the last tap, in milliseconds.
 * They would move up under the finger otherwise, and the next tap would hit
 * another one. The rows count down, so that it's clear what happens.
 */
const WAIT = 1500;

interface Held {
  groups: { title: string; open: boolean; empty: string | undefined; ids: string[] }[];
  /** The chores that go to other places when the wait is over. */
  leaving: Map<string, Leaving>;
  /** Goes up with every tap, which starts the wait again. */
  turn: number;
}

/** What there's to do, in one list or in all of them. Also where people start. */
export function Chores(props: { list?: string }) {
  const store = useStore();
  const { status } = useApp();
  const [adding, setAdding] = useState(false);
  const lists = store.all("list").sort((a, b) => a.name.localeCompare(b.name));
  // The row of lists starts anew for every list, and when they arrive. The open one is in view, between the edge and "New list".
  const chips = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const row = chips.current;
    const open = row?.querySelector("[aria-current]");
    if (!row || !open) return;
    const [all, chip, last] = [row, open, row.lastElementChild!].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
    const room = last.left - all.left;
    row.scrollLeft += chip.left - all.left - Math.max(16, (room - chip.width) / 2);
  }, [lists.length]);
  const list = props.list ? store.get("list", props.list) : lists.length === 1 ? lists[0] : undefined;
  if (props.list && !list) return <Missing list />;
  const canAdd = (list ? [list] : lists).some((l) => store.can("editor", l.id));
  // Among all lists, those whose circles don't react.
  const viewed = lists.filter((l) => !store.can("editor", l.id));
  const base = list ? `/lists/${list.id}` : "";
  return (
    <Screen
      title={lists.length === 0 ? "Chores" : (list?.name ?? "All chores")}
      action={
        <>
          {lists.length > 0 && (
            <Link href={`${base}/history`} class="icon-button" aria-label="History">
              <Icon name="history" />
            </Link>
          )}
          {list && (
            <Link href={`${base}/settings`} class="icon-button" aria-label="Settings and sharing of the list">
              <Icon name="settings" />
            </Link>
          )}
        </>
      }
    >
      {lists.length === 0 ? (
        <div class="empty start">
          <img src="/icon.svg" alt="" width="88" height="88" />
          <p class="either">
            <span class={status === "syncing" ? undefined : "unseen"}>Getting your lists…</span>
            <span class={status === "syncing" ? "unseen" : undefined}>What has to be done at home, and when it’s time again.</span>
          </p>
          <button type="button" class="primary" onClick={() => setAdding(true)}>
            New list
          </button>
          <Link href="/import" class="button">
            Import from the old app
          </Link>
          {status === "local" && (
            <a class="button" href={loginUrl("/")}>
              Sign in
            </a>
          )}
        </div>
      ) : (
        <>
          <nav class="lists" aria-label="Lists" ref={chips}>
            {lists.length > 1 && (
              <Link href="/" class="chip" aria-current={list ? undefined : "page"}>
                All
              </Link>
            )}
            {lists.map((l) => (
              <Link key={l.id} href={`/lists/${l.id}`} class="chip" aria-current={l.id === list?.id ? "page" : undefined}>
                <span>{l.name}</span>
              </Link>
            ))}
            <button type="button" class="chip" onClick={() => setAdding(true)}>
              <Icon name="plus" /> New list
            </button>
          </nav>
          {list && !canAdd && <p class="hint">{app.texts.people!.viewOnly("list")}</p>}
          {!list && viewed.length > 0 && (
            <p class="hint">
              You can view {new Intl.ListFormat("en-GB").format(viewed.map((l) => l.name))}, but not change {viewed.length === 1 ? "it" : "them"}.
            </p>
          )}
          <ToDo key={list?.id} list={list} lists={lists} />
          {canAdd && (
            <Link href={`${base}/new`} class="button primary float">
              <Icon name="plus" /> New chore
            </Link>
          )}
        </>
      )}
      {adding && <NewList onClose={() => setAdding(false)} onCreated={(id) => navigate(`/lists/${id}`)} />}
    </Screen>
  );
}

function ToDo({ list, lists }: { list: Row<"list"> | undefined; lists: Row<"list">[] }) {
  const store = useStore();
  const now = useToday();
  const root = useRef<HTMLDivElement>(null);
  const glide = useGlide(root);
  const all = allChores(store);
  const [choosing, setChoosing] = useState<{ what: "done" | "move"; id: string }>();
  // The groups that were opened or closed by hand, by title, so that they're the same after a look at a chore.
  const [folded, setFolded] = useState((): Record<string, boolean> => {
    const was = kept();
    return was && typeof was === "object" ? (was as Record<string, boolean>) : {};
  });
  const group = (title: string, usual: boolean) => {
    const open = folded[title] ?? usual;
    const onToggle = (e: Event) => {
      const now = (e.currentTarget as HTMLDetailsElement).open;
      if (now === open) return;
      setFolded({ ...folded, [title]: now });
      keep({ ...folded, [title]: now });
    };
    return { open, onToggle };
  };

  const shown = [...all.values()].filter((c) => !list || c.row.scope === list.id);
  // Also in a ref, as the message with "Undo" outlives a render.
  const [held, setHeld] = useState<Held>();
  const latest = useRef<Held>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hold = (next: Held | undefined) => {
    latest.current = next;
    setHeld(next);
  };
  const release = () => {
    clearTimeout(timer.current);
    if (!latest.current) return;
    glide(new Map([...latest.current.leaving].map(([id, { done }]) => [id, done])));
    hold(undefined);
  };
  const groups = held?.groups ?? grouped(shown, now).map((g) => ({ title: g.title, open: g.open, empty: g.empty, ids: g.chores.map((c) => c.row.id) }));
  const actions = useActions(store, {
    changed: (id, done, undo) => {
      const was = latest.current;
      const before = was?.leaving.get(id);
      const both = () => {
        undo();
        before?.undo();
      };
      hold({ groups: was?.groups ?? groups, leaving: new Map(was?.leaving).set(id, { done, undo: both }), turn: (was?.turn ?? 0) + 1 });
      clearTimeout(timer.current);
      timer.current = setTimeout(release, WAIT);
    },
    undoing: (id) => {
      if (latest.current) stay(id);
      else glide(new Map([[id, false]]));
    },
  });
  const stay = (id: string) => {
    const { leaving, ...rest } = latest.current!;
    hold({ ...rest, leaving: new Map([...leaving].filter(([other]) => other !== id)) });
  };
  const inPlace = new Set(held && held.groups.flatMap((g) => g.ids));
  const doneToday = shown.filter((c) => c.dones[0]?.day === now && !(held?.leaving.has(c.row.id) && inPlace.has(c.row.id)));
  const row = (chore: Chore) => {
    const { id, scope } = chore.row;
    const leaving = held?.leaving.get(id);
    return (
      <ChoreRow
        key={id}
        chore={chore}
        now={now}
        list={list ? undefined : lists.find((l) => l.id === scope)?.name}
        canEdit={store.can("editor", scope)}
        leaving={leaving && { ...leaving, wait: WAIT, turn: held!.turn }}
        onUndo={() => {
          stay(id);
          leaving!.undo();
          actions.undone(id);
        }}
        onDone={() => actions.done(chore)}
        onMove={(day) => actions.move(chore, day)}
        onChoose={(what) => setChoosing({ what, id })}
      />
    );
  };
  const chosen = choosing && all.get(choosing.id);
  const filled = groups.filter((g) => g.ids.length > 0);
  return (
    <div class="todo" ref={root}>
      {shown.length === 0 ? (
        <p class="empty">No chores yet</p>
      ) : (
        groups.map((g) => (
          <details key={g.title} class="group" data-group={g.title} {...group(g.title, g.open || (filled.length === 1 && filled[0] === g))}>
            <summary>
              <h2>{g.title}</h2>
              <span>{g.ids.length}</span>
            </summary>
            {g.ids.length > 0 ? <ul>{g.ids.map((id) => all.get(id)).map((c) => c && row(c))}</ul> : <p class="none">{g.empty}</p>}
          </details>
        ))
      )}
      {doneToday.length > 0 && (
        <details key="done" class="group" data-group="Done today" {...group("Done today", false)}>
          <summary>
            <h2>Done today</h2>
            <span>{doneToday.length}</span>
          </summary>
          <ul>
            {doneToday.map(({ row, dones }) => (
              <li key={row.id} class="chore ticked" data-done={row.id}>
                <button
                  type="button"
                  class="tick"
                  aria-pressed
                  aria-label={`${row.name} is done, undo`}
                  disabled={!store.can("editor", row.scope)}
                  onClick={() => {
                    release();
                    store.remove(dones[0]!);
                    actions.undone(row.id);
                  }}
                >
                  <Icon name="check" />
                </button>
                <Link href={`/chores/${row.id}`} class="chore-name">
                  <span>{row.name}</span>
                  <small>{dones[0]!.name ? `Done by ${dones[0]!.name}` : "Done"}</small>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      {chosen && (
        <ChooseDay
          what={choosing.what}
          chore={chosen}
          now={now}
          onClose={() => setChoosing(undefined)}
          onChoose={(day) => {
            setChoosing(undefined);
            if (choosing.what === "done") actions.done(chosen, day);
            else actions.move(chosen, day);
          }}
        />
      )}
    </div>
  );
}
