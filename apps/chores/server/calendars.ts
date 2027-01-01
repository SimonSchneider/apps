// Links that a calendar app subscribes to, each for one list.
import type { Server } from "../../../server/app.ts";
import { first } from "../../../server/database.ts";
import { NotFound } from "../../../server/errors.ts";
import { json, nothing } from "../../../server/http.ts";
import { hashToken, newId, newToken } from "../../../server/secrets.ts";
import type { Store } from "../../../server/store.ts";
import { defaults, type Types } from "../web/src/schema.ts";
import { add } from "../web/src/days.ts";
import { nextDue, type LastDone } from "../web/src/due.ts";

export function calendars(server: Server): void {
  const { store } = server;
  server.signedIn("GET /api/lists/:list/calendars", ({ user }, _, { list }) =>
    json(store.db.all("SELECT id, created_at AS createdAt, used_at AS usedAt FROM calendars WHERE user_id = ? AND scope_id = ? ORDER BY created_at DESC, id", user.id, list!)));
  // Everyone who can see a list may make one.
  server.signedIn("POST /api/lists/:list/calendars", ({ user }, _, { list }) => {
    if (!store.role(user.id, list!)) throw new NotFound();
    const { token, hash } = newToken();
    store.db.all("INSERT INTO calendars (id, user_id, scope_id, hash, created_at) VALUES (?, ?, ?, ?, ?)", newId(), user.id, list!, hash, store.now());
    return json({ token }, 201);
  });
  server.signedIn("DELETE /api/lists/:list/calendars/:id", ({ user }, _, { list, id }) => {
    store.db.all("DELETE FROM calendars WHERE id = ? AND user_id = ? AND scope_id = ?", id!, user.id, list!);
    return nothing();
  });
  // The token is in the address, as calendar apps can't send it otherwise.
  server.routes.add("GET /api/calendar/:token/chores.ics", (_, { token }) =>
    new Response(toCalendar(store, token!), { headers: { "Content-Type": "text/calendar; charset=utf-8" } }));
}

/** An all-day event for each chore that there's something left to do of. */
function toCalendar(store: Store, token: string): string {
  const { db } = store;
  const link = first<{ user_id: string; scope_id: string }>(db, "UPDATE calendars SET used_at = ? WHERE hash = ? RETURNING user_id, scope_id", store.now(), hashToken(token));
  if (!link || !store.role(link.user_id, link.scope_id)) throw new NotFound();
  const all = <T extends keyof Types>(type: T) =>
    db.all<{ id: string; fields: string }>("SELECT id, fields FROM entities WHERE scope_id = ? AND type = ? AND NOT deleted ORDER BY id", link.scope_id, type).map(({ id, fields }) => {
      const known = Object.entries(JSON.parse(fields)).filter(([, value]) => value !== null);
      return { ...defaults[type], ...Object.fromEntries(known), id } as Types[T] & { id: string };
    });

  const dones = new Map<string, { last: LastDone; count: number }>();
  for (const done of all("done")) {
    const { last, count } = dones.get(done.chore ?? "") ?? { last: done, count: 0 };
    dones.set(done.chore ?? "", { last: done.day > last.day ? done : last, count: count + 1 });
  }
  const now = new Date(store.now()).toISOString();
  // What's overdue is today. That is today in UTC, so shortly after midnight in
  // Europe it can still be yesterday, until the calendar asks the next time.
  const today = now.slice(0, 10);
  const compact = (time: string) => time.replace(/[-:]|\.\d+/g, "");
  const events = all("chore").flatMap((chore) => {
    const done = dones.get(chore.id);
    const due = nextDue(chore, done?.last, done?.count ?? 0);
    if (due === undefined) return [];
    const day = due > today ? due : today;
    if (Number.isNaN(Date.parse(day)) || day.length !== 10) return [];
    return [
      "BEGIN:VEVENT",
      `UID:${chore.id}@chores`,
      `DTSTAMP:${compact(now)}`,
      `DTSTART;VALUE=DATE:${compact(day)}`,
      `DTEND;VALUE=DATE:${compact(add(day, 1))}`,
      `SUMMARY:${escape(chore.name)}`,
      ...(chore.link ? [`DESCRIPTION:${escape(chore.link)}`] : []),
      "TRANSP:TRANSPARENT", // it doesn't make anyone busy
      "END:VEVENT",
    ];
  });
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Chores//EN",
    `X-WR-CALNAME:${escape(all("list")[0]?.name ?? "")}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...events,
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${fold(line)}\r\n`).join("");
}

const escape = (text: string): string => text.replace(/[\\;,]/g, "\\$&").replace(/\r\n|[\r\n]/g, "\\n");

/** Breaks a line into parts of at most 75 bytes, as the format wants, without breaking a character. */
export function fold(line: string): string {
  let out = "";
  let length = 0;
  for (const letter of line) {
    const bytes = Buffer.byteLength(letter);
    if (length + bytes > 75) {
      out += "\r\n ";
      length = 1;
    }
    out += letter;
    length += bytes;
  }
  return out;
}
