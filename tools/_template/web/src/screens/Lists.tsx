import { useState } from "preact/hooks";
import { Link, navigate } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { maxLength } from "../schema.gen.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { count, Icon, Screen, Sheet } from "../ui/widgets.tsx";

/** All lists that the user can see. Also where people start. */
export function Lists() {
  const store = useStore();
  const { status } = useApp();
  const [adding, setAdding] = useState(false);
  const lists = store.all("list").sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Screen
      title="New app"
      action={
        <Link href="/account" class="icon-button" aria-label="Account">
          <Icon name="account" />
        </Link>
      }
    >
      {lists.length === 0 && (
        <div class="empty start">
          <img src="/icon.svg" alt="" width="88" height="88" />
          <p>{status === "syncing" ? "Getting your lists…" : "Lists for yourself, or to share with others."}</p>
          {status === "local" && (
            <a class="button" href={loginUrl("/")}>
              Sign in
            </a>
          )}
        </div>
      )}
      <ul class="cards">
        {lists.map((l) => {
          const left = store.all("item", l.id).filter((i) => !i.done).length;
          return (
            <li key={l.id}>
              <Link href={`/lists/${l.id}`} class="card">
                <strong>{l.name}</strong>
                <span>{left === 0 ? "Nothing left" : `${count(left, "thing")} left`}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <button type="button" class="primary wide below" onClick={() => setAdding(true)}>
        <Icon name="plus" /> New list
      </button>
      {adding && <NewList onClose={() => setAdding(false)} />}
    </Screen>
  );
}

function NewList(props: { onClose: () => void }) {
  const store = useStore();
  const [name, setName] = useState("");
  return (
    <Sheet title="New list" onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) navigate(`/lists/${store.createRoot("list", { name: name.trim() })}`);
        }}
      >
        <label class="field">
          <span>Name</span>
          <input value={name} maxLength={maxLength.list.name} autocomplete="off" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <button type="submit" class="primary wide" disabled={!name.trim()}>
          Create list
        </button>
      </form>
    </Sheet>
  );
}
