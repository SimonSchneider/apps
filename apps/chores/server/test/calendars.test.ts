import assert from "node:assert/strict";
import { test } from "node:test";
import { Person, start } from "../../../../server/testing.ts";
import { add } from "../../web/src/days.ts";
import { app } from "../app.ts";
import { fold } from "../calendars.ts";

test("a calendar has what there's left to do, for as long as its maker may see the list", async () => {
  const server = start(app);
  const [anna, bert, anyone] = [new Person(app, server, "Anna"), new Person(app, server, "Bert"), new Person(app, server)];
  const today = new Date().toISOString().slice(0, 10);
  const day = (days: number) => add(today, days);
  const write = (type: string, id: string, fields: Parameters<Person["write"]>[3]) => anna.write(type, "list-aaa", id, fields);
  await anna.sync(
    write("list", "list-aaa", { name: "Home" }),
    write("chore", "overdue-1", { name: "Bins; paper, glass", link: "https://example.com", createdOn: day(-9) }),
    write("chore", "weekly-11", { name: "Vacuum", repeat: "days", interval: 7, createdOn: day(-30) }),
    write("chore", "finished1", { name: "Shelf", createdOn: day(-30) }),
    write("chore", "deleted-1", { name: "Gone", createdOn: day(-30), deleted: true }),
    write("done", "weekly-11-a", { chore: "weekly-11", day: day(-3) }),
    write("done", "weekly-11-b", { chore: "weekly-11", day: day(-10) }),
    write("done", "weekly-11-c", { chore: "weekly-11", day: day(-1), deleted: true }),
    write("done", "finished1-a", { chore: "finished1", day: day(-3) }),
  );
  const { token } = await anna.call<{ token: string }>("POST", "/api/lists/list-aaa/calendars", 201);
  const address = `/api/calendar/${token}/chores.ics`;
  const res = await anyone.request("GET", address);
  assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control")], [200, "text/calendar; charset=utf-8", "no-store"]);
  const text = await res.text();
  const compact = (days: number) => day(days).replaceAll("-", "");
  for (const want of [
    "X-WR-CALNAME:Home\r\n",
    `DTSTART;VALUE=DATE:${compact(0)}\r\nDTEND;VALUE=DATE:${compact(1)}\r\nSUMMARY:Bins\\; paper\\, glass\r\nDESCRIPTION:https://example.com\r\n`,
    `DTSTART;VALUE=DATE:${compact(4)}\r\nDTEND;VALUE=DATE:${compact(5)}\r\nSUMMARY:Vacuum\r\n`,
  ]) assert.ok(text.includes(want), `${want} isn't in\n${text}`);
  assert.match(text, /\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
  assert.equal(text.split("BEGIN:VEVENT").length - 1, 2);

  await bert.call("POST", "/api/lists/list-aaa/calendars", 404);
  const [link, ...others] = await anna.call<{ id: string; usedAt: number | null }[]>("GET", "/api/lists/list-aaa/calendars", 200);
  assert.ok(link?.usedAt && others.length === 0);
  await bert.call("DELETE", `/api/lists/list-aaa/calendars/${link.id}`, 204);
  await anyone.call("GET", address, 200);
  // Losing access ends it, as does turning it off.
  server.store.db.all("UPDATE grants SET user_id = ?", bert.id);
  await anyone.call("GET", address, 404);
  server.store.db.all("UPDATE grants SET user_id = ?", anna.id);
  await anna.call("DELETE", `/api/lists/list-aaa/calendars/${link.id}`, 204);
  await anyone.call("GET", address, 404);
});

test("long lines are broken between letters", () => {
  const parts = fold(`SUMMARY:${"städa ".repeat(40)}`).split("\r\n");
  assert.ok(parts.length > 3 && parts.every((part) => Buffer.byteLength(part) <= 75));
  assert.equal(parts.join("\n").replaceAll("\n ", ""), `SUMMARY:${"städa ".repeat(40)}`);
});
