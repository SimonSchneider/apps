import type { Brought as BroughtOver } from "../sync/before.ts";
import { useApp } from "../ui/context.tsx";
import { useState } from "preact/hooks";
import { savedAs } from "platform/english.tsx";
import { saveJson } from "platform/ui/save.ts";
import { plural, Sheet } from "../ui/widgets.tsx";

const FILE = "workout-old-version.json";

/** Tells what came over from the app before this one. */
export function Brought({ brought }: { brought: BroughtOver }) {
  const { show } = useApp();
  const [saved, setSaved] = useState<string>();
  const { workouts, others, unreadable, broken, waiting, told } = brought;
  const parts = [workouts && plural(workouts, "workout"), others && plural(others, "other change")].filter(Boolean);
  const close = () => {
    told();
    show();
  };
  return (
    <Sheet>
      <h2>Workout has a new version</h2>
      {parts.length > 0 && <p>It brought over {parts.join(" and ")} that had only been on this device.</p>}
      {waiting > 0 && <p>{plural(waiting, "change")} of another account on this device will come over when they sign in here.</p>}
      {unreadable.length > 0 && <p class="problem">Some changes couldn’t be brought over. Save them as a file to not lose them.</p>}
      {broken && <p class="problem">The old version’s data on this device couldn’t be opened. It’s still there, and is tried again the next time you open the app.</p>}
      {unreadable.length > 0 && (
        <button
          type="button"
          class="btn primary"
          onClick={() => {
            saveJson(FILE, { app: "workout", version: 1, records: unreadable });
            setSaved(FILE);
          }}
        >
          Save file
        </button>
      )}
      {/* Said here, as a message at the bottom would lie under this. */}
      {saved && (
        <p class="hint" role="status">
          {savedAs(saved)}
        </p>
      )}
      <button type="button" class={unreadable.length > 0 ? "btn ghost" : "btn primary"} onClick={close}>
        {unreadable.length > 0 ? "Done" : "OK"}
      </button>
    </Sheet>
  );
}
