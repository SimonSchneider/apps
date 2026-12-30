import { render } from "preact";
import { describe } from "platform/app.ts";
import { start } from "platform/start.tsx";
import { restoreScroll } from "platform/ui/router.tsx";
import { App, openSession } from "./app.tsx";
import { timersRun } from "./session.ts";
import { butterbean } from "./shared.tsx";

describe(butterbean);
start({
  needsAccount: true,
  open: (user) => openSession(user!),
  show(session, root) {
    render(<App session={session} />, root);
    restoreScroll();
    void navigator.storage?.persist?.(); // ask the browser not to clear our data when space runs low
  },
  busy: () => timersRun(), // only a tap lets a timer make a sound again
});
