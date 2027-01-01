import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { cleanName } from "../log/logic.ts";
import { Header } from "./widgets.tsx";

export interface Choice {
  id: string;
  name: string;
}

export type Group = [title: string, items: Choice[]];

/** What the list of exercises that everyone starts with is called while it's the only one. After that it's "More". */
export const COMMON = "Common exercises";

/** A searchable list of exercises. */
export function ExercisePicker(props: {
  title: string;
  /** Where Back leads if the app was opened here. */
  back: string;
  action?: ComponentChildren;
  groups: Group[];
  onPick: (name: string) => void;
  hint: (id: string) => string;
  /** Whether it's among those picked, if there can be more than one. */
  picked?: (id: string) => boolean;
}) {
  const [query, setQuery] = useState("");
  const q = cleanName(query).toLowerCase();
  const pick = (name: string) => {
    setQuery("");
    props.onPick(name);
  };
  const groups = props.groups.map(([title, items]): Group => [title, items.filter((it) => it.name.toLowerCase().includes(q))]);
  const found = groups.flatMap(([, items]) => items);
  const exact = found.find((it) => it.name.toLowerCase() === q);
  const names = new Set(found.map((it) => it.name));
  /** Enter takes what was typed: the exercise of that name, the only one that's left, or a new one. With several left it's for the finger to say which. */
  const enter = (field: HTMLInputElement) => {
    field.blur();
    if (!q) return;
    if (exact) pick(exact.name);
    else if (names.size === 1) pick(found[0]!.name);
    else if (!names.size) pick(query);
  };
  return (
    <main class="view picker">
      <Header title={props.title} back={props.back} action={props.action} />
      <input
        class="search"
        type="search"
        placeholder="Search or add new"
        aria-label="Search or add an exercise"
        autocomplete="off"
        enterKeyHint="done"
        value={query}
        onInput={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.isComposing && enter(e.currentTarget)}
      />
      <div class="picker-list">
        {groups.map(
          ([title, items]) =>
            items.length > 0 && [
              <h2 key={title}>{title}</h2>,
              ...items.map(({ id, name }) => (
                <button key={id} type="button" class="pick" aria-pressed={props.picked?.(id)} onClick={() => pick(name)}>
                  <span>{name}</span>
                  <span class="pick-hint num">{props.hint(id)}</span>
                </button>
              )),
            ],
        )}
        {q && !exact && (
          <button type="button" class="pick add" onClick={() => pick(query)}>
            Add “{cleanName(query)}”
          </button>
        )}
      </div>
    </main>
  );
}
