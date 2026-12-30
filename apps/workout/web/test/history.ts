import type { Session, WorkoutSet } from "../src/log/types.ts";

/**
 * Workouts and sets from a short description, oldest first. "w" is a warm-up:
 *
 *   history([{ squat: ["40w x5", "60x5"] }, { bench: ["50x5"] }])
 */
export function history(days: Record<string, string[]>[]): { sessions: Session[]; sets: WorkoutSet[] } {
  const sessions: Session[] = [];
  const sets: WorkoutSet[] = [];
  days.forEach((day, d) => {
    const startedAt = (d + 1) * 1e6;
    sessions.push({ id: `s${d + 1}`, startedAt, endedAt: startedAt + 5e5 });
    for (const [exerciseId, list] of Object.entries(day)) {
      for (const text of list) {
        const [, weight, w, reps] = text.match(/^([\d.]+)(w?)\s*x(\d+)$/)!;
        const n = sets.length + 1;
        sets.push({
          id: `set${String(n).padStart(4, "0")}`,
          sessionId: `s${d + 1}`,
          exerciseId,
          weight: Number(weight),
          reps: Number(reps),
          warmup: !!w,
          at: startedAt + n,
        });
      }
    }
  });
  return { sessions, sets };
}
