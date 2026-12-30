import { useState } from "preact/hooks";

/** A name that saves when people leave the field, or press Enter. */
export function NameField(props: { label: string; value: string; maxLength: number; disabled: boolean; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState<string | undefined>();
  const save = () => {
    const value = draft?.trim();
    if (value && value !== props.value) props.onSave(value);
    setDraft(undefined);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label class="field">
        <span>{props.label}</span>
        <input
          value={draft ?? props.value}
          maxLength={props.maxLength}
          disabled={props.disabled}
          enterKeyHint="done"
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={save}
        />
      </label>
    </form>
  );
}
