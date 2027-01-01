// Account types and budget categories are the same kind of thing: a name and
// a color that other things are grouped by. Deleting one deletes nothing else:
// what was in it just no longer is, as in pefigo.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { useBook } from "../../model/useBook.ts";
import { maxLength } from "../../schema.ts";
import { painted } from "../../ui/charts/colors.ts";
import { useApp, useStore } from "../../ui/context.tsx";
import { makeWithUndo, removing } from "../../ui/edit.ts";
import { automaticOf, ColorField, EditList, NewSheet, paintOf, TextField, UNCATEGORIZED, useDraft, useFields } from "../../ui/fields/index.ts";
import { count, Screen } from "../../ui/widgets.tsx";

type Group = "accountType" | "category";

const texts = {
  accountType: {
    title: "Account types",
    lead: "Account types group your accounts, on the overview, in the forecast and in the cashflows. An account without one is Uncategorized.",
    add: "Add an account type",
    fresh: "New account type",
    made: "Add the account type",
    remove: "Delete this account type",
    empty: "No account types yet.",
    used: (n: number) => count(n, "account"),
    after: (n: number) => (n === 0 ? "" : `, and ${count(n, "account")} ${n === 1 ? "is" : "are"} now ${UNCATEGORIZED}`),
  },
  category: {
    title: "Categories",
    lead: "Categories divide the budget. A transfer, a salary, a bill and an account’s interest can each have one.",
    add: "Add a category",
    fresh: "New category",
    made: "Add the category",
    remove: "Delete this category",
    empty: "No categories yet.",
    used: (n: number) => count(n, "entry", "entries"),
    after: (n: number) => (n === 0 ? "" : `, and ${count(n, "entry", "entries")} ${n === 1 ? "has" : "have"} no category now`),
  },
};

export function AccountTypes({ economy }: { economy: Row<"economy"> }) {
  return <Groups kind="accountType" economy={economy} />;
}

export function Categories({ economy }: { economy: Row<"economy"> }) {
  return <Groups kind="category" economy={economy} />;
}

function Groups({ kind, economy }: { kind: Group; economy: Row<"economy"> }) {
  const store = useStore();
  const app = useApp();
  const book = useBook();
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState<string>();
  const text = texts[kind];
  if (!book) return null;
  const can = store.can("editor", economy.id);
  const all: Row<Group>[] = book[kind];
  const rows = [...all].sort((a, b) => a.name.localeCompare(b.name, "sv") || (a.id < b.id ? -1 : 1));
  const uses = (row: Row<Group>) => removing(book, [row]).changed.length;
  return (
    <Screen title={text.title} back="/more">
      <p class="lead">{text.lead}</p>
      <EditList
        label={text.title}
        rows={rows}
        fresh={fresh}
        empty={text.empty}
        disabled={!can}
        summary={(row) => (
          <>
            <span {...painted(paintOf(all, row), "swatch")} />
            {row.name || "No name"}
          </>
        )}
        note={(row) => (uses(row) > 0 ? text.used(uses(row)) : "Not used")}
        add={{ label: text.add, run: () => setAdding(true) }}
        deleteLabel={text.remove}
        onDelete={(row) => {
          const step = removing(book, [row]);
          makeWithUndo(app, step, `${row.name} is deleted${text.after(step.changed.length)}`);
        }}
      >
        {(row) => <GroupFields row={row} automatic={automaticOf(all, row)} />}
      </EditList>
      {adding && (
        <NewGroup
          title={text.fresh}
          action={text.made}
          automatic={automaticOf(all)}
          onClose={() => setAdding(false)}
          onCreate={(fields) => {
            setFresh(store.create(kind, economy.id, { ...fields, createdAt: Date.now() }));
            setAdding(false);
          }}
        />
      )}
    </Screen>
  );
}

function GroupFields({ row, automatic }: { row: Row<Group>; automatic: string }) {
  const f = useFields(row);
  return (
    <>
      <TextField label="Name" {...f.field("name")} maxLength={maxLength[row.type].name} required />
      <ColorField label="Color" {...f.field("color")} automatic={automatic} />
    </>
  );
}

function NewGroup(props: { title: string; action: string; automatic: string; onClose: () => void; onCreate: (fields: { name: string; color: string }) => void }) {
  const draft = useDraft({ name: "", color: "" });
  return (
    <NewSheet title={props.title} action={props.action} ready={draft.values.name.trim() !== ""} onClose={props.onClose} onCreate={() => props.onCreate(draft.values)}>
      <TextField label="Name" {...draft.field("name")} maxLength={maxLength.accountType.name} required />
      <ColorField label="Color" {...draft.field("color")} automatic={props.automatic} />
    </NewSheet>
  );
}
