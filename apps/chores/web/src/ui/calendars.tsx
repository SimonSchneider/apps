import { useEffect, useState } from "preact/hooks";
import { api, errorMessage, type CalendarLink } from "../api.ts";
import { dayAt } from "../days.ts";
import { useApp } from "./context.tsx";
import { Confirm, CopyLink } from "./widgets.tsx";

/** Links that a calendar app subscribes to, to show when chores are due. */
export function Calendars({ list }: { list: string }) {
  const { toast } = useApp();
  const [links, setLinks] = useState<CalendarLink[]>();
  const [made, setMade] = useState<string>();
  const [removing, setRemoving] = useState<CalendarLink>();
  const load = () => api.calendars(list).then(setLinks, () => {}); // offline, the rest of the screen says so
  useEffect(() => void load(), [list]);
  const attempt = (work: Promise<unknown>) => work.then(load, (err) => toast({ text: errorMessage(err) }));
  const date = (ms: number) => dayAt(ms);
  return (
    <>
      <h2>Calendar</h2>
      <p class="lead">Subscribe to a link in your calendar app, to see when chores are due. It can’t change anything.</p>
      <ul class="rows">
        {links?.map((l) => (
          <li key={l.id}>
            <span>
              Calendar link
              <small>
                Added {date(l.createdAt)}, {l.usedAt ? `last used ${date(l.usedAt)}` : "never used"}
              </small>
            </span>
            <button type="button" aria-label={`Turn off the calendar link from ${date(l.createdAt)}`} onClick={() => setRemoving(l)}>
              Turn off
            </button>
          </li>
        ))}
      </ul>
      {made ? (
        <>
          <CopyLink label="Calendar link" text="Copy the link now, as it’s only shown once. Whoever has it can see the chores of this list." value={made} />
          <a class="button wide" href={made.replace(/^https?:/, "webcal:")}>
            Open in the calendar app
          </a>
        </>
      ) : (
        <button
          type="button"
          class="wide"
          onClick={() => void attempt(api.createCalendar(list).then(({ token }) => setMade(`${location.origin}/api/calendar/${token}/chores.ics`)))}
        >
          Create a calendar link
        </button>
      )}
      {removing && (
        <Confirm
          title="Turn off this link?"
          text="Calendars that use it can’t get the chores anymore."
          action="Turn off"
          onClose={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            setMade(undefined);
            void attempt(api.removeCalendar(list, removing.id));
          }}
        />
      )}
    </>
  );
}
