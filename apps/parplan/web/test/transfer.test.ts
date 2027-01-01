import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { data } from "../src/data.ts";
import { childrenOf, createPlan, daysOf, planData } from "../src/plan/model.ts";
import { copying } from "../src/plan/transfer.ts";
import { Storage } from "platform/sync/storage.ts";
import { Store } from "platform/sync/store.ts";
import { addCopies, readSaved, saveAll } from "platform/transfer.ts";

const readPlans = (text: string) => readSaved({ app: "parplan", schema: data.schema }, text, copying);
const importPlans = (store: Store, saved: NonNullable<ReturnType<typeof readPlans>>) => addCopies(store, saved, copying, (name) => `${name} (kopia)`).map((copy) => copy.id);

const open = async (user: string = crypto.randomUUID()) => Store.open(user, await Storage.open(data, user));

async function withPlan() {
  const store = await open();
  const plan = createPlan(store, { name: "Vår plan", child: { name: "Ada", birthDate: "2027-01-04", births: 1 }, parents: [{ name: "Kim", salary: 40_000 }, { name: "Robin", salary: null }] });
  const child = childrenOf(store, plan)[0]!.id;
  store.create("rule", plan, { parent: 1, child, start: "2027-02-01", end: "2027-06-30", daysPerWeek: 5, rest: "home", createdAt: 1 });
  store.create("topup", plan, { parent: 0, child, pct: 10, months: 6, createdAt: 1 });
  store.create("yearGoal", plan, { child, year: 2028, days: 40, createdAt: 1 });
  store.put("day", `${plan}-2027-07-01-0`, plan, { date: "2027-07-01", parent: 0, leave: child });
  store.put("day", `${plan}-2027-07-02-1`, plan, { date: "2027-07-02", parent: 1, leave: "off" });
  store.put("day", `${plan}-2027-07-05-1`, plan, { date: "2027-07-05", parent: 1, vacation: true });
  return { store, plan };
}

/** What a plan comes to, with its children's ids by their order. */
function contents(store: Store, plan: string): string {
  const { parents, leave, vacation, rest, ...others } = planData(store, plan);
  const lists = [...leave, ...rest].map((days) => [...days].sort());
  let text = JSON.stringify([others, parents.map(({ topups, ...p }) => [p, topups.map(({ id: _, ...t }) => t)]), lists, vacation.map((v) => [...v].sort())]);
  childrenOf(store, plan).forEach((c, i) => (text = text.replaceAll(c.id, `child ${i}`)));
  return text;
}

test("a plan from a file is the same on another account", async () => {
  const { store, plan } = await withPlan();
  const other = await open();
  const [copy, ...more] = importPlans(other, readPlans(JSON.stringify(saveAll(store)))!);
  assert.equal(more.length, 0);
  assert.notEqual(copy, plan);
  assert.equal(other.get("plan", copy!)!.name, "Vår plan");
  assert.equal(contents(other, copy!), contents(store, plan));
  assert.ok(contents(other, copy!).includes("child 0"));
  // Painting the same day again has to change it, rather than add another.
  assert.ok(daysOf(other, copy!).every((d) => d.id === `${copy}-${d.date}-${d.parent}`));
});

test("a plan that's still here stays as it is", async () => {
  const { store, plan } = await withPlan();
  const before = contents(store, plan);
  const saved = readPlans(JSON.stringify(saveAll(store)))!;
  store.update(store.get("plan", plan)!, { name: "Ny plan" });
  const [copy] = importPlans(store, saved);
  assert.equal(contents(store, plan), before);
  assert.equal(store.get("plan", plan)!.name, "Ny plan");
  assert.equal(store.get("plan", copy!)!.name, "Vår plan (kopia)");
});

test("only what the server accepts is taken from a file", () => {
  assert.equal(readPlans("not a file of ours"), undefined);
  assert.equal(readPlans("null"), undefined);
  assert.equal(readPlans('{"records":[]}'), undefined);
  assert.equal(readPlans('{"entities":[{"id":"a","type":"plan","scope":"a","fields":{"name":"Butterbean\'s"}}]}'), undefined);
  const read = readPlans(
    JSON.stringify({
      entities: [
        { id: "a", type: "plan", scope: "a", fields: { name: "x".repeat(200), stateDate: "yesterday", newer: 1 } },
        { id: "b", type: "child", scope: "a", fields: { name: 5, births: "2", birthDate: "2027-01-04" } },
        { id: "c", type: "toString", scope: "a", fields: {} },
      ],
    }),
  );
  assert.deepEqual(read, [
    { id: "a", type: "plan", scope: "a", fields: { name: "x".repeat(100) } },
    { id: "b", type: "child", scope: "a", fields: { birthDate: "2027-01-04" } },
  ]);
});
