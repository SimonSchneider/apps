import type { Row } from "platform/sync/store.ts";
import { DEFAULT_INTERVAL, DEFAULT_SAMPLES, DEFAULT_START_DAYS } from "../../calc/plans/given.ts";
import { PatternField, useFields, WholeField } from "../../ui/fields/index.ts";
import { num } from "../../ui/format.ts";
import { Card, Screen } from "../../ui/widgets.tsx";

/** As pefigo's settings page: the range the samples must be within. */
const MIN_SAMPLES = 100;
const MAX_SAMPLES = 100_000;

/** How the forecast on the overview is worked out. What isn't set has pefigo's default, which the fields show. */
export function ForecastSettings({ economy }: { economy: Row<"economy"> }) {
  const f = useFields(economy);
  const interval = f.field("forecastInterval");
  const startDays = f.field("forecastStartDays");
  return (
    <Screen title="Forecast settings" back="/more">
      <p class="lead">How the forecast on the overview is worked out. The forecast page has its own horizon and samples.</p>
      <Card>
        <WholeField
          label="Samples"
          {...f.field("forecastSamples")}
          human
          optional
          min={MIN_SAMPLES}
          max={MAX_SAMPLES}
          placeholder={num(DEFAULT_SAMPLES)}
          hint={`How many possible futures a forecast follows: more are steadier and slower. Between ${num(MIN_SAMPLES)} and ${num(MAX_SAMPLES)}, and 5k is 5 000. Left empty, it is ${num(DEFAULT_SAMPLES)}.`}
        />
      </Card>
      <Card>
        <PatternField label="The forecast reports" {...interval} value={interval.value || DEFAULT_INTERVAL} recurring hint="The days the forecast has a point on. Once a year is enough for decades." />
      </Card>
      <Card>
        <PatternField
          label="A forecast may start"
          {...startDays}
          value={startDays.value || DEFAULT_START_DAYS}
          recurring
          hint="A forecast starts on the first of these days on or after the latest balance of any account. With the 1st of every month, one made in the middle of a month starts at the next."
        />
      </Card>
    </Screen>
  );
}
