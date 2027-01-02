import { useEffect, useState } from "preact/hooks";
import { Link, navigate } from "platform/ui/router.tsx";
import { loginUrl } from "../api.ts";
import { byName } from "../places.ts";
import { maxLength } from "../schema.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Icon, Screen, Sheet } from "../ui/widgets.tsx";
import { words } from "../words.ts";

const LAST = "homestead-property";

/** The property that was open last on this device. */
export function remember(property: string): void {
  try {
    localStorage.setItem(LAST, property);
  } catch {
    // Then the app starts with the list.
  }
}

function remembered(): string | null {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

/** Where people start: in the property that was open last, or the only one. Otherwise they choose. */
export function Start() {
  const properties = useStore().all("property");
  const last = remembered();
  const to = properties.find((p) => p.id === last) ?? (properties.length === 1 ? properties[0] : undefined);
  useEffect(() => {
    if (to) navigate(`/p/${to.id}`, { replace: true });
  }, [to?.id]);
  return to ? null : <Properties />;
}

/** All properties that the user can see. */
export function Properties() {
  const store = useStore();
  const { status } = useApp();
  const [adding, setAdding] = useState(false);
  const t = words.properties;
  const properties = byName(store.all("property"), words.locale);
  return (
    <Screen title="Homestead">
      {properties.length === 0 && (
        <div class="empty start">
          <img src="/icon.svg" alt="" width="88" height="88" />
          <p class="either">
            <span class={status === "syncing" ? undefined : "unseen"}>{t.getting}</span>
            <span class={status === "syncing" ? "unseen" : undefined}>{t.empty}</span>
          </p>
          {status === "local" && (
            <a class="button" href={loginUrl("/")}>
              {words.signIn}
            </a>
          )}
        </div>
      )}
      <ul class="cards">
        {properties.map((p) => (
          <li key={p.id}>
            <Link href={`/p/${p.id}`} class="card">
              <strong>{p.name}</strong>
              <span>
                {t.places(store.all("place", p.id).length)} · {t.things(store.all("thing", p.id).length)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" class="primary wide below" onClick={() => setAdding(true)}>
        <Icon name="plus" /> {t.new}
      </button>
      {adding && <NewProperty onClose={() => setAdding(false)} />}
    </Screen>
  );
}

function NewProperty(props: { onClose: () => void }) {
  const store = useStore();
  const [name, setName] = useState("");
  return (
    <Sheet title={words.properties.new} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) navigate(`/p/${store.createRoot("property", { name: name.trim() })}`, { replace: true });
        }}
      >
        <label class="field">
          <span>{words.name}</span>
          <input value={name} maxLength={maxLength.property.name} autocomplete="off" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <button type="submit" class="primary wide" disabled={!name.trim()}>
          {words.properties.create}
        </button>
      </form>
    </Sheet>
  );
}
