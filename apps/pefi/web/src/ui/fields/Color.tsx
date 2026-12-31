import { useId } from "preact/hooks";
import { ownColor } from "../charts/colors.ts";
import { Reason, useChosen, type FieldProps } from "./base.tsx";
import { COLOR_NAMES, PALETTE, readColor } from "./palette.ts";

interface ColorProps extends FieldProps<string> {
  /**
   * The color that shows while none is chosen, as CSS: `automaticOf` of
   * palette.ts for an Account Type, a category or a Special Date. With it,
   * "Automatic" is a choice, which is stored as "".
   */
  automatic?: string | undefined;
}

/**
 * A color, stored as #rrggbb: one of the charts' eight, which are told apart
 * with color blindness, or any other from the device's own picker. It saves
 * when one is chosen.
 */
export function ColorField(props: ColorProps) {
  const id = useId();
  const chosen = useChosen(props);
  const value = props.value.toLowerCase();
  const other = value !== "" && !(PALETTE as readonly string[]).includes(value);
  const choose = (color: string) => void chosen.save(color);
  return (
    <div class="field field-color" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`}>{props.label}</span>
      <span class="field-swatches">
        {props.automatic !== undefined && (
          <button type="button" class="field-swatch auto" style={{ "--c": props.automatic }} aria-pressed={value === ""} aria-label="Automatic" title="Automatic" disabled={props.disabled} onClick={() => choose("")}>
            A
          </button>
        )}
        {PALETTE.map((color, i) => (
          <button
            key={color}
            type="button"
            class={`field-swatch${ownColor(color).class}`}
            style={{ "--c": color }}
            aria-pressed={value === color}
            aria-label={COLOR_NAMES[i]}
            title={COLOR_NAMES[i]}
            disabled={props.disabled}
            onClick={() => choose(color)}
          />
        ))}
        <label class={`field-swatch other${other ? ownColor(value).class : ""}`} style={other ? { "--c": value } : undefined} data-chosen={other} title="Another color">
          <input
            type="color"
            aria-label={`${props.label}: another color`}
            value={other ? value : "#808080"}
            disabled={props.disabled}
            onChange={(e) => {
              try {
                choose(readColor(e.currentTarget.value));
              } catch {
                // The device's picker gives nothing else than a color.
              }
            }}
          />
          <span aria-hidden="true">…</span>
        </label>
      </span>
      <Reason id={id} error={chosen.error} />
      {props.hint && chosen.error === undefined && <small class="field-hint">{props.hint}</small>}
    </div>
  );
}
