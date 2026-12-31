import assert from "node:assert/strict";
import { test } from "node:test";
import { BAR, type Flow, type FlowNode, across, arrangeFlows, flowPath } from "../src/ui/charts/flow.ts";

const node = (id: string): FlowNode => ({ id, name: id });
const flow = (from: string, to: string, amount: number): Flow => ({ from, to, amount });
const layers = (nodes: FlowNode[], flows: Flow[]) => {
  const a = arrangeFlows(nodes, flows);
  return Array.from({ length: a.layers }, (_, l) => a.nodes.filter((n) => n.layer === l).map((n) => n.id));
};

const household = {
  nodes: ["income", "salary", "shared", "bills", "savings", "expenses", "unused"].map(node),
  flows: [flow("income", "salary", 40000), flow("salary", "shared", 20000), flow("salary", "savings", 5000), flow("shared", "bills", 12000), flow("shared", "expenses", 8000), flow("bills", "expenses", 12000), flow("salary", "expenses", 3000)],
};

test("money goes from left to right, and what pays nobody is in the last column", () => {
  assert.deepEqual(layers(household.nodes, household.flows), [["income"], ["salary"], ["shared"], ["bills"], ["savings", "expenses"]]);
});

test("every flow points to the right", () => {
  const a = arrangeFlows(household.nodes, household.flows);
  const at = new Map(a.nodes.map((n) => [n.id, n.layer]));
  for (const f of a.flows) assert.ok(at.get(f.to)! > at.get(f.from)!, `${f.from} to ${f.to}`);
});

test("nodes without a flow, and flows that are nothing or lead nowhere, are left out", () => {
  const a = arrangeFlows(household.nodes, [...household.flows, flow("salary", "salary", 5), flow("salary", "gone", 5), flow("bills", "savings", 0), flow("bills", "savings", -3)]);
  assert.ok(!a.nodes.some((n) => n.id === "unused"));
  assert.deepEqual(a.flows.map((f) => f.index), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(arrangeFlows([], []), { height: 0, layers: 0, nodes: [], flows: [] });
  assert.deepEqual(arrangeFlows(household.nodes, []), { height: 0, layers: 0, nodes: [], flows: [] });
});

test("a node is as high as the larger of what comes in and what goes out, on one scale for all", () => {
  const a = arrangeFlows(household.nodes, household.flows, { height: 400 });
  const by = new Map(a.nodes.map((n) => [n.id, n]));
  assert.deepEqual([by.get("salary")!.in, by.get("salary")!.out], [40000, 28000]);
  assert.deepEqual([by.get("expenses")!.in, by.get("expenses")!.out], [23000, 0]);
  const k = by.get("income")!.barHeight / 40000;
  assert.ok(Math.abs(by.get("salary")!.barHeight - 40000 * k) < 1e-6);
  assert.ok(Math.abs(by.get("shared")!.barHeight - 20000 * k) < 1e-6);
  for (const f of a.flows) assert.ok(Math.abs(f.width - f.amount * k) < 1e-6);
  assert.equal(a.height, 400);
});

test("a small node still has room for its name, and its bar stays small", () => {
  const nodes = ["income", "a", "b", "c", "expenses"].map(node);
  const a = arrangeFlows(nodes, [flow("income", "a", 100000), flow("income", "b", 100), flow("income", "c", 50), flow("a", "expenses", 100000), flow("b", "expenses", 100), flow("c", "expenses", 50)], { height: 300, slot: 30, gap: 6 });
  const by = new Map(a.nodes.map((n) => [n.id, n]));
  assert.equal(by.get("b")!.height, 30);
  assert.equal(by.get("c")!.height, 30);
  assert.ok(by.get("b")!.barHeight < 3);
  // The bar is in the middle of its room.
  const b = by.get("b")!;
  assert.ok(Math.abs(b.barTop + b.barHeight / 2 - (b.top + b.height / 2)) < 1e-6);
});

test("nodes of a column don't overlap, and none is outside the height", () => {
  const a = arrangeFlows(household.nodes, household.flows);
  for (let l = 0; l < a.layers; l++) {
    const column = a.nodes.filter((n) => n.layer === l).sort((p, q) => p.top - q.top);
    column.forEach((n, i) => {
      assert.ok(n.top >= -1e-6 && n.top + n.height <= a.height + 1e-6, n.id);
      if (i > 0) assert.ok(n.top >= column[i - 1]!.top + column[i - 1]!.height, n.id);
    });
  }
});

test("flows leave and arrive side by side, in the order of where they lead", () => {
  const a = arrangeFlows(household.nodes, household.flows, { height: 400 });
  const by = new Map(a.nodes.map((n) => [n.id, n]));
  const out = a.flows.filter((f) => f.from === "salary").sort((p, q) => p.y0 - q.y0);
  // The first starts at the top of the bar, and each next one where the last ended.
  assert.ok(Math.abs(out[0]!.y0 - out[0]!.width / 2 - by.get("salary")!.barTop) < 1e-6);
  for (let i = 1; i < out.length; i++) assert.ok(Math.abs(out[i]!.y0 - out[i]!.width / 2 - (out[i - 1]!.y0 + out[i - 1]!.width / 2)) < 1e-6);
  const middle = (id: string) => by.get(id)!.barTop + by.get(id)!.barHeight / 2;
  for (let i = 1; i < out.length; i++) assert.ok(middle(out[i]!.to) >= middle(out[i - 1]!.to));
});

test("nodes are put near what they're connected to", () => {
  // Given in an order that would cross: a pays y and b pays x.
  const nodes = ["a", "b", "x", "y"].map(node);
  assert.deepEqual(layers(nodes, [flow("a", "y", 10), flow("b", "x", 10)]), [["a", "b"], ["y", "x"]]);
});

test("money in a circle still gets columns", () => {
  const nodes = ["income", "a", "b", "expenses"].map(node);
  const a = arrangeFlows(nodes, [flow("income", "a", 100), flow("a", "b", 60), flow("b", "a", 20), flow("b", "expenses", 40)]);
  assert.equal(a.flows.length, 4);
  assert.deepEqual(layers(nodes, [flow("income", "a", 100), flow("a", "b", 60), flow("b", "a", 20), flow("b", "expenses", 40)]), [["income"], ["a"], ["b"], ["expenses"]]);
});

test("twenty-five accounts and sixty flows: the height follows the number of nodes, whatever the width", () => {
  const nodes = [node("income"), ...Array.from({ length: 25 }, (_, i) => node(`a${i}`)), node("expenses")];
  const flows: Flow[] = [];
  for (let i = 0; i < 5; i++) flows.push(flow("income", `a${i}`, 10000 + i * 3000));
  for (let i = 5; i < 25; i++) flows.push(flow(`a${i % 5}`, `a${i}`, 500 + ((i * 37) % 11) * 300));
  for (let i = 5; i < 25; i++) flows.push(flow(`a${i}`, "expenses", 200 + ((i * 13) % 7) * 100));
  for (let i = 0; i < 15; i++) flows.push(flow(`a${5 + i}`, `a${24 - (i % 4)}`, 50 + i * 10));
  assert.equal(flows.filter((f) => f.from !== f.to).length >= 60, true);
  const a = arrangeFlows(nodes, flows);
  assert.equal(a.nodes.length, 27);
  assert.ok(a.height >= 27 * 18 && a.height <= 1400, String(a.height));
  // Every name has its two lines.
  for (const n of a.nodes) assert.ok(n.height >= 30);
});

test("up to four columns fit a phone, and more make the diagram wider than its box", () => {
  const three = across(3, 326);
  assert.equal(three.width, 326);
  assert.equal(three.x(0), 0);
  assert.ok(three.x(2) + BAR + three.room(2) <= 326);
  assert.equal(across(4, 326).width, 326);
  const eight = across(8, 326);
  assert.ok(eight.width > 326);
  assert.equal(eight.x(1) - eight.x(0), 124);
  // Names have room next to their bars: 106 pixels between columns, and more in the last.
  assert.equal(eight.room(0), 106);
  assert.ok(eight.room(7) >= 74);
  // A wide window fits them all.
  assert.equal(across(8, 1200).width, 1200);
});

test("a flow is a band that leaves and arrives level", () => {
  assert.equal(flowPath(8, 50, 108, 150, 20), "M8 40C58 40 58 140 108 140L108 160C58 160 58 60 8 60Z");
});
