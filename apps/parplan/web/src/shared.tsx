import type { App } from "platform/app.ts";
import { usualLook } from "platform/ui/look.tsx";
import { data } from "./data.ts";
import { copying } from "./plan/transfer.ts";
import { Confirm, CopyLink, count, Screen, Welcome } from "./ui/widgets.tsx";

/** What the shared code says and looks like in this app. */
export const parplan: App = {
  id: "parplan",
  name: "Parplan",
  data,
  joined: (_, plan) => `/plans/${plan}`,
  files: {
    copying,
    all: "/plans",
    texts: {
      title: "Säkerhetskopia",
      text: "Spara alla planer som du ser här i en fil. När du läser in den blir de nya planer som är dina egna, och de som redan finns ändras inte.",
      save: "Spara en fil",
      open: "Läs in en fil",
      notOurs: "Filen är ingen säkerhetskopia från Parplan, eller från en nyare version.",
      empty: "Det finns inga planer i filen.",
      opened: (plans) => (plans === 1 ? "Planen är inläst" : `${plans} planer är inlästa`),
      copyOf: (name) => `${name} (kopia)`,
    },
  },
  look: { ...usualLook, date: (ms) => new Date(ms).toLocaleDateString("sv-SE"), Welcome, Screen, Confirm, Copy: CopyLink },
  texts: {
    rejected: (n) => `${count(n, "ändring", "ändringar")} kunde inte sparas, troligen för att din behörighet har ändrats.`,
    saveFailed: "Ändringar kunde inte sparas. Kontrollera att det finns ledigt utrymme på enheten.",
    cantOpen: "Parplan kunde inte öppna sina data på den här enheten. Kontrollera att webbläsaren inte är i privat läge och ladda om.",
    errors: {
      signedOut: "Logga in igen för att göra det här.",
      forbidden: "Bara ägare kan göra det här.",
      missing: "Det här finns inte längre, eller så har du inte tillgång till det.",
      conflict: "Det måste finnas minst en ägare.",
      server: "Något gick fel på servern. Försök igen om en stund.",
      offline: "Det här kräver kontakt med servern. Försök igen när du är uppkopplad.",
    },
    passkeyErrors: {
      cancelled: "Det avbröts, eller tog för lång tid. Försök igen.",
      exists: "Den här enheten har redan en nyckel till ditt konto.",
      unsupported: "Den här enheten kan inte skapa nycklar. Ställ in ett skärmlås först, eller använd telefonen.",
      failed: "Webbläsaren kunde inte använda en nyckel. Prova en annan.",
    },
    signIn: {
      signIn: "Logga in",
      offline: "Parplan når inte servern. Du behöver vara uppkopplad för att logga in.",
      retry: "Försök igen",
      unsupported: "Webbläsaren kan inte använda nycklar (passkeys). Öppna Parplan i en annan, eller uppdatera den här.",
      withPasskey: "Logga in med nyckel",
      anotherWay: "Logga in på annat sätt",
      first: "Skapa det första kontot. Sedan kan du bjuda in andra.",
      setupCode: "Startkod, från serverns inställningar",
      name: "Ditt namn, som andra ser det",
      createAccount: "Skapa konto",
      noPassword: "Inget lösenord behövs. Du loggar in med ansikte, finger eller skärmlås.",
      createAndJoin: "Skapa konto och gå med",
      haveAccount: "Har du redan ett konto?",
      newHere: "Ny här? Be någon som använder den här servern om en inbjudan. Du kan också planera utan konto, på bara den här enheten.",
    },
    invite: {
      title: "Inbjudan",
      usedUp: "Inbjudan är redan använd, eller har gått ut. Be om en ny.",
      to: (invite) => (
        <p>
          {invite.invitedBy} har bjudit in dig till planen <strong>{invite.name}</strong>.
        </p>
      ),
      join: (name) => `Gå med i ${name}`,
    },
    link: {
      text: (name) => `Logga in på kontot ${name} på den här enheten. Den får en egen nyckel, så nästa gång räcker ansikte, finger eller skärmlås.`,
      add: "Lägg till nyckel",
      usedUp: "Länken är redan använd, eller har gått ut. Skapa en ny.",
      unsupported: "Webbläsaren kan inte använda nycklar (passkeys). Öppna länken i en annan.",
      toApp: "Till Parplan",
    },
    passkeys: {
      title: "Nycklar",
      text: "Med en nyckel (passkey) loggar du in med ansikte, finger eller skärmlås. Apple, Google och lösenordshanterare brukar kopiera den till dina andra enheter.",
      none: "Inga nycklar än",
      unknown: "Nyckel",
      dates: (created, used) => `Tillagd ${created}, senast använd ${used}`,
      remove: "Ta bort",
      removeLabel: (name) => `Ta bort ${name}`,
      add: "Lägg till en nyckel på den här enheten",
      added: "Nyckeln är tillagd",
      otherDevice: "Logga in på en annan enhet",
      link: { label: "Nyckellänk", text: "Öppna länken på din andra enhet inom 10 minuter. Den fungerar en gång. Den som öppnar den kommer in på ditt konto, så dela den inte." },
      confirm: { title: (name) => `Ta bort ${name}?`, text: "Alla enheter som loggat in med nyckeln loggas ut, kanske även den här.", action: "Ta bort" },
    },
    backups: {
      title: "Automatiska säkerhetskopior",
      text: "Med en kod för säkerhetskopior kan ett program, till exempel på din hemserver, ladda ner alla planer som du ser här.",
      list: "Koder för säkerhetskopior",
      token: "Kod för säkerhetskopior",
      dates: (created, used) => `Skapad ${created}, ${used ? `användes senast ${used}` : "aldrig använd"}`,
      remove: "Ta bort",
      removeLabel: (created) => `Ta bort koden från ${created}`,
      create: "Skapa en kod",
      made: { label: "Ny kod", text: "Kopiera koden nu, för den visas bara en gång. Den som har den kan ladda ner dina planer, men inte ändra något." },
      address: { label: "Adress för säkerhetskopior", text: "Programmet laddar ner från den här adressen." },
      confirm: { title: "Ta bort koden?", text: "Det som använder den kan inte ladda ner dina planer längre. Kopior som redan finns blir kvar.", action: "Ta bort" },
    },
    account: {
      title: "Konto",
      onlyHere: "Dina planer finns bara på den här enheten. Med ett konto synkas de till dina andra enheter, och du kan dela dem med andra.",
      signIn: "Logga in",
      sync: "Synk",
      status: { synced: "Allt är synkat", syncing: "Synkar…", offline: "Offline", signedOut: "Utloggad" },
      waiting: (changes) => `${count(changes, "ändring", "ändringar")} väntar`,
      passkeys: "Logga in på andra enheter, eller ta bort en förlorad",
      agents: "Låt till exempel Claude läsa och ändra planer",
      signOut: "Logga ut",
      leave: {
        title: "Logga ut nu?",
        text: (changes) => `${count(changes, "ändring", "ändringar")} på den här enheten har inte nått servern än och går ${changes === 1 ? "förlorad" : "förlorade"}.`,
        action: "Logga ut ändå",
        done: "Du är utloggad",
      },
      signOutOthers: "Logga ut andra enheter",
      others: {
        title: "Logga ut alla andra enheter?",
        text: (passkeys) => `Den här förblir inloggad.${passkeys ? " Om du har förlorat en enhet, ta bort dess nyckel också." : ""}`,
        action: "Logga ut andra",
        done: "Alla andra enheter är utloggade",
      },
    },
    deleteAccount: {
      title: "Ta bort kontot",
      text: "Det här tar bort ditt konto i Parplan och alla planer som bara du ser, från servern och från den här enheten. Det går inte att ångra, så spara en fil först om du vill behålla något.",
      shared: "Det du delar finns kvar hos de andra. Du är ensam ägare till de här, så någon annan blir ägare:",
      takesOver: (plan, to) => `${plan}: ${to}`,
      signInAgain: "Logga in igen först, så att vi vet att det är du.",
      signIn: "Logga in igen",
      action: "Ta bort mitt konto",
      confirm: { title: "Ta bort ditt konto?", text: "Det går inte att ångra.", action: "Ta bort kontot" },
      done: "Ditt konto är borttaget",
    },
    agents: {
      title: "AI-assistenter",
      text: "Låt en assistent, till exempel Claude, svara på frågor om era planer och prova andra upplägg. Den räknar precis som Parplan.",
      address: { label: "Adress för assistenter", text: "Lägg till adressen i assistenten, som en egen anslutning (MCP-server). Den skickar dig hit för att godkänna." },
      hint: "Det den ändrar syns direkt för alla som är med i planen. Spara en fil först om den ska ändra mycket.",
      connected: "Anslutna assistenter",
      dates: (created, used) => `Tillagd ${created}, senast använd ${used}`,
      remove: "Ta bort",
      removeLabel: (name) => `Ta bort ${name}`,
      confirm: { title: (name) => `Ta bort ${name}?`, text: "Den kan inte läsa eller ändra dina planer längre. Det den har ändrat finns kvar.", action: "Ta bort" },
      connect: "Anslut en assistent",
      asks: ({ name, user }) => (
        <>
          <strong>{name}</strong> vill använda Parplan som {user}.
        </>
      ),
      can: "Den kan läsa alla planer som du ser, även lönerna i dem, och ändra dem som du får ändra.",
      where: ({ local, host }) => `${local ? "Det är ett program på den här datorn." : `Svaret går till ${host}.`} Tillåt den bara om du själv just bad om det. Du kan ta bort den under Konto.`,
      allow: "Tillåt",
      deny: "Tillåt inte",
      invalid: "Förfrågan är inte giltig. Försök ansluta igen från assistenten.",
    },
  },
};
