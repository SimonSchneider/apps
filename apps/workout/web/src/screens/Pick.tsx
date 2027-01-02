import { above, goBack, navigate } from "platform/ui/router.tsx";
import { exerciseId, exerciseOrder, fmtSet } from "../log/logic.ts";
import { byAt, type Session, type WorkoutSet } from "../log/types.ts";
import { useTraining } from "../ui/context.tsx";
import { COMMON, ExercisePicker } from "../ui/picker.tsx";

/** Choosing the exercise to log. */
export function Pick({ session }: { session: Session }) {
  const training = useTraining();
  const { nameOf, swap } = training;
  const { suggested, recent, more } = training.suggestions(session.id);
  const doneToday = new Set(exerciseOrder(training.sets(), session.id));
  const lastWorking = new Map<string, WorkoutSet>();
  for (const s of [...training.sets()].sort(byAt)) if (!s.warmup) lastWorking.set(s.exerciseId, s);
  const named = (ids: string[]) => ids.map((id) => ({ id, name: nameOf(id) }));
  return (
    <ExercisePicker
      title={swap ? `Instead of ${nameOf(swap)}` : "Exercise"}
      back={above("/", "/workout")}
      groups={[
        ["Up next", named(suggested.filter((id) => id !== swap))],
        ["Your exercises", named(recent)],
        [suggested.length || recent.length ? "More" : COMMON, more.map((name) => ({ id: exerciseId(name), name }))],
      ]}
      onPick={(name) => {
        training.choose(name);
        if (training.pickerPushed) goBack("/workout");
        else navigate("/workout", { replace: true });
      }}
      hint={(id) => `${doneToday.has(id) ? "✓ " : ""}${lastWorking.has(id) ? fmtSet(lastWorking.get(id)!) : ""}`}
    />
  );
}
