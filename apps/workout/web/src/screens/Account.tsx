import { useContext } from "preact/hooks";
import { Account as Shared } from "platform/ui/account.tsx";
import { useChanges } from "platform/ui/hooks.ts";
import type { Health, Watch } from "../health.ts";
import { Section } from "../ui/account.tsx";
import { StatusContext, useApp } from "../ui/context.tsx";
import { exportData, importData } from "../ui/files.ts";

export function Account() {
  const app = useApp();
  const status = useContext(StatusContext);
  return (
    <Shared {...app} status={status} back={null}>
      <Section title="Backup files" text="A file with everything you logged, to keep or to bring here from somewhere else.">
        <button type="button" class="btn small" onClick={() => exportData(app)}>
          Export backup
        </button>
        <button type="button" class="btn small" onClick={() => importData(app)}>
          Import backup
        </button>
      </Section>
      {app.health && <AppleHealth health={app.health} />}
    </Shared>
  );
}

/** Only in the app for iPhone, as a browser can't reach Apple Health. */
function AppleHealth(props: { health: Health }) {
  const health = useChanges(props.health);
  const { toast } = useApp();
  const { since, result, problem, watch } = health;
  if (since === undefined) {
    const turnOn = async () => {
      if (!(await health.turnOn())) toast("Apple Health doesn’t let Workout save workouts. You can allow it in Settings, under Health.");
    };
    return (
      <Section
        title="Apple Health"
        text="Save the workouts you finish to Apple Health as strength training. With an Apple Watch, a workout you start here is recorded there too, with your heart rate and calories. What you lifted stays here."
      >
        <button type="button" class="btn small" onClick={() => void turnOn()}>
          Save workouts to Apple Health
        </button>
      </Section>
    );
  }
  const there = result && `${result.there} ${result.there === 1 ? "is" : "are"} there now.`;
  const failed = result?.failed ? `${result.failed} couldn’t be saved, and will be tried again.` : "";
  const turnOff = () => {
    health.turnOff();
    toast("Workouts are no longer saved to Apple Health. Those that are there stay.");
  };
  return (
    <Section
      title="Apple Health"
      text={["Workouts you finish are saved to Apple Health as strength training, and recorded on Apple Watch if you have one.", there, failed, WATCH[watch.state], problem && `Last answer: ${problem}.`]
        .filter(Boolean)
        .join(" ")}
    >
      {since > 0 && (
        <button type="button" class="btn small" onClick={() => health.withEarlier()}>
          Save earlier workouts too
        </button>
      )}
      <button type="button" class="btn small" onClick={turnOff}>
        Stop saving to Apple Health
      </button>
    </Section>
  );
}

const WATCH: Record<Watch["state"], string> = {
  no: "",
  starting: "Apple Watch was asked to record, and hasn’t answered yet.",
  yes: "Apple Watch is recording.",
  lost: "Apple Watch was recording, and the phone no longer hears from it. End the workout there.",
};
