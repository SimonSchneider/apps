import { useEffect, useRef, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link, navigate } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { chores as allChores, grouped, type Chore } from "../chores.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { ChooseDay, ChoreRow, useActions } from "../ui/rows.tsx";
import { useToday } from "../ui/today.ts";
import { Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";
import { NewList } from "./NewList.tsx";

/**
 * How long chores stay in their places after a tap. They would move up under
 * the finger otherwise, and the next tap would hit another one.
 */
const SETTLE = 1500;

/** What there's to do, in one list or in all of them. Also where people start. */
export function Chores(props: { list?: string }) {
  const store = useStore();
  const { status } = useApp();
  const [adding, setAdding] = useState(false);
  const lists = store.all("list").sort((a, b) => a.name.localeCompare(b.name));
  const list = props.list ? store.get("list", props.list) : lists.length === 1 ? lists[0] : undefined;
  if (props.list && !list) return <Missing list />;
  const canAdd = (list ? [list] : lists).some((l) => store.can("editor", l.id));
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
              <Icon name="people" />
            </Link>
          )}
          <Link href="/account" class="icon-button" aria-label="Account">
            <Icon name="account" />
          </Link>
        </>
      }
    >
      {lists.length === 0 ? (
        <div class="empty start">
          <img src="/icon.svg" alt="" width="88" height="88" />
          <p>{status === "syncing" ? "Getting your lists…" : "What has to be done at home, and when it’s time again."}</p>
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
          <nav class="lists" aria-label="Lists">
            {lists.length > 1 && (
              <Link href="/" class="chip" aria-current={list ? undefined : "page"}>
                All
              </Link>
            )}
            {lists.map((l) => (
              <Link key={l.id} href={`/lists/${l.id}`} class="chip" aria-current={l.id === list?.id ? "page" : undefined}>
                {l.name}
              </Link>
            ))}
            <button type="button" class="chip" onClick={() => setAdding(true)}>
              <Icon name="plus" /> New list
            </button>
          </nav>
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
  const actions = useActions(store);
  const all = allChores(store);
  const [choosing, setChoosing] = useState<{ what: "done" | "move"; id: string }>();
  /** Where chores were at the last tap, and those that it ticked, with how to undo that. */
  const [held, setHeld] = useState<{ groups: { title: string; open: boolean; ids: string[] }[]; ticked: Map<string, () => void> }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const shown = [...all.values()].filter((c) => !list || c.row.scope === list.id);
  const current = grouped(shown, now).map((g) => ({ title: g.title, open: g.open, ids: g.chores.map((c) => c.row.id) }));
  const groups = held?.groups ?? current;
  const ticked = held?.ticked ?? new Map<string, () => void>();
  const inPlace = new Set(groups.flatMap((g) => g.ids));
  const doneToday = shown.filter((c) => c.dones[0]?.day === now && !(ticked.has(c.row.id) && inPlace.has(c.row.id)));

  /** Keeps everything in its place for a moment. */
  const settle = (change: (ticked: Map<string, () => void>) => void = () => {}) => {
    const next = new Map(ticked);
    change(next);
    setHeld({ groups, ticked: next });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHeld(undefined), SETTLE);
  };
  const row = (chore: Chore) => {
    const { id, scope } = chore.row;
    // Undoing it in the message counts too.
    const isTicked = ticked.has(id) && chore.dones[0]?.day === now;
    return (
      <ChoreRow
        key={id}
        chore={chore}
        now={now}
        list={list ? undefined : lists.find((l) => l.id === scope)?.name}
        canEdit={store.can("editor", scope)}
        ticked={isTicked}
        onTick={() =>
          settle((t) => {
            if (isTicked) {
              t.get(id)!();
              t.delete(id);
            } else t.set(id, actions.done(chore));
          })
        }
        onMove={(day) => {
          actions.move(chore, day);
          settle();
        }}
        onChoose={(what) => setChoosing({ what, id })}
      />
    );
  };
  const chosen = choosing && all.get(choosing.id);
  const nothing = shown.length === 0 ? "No chores yet" : "Nothing left to do";
  return (
    <>
      {groups.length === 0 && <p class="empty">{nothing}</p>}
      {groups.map((g) => (
        <details key={g.title} class="group" open={g.open || groups.length === 1}>
          <summary>
            <h2>{g.title}</h2>
            <span>{g.ids.length}</span>
          </summary>
          <ul>{g.ids.map((id) => all.get(id)).map((c) => c && row(c))}</ul>
        </details>
      ))}
      {doneToday.length > 0 && (
        <details class="group">
          <summary>
            <h2>Done today</h2>
            <span>{doneToday.length}</span>
          </summary>
          <ul>
            {doneToday.map(({ row, dones }) => (
              <li key={row.id} class="chore ticked">
                <button
                  type="button"
                  class="tick"
                  aria-pressed
                  aria-label={`${row.name} is done, undo`}
                  disabled={!store.can("editor", row.scope)}
                  onClick={() => store.remove(dones[0]!)}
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
    </>
  );
}
