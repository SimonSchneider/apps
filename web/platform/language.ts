// For an app in more than one language. It shows the one that was chosen on
// this device, or else the first of the browser's that it has. What people
// write themselves stays as they wrote it.

export interface Language {
  /** Its code, such as "sv". */
  id: string;
  /** What it's called in itself, as someone has to find it who reads nothing else. */
  name: string;
}

export const ENGLISH: Language = { id: "en", name: "English" };
export const SWEDISH: Language = { id: "sv", name: "Svenska" };

/** The first of the wanted languages that the app has, or else the app's first. "sv-SE" is "sv". */
export function pickLanguage<L extends string>(has: readonly L[], wanted: readonly (string | null | undefined)[]): L {
  for (const tag of wanted) {
    const id = tag?.toLowerCase().split("-")[0];
    const found = has.find((language) => language === id);
    if (found) return found;
  }
  return has[0]!;
}

const key = (app: string): string => `${app}-language`;

/** The server says what it has to say in the same language, which it knows from this. */
function tellServer(app: string, language: string): void {
  document.cookie = `${app}_language=${language}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

function chosen(app: string): string | null {
  try {
    return localStorage.getItem(key(app));
  } catch {
    return null; // the browser keeps nothing, as in some private modes
  }
}

/** The language to show now. Call it before describe, with the codes of the app's languages. */
export function currentLanguage<L extends string>(app: string, has: readonly L[]): L {
  const choice = chosen(app);
  const language = pickLanguage(has, [choice, ...navigator.languages]);
  if (choice === language) tellServer(app, language);
  document.documentElement.lang = language;
  return language;
}

/** Remembers the choice on this device, and starts the app again in that language. */
export function changeLanguage(app: string, language: string): void {
  try {
    localStorage.setItem(key(app), language);
  } catch {
    // Then it lasts as long as the cookie does.
  }
  tellServer(app, language);
  location.reload();
}
