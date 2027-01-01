import { useState } from "preact/hooks";
import { navigate } from "platform/ui/router.tsx";
import { createEconomy, economies } from "../model/economy.ts";
import { maxLength } from "../schema.gen.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Icon, Screen, Sheet } from "../ui/widgets.tsx";
import { OpenFile } from "./settings/File.tsx";

/** Every economy the user takes part in, to open another one, to start one, or to open one that was saved as a file. Nearly everyone has exactly one. */
export function Economies() {
  const store = useStore();
  const { economy, open, status } = useApp();
  const [adding, setAdding] = useState(false);
  const go = (id: string) => {
    open(id);
    navigate("/");
  };
  return (
    <Screen title="Economies" back={economy ? "/more" : "/"}>
      <ul class="choices">
        {economies(store).map((e) => {
          const members = store.scope(e.id)?.members ?? 1;
          return (
            <li key={e.id}>
              <button type="button" class="choice" aria-pressed={e.id === economy?.id} onClick={() => go(e.id)}>
                <span>
                  <strong>{e.name}</strong>
                  <small>{status === "local" ? "On this device" : members > 1 ? `Shared by ${members}` : "Only you"}</small>
                </span>
                {e.id === economy?.id && <span class="hint">Open</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" class="wide below" onClick={() => setAdding(true)}>
        <Icon name="plus" /> New economy
      </button>
      <OpenFile class="wide below" />
      {adding && <NewEconomy onClose={() => setAdding(false)} onMade={go} />}
    </Screen>
  );
}

function NewEconomy(props: { onClose: () => void; onMade: (id: string) => void }) {
  const store = useStore();
  const [name, setName] = useState("");
  return (
    <Sheet title="New economy" onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) props.onMade(createEconomy(store, name.trim()));
        }}
      >
        <label class="field">
          <span>Name</span>
          <input value={name} maxLength={maxLength.economy.name} autocomplete="off" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <button type="submit" class="primary wide" disabled={!name.trim()}>
          Create economy
        </button>
      </form>
    </Sheet>
  );
}
