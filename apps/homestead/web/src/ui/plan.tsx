// A plan from above, to drag things on: a property's buildings and what's on
// its ground.
import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import { edgeOf, lying } from "../drawing.ts";
import { outlineOf } from "../house.ts";
import type { Thing } from "../places.ts";
import type { Spot } from "../plans.ts";
import type { Plot } from "../plot.ts";
import { corners, GROUNDS, grown, onPlot, round, spanOf, type Box, type GroundShape, type Point } from "../shapes.ts";
import { words } from "../words.ts";
import { Dot } from "./floor.tsx";
import { useWidth } from "./map.tsx";

export interface PlanView {
  /** Pixels per metre. */
  scale: number;
  at: (point: Point) => Point;
}

const text = (points: readonly Point[]): string => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/** A piece of the world from above, in the width that there is. */
export function Surface(props: { box: Box; label: string; most?: number; onTap?: ((point: Point) => void) | undefined; children: (view: PlanView) => ComponentChildren }) {
  const [element, width] = useWidth();
  const { box } = props;
  const [w, h] = [box.x1 - box.x0, box.y1 - box.y0];
  const scale = Math.min(width / w, (width * (props.most ?? 1)) / h);
  const height = h * scale;
  const left = (width - w * scale) / 2;
  const view: PlanView = { scale, at: ([x, y]) => [left + (x - box.x0) * scale, (y - box.y0) * scale] };
  return (
    <div class="map plan" ref={element}>
      <svg
        role="group"
        aria-label={props.label}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        class={props.onTap ? "tappable" : undefined}
        onClick={(e) => {
          const at = e.currentTarget.getBoundingClientRect();
          props.onTap?.([box.x0 + (e.clientX - at.left - left) / scale, box.y0 + (e.clientY - at.top) / scale]);
        }}
      >
        {props.children(view)}
      </svg>
    </div>
  );
}

/** How many metres a square of the grid is, so that there aren't too many. */
export const squareOf = (box: Box): number => [1, 5, 10, 50, 100, 500].find((m) => Math.max(box.x1 - box.x0, box.y1 - box.y0) / m <= 16) ?? 1000;

export function Grid({ box, view, every }: { box: Box; view: PlanView; every: number }) {
  const lines = (from: number, to: number) => Array.from({ length: Math.floor(to / every) - Math.ceil(from / every) + 1 }, (_, i) => (Math.ceil(from / every) + i) * every);
  const line = (a: Point, b: Point) => {
    const [[x1, y1], [x2, y2]] = [view.at(a), view.at(b)];
    return <line key={`${a}`} x1={x1} y1={y1} x2={x2} y2={y2} />;
  };
  return (
    <g class="grid">
      {lines(box.x0, box.x1).map((x) => line([x, box.y0], [x, box.y1]))}
      {lines(box.y0, box.y1).map((y) => line([box.x0, y], [box.x1, y]))}
    </g>
  );
}

/** Something to drag with a finger, or to move with the arrow keys. */
export function Draggable(props: { view: PlanView; label: string; class?: string; pressed?: boolean; /** It can only be chosen, as what covers much of the plan would otherwise keep a finger from scrolling the page. */ still?: boolean; step?: number; onMove: (by: Point, done: boolean) => void; onSelect?: () => void; children: ComponentChildren }) {
  const from = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);
  const { view, step = 0.5 } = props;
  const by = (e: PointerEvent): Point => [(e.clientX - from.current!.x) / view.scale, (e.clientY - from.current!.y) / view.scale];
  return (
    <g
      class={`handle ${props.still ? "still" : ""} ${props.class ?? ""}`}
      role="button"
      tabindex={0} // in lower case, as SVG minds
      aria-label={props.label}
      aria-pressed={props.pressed}
      onPointerDown={(e) => {
        if (e.button !== 0 || props.still) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        if (!from.current) return;
        // A finger never stays quite still.
        from.current.moved ||= Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 4;
        if (from.current.moved) props.onMove(by(e), false);
      }}
      onPointerUp={(e) => {
        if (!from.current) return;
        if (from.current.moved) props.onMove(by(e), true);
        else props.onSelect?.();
        from.current = undefined;
      }}
      onPointerCancel={() => {
        if (from.current?.moved) props.onMove([0, 0], true);
        from.current = undefined;
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (props.still) props.onSelect?.();
      }}
      onKeyDown={(e) => {
        const way = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (way && !props.still) props.onMove(way as unknown as Point, true);
        else if (e.key === "Enter" || e.key === " ") props.onSelect?.();
        else return;
        e.preventDefault();
      }}
    >
      {props.children}
    </g>
  );
}

/** To the decimetre, as a finger isn't more exact than that. */
export const nudged = ([x, y]: Point, [dx, dy]: Point): Point => [round(Math.round((x + dx) * 10) / 10), round(Math.round((y + dy) * 10) / 10)];

/** What a plan of a property shows, with room to drag things out of it. near is only what's around the buildings. */
export function plotBox(plot: Plot, near = false, spots: readonly Spot[] = []): Box {
  const all = spanOf([...spots.map((s) => s.at), ...plot.buildings.flatMap((b) => corners(b.shape)), ...(near ? [] : plot.ground.flatMap((g) => g.points))]) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
  const more = Math.max(6, 15 - Math.max(all.x1 - all.x0, all.y1 - all.y0) / 2);
  return grown(all, more);
}

interface PlotPlanProps {
  plot: Plot;
  selected?: string | undefined;
  /** The only building that can be dragged, with just what's around it. Without this, all can. */
  only?: string;
  onSelect?: (id: string) => void;
  onMoveBuilding: (id: string, to: Point) => void;
  /** Without it, what's on the ground stays where it is. */
  onMoveGround?: (ground: GroundShape, points: Point[]) => void;
  corner?: number | undefined;
  onCorner?: (corner: number) => void;
  onTap?: ((point: Point) => void) | undefined;
  /** Things outdoors, which can be dragged if onMoveThing says what to do then. */
  spots?: readonly Spot[];
  onMoveThing?: (thing: Thing, to: Point) => void;
  children?: (view: PlanView) => ComponentChildren;
}

export function PlotPlan(props: PlotPlanProps) {
  const { plot, selected, onMoveGround } = props;
  const [drag, setDrag] = useState<{ id: string; by: Point; corner?: number }>();
  const box = plotBox(plot, props.only !== undefined, props.spots);
  const moved = (ground: GroundShape): Point[] =>
    drag?.id !== ground.id ? ground.points : ground.points.map((p, i) => (drag.corner === undefined || drag.corner === i ? nudged(p, drag.by) : p));
  const move = (id: string, by: Point, done: boolean, save: () => void, corner?: number) => {
    setDrag(done ? undefined : { id, by, ...(corner !== undefined && { corner }) });
    if (done && (by[0] || by[1])) save();
  };
  const draw = (ground: GroundShape, view: PlanView) => {
    const shape = { ...ground, points: moved(ground) };
    const points = text(edgeOf(shape).map(view.at));
    const as = GROUNDS[ground.kind].as;
    if (as === "area") return <polygon class={`ground ${ground.kind}`} points={points} />;
    if (as === "line")
      return (
        <>
          <polyline class={`ground line ${ground.kind}`} points={points} stroke-width={Math.max(2, ground.size * view.scale)} />
          <polyline class="reach" points={points} />
        </>
      );
    return shape.points.map(view.at).map(([cx, cy], i) => <circle key={i} class={`ground ${ground.kind}`} cx={cx} cy={cy} r={Math.max(5, ground.size * 0.2 * view.scale)} />);
  };
  const flat = lying(plot.ground);
  const chosen = plot.ground.find((g) => g.id === selected);
  const name = (ground: GroundShape) => ground.name || words.map.grounds[ground.kind];
  return (
    <Surface box={box} label={words.map.plan} onTap={props.onTap}>
      {(view) => (
        <>
          <rect class="land" width="100%" height="100%" />
          <Grid box={box} view={view} every={squareOf(box)} />
          {[...flat, ...plot.ground.filter((g) => !flat.includes(g))].map((ground) =>
            onMoveGround && !props.onTap ? (
              <Draggable
                key={ground.id}
                view={view}
                label={words.map.move(name(ground))}
                pressed={ground.id === selected}
                still={ground.id !== selected}
                onSelect={() => props.onSelect?.(ground.id)}
                onMove={(by, done) => move(ground.id, by, done, () => onMoveGround(ground, ground.points.map((p) => nudged(p, by))))}
              >
                {draw(ground, view)}
              </Draggable>
            ) : (
              <g key={ground.id}>{draw(ground, view)}</g>
            ),
          )}
          {plot.buildings.map(({ place, shape, house }) => {
            const dragged = drag?.id === place.id ? nudged([shape.x, shape.y], drag.by) : ([shape.x, shape.y] as Point);
            const at = { ...shape, x: dragged[0], y: dragged[1] };
            const box = outlineOf(house).map((points, i) => <polygon key={i} class={place.id === selected ? "house selected" : "house"} points={text(points.map((p) => view.at(onPlot(at, p))))} />);
            if (props.onTap || (props.only && props.only !== place.id)) return <g key={place.id}>{box}</g>;
            return (
              <Draggable
                key={place.id}
                view={view}
                label={words.map.move(place.name)}
                pressed={place.id === selected}
                onSelect={() => props.onSelect?.(place.id)}
                onMove={(by, done) => move(place.id, by, done, () => props.onMoveBuilding(place.id, nudged([shape.x, shape.y], by)))}
              >
                {box}
              </Draggable>
            );
          })}
          {props.spots?.map(({ thing, at }) => {
            const [cx, cy] = view.at(drag?.id === thing.id ? nudged(at, drag.by) : at);
            const dot = <Dot cx={cx} cy={cy} here={thing.id === selected} />;
            return props.onMoveThing && !props.onTap ? (
              <Draggable
                key={thing.id}
                view={view}
                label={words.map.move(thing.name)}
                pressed={thing.id === selected}
                onSelect={() => props.onSelect?.(thing.id)}
                onMove={(by, done) => move(thing.id, by, done, () => props.onMoveThing!(thing, nudged(at, by)))}
              >
                {dot}
              </Draggable>
            ) : (
              <g key={thing.id}>{dot}</g>
            );
          })}
          {chosen && onMoveGround && !props.onTap && (
            <>
              {GROUNDS[chosen.kind].as !== "point" &&
                chosen.points.map((p, i) => {
                  const last = i === chosen.points.length - 1;
                  if (last && GROUNDS[chosen.kind].as === "line") return null;
                  const q = chosen.points[last ? 0 : i + 1]!;
                  const between: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
                  const add = (by: Point) => onMoveGround(chosen, chosen.points.toSpliced(i + 1, 0, nudged(between, by)));
                  const [cx, cy] = view.at(drag?.id === `${chosen.id}+${i}` ? nudged(between, drag.by) : between);
                  return (
                    <Draggable key={`new${i}`} view={view} class="between" label={words.map.newCorner(i + 1)} onSelect={() => add([0, 0])} onMove={(by, done) => move(`${chosen.id}+${i}`, by, done, () => add(by))}>
                      <circle class="touch" cx={cx} cy={cy} r={14} />
                      <circle cx={cx} cy={cy} r={5} />
                    </Draggable>
                  );
                })}
              {moved(chosen).map((p, i) => {
                const [cx, cy] = view.at(p);
                return (
                  <Draggable
                    key={i}
                    view={view}
                    class="corner"
                    label={words.map.corner(i + 1)}
                    pressed={props.corner === i}
                    onSelect={() => props.onCorner?.(i)}
                    onMove={(by, done) => move(chosen.id, by, done, () => onMoveGround(chosen, chosen.points.map((q, j) => (j === i ? nudged(q, by) : q))), i)}
                  >
                    <circle class="touch" cx={cx} cy={cy} r={20} />
                    <circle cx={cx} cy={cy} r={8} />
                  </Draggable>
                );
              })}
            </>
          )}
          {props.children?.(view)}
        </>
      )}
    </Surface>
  );
}
