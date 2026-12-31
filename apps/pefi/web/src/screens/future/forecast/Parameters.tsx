// The Forecast page's parameters, as pefigo has them. Each applies when its
// field is left, and is kept in the address.
import { ChoiceField, PatternField, PercentField, TextField, WholeField } from "../../../ui/fields/index.ts";
import { num } from "../../../ui/format.ts";
import { DEFAULTS, MAX_SAMPLES, MIN_SAMPLES, type View, durationError } from "./address.ts";

const GROUPS = [
  { value: "type", name: "Account type" },
  { value: "none", name: "Account" },
  { value: "total", name: "Everything together" },
] as const;

const HISTORY = [
  { value: "same", name: "As long as the forecast" },
  { value: "all", name: "All of it" },
] as const;

export function Parameters({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <section class="card forecast-parameters" aria-label="Parameters">
      <h2>Parameters</h2>
      <ChoiceField label="A line for each" value={view.group} options={GROUPS} onSave={(group) => onChange({ ...view, group })} />
      <TextField
        label="Duration"
        value={view.duration}
        maxLength={20}
        required
        placeholder={DEFAULTS.duration}
        check={durationError}
        hint="How far the forecast runs from its start: 1y, 6m, 10y. A year is 365 days and a month 30."
        onSave={(duration) => onChange({ ...view, duration })}
      />
      <WholeField
        label="Samples"
        value={view.samples}
        human
        min={MIN_SAMPLES}
        max={MAX_SAMPLES}
        hint={`How many possible futures are followed: more are steadier and slower. 2k is ${num(2000)}.`}
        onSave={(samples) => onChange({ ...view, samples: samples ?? DEFAULTS.samples })}
      />
      <PercentField
        label="Band"
        value={view.band}
        check={(band) => (band === null || band < 0 || band > 1 ? "The band holds between 0 and 100 % of the outcomes." : undefined)}
        hint="The share of outcomes inside the band around each line. 0 for no band."
        onSave={(band) => onChange({ ...view, band: band ?? 0 })}
      />
      <PatternField label="A point" value={view.interval} recurring hint="The days the forecast has a point on." onSave={(interval) => onChange({ ...view, interval })} />
      <ChoiceField label="History before it" value={view.history} options={HISTORY} onSave={(history) => onChange({ ...view, history })} />
    </section>
  );
}
