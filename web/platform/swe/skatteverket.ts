// Skatteverket's open data: tax rates by kommun and församling, and the tax
// tables. The browser reads it straight from them, as it says nothing about
// the user but which table they need. An app that does has to allow that in
// its server's policy: connect-src https://skatteverket.entryscape.net.

const RATES = "https://skatteverket.entryscape.net/rowstore/dataset/c67b320b-ffee-4876-b073-dd9236cd2a99";
const TABLES = "https://skatteverket.entryscape.net/rowstore/dataset/88320397-5c32-4c16-ae79-d36d95b17b95";
const WEEK_MS = 7 * 24 * 3600_000;
const PAGE = 500;

/** A row as they give it: texts by the name of its column, such as "kolumn 1". */
export type Row = Record<string, string>;

/** By kommun, its församlingar with their rates in percent, with and without the church's fee. */
export type Rates = Record<string, { forsamling: string; inkl: number; exkl: number }[]>;

/**
 * The rows of tax rates whose columns are these: `år`, and `kommun` and
 * `församling` for one place only. A value has to match a column as a whole,
 * and is read as a regular expression.
 */
export const rateRows = (where: Row): Promise<Row[]> => readAll(RATES, where);

/** The rows of tax tables whose columns are these: `år` and `tabellnr`, and "antal dgr", which is 30B for a month's amounts and 30% for its percentages. */
export const tableRows = (where: Row): Promise<Row[]> => readAll(TABLES, where);

async function readAll(url: string, where: Row): Promise<Row[]> {
  const all: Row[] = [];
  for (;;) {
    const query = new URLSearchParams({ ...where, _limit: `${PAGE}`, _offset: `${all.length}` });
    const res = await fetch(`${url}?${query}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Skatteverket: ${res.status}`);
    const { results, resultCount } = (await res.json()) as { results: Row[]; resultCount: number };
    all.push(...results);
    if (all.length >= resultCount || results.length < PAGE) return all;
  }
}

/**
 * The number of the tax table for a tax rate in percent: the rate as a whole
 * number, where half a percent goes down. Skatteverket: "32:50 = tabell 32"
 * and "32:51 = tabell 33". A rate has at most three decimals, so what is
 * within half a thousandth of ,50 is ,50: a sum of parts may be a hair off.
 */
export function tableNumberOf(rate: number): number {
  return Math.ceil(Number((rate - 0.5).toFixed(3)));
}

/** The rates of every kommun in a year. There are none before the year is out. */
export async function readRates(year: number): Promise<Rates> {
  const rates: Rates = {};
  for (const r of await rateRows({ år: `${year}` })) {
    (rates[r["kommun"]!] ??= []).push({
      forsamling: r["församling"]!,
      inkl: parseFloat(r["summa, inkl. kyrkoavgift"]!),
      exkl: parseFloat(r["summa, exkl. kyrkoavgift"]!),
    });
  }
  return rates;
}

/** The rates of this year, kept for a week. A new year's come in December, but may take longer to get here, and until then it's last year's. */
export async function latestRates(): Promise<{ year: number; rates: Rates }> {
  for (const year of [new Date().getFullYear(), new Date().getFullYear() - 1]) {
    const rates = await cached(`kommuner_${year}`, () => readRates(year));
    if (Object.keys(rates).length > 0) return { year, rates };
  }
  throw new Error("Skatteverket has no rates");
}

/**
 * What was read under this name, if that's less than a week ago, and otherwise
 * what `read` returns, which is then kept on the device. Something old is
 * better than nothing while offline. It's for what is small: the browser has
 * room for about 5 MB of this, for everything.
 */
export async function cached<T>(name: string, read: () => Promise<T>): Promise<T> {
  const key = `skv_${name}`;
  let old: { ts: number; data: T } | undefined;
  try {
    old = JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    // Not ours, or broken. It's read again.
  }
  if (old && Date.now() - old.ts < WEEK_MS) return old.data;
  try {
    const data = await read();
    if (Object.keys(data as object).length === 0) return data; // not out yet
    try {
      localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // No space left. It works without.
    }
    return data;
  } catch (err) {
    if (old) return old.data; // better than nothing while offline
    throw err;
  }
}
