import { h } from "preact";
import { navigate } from "platform/ui/router.tsx";
import { sessionSets } from "../log/logic.ts";
import type { Routine, Session } from "../log/types.ts";
import { primeAudio } from "./alerts.ts";
import { useApp } from "./context.tsx";
import { Confirm, plural } from "./widgets.tsx";

/** Beginning, resuming and discarding workouts, from wherever that's offered. */
export function useWorkoutActions() {
  const { training, show, toast } = useApp();
  return {
    start(routine?: Routine | null): void {
      void navigator.storage?.persist?.();
      primeAudio();
      training.start(routine);
      navigate("/workout");
    },
    resume: () => navigate("/workout"),
    continue(session: Session): void {
      training.continue(session);
      navigate("/workout", { replace: true });
    },
    /** Only asks if that loses logged sets. */
    discard(session: Session): void {
      const count = sessionSets(training.sets(), session.id).length;
      const run = () => toast("Workout discarded", training.discard(session).undo);
      if (!count) run();
      else show(h(Confirm, { question: `Discard this workout and its ${plural(count, "set")}?`, action: "Discard workout", onConfirm: run }));
    },
  };
}
