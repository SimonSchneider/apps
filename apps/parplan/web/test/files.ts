// What tests/app needs to know about Parplan's files.
import type { FilesTest } from "../../../../tests/app/files.ts";
import { childrenOf, createPlan, dayId } from "../src/plan/model.ts";
import { copying } from "../src/plan/transfer.ts";

export const files: FilesTest = {
  copying,
  examples(store) {
    const plan = createPlan(store, { name: "Vår plan", child: { name: "Ada", birthDate: "2027-01-04", births: 1 }, parents: [{ name: "Kim", salary: 40_000 }, { name: "Robin", salary: 30_000 }] });
    const ada = childrenOf(store, plan)[0]!.id;
    store.update(store.get("plan", plan)!, { stateDate: "2027-03-01", fixedUntil: "2027-09-01" });
    store.update(store.get("child", ada)!, { preschoolDate: "2028-08-15" });
    store.create("child", plan, { name: "Bo", birthDate: "2029-01-04", preschoolDate: "2030-08-15", createdAt: 2 });
    store.create("rule", plan, { parent: 1, child: ada, start: "2027-02-01", end: "2027-06-30", daysPerWeek: 5, rest: "home", createdAt: 1 });
    store.create("topup", plan, { parent: 0, child: ada, pct: 10, months: 6, createdAt: 1 });
    store.create("yearGoal", plan, { child: ada, year: 2028, days: 40, createdAt: 1 });
    store.put("day", dayId(plan, "2027-07-01", 0), plan, { date: "2027-07-01", parent: 0, leave: ada });
    store.put("day", dayId(plan, "2027-07-02", 1), plan, { date: "2027-07-02", parent: 1, leave: "off" });
    store.put("day", dayId(plan, "2027-07-05", 1), plan, { date: "2027-07-05", parent: 1, vacation: true, rest: "work" });
    createPlan(store, { name: "En till", child: { name: "Cleo", birthDate: "2026-05-05", births: 2 }, parents: [{ name: "Sam", salary: 1 }, { name: "Mika", salary: 2 }] });
    for (const c of store.all("child")) store.update(c, { preschoolDate: c.preschoolDate || "2031-08-15" });
    for (const p of store.all("plan")) store.update(p, { stateDate: p.stateDate || "2026-06-01", fixedUntil: p.fixedUntil || "2026-07-01" });
  },
  // "" says something there, and isn't for an id.
  unfilled: ["day.leave"],
};
