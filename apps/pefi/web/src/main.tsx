import { render } from "preact";
import { describe } from "platform/app.ts";
import { openSession } from "platform/session.ts";
import { start } from "platform/start.tsx";
import { restoreScroll } from "platform/ui/router.tsx";
import { App } from "./app.tsx";
import { info } from "./shared.tsx";
import { forgetChosen } from "./ui/chosen.ts";

describe(info);
start({
  open: (user) => openSession(user, { forget: forgetChosen }),
  show(session, root) {
    render(<App session={session} />, root);
    restoreScroll();
    void navigator.storage?.persist?.(); // ask the browser not to clear our data when space runs low
  },
});
