import { useMemo, useState } from "preact/hooks";
import { keep, kept, Link } from "platform/ui/router.tsx";
import { dateOf, today } from "../calc/day.ts";
import { kinds, readBook } from "../model/book.ts";
import type { Latest } from "../model/check.ts";
import { plan, write, type Plan } from "../model/import.ts";
import { convert, NotAnExport, type Converted, type Problem } from "../model/pefigo.ts";
import { summarize, type Summary } from "../model/summary.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { num, shortDate, unit } from "../ui/format.ts";
import { kindNames } from "../ui/names.ts";
import { Card, count, Icon, Screen } from "../ui/widgets.tsx";
import { FIRST_NAME, Start } from "./Start.tsx";

/** What an import did, to show after it and when coming back to the screen. */
interface Done {
  exportedAt: number;
  currency: string;
  rows: { name: string; found: number; added: number; changed: number; removed: number }[];
  settings: boolean;
  kept: number;
  problems: Problem[];
  summary: Summary;
}

/**
 * Brings an export of pefigo into the economy that is open, or into a new one
 * if there is none. It shows what the file would do before anything is
 * written, and afterwards the numbers to hold against pefigo.
 */
export function Import() {
  const store = useStore();
  const { economy, open, looking } = useApp();
  // The ids of everything that is imported follow from the economy's, so a new one has its id before it is there.
  const [fresh] = useState(() => crypto.randomUUID());
  const economyId = economy?.id ?? fresh;
  const [began] = useState(() => economy !== undefined);
  const [chosen, setChosen] = useState<{ converted: Converted; file: string }>();
  // What the file would do is worked out again whenever the economy changes, as it does while a sync brings
  // in what another device imported. And a file is read for one economy: if another one opened meanwhile,
  // it has to be chosen again.
  const planned = useMemo(
    () => (chosen?.converted.economyId === economyId ? { plan: plan(store, chosen.converted), file: chosen.file } : undefined),
    [chosen, economyId, store.version],
  );
  const [done, setDone] = useState(() => kept() as Done | undefined);
  const [error, setError] = useState<string>();
  const back = economy ? "/more" : "/";

  // The economy was deleted meanwhile, or the user was taken out of it. Or the account
  // may have one that isn't here yet, which the start page waits for.
  if (!economy && (began || done || looking)) return <Start />;

  if (economy && !store.can("editor", economy.id)) {
    return (
      <Screen title="Import from pefigo" back={back}>
        <p class="empty">You can view this economy, but not change it. Ask one of its owners to import, or to let you edit.</p>
      </Screen>
    );
  }

  const read = async (file: File) => {
    setError(undefined);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new NotAnExport("This isn’t an export of pefigo: it isn’t a JSON file.");
      }
      setChosen({ converted: convert(parsed, economyId), file: file.name });
    } catch (err) {
      if (!(err instanceof NotAnExport)) throw err;
      setError(err.message);
    }
  };

  const run = ({ plan: p }: { plan: Plan }) => {
    // All of it or nothing: one step for the store, which saves it as one.
    write(store, p, economy ? undefined : FIRST_NAME);
    if (!economy) open(economyId);
    const result: Done = {
      exportedAt: p.converted.exportedAt,
      currency: String(p.converted.economy["currency"] ?? ""),
      rows: kinds.map((kind) => ({ name: kindNames[kind], ...p.kinds[kind] })).filter((r) => r.found + r.added + r.changed + r.removed > 0),
      settings: p.settings,
      kept: p.kept,
      problems: p.converted.problems,
      summary: summarize(readBook(store, economyId)!, p.converted),
    };
    keep(result);
    setDone(result);
    setChosen(undefined);
    scrollTo(0, 0);
  };

  const again = () => {
    keep(undefined);
    setDone(undefined);
  };

  if (done) return <Result done={done} back={back} onAgain={again} />;
  if (planned) return <Preview planned={planned} back={back} onCancel={() => setChosen(undefined)} onImport={() => run(planned)} />;
  return (
    <Screen title="Import from pefigo" back={back}>
      <p class="lead">
        Choose the file that pefigo’s Settings gave you under Export, or the one that the script <code>export-pefigo.py</code> wrote. A file that “Export in pefigo’s format” saved here, under More, works too. You see what it holds
        before anything is changed.
      </p>
      <p class="lead">You can import a newer export later. It replaces what the older one brought, and leaves alone what you changed here after it was made.</p>
      <label class="button primary wide file">
        Choose a file
        <input
          type="file"
          accept=".json,application/json"
          aria-label="Export of pefigo"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = ""; // so that choosing the same file again counts
            if (file) void read(file);
          }}
        />
      </label>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </Screen>
  );
}

/** The moment of an export, on this device's clock: `1 Jan 2026, 13:00`. */
function moment(ms: number): string {
  const at = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${shortDate(dateOf(today(at)))}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** A count in a table, where none is a quiet dash. */
function N({ n, sign }: { n: number; sign?: string }) {
  return n === 0 ? <td class="none">–</td> : <td>{(sign ?? "") + num(n)}</td>;
}

function Changes({ rows }: { rows: Done["rows"] }) {
  const sum = (of: (r: Done["rows"][number]) => number) => rows.reduce((total, r) => total + of(r), 0);
  return (
    <table class="figures">
      <thead>
        <tr>
          <th scope="col">Kind</th>
          <th scope="col">In file</th>
          <th scope="col">New</th>
          <th scope="col">Changed</th>
          <th scope="col">Removed</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name}>
            <th scope="row">{r.name}</th>
            <N n={r.found} />
            <N n={r.added} sign="+" />
            <N n={r.changed} />
            <N n={r.removed} sign="−" />
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">All</th>
          <N n={sum((r) => r.found)} />
          <N n={sum((r) => r.added)} sign="+" />
          <N n={sum((r) => r.changed)} />
          <N n={sum((r) => r.removed)} sign="−" />
        </tr>
      </tfoot>
    </table>
  );
}

function Problems({ problems }: { problems: Problem[] }) {
  if (problems.length === 0) return null;
  return (
    <Card title="What can’t come over as it is">
      <ul class="problems">
        {problems.map((p) => (
          <li key={`${p.where} ${p.what}`}>
            <code>{p.where}</code> {p.what}
            {p.rows > 1 && ` (${count(p.rows, "row")})`}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const keptText = (n: number): string =>
  `${count(n, "value")} ${n === 1 ? "stays as it is" : "stay as they are"} here, although the file says otherwise: ${n === 1 ? "it was" : "they were"} changed here after the export was made, or by a newer export.`;

function Preview(props: { planned: { plan: Plan; file: string }; back: string; onCancel: () => void; onImport: () => void }) {
  const { plan: p, file } = props.planned;
  const { converted } = p;
  const rows = kinds.map((kind) => ({ name: kindNames[kind], ...p.kinds[kind] })).filter((r) => r.found + r.added + r.changed + r.removed > 0);
  const nothing = p.ops.length === 0;
  return (
    <Screen title="Import from pefigo" back={props.back}>
      <Card title="The file">
        <dl class="facts">
          <dt>Name</dt>
          <dd>{file}</dd>
          <dt>Exported</dt>
          <dd>{moment(converted.exportedAt)}</dd>
          <dt>Rows</dt>
          <dd class="amount">{num(Object.values(converted.rows).reduce((a, b) => a + b, 0))}</dd>
        </dl>
      </Card>
      {p.early && (
        <p class="note" role="alert">
          <Icon name="warning" />
          <span>This export says it was made later than now, so it can’t be imported. Check the clock of this device, and of the computer that made the file.</span>
        </p>
      )}
      {p.newer !== undefined && (
        <p class="note">
          <Icon name="warning" />
          <span>This economy already has an export from {moment(p.newer)}, which is newer than this file. Nothing that the newer one said is replaced.</span>
        </p>
      )}
      <Card title="What importing it does">
        {nothing ? <p>{p.kept > 0 ? "Nothing: where the file says something else, what is here is newer." : "Nothing: everything in this file is here already."}</p> : <Changes rows={rows} />}
        {p.settings && <p class="hint">The currency and the forecast settings change too.</p>}
        {p.kept > 0 && <p class="hint">{keptText(p.kept)}</p>}
      </Card>
      <Problems problems={converted.problems} />
      <div class="buttons">
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
        <button type="button" class="primary" disabled={p.early} onClick={props.onImport}>
          Import
        </button>
      </div>
    </Screen>
  );
}

function Result({ done, back, onAgain }: { done: Done; back: string; onAgain: () => void }) {
  const { summary } = done;
  const changed = done.rows.reduce((n, r) => n + r.added + r.changed + r.removed, 0);
  const { file, here } = summary.latest;
  const sumOf = (l: Latest): string => (l.total === null ? "–" : `${num(l.total, 2)}\u00a0${unit(done.currency)}`);
  const counted = (l: Latest): string => `${count(l.accounts, "account")} in the sum, ${l.withoutBalance} without a balance, ${l.unreadable} with one that can’t be read`;
  const off = summary.tables.filter((t) => t.file !== t.here || (t.counted !== undefined && t.counted !== t.file));
  return (
    <Screen title="Imported" back={back}>
      <Card title="Held against pefigo">
        <p class={`verdict ${summary.agrees ? "agrees" : "differs"}`}>
          <Icon name={summary.agrees ? "check" : "warning"} />
          {summary.agrees ? "Everything in the file is here" : "The economy and the file differ"}
        </p>
        <table class="figures">
          <caption>Every account’s latest balance, added up</caption>
          <tbody>
            <tr>
              <th scope="row">In the file</th>
              <td>{sumOf(file)}</td>
            </tr>
            <tr>
              <th scope="row">Here</th>
              <td class={sumOf(file) === sumOf(here) ? undefined : "down"}>{sumOf(here)}</td>
            </tr>
          </tbody>
        </table>
        <p class="hint">
          {counted(file) === counted(here) ? `${counted(file)}.` : `In the file: ${counted(file)}. Here: ${counted(here)}.`} Startup share accounts are left out, and an uncertain balance counts as its middle.
        </p>
        {off.length > 0 && (
          <ul class="problems">
            {off.map((t) => (
              <li key={t.table}>
                <code>{t.table}</code>{" "}
                {t.file !== t.here
                  ? `has ${count(t.file, "row")} in the file and ${num(t.here)} here.`
                  : `has ${count(t.file, "row")} in the file, where the export script counted ${num(t.counted!)}.`}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={`What the export of ${moment(done.exportedAt)} did`}>
        {changed === 0 && !done.settings ? <p>{done.kept > 0 ? "Nothing changed: where the file says something else, what is here is newer." : "Nothing changed: everything in the file was here already."}</p> : <Changes rows={done.rows} />}
        {done.settings && <p class="hint">The currency and the forecast settings changed too.</p>}
        {done.kept > 0 && <p class="hint">{keptText(done.kept)}</p>}
      </Card>
      <Card title="The rows of pefigo’s tables">
        <table class="figures">
          <thead>
            <tr>
              <td />
              <th scope="col">In the file</th>
              <th scope="col">Here</th>
            </tr>
          </thead>
          <tbody>
            {summary.tables.map((t) => (
              <tr key={t.table}>
                <th scope="row">{t.table}</th>
                <td>{num(t.file)}</td>
                <td class={t.file === t.here ? undefined : "down"}>{num(t.here)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All</th>
              <td>{num(summary.tables.reduce((n, t) => n + t.file, 0))}</td>
              <td>{num(summary.tables.reduce((n, t) => n + t.here, 0))}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
      <Problems problems={done.problems} />
      <Link href="/" class="button primary wide">
        Go to the overview
      </Link>
      <button type="button" class="wide below" onClick={onAgain}>
        Import another file
      </button>
    </Screen>
  );
}
