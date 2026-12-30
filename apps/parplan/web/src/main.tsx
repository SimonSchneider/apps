import { render } from "preact";
import { describe } from "platform/app.ts";
import { openSession } from "platform/session.ts";
import { start } from "platform/start.tsx";
import { restoreScroll } from "platform/ui/router.tsx";
import { showToast } from "platform/ui/toast.tsx";
import { App } from "./app.tsx";
import { importFromLink } from "./plan/link.ts";
import { forgetPlan } from "./session.ts";
import { parplan } from "./shared.tsx";

describe(parplan);
start({
  open: (user) => openSession(user, { forget: forgetPlan }),
  async show(session, root) {
    const imported = await importFromLink(session.store);
    render(<App session={session} />, root);
    if (imported) showToast({ text: "Planen från länken är sparad här. Länken själv ändras inte längre." });
    restoreScroll();
    void navigator.storage?.persist?.(); // ask the browser not to clear our data when space runs low
  },
});
