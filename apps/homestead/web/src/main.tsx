import { render } from "preact";
import { describe } from "platform/app.ts";
import { currentLanguage } from "platform/language.ts";
import { openSession } from "platform/session.ts";
import { start } from "platform/start.tsx";
import { restoreScroll } from "platform/ui/router.tsx";
import { App } from "./app.tsx";
import { info } from "./shared.tsx";
import { say } from "./words.ts";
import { en } from "./words/en.ts";
import { sv } from "./words/sv.ts";

const language = currentLanguage("homestead", ["en", "sv"]);
say({ en, sv }[language]);
describe(info(language));
start({
  open: (user) => openSession(user),
  show(session, root) {
    render(<App session={session} />, root);
    restoreScroll();
    void navigator.storage?.persist?.(); // ask the browser not to clear our data when space runs low
  },
});
