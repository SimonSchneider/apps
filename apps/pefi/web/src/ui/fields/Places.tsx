import { useEffect, useState } from "preact/hooks";
import { places } from "../../tax/places.ts";
import { TextField } from "./Basic.tsx";
import { ChoiceField } from "./Pickers.tsx";

interface PlaceProps {
  kommun: string;
  forsamling: string;
  /** Gets only what changed. */
  onSave: (fields: { kommun?: string; forsamling?: string }) => void;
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
  const [lists, setLists] = useState<Map<string, string[]> | "loading" | "failed">("loading");
  const load = () => {
    setLists("loading");
    (props.load ?? places)().then(setLists, () => setLists("failed"));
  };
  useEffect(load, []);
  if (lists === "loading" || lists === "failed") {
    return (
      <>
        <TextField label="Kommun" value={props.kommun} maxLength={props.maxLength} disabled={props.disabled} onSave={(kommun) => props.onSave({ kommun })} />
        <TextField label="Församling" value={props.forsamling} maxLength={props.maxLength} disabled={props.disabled} onSave={(forsamling) => props.onSave({ forsamling })} />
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
  const forsamlingar = lists.get(props.kommun) ?? [];
  return (
    <>
      <ChoiceField
        label="Kommun"
        value={props.kommun}
        options={names([...lists.keys()])}
        disabled={props.disabled}
        onSave={(kommun) => {
          // A församling belongs to its kommun, so another kommun has others.
          const kept = (lists.get(kommun) ?? []).includes(props.forsamling);
          props.onSave(kept || props.forsamling === "" ? { kommun } : { kommun, forsamling: "" });
        }}
      />
      <ChoiceField label="Församling" value={props.forsamling} options={names(forsamlingar)} disabled={props.disabled || props.kommun === ""} onSave={(forsamling) => props.onSave({ forsamling })} />
    </>
  );
}
