import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { inOrder } from "../lists.ts";
import { maxLength } from "../schema.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** One list, and what's on it. */
export function List({ id }: { id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [text, setText] = useState("");
  const list = store.get("list", id);
  if (!list) return <Missing list />;
  const items = inOrder(store.all("item", id));
  const canEdit = store.can("editor", id);
  const remove = (item: Row<"item">) => {
    store.remove(item);
    toast({ text: `${item.text} is gone`, action: { label: "Undo", run: () => store.restore(item) } });
  };
  return (
    <Screen
      title={list.name}
      back="/"
      action={
        <Link href={`/lists/${id}/sharing`} class="icon-button" aria-label="Sharing and settings">
          <Icon name="share" />
        </Link>
      }
    >
      {canEdit && (
        <form
          class="add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            store.create("item", id, { text: text.trim(), createdAt: Date.now() });
            setText("");
          }}
        >
          <input aria-label="Add something" placeholder="Add something" value={text} maxLength={maxLength.item.text} enterKeyHint="done" autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} />
          <button type="submit" class="primary">
            Add
          </button>
        </form>
      )}
      {items.length === 0 && <p class="empty">Nothing here yet</p>}
      <ul class="rows items">
        {items.map((item) => (
          <li key={item.id}>
            <label>
              <input type="checkbox" checked={item.done} disabled={!canEdit} onChange={(e) => store.update(item, { done: e.currentTarget.checked })} />
              <span>{item.text}</span>
            </label>
            {canEdit && (
              <button type="button" class="icon-button quiet" aria-label={`Delete ${item.text}`} onClick={() => remove(item)}>
                <Icon name="trash" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </Screen>
  );
}
