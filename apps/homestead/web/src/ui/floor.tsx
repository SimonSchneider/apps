// The plan of a floor, from above: to look at, or to adjust.
import { useState } from "preact/hooks";
import { Link } from "platform/ui/router.tsx";
import type { Thing } from "../places.ts";
import { axisOf, floorBox, isInside, middleOf, moveWall, type Floor, type Plan, type Room } from "../plans.ts";
import { grown, round, turn, type OpeningShape, type Point } from "../shapes.ts";
import { amount, words } from "../words.ts";
import { widthOf } from "./map.tsx";
import { placeUrl, thingUrl } from "./parts.tsx";
import { Draggable, Grid, nudged, Surface, type PlanView } from "./plan.tsx";

const text = (points: readonly Point[]): string => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/** What can be chosen on a plan, to change it. */
export interface Chosen {
  type: "room" | "opening" | "thing";
  id: string;
  corner?: number;
}

export interface Changes {
  chosen: Chosen | undefined;
  onChoose: (chosen: Chosen) => void;
  onRooms: (rooms: { id: string; points: Point[] }[]) => void;
  onOpening: (opening: OpeningShape, to: Point) => void;
  onThing: (thing: Thing, to: Point) => void;
}

/** Where an opening is on the plan: its middle, and which way it goes. */
function placeOf(o: OpeningShape, size: Plan["size"]): { at: Point; turned: number } {
  if (!o.wall) return { at: [o.x, o.y], turned: o.turned };
  const { length, width } = size ?? { length: o.x, width: o.y };
  return { front: { at: [o.x, width] as Point, turned: 180 }, back: { at: [o.x, 0] as Point, turned: 0 }, left: { at: [0, o.y] as Point, turned: 270 }, right: { at: [length, o.y] as Point, turned: 90 } }[o.wall];
}

function OpeningMark({ opening: o, at: [x, y], turned, view }: { opening: OpeningShape; at: Point; turned: number; view: PlanView }) {
  const p = (dx: number, dy: number): Point => view.at(turn([x + dx, y + dy], turned, [x, y]));
  const half = o.width / 2;
  const [[x1, y1], [x2, y2]] = [p(-half, 0), p(half, 0)];
  if (o.kind === "stairs") {
    const long = o.length / 2;
    const steps = Math.max(2, Math.round(o.length / 0.3));
    return (
      <g class="stairs">
        <polygon points={text([p(-half, -long), p(half, -long), p(half, long), p(-half, long)])} />
        {Array.from({ length: steps - 1 }, (_, i) => -long + ((i + 1) * o.length) / steps).map((dy) => {
          const [[ax, ay], [bx, by]] = [p(-half, dy), p(half, dy)];
          return <line key={dy} x1={ax} y1={ay} x2={bx} y2={by} />;
        })}
      </g>
    );
  }
  if (o.kind === "window") return <line class="pane" x1={x1} y1={y1} x2={x2} y2={y2} />;
  const r = o.width * view.scale;
  const [ex, ey] = p(-half, o.width);
  return (
    <>
      <line class="gap" x1={x1} y1={y1} x2={x2} y2={y2} />
      {o.kind === "door" && <path class="swing" d={`M${x2} ${y2}A${r} ${r} 0 0 1 ${ex} ${ey}L${x1} ${y1}`} />}
    </>
  );
}

/** A room's name, if it fits, and where there's nothing on it: in the middle if that's free. */
function name(room: Room, view: PlanView, dots: readonly Point[]): { at: Point; text: string } | undefined {
  const text = room.place.name;
  const wide = widthOf(text);
  const corners = room.points.map(view.at);
  const xs = corners.map(([x]) => x);
  if (Math.max(...xs) - Math.min(...xs) <= wide) return undefined;
  const [x, y] = view.at(middleOf(room.points));
  const free = [0, 22, -22, 44, -44].map((by): Point => [x, y + by]).find(([x, y]) =>
    [-9, 9].every((dy) => [-wide / 2, wide / 2].every((dx) => isInside(corners, [x + dx, y + dy]))) && dots.every((d) => Math.abs(d[0] - x) > wide / 2 + 11 || Math.abs(d[1] - y) > 19),
  );
  return { at: free ?? [x, y], text };
}

/** One floor. here is a room or a thing that's being looked at, and number what a thing has in the list beside the plan. */
export function FloorPlan(props: { plan: Plan; floor: Floor; here?: string | undefined; number?: (thing: Thing) => number | undefined; change?: Changes }) {
  const { plan, floor, here, change } = props;
  const [drag, setDrag] = useState<{ id: string; by: Point; rooms?: { id: string; points: Point[] }[] }>();
  const box = grown(floorBox(plan, floor), change ? 1 : 0.5);
  const rooms = floor.rooms.map((r) => ({ ...r, points: drag?.rooms?.find((d) => d.id === r.place.id)?.points ?? r.points }));
  const isHere = (id: string) => id === (change ? change.chosen?.id : here);
  const moved = (id: string, at: Point): Point => (drag?.id === id ? nudged(at, drag.by) : at);
  const move = (id: string, by: Point, done: boolean, save: () => void) => {
    setDrag(done ? undefined : { id, by });
    if (done && (by[0] || by[1])) save();
  };
  const moveRooms = (after: { id: string; points: Point[] }[], done: boolean) => {
    setDrag(done ? undefined : { id: "rooms", by: [0, 0], rooms: after });
    if (done) change!.onRooms(after);
  };
  const chosen = change?.chosen?.type === "room" ? floor.rooms.find((r) => r.place.id === change.chosen!.id) : undefined;
  const shown = chosen && rooms.find((r) => r.place.id === chosen.place.id)!;
  const step = 0.1;
  const tenth = (n: number) => round(Math.round(n * 10) / 10);

  return (
    <Surface box={box} label={words.plan.of(plan.building.name, words.plan.floor(floor.floor))} most={1.1}>
      {(view) => (
        <>
          {change && <Grid box={box} view={view} every={1} />}
          {plan.size && <polygon class="outer" points={text(([[0, 0], [plan.size.length, 0], [plan.size.length, plan.size.width], [0, plan.size.width]] as Point[]).map(view.at))} />}
          {rooms.map((room) => {
            const label = name(room, view, floor.spots.map((s) => view.at(moved(s.thing.id, s.at))));
            const drawn = (
              <>
                <polygon class={isHere(room.place.id) ? "room here" : "room"} points={text(room.points.map(view.at))} />
                {label && (
                  <text x={label.at[0]} y={label.at[1] + 4} text-anchor="middle">
                    {label.text}
                  </text>
                )}
              </>
            );
            return change ? (
              <Draggable
                key={room.place.id}
                view={view}
                step={step}
                label={words.map.move(room.place.name)}
                pressed={isHere(room.place.id)}
                still={!isHere(room.place.id)}
                onSelect={() => change.onChoose({ type: "room", id: room.place.id })}
                onMove={(by, done) => {
                  const before = floor.rooms.find((r) => r.place.id === room.place.id)!;
                  moveRooms([{ id: room.place.id, points: before.points.map((p) => nudged(p, by)) }], done);
                }}
              >
                {drawn}
              </Draggable>
            ) : (
              <Link key={room.place.id} href={placeUrl(room.place)} aria-label={room.place.name} aria-current={isHere(room.place.id) ? "true" : undefined}>
                {drawn}
              </Link>
            );
          })}
          {floor.openings.map((o) => {
            const { at, turned } = placeOf(o, plan.size);
            const mark = <OpeningMark opening={o} at={moved(o.id, at)} turned={turned} view={view} />;
            if (!change || o.wall) return <g key={o.id} class="plant">{mark}</g>;
            const [cx, cy] = view.at(moved(o.id, at));
            return (
              <Draggable
                key={o.id}
                view={view}
                step={step}
                class={isHere(o.id) ? "opening here" : "opening"}
                label={words.map.move(words.shape.kinds[o.kind])}
                pressed={isHere(o.id)}
                onSelect={() => change.onChoose({ type: "opening", id: o.id })}
                onMove={(by, done) => move(o.id, by, done, () => change.onOpening(o, nudged(at, by)))}
              >
                <circle class="touch" cx={cx} cy={cy} r={18} />
                {mark}
              </Draggable>
            );
          })}
          {chosen &&
            shown &&
            shown.points.map((p, i) => {
              const q = shown.points[(i + 1) % shown.points.length]!;
              const axis = axisOf(chosen.points, i);
              if (axis === undefined) return null;
              const [cx, cy] = view.at([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
              return (
                <Draggable
                  key={`wall${i}`}
                  view={view}
                  step={step}
                  class="between"
                  label={words.plan.wall(i + 1)}
                  onMove={(by, done) => moveRooms(moveWall(floor.rooms, chosen.place.id, i, tenth(chosen.points[i]![axis] + by[axis]) - chosen.points[i]![axis]), done)}
                >
                  <circle class="touch" cx={cx} cy={cy} r={18} />
                  <rect x={cx - (axis === 0 ? 4 : 10)} y={cy - (axis === 0 ? 10 : 4)} width={axis === 0 ? 8 : 20} height={axis === 0 ? 20 : 8} rx={4} />
                </Draggable>
              );
            })}
          {chosen &&
            shown &&
            shown.points.map((p, i) => {
              const [cx, cy] = view.at(p);
              return (
                <Draggable
                  key={`corner${i}`}
                  view={view}
                  step={step}
                  class="corner"
                  label={words.map.corner(i + 1)}
                  pressed={change!.chosen!.corner === i}
                  onSelect={() => change!.onChoose({ type: "room", id: chosen.place.id, corner: i })}
                  onMove={(by, done) => moveRooms([{ id: chosen.place.id, points: chosen.points.map((c, j) => (j === i ? nudged(c, by) : c)) }], done)}
                >
                  <circle class="touch" cx={cx} cy={cy} r={16} />
                  <circle cx={cx} cy={cy} r={6} />
                </Draggable>
              );
            })}
          {floor.spots.map(({ thing, at }) => {
            const [cx, cy] = view.at(moved(thing.id, at));
            const n = props.number?.(thing);
            const dot = <Dot cx={cx} cy={cy} here={isHere(thing.id)} number={n} />;
            return change ? (
              <Draggable
                key={thing.id}
                view={view}
                step={step}
                label={words.map.move(thing.name)}
                pressed={isHere(thing.id)}
                onSelect={() => change.onChoose({ type: "thing", id: thing.id })}
                onMove={(by, done) => move(thing.id, by, done, () => change.onThing(thing, nudged(at, by)))}
              >
                {dot}
              </Draggable>
            ) : (
              <Link key={thing.id} href={thingUrl(thing)} aria-label={thing.name}>
                {dot}
              </Link>
            );
          })}
        </>
      )}
    </Surface>
  );
}

/** Where a thing is, on a plan or on the map. */
export function Dot({ cx, cy, here, number }: { cx: number; cy: number; here?: boolean; number?: number | undefined }) {
  return (
    <g class={here ? "dot here" : "dot"}>
      <circle class="touch" cx={cx} cy={cy} r={20} />
      <circle cx={cx} cy={cy} r={number === undefined ? 7 : 11} />
      {number !== undefined && (
        <text x={cx} y={cy + 4.5} text-anchor="middle">
          {number}
        </text>
      )}
    </g>
  );
}

export const measures = (plan: Plan): string => (plan.size ? words.shape.size(amount(plan.size.length), amount(plan.size.width)) : "");
