import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { initials, PARENTS, swedishDate, yearStats, type Issue, type Pi } from "../plan/calc.ts";
import { addDays, holidays, isPlanYear, isWeekday, parseDate, toYMD, weekRows } from "../plan/dates.ts";
import { clearOwnLeave, hasOwnLeave, paint, paintable, painted, type Brush } from "../plan/model.ts";
import { Link, navigate, scroller, useSearch } from "platform/ui/router.tsx";
import { saveCalendar, savedCalendar } from "../session.ts";
import { Confirm, Icon, Segments } from "../ui/widgets.tsx";
import { kinds } from "./Overview.tsx";
import type { PlanView } from "./usePlan.ts";

/** What a drag has gone over so far. It's saved when it ends. */
interface Stroke {
  add: boolean;
  days: Set<string>;
}

/** Both parents' days, to change one by one or many at once. */
export function Calendar({ plan }: { plan: PlanView }) {
  const { store, row, data, schedule, result } = plan;
  const [usual] = useState(() => {
    const now = new Date().getFullYear();
    const years = result.months.map((m) => m.year);
    return years.length === 0 || years.includes(now) ? now : now < years[0]! ? years[0]! : years.at(-1)!;
  });
  // What it was on before another tab or screen was looked at.
  const [before] = useState(() => savedCalendar(row.id));
  const last = useRef(isPlanYear(Number(before.year)) ? Number(before.year) : usual);
  // The year is in the address, so that a link can lead to it, and to one of its months. The tab's own address has none.
  const asked = new URLSearchParams(useSearch());
  const year = isPlanYear(Number(asked.get("year"))) ? Number(asked.get("year")) : last.current;
  last.current = year;
  const month = Number(asked.get("month"));
  const setYear = (to: number) => {
    const top = scroller().scrollTop;
    navigate(`${location.pathname}?year=${to}`, { replace: true });
    scroller().scrollTop = top;
  };
  const [pi, setPi] = useState<Pi>(before.parent === 1 ? 1 : 0);
  const [kind, setKind] = useState<string>(typeof before.kind === "string" ? before.kind : "vacation");
  useEffect(() => saveCalendar(row.id, { year, parent: pi, kind }), [year, pi, kind]);
  const [stroke, setStroke] = useState<Stroke>();
  const [resetting, setResetting] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const opening = useRef(true);
  useLayoutEffect(() => {
    // Without a month to lead to, this year opens at the month it is. Coming back leads to where the user was instead, as on every screen.
    const now = new Date();
    const current = opening.current && year === now.getFullYear() && now.getMonth() > 0 ? now.getMonth() + 1 : 0;
    opening.current = false;
    const section = grid.current!.children[(month || current) - 1];
    if (!section) return;
    // Below what stays at the top of the window: the choices, or the tabs in a wide one.
    const fixed = [...document.querySelectorAll<HTMLElement>(".brush, .tabs")].filter((e) => getComputedStyle(e).position === "sticky");
    const covered = Math.max(0, ...fixed.map((e) => parseFloat(getComputedStyle(e).top) + e.offsetHeight));
    scroller().scrollTop += section.getBoundingClientRect().top - covered - 8;
    // Only this once. Coming back later leads to where the user was then.
    if (month) setYear(year);
  }, [month]);
  // The days and weeks that a warning is about, by parent. What's against the rules comes first.
  const marks = useMemo(() => {
    const days = new Map<string, Issue>();
    const weeks = new Map<string, Issue[]>();
    for (const issue of result.issues) {
      for (const day of issue.days ?? []) if (!days.has(`${issue.parent} ${day}`)) days.set(`${issue.parent} ${day}`, issue);
      for (const week of issue.weeks ?? []) weeks.set(week, [...(weeks.get(week) ?? []), issue]);
    }
    return { days, weeks };
  }, [result]);
  // In each month, one day or week is in the order of the Tab key: the one that was last used there. The arrow keys lead to the others.
  const [stops, setStops] = useState<Record<string, string>>({});
  const remember = (e: FocusEvent) => {
    const at = (e.target as Element).closest<HTMLElement>("[data-stop]");
    const month = at?.closest<HTMLElement>("[data-month]")?.dataset["month"];
    if (at && month && stops[month] !== at.dataset["stop"]) setStops({ ...stops, [month]: at.dataset["stop"]! });
  };
  const move = (e: KeyboardEvent) => {
    const at = (e.target as Element).closest<HTMLButtonElement>("button[data-stop]");
    if (!at || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = [...grid.current!.querySelectorAll<HTMLButtonElement>("button[data-stop]")];
    const weeks = all.filter((b) => !b.dataset["date"]);
    const row = [...at.closest("[role=row]")!.querySelectorAll<HTMLButtonElement>("button")];
    const day = parseDate(at.dataset["date"]);
    const on = (d: Date) => grid.current!.querySelector<HTMLButtonElement>(`[data-date="${toYMD(d)}"]`);
    // The same day of another month, or its last one.
    const inMonth = (n: number) => {
      const section = at.closest("section")!;
      if (!day) return (n < 0 ? section.previousElementSibling : section.nextElementSibling)?.querySelector<HTMLButtonElement>("button");
      const last = new Date(day.getFullYear(), day.getMonth() + n + 1, 0);
      return on(new Date(last.getFullYear(), last.getMonth(), Math.min(day.getDate(), last.getDate())));
    };
    let to: HTMLButtonElement | null | undefined;
    if (e.key === "ArrowLeft") to = all[all.indexOf(at) - 1];
    else if (e.key === "ArrowRight") to = all[all.indexOf(at) + 1];
    else if (e.key === "ArrowUp") to = day ? on(addDays(day, -7)) : weeks[weeks.indexOf(at) - 1];
    else if (e.key === "ArrowDown") to = day ? on(addDays(day, 7)) : weeks[weeks.indexOf(at) + 1];
    else if (e.key === "Home") to = row[0];
    else if (e.key === "End") to = row.at(-1);
    else if (e.key === "PageUp") to = inMonth(-1);
    else if (e.key === "PageDown") to = inMonth(1);
    else return;
    e.preventDefault();
    to?.focus();
  };
  const why = (issue: Issue) => `${kinds[issue.type].toLowerCase()}: ${issue.title}`;
  const look = (issues: (Issue | undefined)[]) => (issues.some((i) => i?.type === "error") ? "wrong" : issues.some(Boolean) ? "caution" : "");
  const children = data.children;
  const child = children.find((c) => c.id === kind);
  const brush: Brush = child ? { child: child.id } : kind === "home" ? { home: true } : { vacation: true };
  const stats = yearStats(schedule, year, result.months);

  // While dragging, only the calendar follows. The numbers do once it's done.
  const latest = useRef<Stroke>(undefined);
  latest.current = stroke;
  const finish = () => {
    const done = latest.current;
    setStroke(undefined);
    if (done) paint(store, row.id, schedule, pi, done.days, brush, done.add);
  };
  useEffect(() => {
    if (!stroke) return;
    const cancel = () => setStroke(undefined);
    addEventListener("pointerup", finish);
    addEventListener("pointercancel", cancel);
    return () => {
      removeEventListener("pointerup", finish);
      removeEventListener("pointercancel", cancel);
    };
  }, [stroke]);

  const dayAt = (target: EventTarget | null) => (target as Element | null)?.closest<HTMLElement>("[data-date]")?.dataset["date"];
  const toggleWeek = (days: string[]) =>
    // At home is what's left of a week once leave and vacation are in place.
    toggle("home" in brush ? days.filter((d) => isWeekday(parseDate(d)!) && !schedule.onLeave(pi, d) && !schedule.onVacation(pi, d)) : days);
  const toggle = (days: string[]) => paint(store, row.id, schedule, pi, days, brush, !days.every((d) => painted(schedule, pi, d, brush)));

  const inStroke = (who: Pi, date: string) => who === pi && !!stroke?.days.has(date) && paintable(date, brush);
  const onLeave = (who: Pi, date: string) => {
    if (inStroke(who, date)) return child && stroke!.add ? child.id : child || stroke!.add ? undefined : schedule.onLeave(who, date);
    return schedule.onLeave(who, date);
  };
  const onVacation = (who: Pi, date: string) => {
    if (inStroke(who, date)) return "vacation" in brush ? stroke!.add : !stroke!.add && schedule.onVacation(who, date);
    return schedule.onVacation(who, date);
  };
  const atHome = (who: Pi, date: string) => {
    if (inStroke(who, date) && ("home" in brush || stroke!.add)) return "home" in brush && stroke!.add;
    return schedule.atHome(who, date);
  };
  // With one child, there's nothing to tell apart.
  const letters = children.length > 1 ? initials(children.map((c) => c.name)) : [];
  const initial = (id: string) => letters[children.findIndex((c) => c.id === id)] ?? "";
  const today = toYMD(new Date());
  const free = holidays(year);

  return (
    <div class="calendar">
      {plan.canEdit && (
        <div class="brush">
          <Segments label="Förälder" value={pi} onChange={setPi} options={PARENTS.map((p) => ({ value: p, label: <><i class={`dot p${p}`} /> {data.parents[p].name}</> }))} />
          <Segments label="Vad" value={child || kind === "home" ? kind : "vacation"} onChange={setKind} options={[{ value: "vacation", label: "Semester" }, ...children.map((c) => ({ value: c.id, label: children.length > 1 ? `Ledig med ${c.name}` : "Föräldraledig" })), { value: "home", label: "Hemma obetalt" }]} />
        </div>
      )}
      {plan.canEdit && <p class="hint">Tryck på en dag för att lägga till eller ta bort. Tryck på veckonumret för hela veckan.<span class="with-mouse"> Med mus kan du dra.</span></p>}
      {plan.canEdit && kind === "home" && <p class="hint">Hemma obetalt är en vardag utan både lön och föräldrapenning. Ta bort det om {data.parents[pi].name} jobbar den dagen.</p>}
      {data.from && <p class="hint">Dagar före {swedishDate(data.from)} är bleka. De är bara till för minnet och räknas inte.</p>}
      <div class="year">
        <button type="button" class="icon-button" aria-label="Förra året" disabled={!isPlanYear(year - 1)} onClick={() => setYear(year - 1)}>
          <Icon name="back" />
        </button>
        <h2>{year}</h2>
        <button type="button" class="icon-button" aria-label="Nästa år" disabled={!isPlanYear(year + 1)} onClick={() => setYear(year + 1)}>
          <Icon name="next" />
        </button>
        <ul class="legend">
          {PARENTS.map((p) => (
            <li key={p}>
              <i class={`dot p${p}`} /> {data.parents[p].name}
            </li>
          ))}
          <li>
            <i class="dot vacation" /> Semester
          </li>
          <li>
            <i class="dot home" /> Hemma obetalt
          </li>
          {children.map((c, i) => letters[i] && (
            <li key={c.id}>
              <b class="letter">{letters[i]}</b> {c.name}
            </li>
          ))}
          <li>Vardag utan färg: jobbar</li>
          <li>
            <span class="holiday">1</span> Helgdag
          </li>
          {result.issues.some((i) => i.type === "error" && i.days) && (
            <li>
              <i class="dot wrong" /> {kinds.error}
            </li>
          )}
          {result.issues.some((i) => i.type === "warn" && (i.days || i.weeks)) && (
            <li>
              <i class="dot caution" /> {kinds.warn}
            </li>
          )}
          {(marks.days.size > 0 || marks.weeks.size > 0) && (
            <li>
              Varför står under <Link href={`/plans/${row.id}`}>Plan</Link>
            </li>
          )}
        </ul>
      </div>
      <div
        ref={grid}
        class={["months", plan.canEdit && "editable", letters.length > 0 && "lettered"].filter(Boolean).join(" ")}
        onPointerDown={(e) => {
          const date = dayAt(e.target);
          // By touch, a drag scrolls the page, and a tap arrives as a click.
          if (!plan.canEdit || !date || e.pointerType !== "mouse" || e.button !== 0) return;
          e.preventDefault();
          setStroke({ add: !painted(schedule, pi, date, brush), days: new Set([date]) });
        }}
        onPointerOver={(e) => {
          const date = dayAt(e.target);
          if (stroke && date && !stroke.days.has(date)) setStroke({ ...stroke, days: new Set([...stroke.days, date]) });
        }}
        onClick={(e) => {
          const date = dayAt(e.target);
          // The mouse was dealt with above. Keyboards make clicks without a pointer.
          if (plan.canEdit && date && (e as unknown as PointerEvent).pointerType !== "mouse") toggle([date]);
        }}
        onFocusCapture={remember}
        onKeyDown={move}
      >
        {monthsOf(year).map(({ name, prefix, weeks }) => {
          // Where Tab stops: the place that was used last, or else today or the first of the month.
          const here = stops[prefix];
          const stop = here && weeks.some((w) => `w${w.monday}` === here || w.days.includes(here)) ? here : today.startsWith(prefix) ? today : `${prefix}-01`;
          return (
            <section key={name} aria-label={`${name} ${year}`} data-month={prefix}>
              <h3>{name}</h3>
              <div class="month" role="grid" aria-label={`${name} ${year}`}>
                <div class="week-row" aria-hidden="true">
                  <span />
                  {["M", "T", "O", "T", "F", "L", "S"].map((d, i) => (
                    <span key={i} class="weekday">
                      {d}
                    </span>
                  ))}
                </div>
                {weeks.map((w) => (
                  <div key={w.week} class="week-row" role="row">
                    <span role="rowheader">
                      <button
                        type="button"
                        class={`week ${look(marks.weeks.get(w.monday) ?? [])}`}
                        disabled={!plan.canEdit}
                        data-stop={`w${w.monday}`}
                        tabIndex={stop === `w${w.monday}` ? 0 : -1}
                        aria-label={[`Vecka ${w.week} i ${name.toLowerCase()}`, ...(marks.weeks.get(w.monday) ?? []).map(why)].join(", ")}
                        title={(marks.weeks.get(w.monday) ?? []).map(why).join(", ")}
                        onClick={() => toggleWeek(w.days.filter((d) => d !== undefined))}
                      >
                        {w.week}
                      </button>
                    </span>
                    {w.days.map((date, i) => {
                      if (!date) return <span key={`${w.week}-${i}`} role="gridcell" />;
                      const does = (p: Pi) => {
                        const id = onLeave(p, date);
                        if (onVacation(p, date)) return "semester";
                        if (id) return `ledig med ${children.find((c) => c.id === id)?.name ?? ""}`;
                        if (atHome(p, date)) return "hemma obetalt";
                        // In other weeks it goes without saying.
                        return i < 5 && !free.has(date) && schedule.leaveInWeek(p, date) ? "jobbar" : "";
                      };
                      const issues = PARENTS.map((p) => (onLeave(p, date) && !onVacation(p, date) ? marks.days.get(`${p} ${date}`) : undefined));
                      const what = PARENTS.map((p) => does(p) && `${data.parents[p].name}: ${does(p)}${issues[p] ? ` (${why(issues[p])})` : ""}`).filter(Boolean);
                      const label = [parseDate(date)!.toLocaleDateString("sv-SE", { weekday: "short", day: "numeric", month: "long" }), free.get(date), ...what].filter(Boolean).join(", ");
                      const classes = ["day", (i > 4 || free.has(date)) && "free", free.has(date) && "holiday", date === today && "today", data.from && date < data.from && "past", look(issues)].filter(Boolean).join(" ");
                      return (
                        <span key={date} role="gridcell">
                          <button type="button" class={classes} data-date={date} data-stop={date} tabIndex={stop === date ? 0 : -1} disabled={!plan.canEdit} title={label} aria-label={label}>
                            <span>{Number(date.slice(8))}</span>
                            {PARENTS.map((p) => {
                              const id = onLeave(p, date);
                              const vacation = onVacation(p, date);
                              return <i key={p} class={vacation ? `p${p} vacation` : id ? `p${p}` : atHome(p, date) ? `p${p} home` : ""}>{!vacation && id && initial(id)}</i>;
                            })}
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <h2>Under {year}</h2>
      <table class="numbers">
        <thead>
          <tr>
            <td />
            {PARENTS.map((p) => (
              <th key={p}>
                <i class={`dot p${p}`} /> {data.parents[p].name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>Dagar med föräldrapenning</th>
            {PARENTS.map((p) => (
              <td key={p}>{stats.leave[p]}</td>
            ))}
          </tr>
          {/* Vacation is counted from April to March, so a calendar year has a part of two such years. */}
          {[year - 1, year].map((from) => (
            <tr key={from}>
              <th>
                Semesterdagar <small>april {from} – mars {from + 1}</small>
              </th>
              {PARENTS.map((p) => (
                <td key={p}>{(from === year ? stats : yearStats(schedule, from, result.months)).vacation[p]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {plan.canEdit && hasOwnLeave(store, row.id) && (
        <button type="button" class="danger below" onClick={() => setResetting(true)}>
          Återställ enstaka lediga dagar
        </button>
      )}
      {resetting && (
        <Confirm
          title="Återställ kalendern?"
          text="Alla föräldradagar som är ändrade i kalendern och dagar hemma går tillbaka till det som perioderna säger. Semestern är kvar."
          action="Återställ"
          onClose={() => setResetting(false)}
          onConfirm={() => {
            clearOwnLeave(store, row.id);
            setResetting(false);
          }}
        />
      )}
    </div>
  );
}

function monthsOf(year: number) {
  const rows = weekRows(year);
  return Array.from({ length: 12 }, (_, m) => {
    const prefix = `${year}-${String(m + 1).padStart(2, "0")}`;
    const name = new Date(year, m, 1).toLocaleDateString("sv-SE", { month: "long" });
    const weeks = rows.map((r) => ({ ...r, days: r.days.map((d) => (d?.startsWith(prefix) ? d : undefined)) })).filter((r) => r.days.some(Boolean));
    return { name: name[0]!.toUpperCase() + name.slice(1), prefix, weeks };
  });
}
