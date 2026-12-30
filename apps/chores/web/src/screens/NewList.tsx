import { useState } from "preact/hooks";
import { maxLength } from "../schema.gen.ts";
import { useStore } from "../ui/context.tsx";
import { Sheet } from "../ui/widgets.tsx";

export function NewList(props: { onClose: () => void; onCreated: (id: string) => void }) {
  const store = useStore();
  const [name, setName] = useState("");
  return (
    <Sheet title="New list" onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          props.onClose();
          props.onCreated(store.createRoot("list", { name: name.trim() }));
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
