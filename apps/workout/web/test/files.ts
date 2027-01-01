// What tests/app needs to know about Workout's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { Log } from "../src/log/log.ts";
import { openBackup, savedLog } from "../src/log/file.ts";

export const files: FilesTest = {
  examples(store) {
    const log = new Log(store);
    const routine = log.put("routine", { name: "Legs", exercises: ["ex-squat", "ex-dip"], createdAt: 5 });
    log.putAll([{ type: "exercise", id: "ex-squat", name: "Squat" }, { type: "exercise", id: "ex-dip", name: "Dip" }]);
    const sessionId = log.put("session", { startedAt: 1000, endedAt: 2000, plan: ["ex-squat"], routineId: routine });
    log.put("set", { sessionId, exerciseId: "ex-squat", weight: 100, reps: 5, warmup: false, at: 1500 });
    log.put("set", { sessionId, exerciseId: "ex-squat", weight: 40, reps: 8, warmup: true, at: 1200 });
  },
  save: (store) => JSON.stringify(savedLog(new Log(store))),
  open: (store, text) => openBackup(new Log(store), text),
  // The key is part of the id, and false and nothing mean the same there.
  unfilled: ["exercise.key", "session.key", "set.key", "routine.key", "set.warmup"],
  changes: ["log.createdAt"],
};
