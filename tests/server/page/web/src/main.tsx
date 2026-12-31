// The page of the test's web app. It only has a worker to ask, which
// web.test.ts does from a browser.
import { startWork } from "platform/worker.ts";
import type { Answer, Question } from "./worker.ts";

interface Asked {
  answers: Answer[];
  /** How it ended: true at its end, false when cancelled, or why it failed. */
  finished: boolean | string;
  /** How many answers came after it was cancelled. */
  late: number;
}

declare global {
  interface Window {
    ask(question: Question): Promise<Asked>;
  }
}

if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");

/** Asks the worker, and cancels at the first answer of one that never ends. */
window.ask = async (question) => {
  const answers: Answer[] = [];
  let late = 0;
  let cancelled = false;
  const asked = startWork<Question, Answer>(question, (answer) => {
    if (cancelled) late++;
    answers.push(answer);
    if (question.forever) {
      asked.cancel();
      cancelled = true;
    }
  });
  const finished = await asked.finished.catch((err: Error) => err.message);
  if (cancelled) await new Promise((wait) => setTimeout(wait, 200));
  return { answers, finished, late };
};
