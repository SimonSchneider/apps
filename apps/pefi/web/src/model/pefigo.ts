// Reads an export of pefigo, the app that pefi replaces, and writes one.
//
// An export is {schema_version, exported_at, tables}: every table of pefigo's
// database with its rows as they are stored. pefigo's own export from Settings
// and tools/export-pefigo.py both make one. The script adds format, version and
// checks. `tables` below says where every column goes, and CLAUDE.md how the
// values differ. Files that people exported must stay importable.
import type { Fields, Json } from "platform/sync/protocol.ts";
import { dateOf, dayOf, fromParts, parts } from "../calc/day.ts";
import { validPattern } from "../calc/pattern.ts";
import { maxLength } from "../schema.gen.ts";
import { bookOf, kinds, rowOf, type Book, type Kind } from "./book.ts";
import { latestInFile, type Latest } from "./check.ts";
import { balanceId, fileIdOf, importedId, madeIdOf, rateId } from "./ids.ts";
import { LATEST } from "./stamps.ts";

/** The schema of pefigo that this knows: the name of its latest migration. */
export const SCHEMA = "0034_share_change_cash_account.sql";

/** One of pefigo's rows as an entity of pefi. */
export interface Imported {
  type: Kind;
  id: string;
  /** Every field that pefigo has a say about, also those that are empty. */
  fields: Fields;
  /**
   * What pefigo has no column for, and the import takes to be so until someone
   * says otherwise here: these are written as if before every other edit
   * (`assumedStamp`), so they never replace what was decided here.
   */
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

/** What export-pefigo.py wrote into the file to check an import against. */
export interface Checks {
  /** The rows of each table. */
  rows: Record<string, number>;
  latest: Latest | undefined;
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
  /** Left out by pefigo's own export. */
  checks: Checks | undefined;
  /** The sum of every account's latest balance, worked out from the file's rows as the script does. */
  latest: Latest;
  /**
   * Whether this economy exported the file itself (`exportFile`). Then what
   * was made here has its own id, and the file says nothing about pefigo:
   * nothing is marked as brought from there, and nothing is deleted for not
   * being in it.
   */
  own: boolean;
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
 * why. toPefigo leaves them out. importedAt is one of every type: it is a note
 * of the import's.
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

/**
 * The columns of a table that pefigo requires a number in, where pefi may
 * have none. The time a row was made isn't one: it only orders things, and a
 * row needn't have it.
 */
export function requiredNumbers(table: string): string[] {
  return Object.entries(tables[table]?.columns ?? {}).flatMap(([column, c]) => (c.is === "number" && !c.nullable && c !== createdAt ? [column] : []));
}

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
const IS_PLAIN = new RegExp(`^${PLAIN}$`);
/** The days that are dates with a year of four digits. */
const [FIRST_DAY, LAST_DAY] = [-719_162, 2_932_896];

type RawRow = Record<string, unknown>;

/**
 * The entities that a parsed export holds, for the economy they go into, and
 * what an import should say about the file. It changes nothing and reads no
 * clock. Throws NotAnExport for a file that can't be imported at all.
 */
export function convert(file: unknown, economyId: string): Converted {
  const { version, exportedAt, raw, checks, added } = opened(file);
  const own = added?.["economy"] === economyId;
  const idOf = (oldId: string): string | undefined => (own ? madeIdOf(oldId) : undefined) ?? importedId(economyId, oldId);
  // Where the file has 0 for a number that the economy it is of doesn't have (`empty` in model/export.ts).
  const emptied = new Set<string>();
  for (const [table, columns] of Object.entries(isObject(added?.["empty"]) ? added["empty"] : {})) {
    for (const [column, ids] of Object.entries(isObject(columns) ? columns : {})) for (const id of Array.isArray(ids) ? ids : []) emptied.add(JSON.stringify([table, column, id]));
  }
  // Which transfers have the switch on, where the file says so. One of pefigo says nothing, and the name decides.
  const leftOutOfCashflows = Array.isArray(added?.["left_out_of_cashflows"]) ? new Set<unknown>(added["left_out_of_cashflows"]) : undefined;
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
          const left = emptied.size > 0 && emptied.has(JSON.stringify([table, column, row["id"]]));
          const ok = !left && typeof value === "number" && Number.isFinite(value);
          fields[c.field] = ok ? value : null;
          // Nothing is fine where pefigo allows it, and for the time a row was made, which only orders things.
          const empty = left || ((value === null || value === undefined) && (c.nullable || c === createdAt));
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
      if (type === "transfer" && !own) fields["order"] = stored.get(row)!;
      if (!own) fields["importedAt"] = exportedAt;
      if (type === "transfer" && leftOutOfCashflows) fields["noCashflow"] = leftOutOfCashflows.has(row["id"]);
      // pefigo's Cashflows leaves these out by their name. Here the transfer says so, and the name means nothing.
      const leftOut = type === "transfer" && !leftOutOfCashflows && typeof row["name"] === "string" && row["name"].includes(LEFT_OUT_OF_CASHFLOWS);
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
      const fields: Fields = { account, date: dateOf(date as number), amount: read.amountOf("balance", "amount", row["balance"]), ...(!own && { importedAt: exportedAt }) };
      add(`${table}.date`, { type: "balance", id: balanceId(account, date as number), fields });
      for (const [column, value] of Object.entries(row)) {
        if (!["account_id", "date", "balance"].includes(column) && value !== null) problem(`${table}.${column}`, "is a column that pefi doesn’t know, and is left out");
      }
    }
  }

  // Exchange rates, which pefigo fetches when it needs them and has no table for.
  for (const given of Array.isArray(added?.["rates"]) ? (added["rates"] as unknown[]) : []) {
    const { currency, rate, date } = isObject(given) ? given : {};
    const read = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) && typeof rate === "number" && rate > 0 && Number.isFinite(rate) && typeof date === "string" && (date === "" || isDate(date));
    if (read) add("pefi.rates", { type: "rate", id: rateId(economyId, currency), fields: { currency, rate, date } });
    else problem("pefi.rates", "has a value that can’t be read");
  }

  const economy: Fields = { currency: "", forecastSamples: null, forecastInterval: "", forecastStartDays: "", ...(!own && { importedAt: exportedAt }) };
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
  return { economyId, exportedAt, schemaVersion: version, economy, entities, rows, counts, problems: [...found.values()], checks, latest: latestInFile(raw), own };
}

/** Checks that it is an export, of a schema that can be read, with every table. */
function opened(file: unknown): { version: string; exportedAt: number; raw: Record<string, RawRow[]>; checks: Checks | undefined; added: Record<string, unknown> | undefined } {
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
  // What pefi adds to a file that it writes itself (model/export.ts). pefigo's have none of it.
  return { version, exportedAt, raw, checks: checksOf(file["checks"]), added: isObject(file["pefi"]) ? file["pefi"] : undefined };
}

function checksOf(given: unknown): Checks | undefined {
  if (!isObject(given)) return undefined;
  const rows: Record<string, number> = {};
  if (isObject(given["rows"])) for (const [name, n] of Object.entries(given["rows"])) if (typeof n === "number") rows[name] = n;
  const l = given["latest_balances_total"];
  const count = (value: unknown) => (typeof value === "number" ? value : 0);
  const latest = isObject(l) ? { total: typeof l["total"] === "number" ? l["total"] : null, accounts: count(l["accounts"]), withoutBalance: count(l["without_snapshot"]), unreadable: count(l["unreadable"]) } : undefined;
  return { rows, latest };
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

/**
 * An economy as an export of pefigo. convert and then this gives back every
 * row of every table, except that:
 *
 *   - the rows of a table are in the order of their ids, not in the order they
 *     were stored in, which no query of pefigo reads. Except for the Transfer
 *     Templates: they are by created_at, and those of one moment in the order
 *     they were stored in (`order`), which decides where pefigo lists them,
 *   - updated_at is left out, except for investment rounds,
 *   - a column that can be NULL has NULL where the export had an empty text,
 *   - one date in an Event's recurrence is written with zeros (1970-01-21),
 *   - booleans are true and false, and account.is_isk is 0 or 1, as pefigo's
 *     own export has them,
 *   - exported_at is in UTC, and schema_version is the one that pefi knows.
 *
 * Several share changes of one account on one day are each written as a row
 * of their own, as everything else, so that pefi reads all of them back.
 * pefigo's own table takes one per account and day (its unique key on
 * account_id and date), and would refuse the others: `sameDayShareChanges`
 * counts them.
 *
 * What was made here has an id that says so (`fileIdOf` in ids.ts), and what
 * pefigo has no column for is left out (`without` in `tables`), such as
 * exchange rates and whether a Transfer Template is left out of the
 * Cashflows. model/export.ts adds those to the file that the app saves.
 *
 * `at` is the moment the export says it was made. Without one it is the moment
 * of the export that the economy came from, so that the same comes back.
 */
export function toPefigo(book: Book, at?: number): { schema_version: string; exported_at: string; tables: Record<string, Record<string, Json>[]> } {
  const economy = book.economy.id;
  const old = (id: string): string => fileIdOf(economy, id);
  const out: Record<string, Record<string, Json>[]> = {};
  for (const [table, { type, columns }] of Object.entries(tables)) {
    out[table] = (type === "transfer" ? asStored(book.transfer) : (book[type] as unknown as (Record<string, Json> & { id: string })[])).map((row) => {
      const inEvent = "event_id" in columns && row["event"] !== null;
      const back: Record<string, Json> = { id: old(row.id) };
      for (const [column, c] of Object.entries(columns)) {
        if (c.is === "dropped") {
          if (c.back !== undefined) back[column] = c.back;
          continue;
        }
        const value = row[c.field]!;
        if (c.is === "text") back[column] = c.nullable && value === "" ? null : value;
        else if (c.is === "date" || c.is === "number") back[column] = value;
        else if (c.is === "bool") back[column] = c.asNumber ? Number(value !== !!c.inverted) : value !== !!c.inverted;
        else if (c.is === "ref") back[column] = value === null ? null : old(value as string);
        else if (c.is === "day") {
          // A start without a date counts as 1970-01-01, which is day 0.
          if (inEvent && c.offset) back[column] = row[c.offset] ?? (c.nullable ? null : 0);
          else back[column] = value === "" ? (c.nullable ? null : 0) : dayOf(value as string);
        } else if (c.is === "amount") back[column] = amountBack(value as string);
        else back[column] = inEvent && c.once && row[c.once] !== null ? dateOf(row[c.once] as number) : value;
      }
      return back;
    });
  }
  out["account_snapshot"] = book.balance.map((b) => ({ account_id: b.account === null ? null : old(b.account), date: b.date === "" ? 0 : dayOf(b.date), balance: amountBack(b.amount) }));
  out["startup_share_account"] = book.account.filter((a) => a.startup).map((a) => ({ account_id: old(a.id), tax_rate: a.taxRate, valuation_discount_factor: a.valuationDiscount }));
  const e = book.economy as unknown as Record<string, Json>;
  out["app_setting"] = Object.entries(settings).flatMap(([key, { field }]) => (e[field] === "" || e[field] === null ? [] : [{ key, value: String(e[field]) }]));
  // A moment in UTC, as pefigo writes it, and not a day.
  const made = new Date(at ?? book.economy.importedAt ?? book.economy.createdAt ?? 0).toISOString().replace(".000Z", "Z");
  return { schema_version: SCHEMA, exported_at: made, tables: out };
}

/**
 * How many share changes are not the first of their account on their day, as
 * toPefigo writes the day: in an Event, the days after its date. pefigo's
 * database holds one per account and day, so it can't take these rows of an
 * export.
 */
export function sameDayShareChanges(book: Pick<Book, "shareChange">): number {
  const days = new Set(book.shareChange.map((c) => JSON.stringify([c.account, c.event !== null ? (c.offset ?? 0) : c.date === "" ? 0 : dayOf(c.date)])));
  return book.shareChange.length - days.size;
}

/**
 * Transfer Templates by the moment they were made, and those of one moment in
 * the order pefigo stored them. One made here has no place, and comes after
 * those that have one, by id.
 */
function asStored(transfers: Book["transfer"]): (Record<string, Json> & { id: string })[] {
  const place = (row: Book["transfer"][number]) => row.order ?? Infinity;
  // The sort keeps the order of the ids where nothing else decides.
  return [...transfers].sort((a, b) => madeAt(a.createdAt) - madeAt(b.createdAt) || (place(a) === place(b) ? 0 : place(a) < place(b) ? -1 : 1)) as unknown as (Record<string, Json> & { id: string })[];
}

/** An amount as pefigo stores it: a number alone is fixed(…) there. */
const amountBack = (value: string): string => (IS_PLAIN.test(value) ? `fixed(${value})` : value);

/** The Book of what an export holds, as it would be in an economy that has nothing else. */
export function bookOfExport(converted: Converted, name = ""): Book {
  const { economyId, economy, entities } = converted;
  return bookOf(
    rowOf("economy", economyId, economyId, { ...economy, name }),
    entities.map((e) => rowOf(e.type, e.id, economyId, { ...e.assumed, ...e.fields })),
  );
}
