import type { Texts } from "./auth.ts";

/** What people are told who sign in, by an app that's in Swedish. */
export const swedish = (name: string): Texts => ({
  failed: "Det gick inte att logga in",
  back: `Tillbaka till ${name}`,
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
});
