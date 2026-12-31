// The worker of the test's web app: it counts, and says which version of the
// app it is.
import { work } from "platform/worker.ts";

/** The test writes another number here for the next version. */
const VERSION = 1;

export interface Question {
  /** Counts to this. */
  to: number;
  /** Counts without end, to be cancelled. */
  forever?: boolean;
  fail?: boolean;
}

export type Answer = { counted: number } | { version: number; sum: number };

work<Question, Answer>((question, send) => {
  if (question.fail) throw new Error("it can't count");
  let sum = 0;
  for (let n = 1; n <= question.to || question.forever; n++) {
    sum += n;
    if (question.forever ? n % 100_000 === 0 : true) send({ counted: n });
  }
  send({ version: VERSION, sum });
});
