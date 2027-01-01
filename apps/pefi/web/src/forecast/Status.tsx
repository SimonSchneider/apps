// How a forecast is doing, as a line under its chart: how far it is, how
// long it took on this device, or why there is none and what to do about it.
import { Link } from "platform/ui/router.tsx";
import { useChanges } from "platform/ui/hooks.ts";
import { taxTables } from "../tax/here.ts";
import { Icon } from "../ui/widgets.tsx";
import type { Forecast } from "./follow.ts";
import { type Problem, missingSaid, problemOf, progressSaid } from "./said.ts";

/** Whether Skatteverket can't be reached: the device says it is offline, or the last request failed. */
export function useOffline(): boolean {
  const tables = useChanges(taxTables);
  return tables.failed || !navigator.onLine;
}

export function ForecastStatus({ forecast, done }: { forecast: Forecast; /** What a finished forecast says before how long it took: "To 1 Jan 2045". */ done?: string | undefined }) {
  const offline = useOffline();
  if (forecast.error !== undefined) return <ProblemNote problem={problemOf(forecast.error, forecast.missing, offline)} onRetry={forecast.retry} />;
  const said = progressSaid(forecast);
  return (
    <>
      {said !== undefined && (
        <p class="forecast-status" role="status" data-running={forecast.running ? "" : undefined}>
          {forecast.running ? <progress max={1} value={forecast.progress > 0 ? forecast.progress : undefined} aria-label="Working out the forecast" /> : null}
          <span>{forecast.running || done === undefined ? said : `${done} · ${said}`}</span>
        </p>
      )}
      {forecast.missing.length > 0 && (
        <p class="note forecast-note">
          <Icon name="warning" />
          <span>
            Worked out without {missingSaid(forecast.missing)} from Skatteverket, which {forecast.missing.length === 1 ? "isn’t" : "aren’t"} on this device yet: a gross Salary is taxed by another year’s table meanwhile.{" "}
            {offline ? "It is fetched the next time the device is online." : "Fetching it…"}
          </span>
        </p>
      )}
    </>
  );
}

/** Why there is no forecast, or no sum, and what to do about it. */
export function ProblemNote({ problem, onRetry, class: more }: { problem: Problem; onRetry?: (() => void) | undefined; class?: string }) {
  return (
    <div class={`note forecast-note${more ? ` ${more}` : ""}`} role="alert">
      <Icon name="warning" />
      <div>
        <p>
          {problem.text}{" "}
          {problem.link && <Link href={problem.link.href}>{problem.link.text}</Link>}
          {problem.retry && onRetry && (
            <button
              type="button"
              class="text-button"
              onClick={() => {
                // Skatteverket is asked again at once, not when the minute after a failed request has passed.
                void taxTables.retry();
                onRetry();
              }}
            >
              Try again
            </button>
          )}
        </p>
        {problem.detail !== undefined && (
          <details>
            <summary>What the calculation says</summary>
            <p>{problem.detail}</p>
          </details>
        )}
      </div>
    </div>
  );
}
