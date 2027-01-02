import { useState } from "preact/hooks";
import { above, goUp, Link } from "platform/ui/router.tsx";
import { houseOf } from "../house.ts";
import { inOrder, type Place } from "../places.ts";
import { newShape, plotOf, roomsFor } from "../plot.ts";
import { LIMITS, openingOf, OPENINGS, PAINTS, ROOF_PAINTS, ROOFS, shapeOf, USUAL_OPENING, WALLS, type OpeningShape, type Shape as BuildingShape, type Wall } from "../shapes.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { BuildingPreview, PropertyMap, usePlot } from "../ui/map.tsx";
import { Choice, Measure, Segments } from "../ui/measures.tsx";
import { placeUrl } from "../ui/parts.tsx";
import { plotBox, PlotPlan, squareOf } from "../ui/plan.tsx";
import { Icon, Screen, Sheet } from "../ui/widgets.tsx";
import { amount, words } from "../words.ts";
import { Missing } from "./Missing.tsx";

/** Leads to a building's shape, and says what it is. */
export function ShapeRow({ place, title }: { place: Place; title?: string }) {
  const shape = shapeOf(place);
  const t = words.shape;
  return (
    <li>
      <Link href={`${placeUrl(place)}/shape`} class="row-link">
        <span class="tile">
          <Icon name="map" />
        </span>
        <span>
          {title ?? t.title}
          <small>{shape ? `${t.size(amount(shape.length), amount(shape.width))} · ${t.roofed[shape.roof]}` : t.notYet}</small>
        </span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

/** Assistants can draw all of this, so people don't have to. */
export function AskAssistant() {
  return (
    <p class="lead under">
      <Link href="/account/assistants">{words.shape.assistant}</Link>
    </p>
  );
}

const FOOTPRINTS = ["plan", "box"] as const;

/** A building's measurements, its doors and windows, and where it stands. */
export function Shape({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [sheet, setSheet] = useState<OpeningShape | "new">();
  const plot = usePlot(property, (property) => plotOf(store, property));
  const place = store.get("place", id);
  if (!place || place.scope !== property || !store.can("editor", property)) return <Missing thing back={`/p/${property}`} />;
  const t = words.shape;
  const back = above(placeUrl(place), "/p/:property/map");
  const shape = shapeOf(place);
  const set = (changed: Partial<BuildingShape>) => store.update(place, changed);
  if (!shape) {
    return (
      <Screen title={t.title} back={back}>
        <p class="lead">{t.text}</p>
        <button type="button" class="primary wide" onClick={() => set(newShape(plot))}>
          {t.put}
        </button>
        <AskAssistant />
      </Screen>
    );
  }
  const places = store.all("place", property);
  const house = houseOf(shape, roomsFor(places, place));
  const planned = houseOf(shape, roomsFor(places, { ...place, footprint: "" })).followsPlan;
  const rows = inOrder(store.all("opening", property).filter((o) => o.place === id));
  // Those inside are on the floor plans.
  const openings = rows.flatMap((o) => openingOf(o, shape) ?? []).filter((o) => o.wall || o.kind === "chimney");
  const takeOff = () => {
    // Its doors and windows stay, for when it's put back.
    store.update(place, { x: null, y: null });
    toast({ text: t.off(place.name), action: { label: words.undo, run: () => store.update(store.get("place", id) ?? place, { x: shape.x, y: shape.y }) } });
    goUp(back);
  };
  return (
    <Screen title={t.title} back={back} beside={<PropertyMap property={property} plot={plot} selected={id} />}>
      <p class="way">{place.name}</p>
      <div class="first">
        <BuildingPreview building={{ shape, house, openings }} />
      </div>
      {planned && <Segments label={t.footprint} all={FOOTPRINTS} names={t.footprints} value={place.footprint === "box" ? "box" : "plan"} onChange={(to) => store.update(place, { footprint: to === "box" ? "box" : "" })} />}
      <div class="three">
        <Measure label={t.length} value={shape.length} limits={LIMITS.length} onChange={(length) => set({ length })} />
        <Measure label={t.width} value={shape.width} limits={LIMITS.width} onChange={(width) => set({ width })} />
        <Measure label={t.walls} value={shape.walls} limits={LIMITS.walls} onChange={(walls) => set({ walls })} />
      </div>
      <Segments label={t.roof} all={ROOFS} names={t.roofs} value={shape.roof} onChange={(roof) => set({ roof })} />
      <div class="three">
        {shape.roof !== "flat" && <Measure label={t.roofHeight} value={shape.roofHeight} limits={LIMITS.roofHeight} onChange={(roofHeight) => set({ roofHeight })} />}
        <Measure label={t.turned} unit="°" value={shape.turned} limits={LIMITS.turned} onChange={(turned) => set({ turned })} />
      </div>
      <div class="even-fields">
        <Choice label={t.paint} all={PAINTS} names={t.paints} value={shape.paint} onChange={(paint) => set({ paint })} />
        <Choice label={t.roofPaint} all={ROOF_PAINTS} names={t.roofPaints} value={shape.roofPaint} onChange={(roofPaint) => set({ roofPaint })} />
      </div>
      <h2>{t.stands}</h2>
      <PlotPlan plot={plot} only={id} selected={id} onMoveBuilding={(_, [x, y]) => set({ x, y })} />
      <p class="lead under">
        {words.map.drag} {words.map.square(squareOf(plotBox(plot, true)))}
      </p>
      <h2>{t.openings}</h2>
      <ul class="rows">
        {openings.map((o) => (
          <li key={o.id}>
            <button type="button" class="row-link" onClick={() => setSheet(o)}>
              <span>
                {t.kinds[o.kind]}
                <small>{[o.wall && t.wallsBy[o.wall], t.size(amount(o.width), amount(o.height))].filter((part) => part).join(" · ")}</small>
              </span>
              <Icon name="next" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" class="wide" onClick={() => setSheet("new")}>
        <Icon name="plus" /> {t.newOpening}
      </button>
      <div class="danger-zone">
        <button type="button" class="danger" onClick={takeOff}>
          {t.takeOff}
        </button>
      </div>
      {sheet && <OpeningSheet key={sheet === "new" ? sheet : sheet.id} place={place} shape={shape} opening={sheet === "new" ? undefined : sheet} onClose={() => setSheet(undefined)} />}
    </Screen>
  );
}

const FLOORS = ["-1", "0", "1", "2"];
/** How far apart floors usually are, for how high a window upstairs is. */
const STOREY = 2.6;

/** A new door, window, gate or chimney, or one that's there. */
function OpeningSheet(props: { place: Place; shape: BuildingShape; opening: OpeningShape | undefined; onClose: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const { place, shape, opening } = props;
  const t = words.shape;
  const [fields, setFields] = useState<Omit<OpeningShape, "id">>(opening ?? { kind: "window", wall: "front", x: shape.length / 2, y: shape.width / 2, floor: 0, turned: 0, length: 1, ...USUAL_OPENING.window });
  const set = (changed: Partial<typeof fields>) => setFields({ ...fields, ...changed });
  const chimney = fields.kind === "chimney";
  const wall: Wall = fields.wall || "front";
  const save = () => {
    const { kind, x, y, width, height, up, floor } = fields;
    const written = { kind, wall: chimney ? "" : wall, x, y, width, height, up, floor };
    const row = opening && store.get("opening", opening.id);
    if (row) store.update(row, Object.fromEntries(Object.entries(written).filter(([name, value]) => value !== row[name as keyof typeof written])));
    else store.create("opening", place.scope, { place: place.id, ...written, createdAt: Date.now() });
    props.onClose();
  };
  const remove = () => {
    const row = store.get("opening", opening!.id);
    if (row) {
      store.remove(row);
      toast({ text: words.gone(t.kinds[fields.kind]), action: { label: words.undo, run: () => store.restore(row) } });
    }
    props.onClose();
  };
  const fromLeft = chimney || wall === "front" || wall === "back";
  const fromBack = chimney || !fromLeft;
  return (
    <Sheet title={opening ? t.editOpening : t.newOpening} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <BuildingPreview wall={chimney ? undefined : wall} building={{ shape: { ...shape, turned: 0 }, house: houseOf(shape, roomsFor(store.all("place", place.scope), place)), openings: [...plotOpenings(store.all("opening", place.scope), place.id, opening?.id, shape), { id: "", ...fields, wall: chimney ? "" : wall }] }} />
        <Segments label={t.kind} all={OPENINGS} names={t.kinds} value={fields.kind as (typeof OPENINGS)[number]} onChange={(kind) => set({ kind, floor: 0, ...USUAL_OPENING[kind] })} />
        {!chimney && <Choice label={t.wall} all={WALLS} names={t.wallsBy} value={wall} onChange={(wall) => set({ wall })} />}
        {!chimney && <p class="hint">{t.sides}</p>}
        <div class="even-fields">
          {fromLeft && <Measure label={t.fromLeft} value={fields.x} limits={[0, shape.length]} onChange={(x) => set({ x })} />}
          {fromBack && <Measure label={t.fromBack} value={fields.y} limits={[0, shape.width]} onChange={(y) => set({ y })} />}
          <Measure label={t.openingWidth} value={fields.width} limits={LIMITS.opening} onChange={(width) => set({ width })} />
          <Measure label={chimney ? t.above : t.openingHeight} value={fields.height} limits={LIMITS.opening} onChange={(height) => set({ height })} />
          {!chimney && <Measure label={t.up} value={fields.up} limits={[0, 50]} onChange={(up) => set({ up })} />}
          {!chimney && <Choice label={words.plan.floorsLabel} all={FLOORS} names={Object.fromEntries(FLOORS.map((f) => [f, words.plan.short(Number(f))]))} value={String(fields.floor)} onChange={(f) => set({ floor: Number(f), up: Math.max(0, USUAL_OPENING[fields.kind].up + STOREY * Number(f)) })} />}
        </div>
        <button type="submit" class="primary wide">
          {opening ? words.save : t.create}
        </button>
        {opening && (
          <button type="button" class="danger wide below" onClick={remove}>
            {t.delete}
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** The others of a building, to see the one that's being changed among them. */
const plotOpenings = (all: Parameters<typeof openingOf>[0][], place: string, without: string | undefined, shape: BuildingShape): OpeningShape[] =>
  all.filter((o) => o.place === place && o.id !== without).flatMap((o) => openingOf(o, shape) ?? []);
