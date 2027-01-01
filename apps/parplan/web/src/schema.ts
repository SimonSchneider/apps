// Every synced type of the app, for the server and the web app.
//
// Dates are text such as "2026-12-24", the same day in every time zone. Parents
// go by number, 0 or 1, as every plan has exactly two.
//
// The Go server has the same types in internal/schema. A test compares them.
import { bool, define, number, ref, text, type RootsOf, type TypesOf } from "platform/define.ts";

export const schema = define({
  /** A family's plan, which people share. Everything below is in its scope. plan/model.ts reads and writes it. */
  plan: {
    root: true,
    fields: {
      name: text(100),
      /** Days are counted from here, on top of the state* fields of the children. Leave before it is only a record. "" counts everything. */
      stateDate: text(10),
      /** The plan is settled until and including this day, so the days that are left are suggested after it. "" suggests them after the last leave. */
      fixedUntil: text(10),
    },
  },
  /** One of the two parents. Its id is made of the plan's and the number, so that nobody makes a third. They needn't be users. */
  parent: {
    fields: {
      parent: number(),
      name: text(100),
      /** Kronor per month, before tax. */
      salary: number(),
      kommun: text(100),
      forsamling: text(100),
      churchTax: bool(),
    },
  },
  child: {
    fields: {
      name: text(100),
      birthDate: text(10),
      /** 2 for twins, who share their days. */
      births: number(),
      preschoolDate: text(10),
      // Days that each parent took before what's in the plan.
      usedSjuk0: number(),
      usedLagsta0: number(),
      usedSjuk1: number(),
      usedLagsta1: number(),
      // All days that each parent took before the plan's stateDate. They
      // replace the used* fields when there is such a date.
      stateSjuk0: number(),
      stateLagsta0: number(),
      stateSjuk1: number(),
      stateLagsta1: number(),
      /** Of them, days that both took at once. */
      stateDouble: number(),
      /** Of them, days since the fourth birthday. */
      stateSince4: number(),
      createdAt: number(),
    },
  },
  /** What an employer pays on top during leave. */
  topup: {
    fields: {
      parent: number(),
      child: ref(),
      pct: number(),
      months: number(),
      /** Months with top-up before the month of the plan's stateDate. Null counts them from the leave in the plan. */
      stateMonths: number(),
      createdAt: number(),
    },
  },
  /** A period in which a parent takes so many days a week for a child. */
  rule: {
    fields: {
      parent: number(),
      child: ref(),
      start: text(10),
      end: text(10),
      daysPerWeek: number(),
      /** What the parent does on the other weekdays: "work", "home", or "" for at home until the child starts preschool. */
      rest: text(10),
      createdAt: number(),
    },
  },
  /** How many of the remaining days to take in a year. */
  yearGoal: { fields: { child: ref(), year: number(), days: number(), createdAt: number() } },
  /**
   * What someone painted on a day of a parent's calendar. Its id is made of the
   * plan's, the date and the parent, so that two people can paint at the same
   * time, and only the same day of the same parent is one thing.
   */
  day: {
    fields: {
      date: text(10),
      parent: number(),
      vacation: bool(),
      /** "" to go by the rules, "off", or the id of a child. */
      leave: text(64),
      /** "" to go by the rules, "work" or "home", on a weekday without leave. */
      rest: text(10),
    },
  },
});

export type Types = TypesOf<typeof schema.declared>;
type Roots = RootsOf<typeof schema.declared>;

declare module "platform/schema.ts" {
  interface Types extends TypesOf<typeof schema.declared> {}
  interface RootTypes extends Roots {}
}

export const { defaults, maxLength } = schema;
