// The log as a file, in the format that the app has always had. A program gets
// the same with a backup token.
import type { Log } from "./log.ts";
import type { LogRecord } from "./records.ts";

export const savedLog = (log: Log): { app: "workout"; version: 1; records: LogRecord[] } => ({ app: "workout", version: 1, records: log.export() });

/** Adds what the log doesn't have yet. Throws if the file isn't one of the app's. */
export function openBackup(log: Log, text: string): ReturnType<Log["import"]> {
  const data = JSON.parse(text);
  if (data?.app !== "workout" || !Array.isArray(data.records)) throw new Error("not a backup");
  return log.import(data.records);
}
