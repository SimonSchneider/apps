import { render } from "preact";
import { describe } from "platform/app.ts";
import { currentLanguage } from "platform/language.ts";
import { start } from "platform/start.tsx";
import { match, restoreScroll } from "platform/ui/router.tsx";
import { App } from "./app.tsx";
import { GuestPage } from "./screens/GuestPage.tsx";
import { openSession } from "./session.ts";
import { info } from "./shared.tsx";
import { say } from "./words.ts";
import { en } from "./words/en.ts";
import { sv } from "./words/sv.ts";

const language = currentLanguage("homestead", ["en", "sv"]);
say({ en, sv }[language]);
describe(info(language));
const guest = match("/guest/:token", location.pathname) ?? match("/guest/:token/guides/:id", location.pathname);
// Guests only look at a page. So nothing is opened or kept on their phone, and
// nothing is installed there.
if (guest) render(<GuestPage token={guest["token"]!} />, document.getElementById("app")!);
else start({
  open: openSession,
  show(session, root) {
    render(<App session={session} />, root);
    restoreScroll();
    void navigator.storage?.persist?.(); // ask the browser not to clear our data when space runs low
  },
});
