// Addresses of the app's screens. Ids can be anything that a file had.
import { match } from "platform/ui/router.tsx";

export const workoutPath = (id: string): string => `/session/${encodeURIComponent(id)}`;
/** Where a phone picks another exercise for an earlier workout. */
export const addToWorkoutPath = (id: string): string => `${workoutPath(id)}/add`;
export const exercisePath = (id: string): string => `/exercises/${encodeURIComponent(id)}`;
export const routinePath = (id: string): string => `/routines/${encodeURIComponent(id)}`;

/** The id in an address like "/session/:id", or undefined if it's another one. */
export function idIn(pattern: string, path: string): string | undefined {
  const id = match(pattern, path)?.["id"];
  try {
    return id && decodeURIComponent(id);
  } catch {
    return id; // not encoded by us
  }
}
