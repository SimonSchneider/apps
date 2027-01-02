// What the shared code says in an app that's in Swedish, as english.tsx does in
// English. An app that wants something different says only that.
import type { ComponentChildren } from "preact";
import type { Texts } from "./app.ts";
import { count } from "./english.tsx";
import type { BannerTexts } from "./ui/banner.tsx";

const changes = (n: number): string => count(n, "ändring", "ändringar");

export interface SwedishWords {
  /** What people call the app. */
  name: string;
  /** For people without an account: what it would do for them. */
  onlyHere: string;
  /** The app's own button that saves what people have as a file, and where it is: ”Spara en fil” under Konto. */
  saving: string;
  /** What people share and are invited to, as it's said of a certain one: "planen" for the type "plan". */
  kind: (type: string) => string;
}

export const swedish = ({ name, onlyHere, saving, kind }: SwedishWords): Texts => ({
  rejected: (n) => `${changes(n)} kunde inte sparas, troligen för att din behörighet har ändrats.`,
  saveFailed: "Ändringar kunde inte sparas. Kontrollera att det finns ledigt utrymme på enheten.",
  cantOpen: `${name} kunde inte öppna sina data på den här enheten. Kontrollera att webbläsaren inte är i privat läge och ladda om.`,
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
    offline: `${name} når inte servern. Du behöver vara uppkopplad för att logga in.`,
    retry: "Försök igen",
    unsupported: `Webbläsaren kan inte använda nycklar (passkeys). Öppna ${name} i en annan, eller uppdatera den här.`,
    withPasskey: "Logga in med nyckel",
    anotherWay: "Logga in på annat sätt",
    first: "Skapa det första kontot. Sedan kan du bjuda in andra.",
    setupCode: "Startkod, från serverns inställningar",
    name: "Ditt namn, som andra ser det",
    createAccount: "Skapa konto",
    noPassword: "Inget lösenord behövs. Du loggar in med ansikte, finger eller skärmlås.",
    createAndJoin: "Skapa konto och gå med",
    haveAccount: "Har du redan ett konto?",
    newHere: "Ny här? Be någon som använder den här servern om en inbjudan. Du kan också fortsätta utan konto, på bara den här enheten.",
  },
  invite: {
    title: "Inbjudan",
    usedUp: "Inbjudan är redan använd, eller har gått ut. Be om en ny.",
    to: (invite) => (
      <p>
        {invite.invitedBy} har bjudit in dig till {kind(invite.type)} <strong>{invite.name}</strong>.
      </p>
    ),
    join: (name) => `Gå med i ${name}`,
  },
  link: {
    text: (name) => `Logga in på kontot ${name} på den här enheten. Den får en egen nyckel, så nästa gång räcker ansikte, finger eller skärmlås.`,
    add: "Lägg till nyckel",
    usedUp: "Länken är redan använd, eller har gått ut. Skapa en ny.",
    unsupported: "Webbläsaren kan inte använda nycklar (passkeys). Öppna länken i en annan.",
    toApp: `Till ${name}`,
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
    text: "Med en kod för säkerhetskopior kan ett program, till exempel på din hemserver, ladda ner allt som du ser här.",
    list: "Koder för säkerhetskopior",
    token: "Kod för säkerhetskopior",
    dates: (created, used) => `Skapad ${created}, ${used ? `användes senast ${used}` : "aldrig använd"}`,
    remove: "Ta bort",
    removeLabel: (created) => `Ta bort koden från ${created}`,
    create: "Skapa en kod",
    made: { label: "Ny kod", text: "Kopiera koden nu, för den visas bara en gång. Den som har den kan ladda ner dina data, men inte ändra något." },
    address: { label: "Adress för säkerhetskopior", text: "Programmet laddar ner från den här adressen." },
    confirm: { title: "Ta bort koden?", text: "Det som använder den kan inte ladda ner dina data längre. Kopior som redan finns blir kvar.", action: "Ta bort" },
  },
  account: {
    title: "Konto",
    onlyHere,
    signIn: "Logga in",
    sync: "Synk",
    status: { synced: "Allt är synkat", syncing: "Synkar…", offline: "Offline", signedOut: "Utloggad" },
    waiting: (n) => `${changes(n)} väntar`,
    language: "Språk",
    passkeys: "Logga in på andra enheter, eller ta bort en förlorad",
    signOut: "Logga ut",
    leave: {
      title: "Logga ut nu?",
      // "Försvinner" fits one and many of anything: "1 ändring", "2 foton".
      text: (n, more) => `${[n > 0 && changes(n), more].filter((part) => !!part).join(" och ")} på den här enheten har inte nått servern än och försvinner.`,
      sent: "Allt på den här enheten har nått servern nu.",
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
  people: {
    title: "Personer",
    you: (name) => `${name} (du)`,
    roles: { viewer: "Kan bara se", editor: "Kan ändra", owner: "Ägare" },
    access: (name) => `Behörighet för ${name}`,
    remove: "Ta bort",
    removing: { title: (name, from) => `Ta bort ${name} från ${from}?`, text: "Det krävs en ny inbjudan för att komma tillbaka.", action: "Ta bort" },
    invitation: (role) => `Oanvänd inbjudan (${role.toLowerCase()})`,
    validUntil: (date) => `Gäller till ${date}`,
    withdraw: "Ta tillbaka",
    inviteAs: "Den inbjudna",
    invite: "Bjud in någon",
    link: { label: "Inbjudningslänk", text: "Skicka länken till en person. Den fungerar en gång, i en vecka." },
    subject: (thing) => `Gå med i ${thing} i ${name}`,
    local: { text: (type) => `Logga in för att bjuda in andra. Ni ser och ändrar då ${kind(type)} tillsammans, var och en på sina enheter.`, signIn: "Logga in för att dela" },
    leave: (type) => `Lämna ${kind(type)}`,
    leaving: { title: (thing) => `Lämna ${thing}?`, text: "Du behöver en ny inbjudan för att komma tillbaka.", action: "Lämna" },
    onlyOwner: (type) => `Du är ensam ägare. Gör någon annan till ägare först om du vill lämna ${kind(type)}.`,
    viewOnly: (type) => `Du kan se ${kind(type)}, men inte ändra något.`,
  },
  deleteAccount: {
    title: "Ta bort kontot",
    text: `Det här tar bort ditt konto i ${name} och allt där som bara du ser, från servern och från den här enheten. Det går inte att ångra, så använd ${saving} först om du vill behålla något.`,
    shared: "Det du delar finns kvar hos de andra. Du är ensam ägare till de här, så någon annan blir ägare:",
    takesOver: (thing, to) => `${thing}: ${to}`,
    signInAgain: "Logga in igen först, så att vi vet att det är du.",
    signIn: "Logga in igen",
    action: "Ta bort mitt konto",
    confirm: { title: "Ta bort ditt konto?", text: "Det går inte att ångra.", action: "Ta bort kontot" },
    done: "Ditt konto är borttaget",
  },
});

/** What the banner says about the app itself. An app that shows one of these things elsewhere leaves it out. */
export const swedishBanner = (name: string): Required<BannerTexts> => ({
  // "Appen", as there's no tab once it's installed.
  unsaved: "Ändringar är inte sparade. Ha appen öppen tills de är det.",
  retry: "Försök igen",
  outdated: `Det finns en ny version av ${name}.`,
  update: "Uppdatera",
  signedOut: { text: "Du är utloggad. Ändringar stannar på enheten tills du loggar in.", signIn: "Logga in" },
  offline: (waiting) => (waiting === 0 ? "Offline. Du kan fortsätta ändå." : `Offline. ${changes(waiting)} synkas när du är uppkopplad igen.`),
});

export interface SwedishAgentWords {
  /** What people call the app. */
  name: string;
  /** What an assistant is good for: "Låt en assistent, till exempel Claude, …". */
  text: string;
  /** What to think of before one changes something. */
  hint: string;
  /** What someone allows. */
  can: ComponentChildren;
  /** What it works on: "dina planer". */
  what: string;
}

/** For an app that has tools for AI assistants. texts.account.agents says it in a few words. */
export const swedishAgents = ({ name: app, text, hint, can, what }: SwedishAgentWords): NonNullable<Texts["agents"]> => ({
  title: "AI-assistenter",
  text,
  address: { label: "Adress för assistenter", text: "Lägg till adressen i assistenten, som en egen anslutning (MCP-server). Den skickar dig hit för att godkänna." },
  hint,
  connected: "Anslutna assistenter",
  dates: (created, used) => `Tillagd ${created}, senast använd ${used}`,
  remove: "Ta bort",
  removeLabel: (name) => `Ta bort ${name}`,
  confirm: { title: (name) => `Ta bort ${name}?`, text: `Den kan inte läsa eller ändra ${what} längre. Det den har ändrat finns kvar.`, action: "Ta bort" },
  connect: "Anslut en assistent",
  asks: ({ name, user }) => (
    <>
      <strong>{name}</strong> vill använda {app} som {user}.
    </>
  ),
  can,
  where: ({ local, host }) => `${local ? "Det är ett program på den här datorn." : `Svaret går till ${host}.`} Tillåt den bara om du själv just bad om det. Du kan ta bort den under Konto.`,
  allow: "Tillåt",
  deny: "Tillåt inte",
  invalid: "Förfrågan är inte giltig. Försök ansluta igen från assistenten.",
});
