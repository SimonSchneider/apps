import { render } from "preact";
import { describe } from "platform/app.ts";
import { openSession } from "platform/session.ts";
import { start } from "platform/start.tsx";
import { restoreScroll } from "platform/ui/router.tsx";
import { App } from "./app.tsx";
import { newapp } from "./shared.tsx";

describe(newapp);
start({
  open: (user) => openSession(user),
  show(session, root) {
    render(<App session={session} />, root);
    restoreScroll();
    void navigator.storage?.persist?.(); // ask the browser not to clear our data when space runs low
  },
});
