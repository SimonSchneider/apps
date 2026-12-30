// What a workout log consists of. Times are Unix milliseconds, and weights kilos.

export interface Exercise {
  id: string;
  name: string;
}

export interface Session {
  id: string;
  startedAt: number;
  /** null while the workout is going on. */
  endedAt: number | null;
  routineId?: string | null;
  /**
   * The exercises of the routine it was started from. It's a copy, so that
   * swapping one, or editing the routine later, stays apart.
   */
  plan?: string[] | null;
}

export interface WorkoutSet {
  id: string;
  sessionId: string;
  exerciseId: string;
  /** 0 is bodyweight. */
  weight: number;
  reps: number;
  warmup: boolean;
  at: number;
}

export interface Routine {
  id: string;
  name: string;
  exercises: string[];
  createdAt: number;
}

/** In the order they were done. */
export const byAt = (a: WorkoutSet, b: WorkoutSet) => a.at - b.at || (a.id < b.id ? -1 : 1);
