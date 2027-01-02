// One Salary: what it pays this month and how that comes about, its time
// line, its parts, and what it is.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { goUp, Link, match, usePath } from "platform/ui/router.tsx";
import type { Household } from "../../../calc/plans/index.ts";
import { useHousehold } from "../../../model/useHousehold.ts";
import { maxLength } from "../../../schema.ts";
import { useApp } from "../../../ui/context.tsx";
import { deleteWithUndo, make, moving } from "../../../ui/edit.ts";
import { AccountPicker, CategoryPicker, ChoiceField, EventPicker, PlaceFields, RecurrenceField, Switch, TextField, WholeField, useFields } from "../../../ui/fields/index.ts";
import { Card, Screen } from "../../../ui/widgets.tsx";
import { ThisMonth, TimeLine } from "./Breakdown.tsx";
import { eventError, grossError, nameError, recurrenceError } from "./checks.ts";
import { useTaxDevice } from "./device.ts";
import { salaryList } from "./list.ts";
import { salaryKinds } from "./NewSalary.tsx";
import { SalaryParts } from "./SalaryParts.tsx";
import { aboveEntry } from "../../../ui/above.ts";

const LIST = "/money/salaries";

export function SalaryPage(_: { economy: Row<"economy"> }) {
  const h = useHousehold();
  const id = match("/money/salaries/:id", usePath())?.["id"];
  if (!h) return null;
  const salary = h.book.salary.find((s) => s.id === id);
  if (!salary) {
    return (
      <Screen title="Salary" back={LIST}>
        <div class="empty">
          <p>This salary isn’t here. It may have been deleted.</p>
          <Link href={LIST} class="button">
            Every salary
          </Link>
        </div>
      </Screen>
    );
  }
  return <Page household={h} salary={salary} />;
}

function Page({ household, salary }: { household: Household; salary: Row<"salary"> }) {
  const { book } = household;
  const app = useApp();
  const f = useFields(salary);
  const device = useTaxDevice(household);
  const line = salaryList(household, device).find((l) => l.salary.id === salary.id);
  const event = book.event.find((e) => e.id === salary.event);
  const back = aboveEntry(LIST);
  const remove = () => {
    deleteWithUndo(app, book, salary, salary.name || "The salary");
    goUp(back);
  };
  return (
    <Screen title={salary.name || "Salary"} back={back} roomy>
      {line && !line.shown.inBaseline && (
        <p class="note" role="status">
          <span>
            {event?.name || "Its Event"} isn’t planned, so nothing of this salary is paid. This shows what it would pay if {event?.name || "the Event"} happened.
          </span>
        </p>
      )}
      <div class="salary-page">
        <div class="salary-main">
          {line && <ThisMonth line={line} household={household} />}
          {line && <TimeLine line={line} household={household} />}
          <SalaryParts salary={salary} household={household} can={f.can} />
        </div>
        <div class="salary-side">
          <Card title="About">
            <TextField label="Name" {...f.field("name")} maxLength={maxLength.salary.name} required check={nameError} />
            <AccountPicker label="Paid to" {...f.field("to")} none="External" only={(account) => !account.startup} hint="External is nowhere: it is income that no account here receives." />
            <RecurrenceField label="Paid" {...f.recurrence()} today={household.today} check={(next) => recurrenceError(next.recurrence, next.onceOffset)} />
            <WholeField label="Priority" {...f.field("priority")} hint="Of what moves on the same day, lower numbers go first." />
            <CategoryPicker label="Budget category" {...f.field("category")} />
            <EventPicker
              label="Event"
              value={salary.event}
              disabled={!f.can}
              check={(to) => eventError(to, (id) => book.event.some((e) => e.id === id))}
              // Its parts that were where it was come along, as in pefigo.
              onSave={(to) => make(app.store, moving(book, salary, book.event.find((e) => e.id === to)))}
              hint="In an Event, it is paid only if the Event happens."
            />
            <Switch label="Enabled" {...f.field("disabled")} inverted hint="Switched off, nothing of it is paid, and no forecast or budget counts it." />
          </Card>
          <Tax salary={salary} />
          {f.can && (
            <section class="card salary-end" aria-label="More">
              <button type="button" class="danger wide" onClick={remove}>
                Delete the salary
              </button>
            </section>
          )}
        </div>
      </div>
    </Screen>
  );
}

/**
 * Whether the amounts are before tax, and for a Gross Salary where it is
 * taxed and where its pension goes. pefigo saves a Gross Salary only with
 * both a kommun and a församling, so neither is stored without the other, and
 * a Salary turns gross when it has both.
 */
function Tax({ salary }: { salary: Row<"salary"> }) {
  const f = useFields(salary);
  // Asked to be gross, before it has where it is taxed.
  const [wanted, setWanted] = useState(false);
  const gross = salary.gross || wanted;
  // The place fields hold what is chosen of the two until both are, and give them here together.
  const savePlace = (fields: { kommun?: string; forsamling?: string }) => {
    f.save({ ...fields, ...(!salary.gross && { gross: true }) });
    setWanted(false);
  };
  const placeError = (place: { kommun: string; forsamling: string }) => {
    const reason = grossError(true, place.kommun, place.forsamling);
    return reason === undefined ? undefined : `${reason} Nothing is saved until it has both.`;
  };
  return (
    <Card title="Tax and pension">
      <ChoiceField
        label="Its amounts are"
        value={gross ? "gross" : "net"}
        options={salaryKinds}
        disabled={!f.can}
        onSave={(kind) => {
          if (kind === "net") {
            setWanted(false);
            if (salary.gross) f.save({ gross: false });
          } else if (grossError(true, salary.kommun, salary.forsamling) === undefined) f.save({ gross: true });
          else setWanted(true);
        }}
        hint={gross ? "Pefi works out the tax by Skatteverket’s table for where you are taxed." : "It is paid as it is typed. No tax is worked out."}
      />
      {gross && (
        <>
          <PlaceFields kommun={salary.kommun} forsamling={salary.forsamling} maxLength={maxLength.salary.kommun} disabled={!f.can} check={placeError} onSave={savePlace} />
          <Switch label="Member of Svenska kyrkan" {...f.field("church")} hint="Adds the kyrkoavgift to the tax, which can be another table." />
          <AccountPicker
            label="Pension account"
            {...f.field("pension")}
            none="None"
            hint="The employer’s ITP1 contribution is paid into it: 4,5 % of the salary up to 7,5 inkomstbasbelopp a year, and 30 % of what is above."
          />
        </>
      )}
    </Card>
  );
}
