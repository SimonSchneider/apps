// Reads an export of pefigo, the app that pefi replaced: for the tests, whose
// made-up households are such exports (made.ts), as are the cases of the
// reference (testdata/reference). The app itself no longer reads them.
//
// An export is {schema_version, exported_at, tables}: every table of pefigo's
// database with its rows as they are stored. `tables` below says where every
// column goes.
import type { Fields } from "platform/sync/protocol.ts";
import { dateOf, dayOf, fromParts, parts } from "../src/calc/day.ts";
import { validPattern } from "../src/calc/pattern.ts";
import { bookOf, kinds, rowOf, type Book, type Kind } from "../src/model/book.ts";
import { type SavedFile, savedFile } from "../src/model/file.ts";
import { balanceId, prefixOf } from "../src/model/ids.ts";
import { maxLength } from "../src/schema.gen.ts";

/** The schema of pefigo that this knows: the name of its latest migration. */
export const SCHEMA = "0034_share_change_cash_account.sql";

/** One of pefigo's rows as an entity of pefi. */
export interface Imported {
  type: Kind;
  id: string;
  /** Every field that pefigo has a say about, also those that are empty. */
  fields: Fields;
  /** What pefigo has no column for, and the export still says in its way: a Transfer Template with Matkort in its name is left out of Cashflows. */
  assumed?: Fields;
}

/** Something in the file that an import can't carry over as it is. */
export interface Problem {
  /** A table and a column of pefigo, such as bill.budget_category_id. */
  where: string;
  what: string;
  /** How many rows it is about. */
  rows: number;
}

export interface Converted {
  economyId: string;
  /** When the export was made, in milliseconds. Everything in it is from that moment. */
  exportedAt: number;
  schemaVersion: string;
  /** The economy's settings, which pefigo has for the whole installation. */
  economy: Fields;
  entities: Imported[];
  /** How many rows each table that pefi knows has in the file. */
  rows: Record<string, number>;
  /** How many entities of each kind they became. */
  counts: Record<Kind, number>;
  problems: Problem[];
}

/** The file is no export of pefigo that can be imported. The message is for the person who chose it. */
export class NotAnExport extends Error {}

type Column =
  | { is: "text"; field: string; nullable?: true }
  /** A date that pefigo stores as text. */
  | { is: "date"; field: string }
  | { is: "number"; field: string; nullable?: true }
  /** inverted: pefigo says when it is on, and pefi when it is off, so that what's usual is the default. */
  | { is: "bool"; field: string; inverted?: true; asNumber?: true }
  | { is: "ref"; field: string; to: string }
  /** Days since 1970. On a row in an Event it is days after the Event's date, and goes to offset. */
  | { is: "day"; field: string; offset?: string; nullable?: true }
  /** fixed(x), uniform(a,b) or normal(m,sd). */
  | { is: "amount"; field: string }
  /** A date pattern. One date on a row in an Event is days after the Event, written as a date from 1970, and goes to once. */
  | { is: "pattern"; field: string; once?: string }
  /** Not kept. back is what pefigo has there in every row. */
  | { is: "dropped"; why: string; back?: null };

const text = (field: string): Column => ({ is: "text", field });
const color: Column = { is: "text", field: "color", nullable: true };
const number = (field: string): Column => ({ is: "number", field });
const ref = (field: string, to: string): Column => ({ is: "ref", field, to });
const day = (field: string, offset?: string): Column => ({ is: "day", field, ...(offset && { offset }) });
const amount = (field: string): Column => ({ is: "amount", field });
const off: Column = { is: "bool", field: "disabled", inverted: true };
const createdAt = number("createdAt");
const updatedAt: Column = { is: "dropped", why: "nothing reads when a row was last saved, except for an investment round" };
const event = ref("event", "event");
const category = ref("category", "transfer_template_category");
const start = day("start", "startOffset");

/** What pefigo looks for in the name of a Transfer Template, as it is written, to leave it out of its Cashflows. */
const LEFT_OUT_OF_CASHFLOWS = "Matkort";

/**
 * Every table of an export that has an id, the type its rows become, and where
 * each column goes. account_snapshot, startup_share_account and app_setting have
 * no id: see convert. A column that isn't here has no home, and is reported.
 *
 * `without` has the fields of the type that no column of the table is for, and
 * why. importedAt is one of every type: the time of the export.
 */
export const tables: Record<string, { type: Kind; columns: Record<string, Column>; without?: Record<string, string> }> = {
  account_type: { type: "accountType", columns: { name: text("name"), color }, without: { createdAt: "pefigo doesn't store when an Account Type was made" } },
  transfer_template_category: { type: "category", columns: { name: text("name"), color, created_at: createdAt, updated_at: updatedAt } },
  event: {
    type: "event",
    columns: { name: text("name"), date: day("date"), planned: { is: "bool", field: "unplanned", inverted: true }, created_at: createdAt, updated_at: updatedAt },
  },
  account: {
    type: "account",
    columns: {
      name: text("name"),
      owner_id: { is: "dropped", why: "pefigo never writes it: it is NULL in every row", back: null },
      created_at: createdAt,
      updated_at: updatedAt,
      balance_upper_limit: { is: "number", field: "upperLimit", nullable: true },
      cash_flow_frequency: { is: "text", field: "payoutPattern", nullable: true },
      cash_flow_destination_id: ref("payoutTo", "account"),
      type_id: ref("accountType", "account_type"),
      budget_category_id: category,
      is_isk: { is: "bool", field: "isk", asNumber: true },
      event_id: event,
    },
    without: {
      startup: "an account is a Startup Share account when startup_share_account has a row for it",
      taxRate: "it is tax_rate in startup_share_account",
      valuationDiscount: "it is valuation_discount_factor in startup_share_account",
    },
  },
  growth_model: {
    type: "growth",
    columns: {
      account_id: ref("account", "account"),
      model_type: text("model"),
      annual_growth_rate: amount("rate"),
      annual_volatility: amount("volatility"),
      start_date: start,
      end_date: { is: "day", field: "end", offset: "endOffset", nullable: true },
      created_at: createdAt,
      updated_at: updatedAt,
      event_id: event,
    },
  },
  transfer_template: {
    type: "transfer",
    columns: {
      name: text("name"),
      from_account_id: ref("from", "account"),
      to_account_id: ref("to", "account"),
      amount_type: text("amountType"),
      amount_fixed: amount("amount"),
      amount_percent: number("percent"),
      priority: number("priority"),
      recurrence: { is: "pattern", field: "recurrence", once: "onceOffset" },
      start_date: start,
      enabled: off,
      created_at: createdAt,
      updated_at: updatedAt,
      budget_category_id: category,
      event_id: event,
    },
    without: {
      order: "it is the place of the row in the table, among those of the same created_at",
      noCashflow: `pefigo leaves a Transfer Template out of its Cashflows when its name has ${LEFT_OUT_OF_CASHFLOWS} in it, and has no switch for it`,
    },
  },
  transfer_template_end: {
    type: "transferEnd",
    columns: { transfer_template_id: ref("transfer", "transfer_template"), date: day("date", "offset"), event_id: event, created_at: createdAt, updated_at: updatedAt },
  },
  salary: {
    type: "salary",
    columns: {
      name: text("name"),
      to_account_id: ref("to", "account"),
      priority: number("priority"),
      recurrence: { is: "pattern", field: "recurrence", once: "onceOffset" },
      budget_category_id: category,
      enabled: off,
      created_at: createdAt,
      updated_at: updatedAt,
      pension_account_id: ref("pension", "account"),
      kommun: text("kommun"),
      forsamling: text("forsamling"),
      church_member: { is: "bool", field: "church" },
      is_gross: { is: "bool", field: "gross" },
      event_id: event,
    },
  },
  salary_amount: {
    type: "salaryAmount",
    columns: { salary_id: ref("salary", "salary"), amount: amount("amount"), start_date: start, created_at: createdAt, updated_at: updatedAt, event_id: event },
  },
  salary_adjustment: {
    type: "salaryAdjustment",
    columns: {
      salary_id: ref("salary", "salary"),
      valid_from: start,
      vacation_days_per_year: number("vacationDays"),
      sick_days_per_occasion: number("sickDays"),
      sick_occasions_per_year: number("sickOccasions"),
      vab_days_per_year: number("vabDays"),
      created_at: createdAt,
      updated_at: updatedAt,
      event_id: event,
    },
  },
  partial_parental_leave: {
    type: "partialLeave",
    columns: {
      salary_id: ref("salary", "salary"),
      start_date: start,
      end_date: day("end", "endOffset"),
      sjuk_days_per_year: number("sjukDays"),
      lagsta_days_per_year: number("lagstaDays"),
      skipped_work_days_per_year: number("skippedDays"),
      created_at: createdAt,
      updated_at: updatedAt,
      event_id: event,
    },
  },
  full_parental_leave: {
    type: "fullLeave",
    columns: {
      salary_id: ref("salary", "salary"),
      start_date: start,
      end_date: day("end", "endOffset"),
      sjuk_days_per_week: number("sjukDaysPerWeek"),
      created_at: createdAt,
      updated_at: updatedAt,
      event_id: event,
    },
  },
  salary_end: {
    type: "salaryEnd",
    columns: { salary_id: ref("salary", "salary"), date: day("date", "offset"), event_id: event, created_at: createdAt, updated_at: updatedAt },
  },
  bill_account: {
    type: "billAccount",
    columns: {
      name: text("name"),
      from_account_id: ref("from", "account"),
      // A bill account can't be in an Event, so its pattern is always as written.
      recurrence: { is: "pattern", field: "recurrence" },
      priority: number("priority"),
      enabled: off,
      created_at: createdAt,
      updated_at: updatedAt,
    },
  },
  bill: {
    type: "bill",
    columns: {
      bill_account_id: ref("billAccount", "bill_account"),
      name: text("name"),
      budget_category_id: category,
      enabled: off,
      notes: text("notes"),
      url: text("url"),
      created_at: createdAt,
      updated_at: updatedAt,
      event_id: event,
    },
  },
  bill_amount: {
    type: "billAmount",
    columns: {
      bill_id: ref("bill", "bill"),
      amount: amount("amount"),
      start_date: start,
      end_date: { is: "day", field: "end", offset: "endOffset", nullable: true },
      created_at: createdAt,
      updated_at: updatedAt,
      period: text("period"),
      currency: text("currency"),
      event_id: event,
    },
  },
  bill_end: {
    type: "billEnd",
    columns: { bill_id: ref("bill", "bill"), date: day("date", "offset"), event_id: event, created_at: createdAt, updated_at: updatedAt },
  },
  investment_round: {
    type: "round",
    columns: {
      account_id: ref("account", "account"),
      date: day("date", "offset"),
      valuation: number("valuation"),
      created_at: createdAt,
      // Of several rounds on one day, pefigo takes the one that was saved last.
      updated_at: number("savedAt"),
      pre_money_shares: number("shares"),
      investment: number("investment"),
      event_id: event,
    },
  },
  share_change: {
    type: "shareChange",
    columns: {
      account_id: ref("account", "account"),
      date: day("date", "offset"),
      delta_shares: number("shares"),
      total_price: number("price"),
      created_at: createdAt,
      updated_at: updatedAt,
      event_id: event,
      cash_account_id: ref("cash", "account"),
    },
  },
  startup_share_option: {
    type: "option",
    columns: {
      account_id: ref("account", "account"),
      source_account_id: ref("source", "account"),
      shares: number("shares"),
      strike_price_per_share: number("strike"),
      // An option is never in an Event, so these are always dates.
      grant_date: day("granted"),
      end_date: day("end"),
      created_at: createdAt,
      updated_at: updatedAt,
    },
  },
  special_date: {
    type: "specialDate",
    columns: { name: text("name"), date: { is: "date", field: "date" }, color },
    without: { createdAt: "pefigo doesn't store when a Special Date was made" },
  },
  swe_yearly_params: {
    type: "yearlyParams",
    columns: {
      // The column is left from when the table held only the inkomstbasbelopp.
      amount: number("inkomstbasbelopp"),
      valid_from: day("start"),
      created_at: createdAt,
      updated_at: updatedAt,
      prisbasbelopp: number("prisbasbelopp"),
      schablon_ranta: number("schablonranta"),
      isk_fribelopp: number("iskFribelopp"),
    },
  },
};

/** The settings in app_setting, which are fields of the economy. */
const settings: Record<string, { field: string; number?: true }> = {
  default_currency: { field: "currency" },
  forecast_samples: { field: "forecastSamples", number: true },
  forecast_snapshot_interval: { field: "forecastInterval" },
  forecast_start_days: { field: "forecastStartDays" },
};

/** Every table an export has to have. One without a table would look as if everything in it had been deleted. */
export const exported = [...Object.keys(tables), "account_snapshot", "startup_share_account", "app_setting"].sort();

/** Tables of pefigo that hold nothing to move: what it fetched or worked out, and its unused users. */
const leftOut = new Set(["api_cache", "favicon_cache", "forecast_cache", "user", "schema_migrations"]);

const VERSION = /^([0-9]{1,9})[A-Za-z0-9_.-]{0,100}$/;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;
/** A number as pefigo writes one into fixed(…): never with an exponent. */
const PLAIN = "-?[0-9]+(?:\\.[0-9]+)?";
const FIXED = new RegExp(`^fixed\\((${PLAIN})\\)$`);
const SPREAD = new RegExp(`^(uniform|normal)\\((${PLAIN}),(${PLAIN})\\)$`);
/** The days that are dates with a year of four digits. */
const [FIRST_DAY, LAST_DAY] = [-719_162, 2_932_896];

type RawRow = Record<string, unknown>;

/**
 * The entities that a parsed export holds, for the economy they go into, and
 * what an import should say about the file. It changes nothing and reads no
 * clock. Throws NotAnExport for a file that can't be imported at all.
 */
export function convert(file: unknown, economyId: string): Converted {
  const { version, exportedAt, raw } = opened(file);
  const idOf = (oldId: string): string | undefined => importedId(economyId, oldId);
  const found = new Map<string, Problem>();
  const problem = (where: string, what: string, rows = 1) => {
    const known = found.get(`${where}\n${what}`);
    if (known) known.rows += rows;
    else found.set(`${where}\n${what}`, { where, what, rows });
  };
  if (version !== SCHEMA) problem("schema_version", `is ${version}. pefi knows ${SCHEMA}, and leaves out what pefigo has added since`);
  for (const [name, rows] of Object.entries(raw)) {
    if (!exported.includes(name) && !leftOut.has(name) && rows.length > 0) problem(name, "is a table that pefi doesn’t know, and is left out", rows.length);
  }

  // The ids first, as a row can refer to one that comes later.
  const ids = new Map<string, Set<string>>();
  for (const name of Object.keys(tables)) ids.set(name, new Set(raw[name]!.flatMap((row) => (typeof row["id"] === "string" ? [row["id"]] : []))));

  const entities: Imported[] = [];
  const byId = new Map<string, Imported>();
  const add = (where: string, entity: Imported): boolean => {
    if (byId.has(entity.id)) {
      problem(where, "is there twice, and only the first one is kept");
      return false;
    }
    byId.set(entity.id, entity);
    entities.push(entity);
    return true;
  };

  const reader = (table: string, type: Kind) => {
    const longest = (maxLength as Record<string, Record<string, number>>)[type] ?? {};
    /** A text that fits the field. */
    const fit = (column: string, field: string, value: string): string => {
      const max = longest[field] ?? 500;
      if (value.length <= max) return value;
      problem(`${table}.${column}`, `is longer than the ${max} characters that pefi keeps, and is cut`);
      return value.slice(0, /[\ud800-\udbff]/.test(value[max - 1]!) ? max - 1 : max); // not half of a character
    };
    const unreadable = (column: string, value: unknown) =>
      problem(`${table}.${column}`, value === null || value === undefined ? "is empty, where pefigo always has a value" : "has a value that can’t be read");
    const refTo = (column: string, to: string, value: unknown): string | null => {
      if (value === null || value === undefined || value === "") return null;
      const id = typeof value === "string" ? idOf(value) : undefined;
      if (id === undefined) {
        unreadable(column, value);
        return null;
      }
      if (!ids.get(to)!.has(value as string)) problem(`${table}.${column}`, `refers to a row of ${to} that isn’t in the file`);
      return id;
    };
    const amountOf = (column: string, field: string, value: unknown): string => {
      if (typeof value !== "string") {
        unreadable(column, value);
        return "";
      }
      const fixed = FIXED.exec(value);
      if (fixed) return fit(column, field, fixed[1]!);
      const spread = SPREAD.exec(value);
      // As pefigo: a uniform needs a lower end below its upper end, and a normal a spread above zero.
      if (!spread || (spread[1] === "uniform" ? !(Number(spread[2]) < Number(spread[3])) : !(Number(spread[3]) > 0))) unreadable(column, value);
      return fit(column, field, value);
    };
    return { fit, unreadable, refTo, amountOf };
  };

  const stored = storedOrder(raw["transfer_template"]!);
  for (const [table, { type, columns }] of Object.entries(tables)) {
    const read = reader(table, type);
    for (const row of raw[table]!) {
      const id = typeof row["id"] === "string" ? idOf(row["id"]) : undefined;
      if (id === undefined) {
        problem(`${table}.id`, "is an id that pefi can’t keep, and the row is left out");
        continue;
      }
      const inEvent = "event_id" in columns && typeof row["event_id"] === "string" && row["event_id"] !== "";
      const fields: Fields = {};
      for (const [column, c] of Object.entries(columns)) {
        const value = row[column];
        if (c.is === "dropped") {
          if (c.back === null && value !== null && value !== undefined) problem(`${table}.${column}`, "has a value, which pefi doesn’t keep");
        } else if (c.is === "text") {
          if (typeof value === "string") fields[c.field] = read.fit(column, c.field, value);
          else {
            fields[c.field] = "";
            if (!(c.nullable && (value === null || value === undefined))) read.unreadable(column, value);
          }
        } else if (c.is === "date") {
          fields[c.field] = typeof value === "string" ? read.fit(column, c.field, value) : "";
          if (typeof value !== "string" || !isDate(value)) read.unreadable(column, value);
        } else if (c.is === "number") {
          const ok = typeof value === "number" && Number.isFinite(value);
          fields[c.field] = ok ? value : null;
          // Nothing is fine where pefigo allows it, and for the time a row was made, which only orders things.
          const empty = (value === null || value === undefined) && (c.nullable || c === createdAt);
          if (!ok && !empty) read.unreadable(column, value);
        } else if (c.is === "bool") {
          const on = value === true || value === 1 ? true : value === false || value === 0 ? false : undefined;
          if (on === undefined) read.unreadable(column, value);
          fields[c.field] = on === undefined ? false : c.inverted ? !on : on;
        } else if (c.is === "ref") {
          fields[c.field] = read.refTo(column, c.to, value);
        } else if (c.is === "day") {
          const offset = inEvent ? c.offset : undefined;
          fields[c.field] = "";
          if (c.offset) fields[c.offset] = null;
          if (value === null || value === undefined) {
            if (!c.nullable) read.unreadable(column, value);
          } else if (offset) {
            if (Number.isSafeInteger(value)) fields[offset] = value as number;
            else read.unreadable(column, value);
          } else if (Number.isInteger(value) && (value as number) >= FIRST_DAY && (value as number) <= LAST_DAY) fields[c.field] = dateOf(value as number);
          else read.unreadable(column, value);
        } else if (c.is === "amount") {
          fields[c.field] = read.amountOf(column, c.field, value);
        } else {
          if (c.once) fields[c.once] = null;
          const once = c.once && inEvent && typeof value === "string" ? oneDate(value) : undefined;
          if (once !== undefined) {
            fields[c.field] = "";
            fields[c.once!] = once;
          } else if (typeof value === "string") {
            if (!isPattern(value)) problem(`${table}.${column}`, "isn’t a date pattern. It is kept as it is");
            fields[c.field] = read.fit(column, c.field, value);
          } else {
            fields[c.field] = "";
            read.unreadable(column, value);
          }
        }
      }
      for (const [column, value] of Object.entries(row)) {
        if (column !== "id" && !(column in columns) && value !== null) problem(`${table}.${column}`, "is a column that pefi doesn’t know, and is left out");
      }
      if (type === "account") Object.assign(fields, { startup: false, taxRate: null, valuationDiscount: null });
      if (type === "transfer") fields["order"] = stored.get(row)!;
      fields["importedAt"] = exportedAt;
      // pefigo's Cashflows leaves these out by their name. Here the transfer says so, and the name means nothing.
      const leftOut = type === "transfer" && typeof row["name"] === "string" && row["name"].includes(LEFT_OUT_OF_CASHFLOWS);
      add(`${table}.id`, { type, id, fields, ...(leftOut && { assumed: { noCashflow: true } }) });
    }
  }

  // What makes an account a Startup Share account is fields of the account here.
  {
    const table = "startup_share_account";
    const { unreadable } = reader(table, "account");
    for (const row of raw[table]!) {
      const id = typeof row["account_id"] === "string" ? idOf(row["account_id"]) : undefined;
      const account = id === undefined ? undefined : byId.get(id);
      if (account?.type !== "account") {
        problem(`${table}.account_id`, "refers to a row of account that isn’t in the file, and the row is left out");
        continue;
      }
      account.fields["startup"] = true;
      for (const [column, field] of [["tax_rate", "taxRate"], ["valuation_discount_factor", "valuationDiscount"]] as const) {
        const value = row[column];
        if (typeof value === "number" && Number.isFinite(value)) account.fields[field] = value;
        else unreadable(column, value);
      }
      for (const [column, value] of Object.entries(row)) {
        if (!["account_id", "tax_rate", "valuation_discount_factor"].includes(column) && value !== null) problem(`${table}.${column}`, "is a column that pefi doesn’t know, and is left out");
      }
    }
  }

  // A Snapshot has no id in pefigo: there is one per account and day, as here.
  {
    const table = "account_snapshot";
    const read = reader(table, "balance");
    for (const row of raw[table]!) {
      const account = typeof row["account_id"] === "string" ? idOf(row["account_id"]) : undefined;
      const date = row["date"];
      if (account === undefined || !Number.isInteger(date) || (date as number) < FIRST_DAY || (date as number) > LAST_DAY) {
        read.unreadable(account === undefined ? "account_id" : "date", account === undefined ? row["account_id"] : date);
        continue;
      }
      read.refTo("account_id", "account", row["account_id"]);
      const fields: Fields = { account, date: dateOf(date as number), amount: read.amountOf("balance", "amount", row["balance"]), importedAt: exportedAt };
      add(`${table}.date`, { type: "balance", id: balanceId(account, date as number), fields });
      for (const [column, value] of Object.entries(row)) {
        if (!["account_id", "date", "balance"].includes(column) && value !== null) problem(`${table}.${column}`, "is a column that pefi doesn’t know, and is left out");
      }
    }
  }

  const economy: Fields = { currency: "", forecastSamples: null, forecastInterval: "", forecastStartDays: "", importedAt: exportedAt };
  for (const row of raw["app_setting"]!) {
    const { key, value } = row;
    const setting = typeof key === "string" && Object.hasOwn(settings, key) ? settings[key] : undefined;
    const where = `app_setting ${typeof key === "string" ? key : ""}`.trim();
    const longest = setting && (maxLength.economy as Record<string, number>)[setting.field];
    if (!setting) problem(where, "is a setting that pefi doesn’t know, and is left out");
    // The number as pefigo writes it, so that it can be written back the same.
    else if (setting.number) {
      if (typeof value === "string" && /^(0|[1-9][0-9]{0,14})$/.test(value)) economy[setting.field] = Number(value);
      else problem(where, "has a value that can’t be read");
    } else if (typeof value === "string" && value.length <= longest!) {
      economy[setting.field] = value;
      if (setting.field !== "currency" && !isPattern(value)) problem(where, "isn’t a date pattern. It is kept as it is");
    } else problem(where, "has a value that can’t be read");
  }

  const rows = Object.fromEntries(exported.map((name) => [name, raw[name]!.length]));
  const counts = Object.fromEntries(kinds.map((kind) => [kind, 0])) as Record<Kind, number>;
  for (const e of entities) counts[e.type]++;
  return { economyId, exportedAt, schemaVersion: version, economy, entities, rows, counts, problems: [...found.values()] };
}

/** Checks that it is an export, of a schema that can be read, with every table. */
function opened(file: unknown): { version: string; exportedAt: number; raw: Record<string, RawRow[]> } {
  const not = (why: string) => new NotAnExport(`This isn’t an export of pefigo: ${why}.`);
  if (!isObject(file)) throw not("it holds something else");
  if ("format" in file && file["format"] !== "pefigo") throw not("it is of another app");
  const { schema_version: version, exported_at: at, tables: given } = file;
  const digits = typeof version === "string" ? VERSION.exec(version)?.[1] : undefined;
  if (typeof version !== "string" || digits === undefined) throw not("it doesn’t say which schema it has");
  if (Number(digits) < Number(SCHEMA.slice(0, 4))) {
    throw new NotAnExport(`This export has the schema ${version}, which is older than ${SCHEMA}, and stores dates and ends in other ways. Update pefigo, start it once, and export again.`);
  }
  const exportedAt = typeof at === "string" && TIME.test(at) ? Date.parse(at) : NaN;
  if (!Number.isInteger(exportedAt) || exportedAt <= 0 || exportedAt > LATEST) throw not("it doesn’t say when it was made");
  if (!isObject(given)) throw not("it has no tables");
  const raw: Record<string, RawRow[]> = {};
  for (const [name, rows] of Object.entries(given)) {
    if (!Array.isArray(rows) || !rows.every(isObject)) throw not(`its table ${name.slice(0, 40)} isn’t a list of rows`);
    raw[name] = rows;
  }
  const missing = exported.filter((name) => !(name in raw));
  if (missing.length > 0) throw not(`it has no table ${missing.join(", ")}`);
  return { version, exportedAt, raw };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a text is a real date as YYYY-MM-DD. */
function isDate(value: string): boolean {
  return /^\d{4}-\d\d-\d\d$/.test(value) && dateOf(dayOf(value)) === value;
}

/**
 * The day of a date pattern that is one date, as pefigo's fixedDate: three
 * numbers that are a day of the calendar. 2027-02-30 is none, and neither is
 * anything with a *.
 */
function oneDate(pattern: string): number | undefined {
  const given = pattern.split("-");
  if (given.length !== 3 || !given.every((part) => /^[0-9]{1,9}$/.test(part))) return undefined;
  const [year, month, date] = given.map(Number) as [number, number, number];
  const found = fromParts(year, month, date);
  const real = parts(found);
  return real.year === year && real.month === month && real.day === date ? found : undefined;
}

/**
 * Whether a text is a date pattern: what calc/pattern.ts takes, which is
 * pefigo's validDatePattern and `last` for the day. pefigo wrote no pattern
 * with that word, and a file that pefi wrote can have one.
 */
const isPattern = validPattern;

/**
 * The place of every Transfer Template among those made in the same moment,
 * from 0, in the order the file has them. Both exports list a table's rows as
 * pefigo stored them, and pefigo lists templates in that order when they are
 * alike in everything it sorts them by, the last of which is created_at. The
 * place counts only among rows of one created_at, so that a later export gives
 * the same again when other rows are gone.
 */
function storedOrder(rows: RawRow[]): Map<RawRow, number> {
  const made = new Map<number, number>();
  const places = new Map<RawRow, number>();
  for (const row of rows) {
    const at = madeAt(row["created_at"]);
    const place = made.get(at) ?? 0;
    places.set(row, place);
    made.set(at, place + 1);
  }
  return places;
}

/** When a row was made as the calculations order by it: a time that can't be read counts as 0. */
const madeAt = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** The Book of what an export holds, as it would be in an economy that has nothing else. */
export function bookOfExport(converted: Converted, name = ""): Book {
  const { economyId, economy, entities } = converted;
  return bookOf(
    rowOf("economy", economyId, economyId, { ...economy, name }),
    entities.map((e) => rowOf(e.type, e.id, economyId, { ...e.assumed, ...e.fields })),
  );
}

/** Stamps have 12 hex digits for the time, and an export is of a time that fits. */
const LATEST = 2 ** 48 - 1;

/**
 * The file that Pefi saves, of what an export holds: what a browser test
 * opens to start from a made-up household or a reference case.
 */
export function savedOf(exported: unknown, name = "My economy"): SavedFile {
  return savedFile(bookOfExport(convert(exported, crypto.randomUUID()), name));
}

/** An id of pefigo that can be kept. Its own are 15 or 32 characters, and the longest that fits after a prefix is 41. */
const OLD_ID = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * The id that something has here when its id in pefigo is oldId, or undefined
 * if that id can't be kept: the economy's id in 22 characters, and the old id
 * after it, so that within an economy the ids sort as pefigo's do, which is
 * how pefigo decides between entries of the same day.
 */
export function importedId(economyId: string, oldId: string): string | undefined {
  return OLD_ID.test(oldId) ? `${prefixOf(economyId)}-${oldId}` : undefined;
}

/** The id in pefigo of something that came from there into this economy, or undefined if it was made here. */
export function oldIdOf(economyId: string, id: string): string | undefined {
  const prefix = `${prefixOf(economyId)}-`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : undefined;
}
