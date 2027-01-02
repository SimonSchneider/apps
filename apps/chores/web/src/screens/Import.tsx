import { useState } from "preact/hooks";
import { above, navigate } from "platform/ui/router.tsx";
import { addOld, readOld, type OldList } from "../old.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { count, Screen } from "../ui/widgets.tsx";

/** Takes over the lists of the old app, from the file that export-chores.py makes. */
export function Import() {
  const store = useStore();
  const { toast } = useApp();
  const [found, setFound] = useState<OldList[]>();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [error, setError] = useState(false);
  /** What the chosen file is called, as the button doesn't say. */
  const [name, setName] = useState<string>();
  const chosen = found?.filter((l) => !skipped.includes(l.key)) ?? [];
  const adds = addOld(store, chosen, "count");
  const nothing = adds.lists + adds.chores + adds.dones === 0;
  return (
    <Screen title="Import" back={above("/", "/account")}>
      <p class="lead">Choose the file that you exported from Chore Tracker. Doing it again later only adds what’s new since.</p>
      <label class="button wide file">
        Choose the file
        <input
          type="file"
          accept="application/json,.json"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            setFound(undefined);
            setError(false);
            setName(file?.name);
            if (!file) return;
            try {
              setFound(readOld(await file.text()));
              setSkipped([]);
            } catch {
              setError(true);
            }
          }}
        />
      </label>
      {name && <p class="hint chosen">{name}</p>}
      {error && <p class="error">This file isn’t an export from Chore Tracker.</p>}
      {found && (
        <>
          <ul class="rows">
            {found.map((l) => (
              <li key={l.key}>
                <label class="pick">
                  <input type="checkbox" checked={!skipped.includes(l.key)} onChange={(e) => setSkipped(e.currentTarget.checked ? skipped.filter((k) => k !== l.key) : [...skipped, l.key])} />
                  <span>
                    {l.name}
                    <small>
                      {count(l.chores.length, "chore")}, done {count(l.chores.reduce((n, c) => n + c.dones.length, 0), "time")}
                    </small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p class="hint">
            {nothing ? "Everything in it is here already." : `Adds ${count(adds.lists, "list")}, ${count(adds.chores, "chore")} and ${count(adds.dones, "time")} that something was done.`}
          </p>
          <button
            type="button"
            class="primary wide below"
            disabled={chosen.length === 0}
            onClick={() => {
              addOld(store, chosen);
              toast({ text: nothing ? "Nothing new in that file" : `Imported ${count(adds.chores, "chore")}` });
              navigate("/", { replace: true });
            }}
          >
            Import
          </button>
        </>
      )}
    </Screen>
  );
}
