import { render } from "preact";
import { describe } from "platform/app.ts";
import { start } from "platform/start.tsx";
import { restoreScroll } from "platform/ui/router.tsx";
import { App, openSession } from "./app.tsx";
import { workout } from "./shared.tsx";
import { replaceHome } from "./start.ts";
import { userBefore } from "./sync/before.ts";

// The app before this one had addresses like /#/exercises.
if (location.hash.startsWith("#/")) history.replaceState(null, "", location.hash.slice(1));

describe(workout);
start({
  userBefore,
  open: openSession,
  show(session, root) {
    session.training.closeStale();
    replaceHome(root, () => render(<App session={session} />, root));
    if (location.pathname !== "/") restoreScroll();
  },
  // Nothing may come between the sets of a workout.
  busy: (session) => !!session.training.active() || session.busy,
});
