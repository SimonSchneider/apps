// What Parplan's server adds to the one that all apps share.
import type { App } from "../../../server/app.ts";
import { schema } from "../web/src/schema.ts";
import { tools } from "./tools.ts";

/** Skatteverket's open data, which the web app reads directly. So the server never learns where anyone lives before they save it in a plan. */
const TAX_TABLES = "https://skatteverket.entryscape.net";

export const app: App = {
  id: "parplan",
  name: "Parplan",
  schema,
  policy: `connect-src 'self' ${TAX_TABLES}; img-src 'self' data:`,
  tools,
  texts: {
    failed: "Det gick inte att logga in",
    back: "Tillbaka till Parplan",
    unreachable: "Inloggningstjänsten går inte att nå just nu. Försök igen om en stund.",
    expired: "Inloggningen tog för lång tid. Försök igen.",
    refused: "Inloggningstjänsten nekade inloggningen.",
    incomplete: "Inloggningen kunde inte slutföras.",
    unnamed: "Namnlös",
    unknownPasskey: "Nyckeln är okänd här, eller så tog det för lång tid. Om du har tagit bort den från ditt konto kan du radera den från enheten också.",
    setupCode: "Fel startkod.",
    late: "Det tog för lång tid, eller så är länken redan använd. Försök igen.",
    lastPasskey: "Det här är ditt enda sätt att logga in. Lägg till en annan nyckel först.",
    badPasskey: "Nyckeln gick inte att kontrollera. Försök igen.",
  },
};
