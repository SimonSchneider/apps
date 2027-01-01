// Every synced type of the app, for the server and the web app.
//
// The types follow the tables of pefigo, the app this one replaces, one to
// one, so that its exports can be imported and its numbers compared. What the
// words mean is in ../../CLAUDE.md.
//
// How values are written:
//
//   - A date is YYYY-MM-DD. A start without a date counts as 1970-01-01, which is
//     how pefigo wrote since always.
//   - An entry with an event has no dates of its own. Each of its dates is a
//     number of days after the Event's date, in the field next to it that ends
//     in Offset, and can be below zero. So moving an Event is one change.
//   - An amount is a number in the economy's currency. Where it may be
//     uncertain it is text: a number, uniform(min,max) or normal(mean,sd).
//   - A rate is a fraction: 0.05 is 5 %.
//   - A date pattern is year-month-day, each of them a number, * or */n:
//     *-*-25 is the 25th of every month. The day may also be last, the last
//     day of a month whichever it is, which pefigo doesn't have.
//   - createdAt is when it was made, in milliseconds. What came from pefigo
//     has what pefigo stored, which is in seconds for some tables. It only
//     says what comes first.
//   - importedAt is when the pefigo export was made that it came from.
//     Nothing is imported anymore, and nothing reads it.
//
// The Go server has the same types in internal/schema. A test compares them.
import { bool, define, number, ref, text, type RootsOf, type TypesOf } from "platform/define.ts";

const NAME = 200;
/** Text of an amount that may be uncertain. */
const AMOUNT = 100;
const DATE = 10;
const PATTERN = 40;
const COLOR = 7;
/** One of a few words, such as fixed or percent. */
const WORD = 20;

export const schema = define({
  /**
   * Someone's finances, which they can share as a whole. Everything else is
   * in its scope. The forecast settings are its fields.
   */
  economy: {
    root: true,
    fields: {
      name: text(NAME),
      /** The Default Currency, SEK if empty. */
      currency: text(3),
      forecastSamples: number(),
      /** The days a forecast reports. */
      forecastInterval: text(PATTERN),
      /** The days a forecast may start on. */
      forecastStartDays: text(PATTERN),
      createdAt: number(),
      importedAt: number(),
    },
  },

  /** An Account Type groups accounts, and a category groups what is in the budget. */
  accountType: {
    fields: {
      name: text(NAME),
      color: text(COLOR),
      createdAt: number(),
      importedAt: number(),
    },
  },
  category: {
    fields: {
      name: text(NAME),
      color: text(COLOR),
      createdAt: number(),
      importedAt: number(),
    },
  },

  account: {
    fields: {
      name: text(NAME),
      accountType: ref(),
      /** Puts its interest in the budget. */
      category: ref(),
      isk: bool(),
      upperLimit: number(),
      /** Growth is paid out on these days, to payoutTo or else to the account itself. */
      payoutPattern: text(PATTERN),
      payoutTo: ref(),
      /** A Startup Share account has no balances: its rounds and share changes say what it's worth. */
      startup: bool(),
      taxRate: number(),
      /** The shares count at this fraction of their valuation. */
      valuationDiscount: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /**
   * What an account held at the start of a day. Its id follows from the
   * account and the day, so there is at most one. See web/src/model/ids.ts.
   */
  balance: {
    fields: {
      account: ref(),
      date: text(DATE),
      amount: text(AMOUNT),
      importedAt: number(),
    },
  },
  growth: {
    fields: {
      account: ref(),
      /** Fixed or lognormal. */
      model: text(WORD),
      rate: text(AMOUNT),
      volatility: text(AMOUNT),
      start: text(DATE),
      startOffset: number(),
      /** The first day it no longer applies, as every end here. */
      end: text(DATE),
      endOffset: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },

  /** A Transfer Template. Without from it is income, and without to an expense. */
  transfer: {
    fields: {
      name: text(NAME),
      from: ref(),
      to: ref(),
      /** Fixed or percent. */
      amountType: text(WORD),
      amount: text(AMOUNT),
      /** Of what the from account holds. */
      percent: number(),
      priority: number(),
      /**
       * A date pattern, or one date for a single transfer. In an Event, a single
       * transfer has no recurrence, and onceOffset says how many days after the Event it is.
       */
      recurrence: text(PATTERN),
      onceOffset: number(),
      start: text(DATE),
      startOffset: number(),
      disabled: bool(),
      /** Left out of Cashflows, as pefigo left out what has Matkort in its name. */
      noCashflow: bool(),
      category: ref(),
      event: ref(),
      createdAt: number(),
      /** Its place among those pefigo stored in the same moment, which it lists in that order. */
      order: number(),
      importedAt: number(),
    },
  },
  /**
   * A day from which a transfer, a salary or a bill no longer applies. It can
   * be in another Event than what it ends, and the earliest one counts.
   */
  transferEnd: {
    fields: {
      transfer: ref(),
      date: text(DATE),
      offset: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },

  salary: {
    fields: {
      name: text(NAME),
      to: ref(),
      /** The account its pension contribution goes to. */
      pension: ref(),
      priority: number(),
      /** As a transfer's. */
      recurrence: text(PATTERN),
      onceOffset: number(),
      category: ref(),
      disabled: bool(),
      /** A gross salary's amounts are before tax, by the tax table of its kommun and församling. */
      gross: bool(),
      kommun: text(100),
      forsamling: text(100),
      church: bool(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  salaryAmount: {
    fields: {
      salary: ref(),
      amount: text(AMOUNT),
      start: text(DATE),
      startOffset: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /** How much a gross salary is away from work in a year, from a day on. */
  salaryAdjustment: {
    fields: {
      salary: ref(),
      start: text(DATE),
      startOffset: number(),
      /** A year. */
      vacationDays: number(),
      /** Each time. */
      sickDays: number(),
      /** A year. */
      sickOccasions: number(),
      /** A year. */
      vabDays: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /** Parental leave while working, in days a year. */
  partialLeave: {
    fields: {
      salary: ref(),
      start: text(DATE),
      startOffset: number(),
      end: text(DATE),
      endOffset: number(),
      /** At sjukpenningnivå. */
      sjukDays: number(),
      /** At lägstanivå. */
      lagstaDays: number(),
      /** Work days without salary. */
      skippedDays: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /** Parental leave with no salary, with days a week at sjukpenningnivå. */
  fullLeave: {
    fields: {
      salary: ref(),
      start: text(DATE),
      startOffset: number(),
      end: text(DATE),
      endOffset: number(),
      sjukDaysPerWeek: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  salaryEnd: {
    fields: {
      salary: ref(),
      date: text(DATE),
      offset: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },

  /** Bills that are paid from one account on the same days. */
  billAccount: {
    fields: {
      name: text(NAME),
      from: ref(),
      recurrence: text(PATTERN),
      priority: number(),
      disabled: bool(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  bill: {
    fields: {
      billAccount: ref(),
      name: text(NAME),
      category: ref(),
      disabled: bool(),
      notes: text(5000, { merge: "prose" }),
      url: text(2000),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  billAmount: {
    fields: {
      bill: ref(),
      amount: text(AMOUNT),
      /** Monthly or yearly. */
      period: text(WORD),
      /** The economy's if empty. */
      currency: text(3),
      start: text(DATE),
      startOffset: number(),
      end: text(DATE),
      endOffset: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  billEnd: {
    fields: {
      bill: ref(),
      date: text(DATE),
      offset: number(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },

  /** An investment round of the company behind a Startup Share account. */
  round: {
    fields: {
      account: ref(),
      date: text(DATE),
      offset: number(),
      /** Of the whole company, before the investment. */
      valuation: number(),
      /** All of them, before the round. */
      shares: number(),
      investment: number(),
      event: ref(),
      /** Of several rounds on one day, the one saved last counts. */
      savedAt: number(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /** Shares bought, or sold if below zero, and what was paid or received for all of them. */
  shareChange: {
    fields: {
      account: ref(),
      date: text(DATE),
      offset: number(),
      shares: number(),
      price: number(),
      /** The account that pays or is paid, in a forecast. */
      cash: ref(),
      event: ref(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  option: {
    fields: {
      account: ref(),
      /** The account that pays the strike price. */
      source: ref(),
      shares: number(),
      /** A share. */
      strike: number(),
      granted: text(DATE),
      /** The day it is exercised. */
      end: text(DATE),
      createdAt: number(),
      importedAt: number(),
    },
  },

  /**
   * A group of entries around one date, such as buying an apartment. The
   * Baseline has the planned ones.
   */
  event: {
    fields: {
      name: text(NAME),
      date: text(DATE),
      unplanned: bool(),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /** A day to see in the charts. The last one ends the forecast on the overview. */
  specialDate: {
    fields: {
      name: text(NAME),
      date: text(DATE),
      color: text(COLOR),
      createdAt: number(),
      importedAt: number(),
    },
  },
  /**
   * What one unit of another currency costs in the economy's. Its id follows
   * from the currency, so every device converts a bill the same way, offline too.
   */
  rate: {
    fields: {
      currency: text(3),
      rate: number(),
      /** The day the rate is of. */
      date: text(DATE),
    },
  },
  /** Sweden's amounts and rates of a year, from a day on. */
  yearlyParams: {
    fields: {
      start: text(DATE),
      inkomstbasbelopp: number(),
      prisbasbelopp: number(),
      /** For the tax on an ISK. */
      schablonranta: number(),
      iskFribelopp: number(),
      createdAt: number(),
      importedAt: number(),
    },
  },
});

export type Types = TypesOf<typeof schema.declared>;
type Roots = RootsOf<typeof schema.declared>;
export type TypeName = keyof Types;

declare module "platform/schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends Roots {}
}

export const { defaults, maxLength } = schema;
