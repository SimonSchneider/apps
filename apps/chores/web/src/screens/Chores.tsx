import { useRef, useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link, navigate } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { chores as allChores, grouped, type Chore } from "../chores.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { useGlide } from "../ui/glide.ts";
import { ChooseDay, ChoreRow, useActions } from "../ui/rows.tsx";
import { useToday } from "../ui/today.ts";
import { Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";
import { NewList } from "./NewList.tsx";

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
  const root = useRef<HTMLDivElement>(null);
  const actions = useActions(store, useGlide(root));
  const all = allChores(store);
  const [choosing, setChoosing] = useState<{ what: "done" | "move"; id: string }>();

  const shown = [...all.values()].filter((c) => !list || c.row.scope === list.id);
  const groups = grouped(shown, now);
  const doneToday = shown.filter((c) => c.dones[0]?.day === now);
  const row = (chore: Chore) => {
    const { id, scope } = chore.row;
    return (
      <ChoreRow
        key={id}
        chore={chore}
        now={now}
        list={list ? undefined : lists.find((l) => l.id === scope)?.name}
        canEdit={store.can("editor", scope)}
        onDone={() => actions.done(chore)}
        onMove={(day) => actions.move(chore, day)}
        onChoose={(what) => setChoosing({ what, id })}
      />
    );
  };
  const chosen = choosing && all.get(choosing.id);
  const nothing = shown.length === 0 ? "No chores yet" : "Nothing left to do";
  return (
    <div class="todo" ref={root}>
      {groups.length === 0 && <p class="empty">{nothing}</p>}
      {groups.map((g) => (
        <details key={g.title} class="group" data-group={g.title} open={g.open || groups.length === 1}>
          <summary>
            <h2>{g.title}</h2>
            <span>{g.chores.length}</span>
          </summary>
          <ul>{g.chores.map(row)}</ul>
        </details>
      ))}
      {doneToday.length > 0 && (
        <details key="done" class="group" data-group="Done today">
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
    </div>
  );
}
