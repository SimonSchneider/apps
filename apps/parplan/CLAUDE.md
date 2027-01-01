# Parplan

Plans parental leave in Sweden for two parents, in Swedish.

## How it's put together

`web/src/plan` has the rules and the calculations. It has no UI, so it's easy to test. Everything else is laid out as in every app, and the planner's tabs share `screens/usePlan.ts`.

- Everything belongs to a `plan`, which is also what is shared.
- A plan's tabs are one place: going from one to another isn't a step to go back through (`goAside`), so that back leads out of the plan. The start, `/`, is no screen of its own: it leads on to the plan that was open last, or to all of them.
- What the calendar was on (year, parent, what to paint) is kept for the plan until the app is closed (`web/src/session.ts`).
- Without an account, data is in a database called `local`. It moves to the user's own at the first sign-in (`web/platform/sync/local.ts`).
- Parents and calendar days have ids that follow from the plan, the parent and the date, so that two devices make the same one.
- The type `rule` is a period of leave. `day` is a change in the calendar: leave for a child, vacation, no leave where a period has it, or whether a day without leave is work or at home.
- With a `stateDate`, the plan counts from that day, on top of the `state*` fields of each child, which then replace `used*`. Leave before it is only a record: it shows, but doesn't touch the balance or the checks. A top-up's `stateMonths` are those before the month of the date. While it's null, they're counted from the records.

## The rules

They're in `web/src/plan/rules.ts`, used by `calc.ts`, and explained to users in `screens/Rules.tsx`. Keep the three in step, and add a test to `web/test/rules.test.ts` with numbers worked out by hand.

| Rule | Source |
| --- | --- |
| 480 days per child: 390 at sjukpenningnivå, 90 at lägstanivå. 660 for twins (480 + 180), 840 for triplets (660 + 180). | SFB 12:12, 12:42, 12:45 |
| 90 days at sjukpenningnivå are reserved for each parent, 60 for children born before 2016. For twins they count for the birth, not per child. | SFB 12:17 |
| The first 180 days are at sjukpenningnivå | SFB 12:35 |
| Sjukpenningnivå is 80 % of 97 % of the SGI / 365, at most 10 prisbasbelopp and at least 250 kr. Lägstanivå is 180 kr. | SFB 12:23, 12:24, 12:26 |
| Both parents at once: at most 60 days per child, until 15 months, not the reserved ones | SFB 12:4 a |
| At most 96 days left after the 4th birthday, and 36 more for each extra child of the birth. All used by 12. | SFB 12:12–13 |
| From 60 days before the expected birth | Försäkringskassan |
| A free day needs leave on the workday before or after it (from 1 April 2025) | SFB 12:11, Försäkringskassan |
| After the first birthday, 5 days a week protect the SGI for someone who doesn't work | Försäkringskassan, on SGI |

**Every year:** add the new prisbasbelopp to `rules.ts` when it's decided. Years after the last known one use that one.

Decisions that aren't law:

- The better paid days are used first, and days pass between the parents as needed.
- Salary goes down by workday. Whether the workdays without föräldrapenning in a period are work or at home is up to the period (`rest`), and a day in the calendar can say otherwise. If neither does, they are at home until the child starts preschool.
- Net income uses column 1 of the tax table for salary and column 5 for föräldrapenning, on the sum of the two.
- Days that are left are spread evenly over the years until they run out, except for the years with a goal (`yearGoal`). Days that can't be kept past the 4th birthday go before it, and between children, the days that expire first are used first.
- The suggestion starts after the last leave, or after the plan's `fixedUntil`. Leave after that date still counts as planned. Unlike `stateDate`, it changes nothing but the suggestion.
- What isn't covered is listed at the end of `Rules.tsx`.

## The app

- Swedish, with `sv-SE` dates and numbers. Say "föräldrapenning" and "lägstanivå" as Försäkringskassan does, and explain the rest.
- Each parent has a color (`--p0`, `--p1`), checked for color blindness. Always name them next to it.
- Where days are divided between children, each child has a color too (`--c0` to `--c2`), and the pattern says why the days are there.
- Deleting something small offers "Ångra".
