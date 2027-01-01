// Finds the recipe on a web page. Nearly every recipe site describes its recipes
// for search engines as schema.org data in JSON-LD, often with small mistakes.
// For the others, see microdata.ts.
import type { WebRecipe } from "../../web/src/api.ts";
import { decode } from "../../web/src/recipes/html.ts";
import { markup, type Hidden, type Tag } from "./markup.ts";
import { microdata, type Item } from "./microdata.ts";

/** Returns nothing if there's no recipe on the page. */
export function readPage(page: string, address: URL): WebRecipe | undefined {
  let best: WebRecipe | undefined;
  const size = (r: WebRecipe) => r.ingredients.length + r.steps.length;
  const consider = (data: unknown) => {
    for (const item of findRecipes(data)) {
      // Pages may list other recipes too, with little more than a name.
      const recipe = read(item, address);
      if (recipe.title && size(recipe) > (best ? size(best) : 0)) best = recipe;
    }
  };
  const all: (Tag | Hidden)[] = [...markup(page)];
  for (const script of all) {
    if (!("text" in script) || script.tag?.name !== "script" || !/^\s*application\/ld\+json\b/i.test(script.tag.attributes.get("type") ?? "")) continue;
    try {
      consider(JSON.parse(clean(script.text)));
    } catch {
      // There may be good data next to it.
    }
  }
  if (!best) consider(microdata(page, all));
  if (!best) return undefined;
  best.servings ||= portionsInScript(page);
  const site = all.find((t): t is Tag => "attributes" in t && t.name === "meta" && t.attributes.get("property")?.toLowerCase() === "og:site_name");
  best.sourceName = line(site?.attributes.get("content") ?? "") || address.hostname.replace(/^www\./, "");
  best.sourceUrl = address.href;
  return best;
}

/** undertian.com only says how many portions the amounts are for in a script, which lets people change it. */
function portionsInScript(page: string): string {
  const start = page.indexOf("window.recipeSettings");
  const m = start >= 0 && /^[\w.]+\s*=[^]*?\bmultiplier:\s*(\d+),\s*unit:\s*"([^"\\\n]*)"/.exec(page.slice(start, start + 100_000));
  return m ? line(`${m[1]} ${m[2]}`) : "";
}

/** Repairs what strict JSON parsers trip over: line breaks within strings, and comments or CDATA marks around the data. */
function clean(data: string): string {
  let out = data.trim();
  for (const mark of ["<!--", "//<![CDATA[", "/*<![CDATA[*/", "<![CDATA["]) if (out.startsWith(mark)) out = out.slice(mark.length);
  for (const mark of ["-->", "//]]>", "/*]]>*/", "]]>"]) if (out.endsWith(mark)) out = out.slice(0, -mark.length);
  out = out.trim();
  while (out.endsWith(";")) out = out.slice(0, -1);
  return out.replace(/[\u0000-\u001f]/g, " ");
}

const isItem = (v: unknown): v is Item => typeof v === "object" && v !== null && !Array.isArray(v);

function findRecipes(data: unknown): Item[] {
  const found: Item[] = [];
  const seen = new Set<unknown>(); // an item can be in many places
  const look = (v: unknown, depth: number) => {
    if (depth > 8 || typeof v !== "object" || v === null || seen.has(v)) return;
    seen.add(v);
    if (isItem(v) && isType(v, "Recipe")) found.push(v);
    else for (const inner of Object.values(v)) look(inner, depth + 1);
  };
  look(data, 0);
  return found;
}

const isType = (item: Item, name: string): boolean => list(item["@type"]).some((t) => typeof t === "string" && (t === name || t.endsWith(`/${name}`) || t.endsWith(`:${name}`)));

function read(item: Item, address: URL): WebRecipe {
  const prepMinutes = minutes(item["prepTime"]);
  const total = minutes(item["totalTime"]);
  const cookMinutes = minutes(item["cookTime"]);
  const ingredients = list(item["recipeIngredient"]);
  return {
    title: line(text(item["name"])),
    description: lines(text(item["description"])).join("\n"),
    servings: servings(item["recipeYield"]),
    prepMinutes,
    cookMinutes: total > prepMinutes + cookMinutes ? total - prepMinutes : cookMinutes,
    // "ingredients" is the property's former name.
    ingredients: (ingredients.length > 0 ? ingredients : list(item["ingredients"])).flatMap((i) => lines(text(i))),
    steps: steps(item["recipeInstructions"]),
    tags: tags(item),
    nutrition: nutrition(item["nutrition"]),
    sourceName: "",
    sourceUrl: "",
    photoUrl: photo(item["image"], address),
  };
}

/** Makes one value and a list of one the same. */
const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

/** The text in a value: a string, or an object with a name or text. */
function text(v: unknown): string {
  while (Array.isArray(v)) v = v[0];
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (!isItem(v)) return "";
  for (const key of ["text", "name", "@value"]) if (typeof v[key] === "string" && v[key]) return v[key];
  return "";
}

/** Turns text that may have HTML in it into plain lines. */
function lines(s: string): string[] {
  return decode(decode(s)) // some sites escape twice
    .replace(/<\s*(?:br|\/p|\/li|\/div|\/h[1-6])\b[^<>]*>|\r/gi, "\n")
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .split("\n")
    .map((l) => l.split(/\s+/).filter(Boolean).join(" "))
    .filter(Boolean);
}

const line = (s: string): string => lines(s).join(" ");

/** The most telling of the values: sites often give both "4" and "4 portioner". */
const servings = (v: unknown): string => list(v).map((e) => line(text(e))).reduce((best, s) => (s.length > best.length ? s : best), "");

function steps(v: unknown, depth = 0): WebRecipe["steps"] {
  if (depth > 4) return [];
  return list(v).flatMap((e) => {
    if (Array.isArray(e)) return steps(e, depth + 1);
    const inner = isItem(e) ? e["itemListElement"] : undefined;
    if (isItem(e) && ((inner && !text(e["text"])) || isType(e, "HowToSection"))) {
      const name = typeof e["name"] === "string" ? line(e["name"]) : "";
      return [...(name ? [{ text: name, heading: true }] : []), ...steps(inner ?? e["steps"], depth + 1)];
    }
    return lines(text(e)).map((l) => ({ text: l, heading: false }));
  });
}

function tags(item: Item): string[] {
  const out = new Map<string, string>();
  for (const key of ["recipeCategory", "recipeCuisine", "keywords"]) {
    for (const tag of list(item[key]).flatMap((v) => text(v).split(","))) {
      if (out.size === 10) return [...out.values()];
      const name = line(tag);
      // Long ones are written for search engines, not for people.
      if (name && name.length <= 30 && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), name);
    }
  }
  return [...out.values()];
}

const nutrients = {
  servingSize: "Per",
  calories: "Energy",
  proteinContent: "Protein",
  carbohydrateContent: "Carbohydrates",
  sugarContent: "Sugar",
  fatContent: "Fat",
  saturatedFatContent: "Saturated fat",
  fiberContent: "Fibre",
  sodiumContent: "Sodium",
};

function nutrition(v: unknown): string {
  if (!isItem(v)) return "";
  return Object.entries(nutrients).map(([key, name]) => [name, line(text(v[key]))]).filter(([, s]) => s).map((l) => l.join(": ")).join("\n");
}

function photo(v: unknown, address: URL): string {
  for (const e of list(v)) {
    const s = isItem(e) ? (typeof e["url"] === "string" ? e["url"] : e["contentUrl"]) : e;
    const url = typeof s === "string" ? URL.parse(s.trim(), address) : null;
    if (url && isWebAddress(url)) return url.href;
  }
  return "";
}

export const isWebAddress = (url: URL): boolean => /^https?:$/.test(url.protocol) && !!url.hostname && !url.username && !url.password;

/** Reads an ISO 8601 duration such as PT1H30M. */
export function minutes(v: unknown): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:\d+(?:[.,]\d+)?S)?)?$/i.exec(text(v).trim().slice(0, 100));
  if (!m) return 0;
  const [days, hours, mins] = m.slice(1).map((n) => Number((n ?? "0").replace(",", "."))) as [number, number, number];
  const total = Math.round(days * 24 * 60 + hours * 60 + mins);
  return total > 100_000 ? 0 : total;
}
