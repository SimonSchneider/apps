// Where the money goes in a month: from incomes through accounts to accounts
// and expenses, as pefigo's Cashflows shows it, with each flow as wide as its
// amount.
//
// On a phone the diagram keeps every account and every flow, and grows
// downwards with the fullest column, as a page scrolls that way and not
// sideways. Small flows aren't put together, since the small ones are what
// someone looks for. What can't be read off a thin line is read by tapping: a
// node or a flow lights up with what it's connected to, the readout above says
// its amounts, and a node's flows are listed below with theirs. The table has
// all of them. With a keyboard, the arrow keys go from node to node: up and
// down a column, and left and right to the nearest node of the next one.
import { useMemo, useRef, useState } from "preact/hooks";
import { amount, compactAmount } from "../format.ts";
import { type Paint, ownColor } from "./colors.ts";
import { BAR, type Flow, type FlowNode, type PlacedFlow, type PlacedNode, across, arrangeFlows, flowPath, neighbour } from "./flow.ts";
import { TableView, useSize } from "./parts.tsx";

export type { Flow, FlowNode } from "./flow.ts";

export interface CashflowProps {
  /** What the diagram shows, for screen readers: "Cashflows in a month, by account". */
  label: string;
  /** Accounts or account types, and Income and Expenses. Those without a flow are left out. */
  nodes: readonly FlowNode[];
  /** Already summed and netted for each pair, as pefigo does. */
  flows: readonly Flow[];
  /** SEK without one. */
  currency?: string;
  /** false leaves out the table of all flows, for a screen that lists them itself. */
  table?: boolean;
}

/** The class and the style of a node's bar and of the flows into it: its paint, or else the color chosen for it, if any. */
function markOf(node: { color?: string | null; paint?: Paint | undefined }): { class: string; style: Record<string, string> | undefined } {
  return node.paint ? { class: ` chart-c${node.paint.own ? " chart-own" : ""}`, style: { "--c": node.paint.color } } : ownColor(node.color);
}

type Picked = { node: string } | { flow: number } | null;

export function Cashflow(props: CashflowProps) {
  const { currency } = props;
  const [box, size] = useSize<HTMLDivElement>();
  const [picked, setPicked] = useState<Picked>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const arranged = useMemo(() => arrangeFlows(props.nodes, props.flows), [props.nodes, props.flows]);
  const nodes = useMemo(() => new Map(arranged.nodes.map((n) => [n.id, n])), [arranged]);
  const { x, room, width } = across(arranged.layers, size.width);

  const node = picked && "node" in picked ? nodes.get(picked.node) : undefined;
  const flow = picked && "flow" in picked ? arranged.flows.find((f) => f.index === picked.flow) : undefined;
  const litFlow = (f: PlacedFlow) => (!node && !flow) || f === flow || f.from === node?.id || f.to === node?.id;
  const litNode = (n: PlacedNode) => (!node && !flow) || n === node || arranged.flows.some((f) => litFlow(f) && (f.from === n.id || f.to === n.id));
  const pickNode = (id: string) => setPicked(node?.id === id ? null : { node: id });
  const pickFlow = (index: number) => setPicked(flow?.index === index ? null : { flow: index });
  const name = (id: string) => nodes.get(id)?.name ?? "";
  // A name is two short lines, some 30 px. It is tapped up to 7 px above and below them too, which makes 44, but never into the name of a neighbour in its column.
  const reach = (n: PlacedNode): number => {
    const middle = (of: PlacedNode) => of.top + of.height / 2;
    const apart = arranged.nodes.filter((other) => other !== n && other.layer === n.layer).map((other) => Math.abs(middle(other) - middle(n)));
    return Math.max(0, Math.min(7, ...apart.map((distance) => (distance - 30) / 2)));
  };
  // The widest first, so that a thin flow is on top of a wide one and can be tapped.
  const drawn = useMemo(() => [...arranged.flows].sort((a, b) => b.width - a.width), [arranged]);
  const own = node ? arranged.flows.filter((f) => f.from === node.id || f.to === node.id).sort((a, b) => Number(a.from === node.id) - Number(b.from === node.id) || b.amount - a.amount) : [];

  return (
    <figure class="chart chart-flow">
      <div class="chart-readout" aria-live="polite">
        {node && (
          <>
            <p class="chart-readout-when">
              <strong>{node.name}</strong>
            </p>
            <p class="chart-readout-note">{[node.in > 0 && `In ${amount(node.in, currency)}`, node.out > 0 && `Out ${amount(node.out, currency)}`].filter(Boolean).join(" · ")}</p>
          </>
        )}
        {flow && (
          <>
            <p class="chart-readout-when">
              <strong>
                {name(flow.from)} → {name(flow.to)}
              </strong>
            </p>
            <p class="chart-readout-note">{[amount(flow.amount, currency), flow.label].filter(Boolean).join(" · ")}</p>
          </>
        )}
        {!node && !flow && <p class="chart-readout-note">Tap an account or a flow to see its amounts.{width > size.width && size.width > 0 ? " Scroll sideways for the rest." : ""}</p>}
      </div>
      <div ref={box} class="chart-flow-scroll" style={{ height: `${arranged.height + 12}px` }}>
        {size.width > 0 && (
          <div class="chart-flow-picture" style={{ width: `${width}px`, height: `${arranged.height}px` }}>
            <svg width={width} height={arranged.height} viewBox={`0 0 ${width} ${arranged.height}`} aria-hidden="true">
              {drawn.map((f) => {
                const [from, to] = [nodes.get(f.from)!, nodes.get(f.to)!];
                const d = flowPath(x(from.layer) + BAR, f.y0, x(to.layer), f.y1, Math.max(1.25, f.width));
                const paint = markOf(to);
                return (
                  <g key={f.index} class={`chart-flow-link${paint.class}${litFlow(f) ? "" : " chart-dim"}${f === flow ? " chart-on" : ""}`} style={paint.style} onClick={() => pickFlow(f.index)}>
                    <path d={d} />
                    <path class="chart-hit" d={d} />
                  </g>
                );
              })}
              {arranged.nodes.map((n) => {
                const paint = markOf(n);
                return <rect key={n.id} class={`chart-flow-bar${paint.class}${litNode(n) ? "" : " chart-dim"}`} style={paint.style} x={x(n.layer)} y={n.barTop} width={BAR} height={n.barHeight} rx={2} />;
              })}
            </svg>
            {arranged.nodes.map((n) => (
              <button
                key={n.id}
                type="button"
                class={`chart-button chart-flow-node${litNode(n) ? "" : " chart-dim"}`}
                style={{ left: `${x(n.layer) + BAR + 4}px`, top: `${n.top + n.height / 2}px`, maxWidth: `${room(n.layer)}px`, "--reach": `${reach(n)}px` }}
                aria-pressed={n === node}
                ref={(el) => void (el ? buttons.current.set(n.id, el) : buttons.current.delete(n.id))}
                onKeyDown={(e) => {
                  const to = neighbour(arranged.nodes, n, e.key);
                  if (!to) return;
                  e.preventDefault();
                  buttons.current.get(to.id)?.focus();
                }}
                onClick={() => pickNode(n.id)}
              >
                <span>{n.name}</span>
                <small>{compactAmount(Math.max(n.in, n.out), currency)}</small>
              </button>
            ))}
          </div>
        )}
      </div>
      {node && (
        <ul class="chart-flow-list" aria-label={`Flows of ${node.name}`}>
          {own.map((f) => (
            <li key={f.index}>
              <button type="button" class="chart-button chart-flow-row" onClick={() => pickFlow(f.index)}>
                <span>{f.to === node.id ? `From ${name(f.from)}` : `To ${name(f.to)}`}</span>
                <strong>{amount(f.amount, currency)}</strong>
                {f.label && <small>{f.label}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {props.table !== false && (
        <TableView summary="Show all flows as a table">
          {() => (
            <table aria-label={props.label}>
              <thead>
                <tr>
                  <th scope="col">From</th>
                  <th scope="col">To</th>
                  <th scope="col">Amount</th>
                  <th scope="col">What</th>
                </tr>
              </thead>
              <tbody>
                {arranged.flows
                  .map((f) => ({ f, from: nodes.get(f.from)!, to: nodes.get(f.to)! }))
                  .sort((a, b) => a.from.layer - b.from.layer || a.from.top - b.from.top || b.f.amount - a.f.amount)
                  .map(({ f, from, to }) => (
                    <tr key={f.index}>
                      <th scope="row">{from.name}</th>
                      <td>{to.name}</td>
                      <td>{amount(f.amount, currency)}</td>
                      <td>{f.label}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </TableView>
      )}
    </figure>
  );
}
