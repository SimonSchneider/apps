import { useContext, useEffect, useId, useState } from "preact/hooks";
import { places } from "../../tax/places.ts";
import { FormContext, useReport } from "./base.tsx";
import { TextField } from "./Basic.tsx";
import { ChoiceField } from "./Pickers.tsx";

interface Place {
  kommun: string;
  forsamling: string;
}

interface PlaceProps extends Place {
  /** Gets only what changed. */
  onSave: (fields: Partial<Place>) => void;
  /**
   * A reason from outside why the two can't be saved as they would be, such
   * as a kommun without its församling. It is said under the two: what was
   * chosen stays, and nothing is stored until both can be. In a form that
   * makes something new it sees what the form holds, which gets every choice.
   */
  check?: ((place: Place) => string | undefined) | undefined;
  disabled?: boolean | undefined;
  /** The longest of each that the server takes. */
  maxLength: number;
  /** For tests: where the lists come from. */
  load?: () => Promise<Map<string, string[]>>;
}

/**
 * The kommun and the församling where a Gross Salary is taxed, as
 * Skatteverket spells them. The lists come from Skatteverket and are kept on
 * the device for a week. Without them, as when offline the first time, both
 * can be typed instead.
 */
export function PlaceFields(props: PlaceProps) {
  const id = useId();
  const form = useContext(FormContext);
  const [lists, setLists] = useState<Map<string, string[]> | "loading" | "failed">("loading");
  // What was chosen and refused, and the stored place it was refused over: once that is another one, this is old.
  const [refused, setRefused] = useState<Place & { over: Place }>();
  const held = refused && refused.over.kommun === props.kommun && refused.over.forsamling === props.forsamling ? refused : undefined;
  const place: Place = held ?? props;
  const error = props.check?.({ kommun: place.kommun, forsamling: place.forsamling });
  useReport(id, error !== undefined);
  const save = (fields: Partial<Place>) => {
    if (form || !props.check) return props.onSave(fields);
    const next = { kommun: place.kommun, forsamling: place.forsamling, ...fields };
    if (props.check(next) !== undefined) return setRefused({ ...next, over: { kommun: props.kommun, forsamling: props.forsamling } });
    const changed: Partial<Place> = {};
    if (next.kommun !== props.kommun) changed.kommun = next.kommun;
    if (next.forsamling !== props.forsamling) changed.forsamling = next.forsamling;
    setRefused(undefined);
    if (Object.keys(changed).length > 0) props.onSave(changed);
  };
  const reason = error !== undefined && (
    <p class="field-error" id={`${id}-error`} role="alert">
      {error}
    </p>
  );
  const load = () => {
    setLists("loading");
    (props.load ?? places)().then(setLists, () => setLists("failed"));
  };
  useEffect(load, []);
  if (lists === "loading" || lists === "failed") {
    return (
      <>
        <TextField label="Kommun" value={place.kommun} maxLength={props.maxLength} disabled={props.disabled} onSave={(kommun) => save({ kommun })} />
        <TextField label="Församling" value={place.forsamling} maxLength={props.maxLength} disabled={props.disabled} onSave={(forsamling) => save({ forsamling })} />
        {reason}
        {lists === "failed" && (
          <p class="note field-note" role="status">
            <span>
              The lists of kommuner and församlingar come from Skatteverket, which can’t be reached now. Type them as Skatteverket spells them, in capitals, or{" "}
              <button type="button" class="field-link" onClick={load}>
                try again
              </button>
              .
            </span>
          </p>
        )}
      </>
    );
  }
  const names = (list: readonly string[]) => list.map((name) => ({ value: name, name }));
  const forsamlingar = lists.get(place.kommun) ?? [];
  return (
    <>
      <ChoiceField
        label="Kommun"
        value={place.kommun}
        options={names([...lists.keys()])}
        disabled={props.disabled}
        onSave={(kommun) => {
          // A församling belongs to its kommun, so another kommun has others.
          const kept = (lists.get(kommun) ?? []).includes(place.forsamling);
          save(kept || place.forsamling === "" ? { kommun } : { kommun, forsamling: "" });
        }}
      />
      <ChoiceField label="Församling" value={place.forsamling} options={names(forsamlingar)} disabled={props.disabled || place.kommun === ""} onSave={(forsamling) => save({ forsamling })} />
      {reason}
    </>
  );
}
