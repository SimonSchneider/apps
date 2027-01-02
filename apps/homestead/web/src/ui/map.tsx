// The map: the buildings drawn as a model, to open by tapping them.
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Store } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { drawAlone, drawMap, type Scene, type Stroke } from "../drawing.ts";
import type { OpeningShape, Plot, Point, Shape, Wall } from "../shapes.ts";
import { spotOf, type Spot } from "../plans.ts";
import { words } from "../words.ts";
import { useStore } from "./context.tsx";
import { Dot } from "./floor.tsx";
import { placeUrl, thingUrl } from "./parts.tsx";
import { Icon } from "./widgets.tsx";

/** How wide an element is, for drawing in its pixels, so that text and lines are as large as they say. */
export function useWidth(): [(element: HTMLElement | null) => void, number] {
  const [width, setWidth] = useState(358);
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => element.clientWidth && setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, width];
}

interface View {
  width: number;
  height: number;
  scale: number;
  at: (point: Point) => Point;
}

/** Fits a drawing in the width that there is, and no higher than is good. */
function fit({ frame }: Scene, width: number, most: number): View {
  const [w, h] = [frame.x1 - frame.x0, frame.y1 - frame.y0];
  // Something small by itself isn't made huge.
  const scale = Math.min(width / w, (width * most) / h, 48);
  const height = Math.max(h * scale, width * 0.45);
  const [left, top] = [(width - w * scale) / 2, (height - h * scale) / 2];
  return { width, height, scale, at: ([x, y]) => [left + (x - frame.x0) * scale, top + (y - frame.y0) * scale] };
}

const text = (points: readonly Point[]): string => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

function Drawn({ strokes, view }: { strokes: readonly Stroke[]; view: View }) {
  return (
    <>
      {strokes.map((s, i) => {
        const points = text(s.points.map(view.at));
        const line = { ...(s.stroke && { stroke: s.stroke }), ...(s.width && { "stroke-width": Math.min(s.width, s.width * (view.scale / 9)) }) };
        if (s.span) return <polyline key={i} class={`ground ${s.ground}`} points={points} stroke-width={Math.max(2, s.span * view.scale * 0.85)} />;
        if (s.ground) return <polygon key={i} class={`ground ${s.ground}`} points={points} />;
        return s.fill ? <polygon key={i} points={points} fill={s.fill} {...line} /> : <polyline key={i} points={points} fill="none" {...line} />;
      })}
    </>
  );
}

const turnKey = (property: string): string => `homestead-turn-${property}`;

/** From which corner this device shows a property. */
function useTurns(property: string): [number, () => void] {
  const [turns, setTurns] = useState(() => {
    try {
      return Number(localStorage.getItem(turnKey(property))) || 0;
    } catch {
      return 0;
    }
  });
  return [
    turns,
    () => {
      const next = (turns + 1) % 4;
      setTurns(next);
      try {
        localStorage.setItem(turnKey(property), String(next));
      } catch {
        // Then it's as before the next time.
      }
    },
  ];
}

let canvas: CanvasRenderingContext2D | null | undefined;
export function widthOf(label: string): number {
  canvas ??= document.createElement("canvas").getContext("2d");
  if (!canvas) return label.length * 7.5;
  canvas.font = "600 13px system-ui, sans-serif";
  return canvas.measureText(label).width;
}

interface Label {
  id: string;
  name: string;
  /** What's in the middle of its lower edge. */
  at: Point;
  /** Which one stays if two don't fit: the higher. */
  weight: number;
  href: string;
}

const LABEL = 24;

/** The names that fit without covering each other, and where. Every building can be opened without its name too. */
function fitting(labels: Label[], { width, height }: View): (Label & { x: number; y: number; w: number })[] {
  const placed: (Label & { x: number; y: number; w: number })[] = [];
  for (const label of labels.toSorted((a, b) => b.weight - a.weight)) {
    const w = widthOf(label.name) + 18;
    if (w > width) continue;
    const x = Math.min(width - w - 4, Math.max(4, label.at[0] - w / 2));
    const y = Math.min(height - LABEL - 4, Math.max(4, label.at[1] - LABEL - 2));
    if (placed.every((p) => x + w + 3 < p.x || p.x + p.w + 3 < x || y + LABEL + 2 < p.y || p.y + LABEL + 2 < y)) placed.push({ ...label, x, y, w });
  }
  return placed;
}

/** The things outdoors that have a spot. */
export function outdoorSpots(store: Store, property: string): Spot[] {
  const places = store.all("place", property);
  return store.all("thing", property).flatMap((thing) => {
    const spot = spotOf(places, thing);
    return spot && !spot.building ? [spot] : [];
  });
}

/** A property's map. selected is the building or the thing that's open next to it. */
export function PropertyMap({ property, plot, selected, children }: { property: string; plot: Plot; selected?: string | undefined; children?: ComponentChildren }) {
  const store = useStore();
  const [element, width] = useWidth();
  const [turns, turn] = useTurns(property);
  const spots = outdoorSpots(store, property);
  const where = JSON.stringify(spots.map((s) => s.at));
  const scene = useMemo(() => drawMap(plot, { turns, spots: JSON.parse(where) as Point[] }), [plot, turns, where]);
  const view = fit(scene, width, 0.85);
  const places = new Map(plot.buildings.map((b) => [b.place.id, b]));
  const areas = scene.ground.flatMap((stroke) => {
    const place = stroke.of.place ? store.get("place", stroke.of.place) : undefined;
    return place?.scope === property ? [{ place, stroke }] : [];
  });
  const labels: Label[] = [
    ...scene.standing.flatMap(({ id, top }) => {
      const building = places.get(id ?? "");
      if (!building) return [];
      const { place, shape } = building;
      return [{ id: place.id, name: place.name, at: view.at(top), weight: (place.id === selected ? 1e6 : 0) + shape.length * shape.width, href: placeUrl(place) }];
    }),
    ...areas.map(({ place, stroke: { points } }) => {
      const middle = points.map(view.at).reduce(([x, y], p) => [x + p[0] / points.length, y + p[1] / points.length], [0, 0]);
      return { id: place.id, name: place.name, at: [middle[0]!, middle[1]! + LABEL / 2] as Point, weight: place.id === selected ? 1e6 : 0, href: placeUrl(place) };
    }),
    ...spots.filter((s) => s.thing.id === selected).map(({ thing, at }) => {
      const [x, y] = view.at(scene.at(at));
      return { id: thing.id, name: thing.name, at: [x, y - 8] as Point, weight: 1e6, href: thingUrl(thing) };
    }),
  ];
  return (
    <div class="map" ref={element}>
      <svg role="group" aria-label={words.map.of(store.get("property", property)?.name ?? "")} viewBox={`0 0 ${view.width} ${view.height}`} width={view.width} height={view.height}>
        <rect class="land" width={view.width} height={view.height} />
        <ellipse class="meadow" cx={view.width / 2} cy={view.height * 0.58} rx={view.width * 0.56} ry={view.height * 0.52} />
        <Drawn strokes={scene.ground} view={view} />
        {areas.map(({ place, stroke }) => (
          <Link key={place.id} href={placeUrl(place)} aria-label={place.name} aria-current={place.id === selected ? "true" : undefined}>
            <polygon class="area" points={text(stroke.points.map(view.at))} />
          </Link>
        ))}
        {scene.standing.map(({ id, strokes }, i) => {
          const building = places.get(id ?? "");
          const drawn = <Drawn strokes={strokes} view={view} />;
          if (!building) return <g key={i} class="plant">{drawn}</g>;
          return (
            <Link key={id} href={placeUrl(building.place)} class="building" aria-label={building.place.name} aria-current={id === selected ? "true" : undefined}>
              {drawn}
            </Link>
          );
        })}
        {spots.map(({ thing, at }) => {
          const [cx, cy] = view.at(scene.at(at));
          return (
            <Link key={thing.id} href={thingUrl(thing)} aria-label={thing.name}>
              <Dot cx={cx} cy={cy} here={thing.id === selected} />
            </Link>
          );
        })}
        {/* On top of everything, and only for the eye and the finger: the buildings have the same names and lead to the same. */}
        <g aria-hidden="true">
          {fitting(labels, view).map(({ id, name, x, y, w, href }) => (
            <Link key={id} href={href} class={id === selected ? "name selected" : "name"}>
              <rect x={x} y={y} width={w} height={LABEL} rx={LABEL / 2} />
              <text x={x + w / 2} y={y + 16.5} text-anchor="middle">
                {name}
              </text>
            </Link>
          ))}
        </g>
      </svg>
      {plot.buildings.length > 0 && (
        <button type="button" class="icon-button turn" aria-label={words.map.turn} onClick={turn}>
          <Icon name="turn" />
        </button>
      )}
      {children}
    </div>
  );
}

/** One building as the map draws it, from a side where a wall can be seen. */
export function BuildingPreview({ shape, openings, wall }: { shape: Shape; openings: readonly OpeningShape[]; wall?: Wall | undefined }) {
  const [element, width] = useWidth();
  const [turns, setTurns] = useState(0);
  useEffect(() => {
    if (wall) setTurns(wall === "front" || wall === "right" ? 0 : 2);
  }, [wall]);
  const scene = drawAlone(shape, openings, turns);
  const view = fit(scene, width, 0.6);
  return (
    <div class="map" ref={element}>
      <svg role="img" aria-label={words.shape.preview} viewBox={`0 0 ${view.width} ${view.height}`} width={view.width} height={view.height}>
        <rect class="land" width={view.width} height={view.height} />
        <ellipse class="meadow" cx={view.width / 2} cy={view.height * 0.62} rx={view.width * 0.42} ry={view.height * 0.36} />
        {scene.standing.map((s, i) => (
          <Drawn key={i} strokes={s.strokes} view={view} />
        ))}
      </svg>
      <button type="button" class="icon-button turn" aria-label={words.map.turn} onClick={() => setTurns((turns + 1) % 4)}>
        <Icon name="turn" />
      </button>
    </div>
  );
}

/** A property's shapes, worked out again only when something changes. */
export function usePlot(property: string, read: (property: string) => Plot): Plot {
  const store = useStore();
  const kept = useRef<{ version: number; plot: Plot } | undefined>(undefined);
  if (kept.current?.version !== store.version) kept.current = { version: store.version, plot: read(property) };
  return kept.current.plot;
}
