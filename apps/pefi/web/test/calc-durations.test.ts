import assert from "node:assert/strict";
import { formatDays, formatDuration, parseDays, parseDuration } from "../src/calc/duration.ts";
import { answerOrError, keys, same, vectors } from "./calc-vectors.ts";

const file = vectors("durations");

interface Parse {
  in: string;
  days?: number;
  error?: string;
}

interface Format {
  days: number;
  text: string;
}

// pefigo counts days in 64 bits. Here they are numbers, so the days of the few vectors beyond 2^53 are the nearest number, as JSON.parse reads them too.
function parses(parse: (text: string) => number): (vector: unknown) => void {
  return (vector) => {
    const v = keys<Parse>(vector, ["in"], ["days", "error"]);
    answerOrError(
      v,
      ["days"],
      () => parse(v.in),
      (days) => same(days, v.days),
    );
  };
}

function formats(format: (days: number) => string): (vector: unknown) => void {
  return (vector) => {
    const v = keys<Format>(vector, ["days", "text"]);
    assert.equal(format(v.days), v.text);
  };
}

file.section("parse", parses(parseDuration));
file.section("format", formats(formatDuration));
file.section("parse_days", parses(parseDays));
file.section("format_days", formats(formatDays));

file.done();
