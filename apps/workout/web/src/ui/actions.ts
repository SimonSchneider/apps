import { navigate } from "platform/ui/router.tsx";
import type { Routine, Session } from "../log/types.ts";
import { primeAudio } from "./alerts.ts";
import { useApp } from "./context.tsx";

/** Beginning, resuming and discarding workouts, from wherever that's offered. */
export function useWorkoutActions() {
  const { training, toast } = useApp();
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
    /** Doesn't ask, as Undo brings all of it back. */
    discard: (session: Session) => toast("Workout discarded", training.discard(session).undo),
  };
}
