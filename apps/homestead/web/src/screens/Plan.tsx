import { useState } from "preact/hooks";
import { above, Link, navigate, useSearch } from "platform/ui/router.tsx";
import { byName, type Place } from "../places.ts";
import { floorIn, freeBox, hasPlan, isInside, middleOf, mistakesOn, NO_SPOT, placesInBuilding, planOf, roomOf, spotOf, type Floor, type Plan as BuildingPlan } from "../plans.ts";
import { plotOf } from "../plot.ts";
import { INDOORS, LIMITS, openingOf, spanOf, USUAL_OPENING, writePoints, type OpeningKind, type Point } from "../shapes.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { FloorPlan, measures, type Chosen } from "../ui/floor.tsx";
import { PropertyMap, usePlot } from "../ui/map.tsx";
import { Measure, Segments } from "../ui/measures.tsx";
import { placeUrl, thingUrl } from "../ui/parts.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { amount, words } from "../words.ts";
import { Missing } from "./Missing.tsx";
import { AskAssistant } from "./Shape.tsx";

/** The floors that a room can be put on, besides those that are there. */
const USUAL_FLOORS = [-1, 0, 1, 2];

/** Leads to a building's floor plans, and says what's on them. */
export function PlanRow({ place }: { place: Place }) {
  const store = useStore();
  const plan = planOf(store, place);
  const spots = plan.floors.reduce((sum, f) => sum + f.spots.length, 0);
  const t = words.plan;
  if (!hasPlan(plan) && !store.can("editor", place.scope)) return null;
  return (
    <li>
      <Link href={`${placeUrl(place)}/plan`} class="row-link">
        <span class="tile">
          <Icon name="plan" />
        </span>
        <span>
          {t.title}
          <small>{hasPlan(plan) ? `${t.floors(plan.floors.length)} · ${t.placed(spots)}` : t.notYet}</small>
        </span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

/** A building's floors, one at a time, with what's on each. */
export function Plan({ property, id }: { property: string; id: string }) {
  const store = useStore();
  const plot = usePlot(property, (property) => plotOf(store, property));
  const search = new URLSearchParams(useSearch());
  const building = store.get("place", id);
  if (!building || building.scope !== property || building.kind !== "building") return <Missing thing back={`/p/${property}`} />;
  const t = words.plan;
  const plan = planOf(store, building);
  const canEdit = store.can("editor", property);
  const adjusting = canEdit && search.has("adjust");
  const asked = search.get("floor");
  const number = asked !== null && Number.isInteger(Number(asked)) ? Number(asked) : (plan.floors.find((f) => f.floor >= 0) ?? plan.floors[0]!).floor;
  const floor = floorIn(plan, number);
  const open = (to: number, adjust = adjusting) => navigate(`${placeUrl(building)}/plan?floor=${to}${adjust ? "&adjust" : ""}`, { replace: true });
  const floors = [...new Set([...plan.floors.map((f) => f.floor), number, ...(adjusting ? USUAL_FLOORS : [])])].sort((a, b) => a - b);
  const tabs = floors.length > 1 && <Segments label={t.floorsLabel} all={floors.map(String)} names={Object.fromEntries(floors.map((f) => [f, t.short(f)]))} value={String(number)} onChange={(f) => open(Number(f))} />;
  const places = store.all("place", property);
  const spots = byName(floor.spots.map((s) => ({ ...s, id: s.thing.id, name: s.thing.name })), words.locale);
  return (
    <Screen
      title={building.name}
      back={above(placeUrl(building), "/p/:property/places/:id", "/p/:property/things/:id")}
      beside={plot.buildings.length > 0 && <PropertyMap property={property} plot={plot} selected={id} />}
    >
      <p class="way">{[t.title, measures(plan)].filter((part) => part).join(" · ")}</p>
      {tabs}
      {adjusting ? (
        <Adjust key={number} plan={plan} floor={floor} onDone={() => open(number, false)} />
      ) : (
        <>
          <div class="first">{hasPlan(plan) ? <FloorPlan plan={plan} floor={floor} number={(thing) => spots.findIndex((s) => s.id === thing.id) + 1} /> : <p class="lead">{t.none}</p>}</div>
          {spots.length > 0 && <h2>{t.onFloor}</h2>}
          <ul class="rows">
            {spots.map(({ thing }, i) => (
              <li key={thing.id}>
                <Link href={thingUrl(thing)} class="row-link">
                  <span class="number">{i + 1}</span>
                  <span>
                    {thing.name}
                    <small>{[places.find((p) => p.id === thing.place && p.id !== id)?.name, [thing.make, thing.model].filter((part) => part).join(" ")].filter((part) => part).join(" · ")}</small>
                  </span>
                  <Icon name="next" />
                </Link>
              </li>
            ))}
          </ul>
          {canEdit && (
            <button type="button" class={hasPlan(plan) ? "wide below" : "primary wide"} onClick={() => open(number, true)}>
              {hasPlan(plan) ? t.adjust : t.start}
            </button>
          )}
          {canEdit && !hasPlan(plan) && <AskAssistant />}
        </>
      )}
    </Screen>
  );
}

/** Moves walls, doors, stairs and things, and puts what isn't there yet on the plan. */
function Adjust({ plan, floor, onDone }: { plan: BuildingPlan; floor: Floor; onDone: () => void }) {
  const store = useStore();
  const { toast } = useApp();
  const [chosen, setChosen] = useState<Chosen>();
  const t = words.plan;
  const { building } = plan;
  const { scope } = building;
  const places = store.all("place", scope);
  const rooms = placesInBuilding(places, building);
  const drawn = (place: Place) => !!roomOf(place);
  const ids = new Set([building.id, ...rooms.map((r) => r.id)]);
  const things = store.all("thing", scope).filter((thing) => ids.has(thing.place ?? "") && !spotOf(places, thing));
  const mistakes = mistakesOn(plan, floor, places);

  const saveRooms = (changed: { id: string; points: Point[] }[]) =>
    store.batch(() => {
      for (const { id, points } of changed) {
        const row = store.get("place", id);
        if (row) store.update(row, { outline: writePoints(points), floor: floor.floor });
      }
    });
  const addRoom = (place: Place) => {
    saveRooms([{ id: place.id, points: freeBox(plan, floor) }]);
    setChosen({ type: "room", id: place.id });
  };
  const addThing = (id: string) => {
    const thing = store.get("thing", id);
    if (!thing) return;
    // In its room, if that's on this floor.
    const room = floor.rooms.find((r) => r.place.id === thing.place);
    const size = plan.size ?? { length: 4, width: 4 };
    const [x, y] = room ? middleOf(room.points) : [size.length / 2, size.width / 2];
    store.update(thing, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, floor: floor.floor, spotIn: building.id });
    setChosen({ type: "thing", id });
  };
  const addOpening = (kind: OpeningKind) => {
    const room = floor.rooms[0];
    const box = room && spanOf(room.points);
    // In a wall, where a door is more likely than in the middle of a room.
    const [x, y] = box ? (kind === "stairs" ? middleOf(room.points) : [(box.x0 + box.x1) / 2, box.y1]) : [1, 1];
    const id = store.create("opening", scope, { place: building.id, kind, x, y, width: USUAL_OPENING[kind].width, turned: 0, floor: floor.floor, createdAt: Date.now(), ...(kind === "stairs" && { length: 2.5 }) });
    setChosen({ type: "opening", id });
  };
  const room = chosen?.type === "room" ? floor.rooms.find((r) => r.place.id === chosen.id) : undefined;
  const spot = chosen?.type === "thing" ? floor.spots.find((s) => s.thing.id === chosen.id) : undefined;
  const opening = chosen?.type === "opening" ? floor.openings.find((o) => o.id === chosen.id) : undefined;
  const openingRow = opening && store.get("opening", opening.id);
  const box = room && spanOf(room.points)!;
  // Only for a room that's a box along the walls. Others are changed by their corners.
  const isBox = room?.points.length === 4 && box && room.points.every(([x, y]) => (x === box.x0 || x === box.x1) && (y === box.y0 || y === box.y1));
  const resize = (length: number, width: number) =>
    room && box && saveRooms([{ id: room.place.id, points: room.points.map(([x, y]): Point => [x === box.x0 ? x : box.x0 + length, y === box.y0 ? y : box.y0 + width]) }]);

  return (
    <>
      <div class="first">
        <FloorPlan
          plan={plan}
          floor={floor}
          change={{
            chosen,
            onChoose: setChosen,
            onRooms: saveRooms,
            onOpening: (o, [x, y]) => {
              const row = store.get("opening", o.id);
              if (row) store.update(row, { x, y });
              setChosen({ type: "opening", id: o.id });
            },
            onThing: (thing, [x, y]) => {
              // A thing that's put in another room is in that room.
              const into = floor.rooms.filter((r) => isInside(r.points, [x, y])).toSorted((a, b) => places.indexOf(b.place) - places.indexOf(a.place))[0];
              const from = floor.rooms.find((r) => r.place.id === thing.place);
              store.update(thing, { x, y, ...(into && from && !isInside(from.points, [x, y]) && { place: into.place.id }) });
              setChosen({ type: "thing", id: thing.id });
            },
          }}
        />
      </div>
      <p class="lead under">{t.drag}</p>
      {mistakes.map((m) => (
        <p key={`${m.kind}${m.room.place.id}`} class="error">
          {m.kind === "overlap" ? t.overlap(m.room.place.name, m.other.place.name) : m.kind === "outside" ? t.outside(m.room.place.name, amount(m.by)) : t.tangled(m.room.place.name)}
        </p>
      ))}
      {room && box && (
        <section class="chosen">
          <h3>{room.place.name}</h3>
          {isBox && (
            <div class="even-fields">
              <Measure key={`${room.place.id}l`} label={t.across} value={box.x1 - box.x0} limits={[0.3, 200]} onChange={(length) => resize(length, box.y1 - box.y0)} />
              <Measure key={`${room.place.id}w`} label={t.deep} value={box.y1 - box.y0} limits={[0.3, 200]} onChange={(width) => resize(box.x1 - box.x0, width)} />
            </div>
          )}
          <div class="buttons more">
            <button
              type="button"
              onClick={() => {
                // In the middle of the longest wall, to drag from there.
                const walls = room.points.map((p, i) => ({ i, p, q: room.points[(i + 1) % room.points.length]! }));
                const { i, p, q } = walls.toSorted((a, b) => Math.hypot(b.p[0] - b.q[0], b.p[1] - b.q[1]) - Math.hypot(a.p[0] - a.q[0], a.p[1] - a.q[1]))[0]!;
                saveRooms([{ id: room.place.id, points: room.points.toSpliced(i + 1, 0, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]) }]);
                setChosen({ type: "room", id: room.place.id, corner: i + 1 });
              }}
            >
              {t.newCorner}
            </button>
            {chosen?.corner !== undefined && room.points.length > 3 && (
              <button
                type="button"
                onClick={() => {
                  saveRooms([{ id: room.place.id, points: room.points.toSpliced(chosen.corner!, 1) }]);
                  setChosen({ type: "room", id: room.place.id });
                }}
              >
                {words.map.removeCorner}
              </button>
            )}
            <button
              type="button"
              class="danger"
              onClick={() => {
                const was = room.place.outline;
                store.update(room.place, { outline: "" });
                toast({ text: t.off(room.place.name), action: { label: words.undo, run: () => store.update(store.get("place", room.place.id) ?? room.place, { outline: was }) } });
              }}
            >
              {t.takeOff}
            </button>
          </div>
        </section>
      )}
      {spot && (
        <section class="chosen">
          <h3>{spot.thing.name}</h3>
          <div class="buttons more">
            <button
              type="button"
              class="danger"
              onClick={() => {
                const { x, y, floor, spotIn } = spot.thing;
                store.update(spot.thing, NO_SPOT);
                toast({ text: t.off(spot.thing.name), action: { label: words.undo, run: () => store.update(store.get("thing", spot.thing.id) ?? spot.thing, { x, y, floor, spotIn }) } });
              }}
            >
              {t.takeOff}
            </button>
          </div>
        </section>
      )}
      {opening && openingRow && (
        <section class="chosen">
          <h3>{words.shape.kinds[opening.kind]}</h3>
          <div class="even-fields">
            <Measure key={opening.id} label={words.shape.openingWidth} value={opening.width} limits={LIMITS.opening} onChange={(width) => store.update(openingRow, { width })} />
            {opening.kind === "stairs" && <Measure key={`${opening.id}l`} label={words.shape.length} value={opening.length} limits={LIMITS.opening} onChange={(length) => store.update(openingRow, { length })} />}
          </div>
          <div class="buttons more">
            <button type="button" onClick={() => store.update(openingRow, { turned: (((openingOf(openingRow, { length: 1, width: 1 })?.turned ?? 0) + 90) % 360 + 360) % 360 })}>
              {t.turn}
            </button>
            <button
              type="button"
              class="danger"
              onClick={() => {
                store.remove(openingRow);
                toast({ text: words.gone(words.shape.kinds[opening.kind]), action: { label: words.undo, run: () => store.restore(openingRow) } });
              }}
            >
              {words.shape.delete}
            </button>
          </div>
        </section>
      )}
      <Add title={t.roomsLeft} all={byName(rooms.filter((r) => !drawn(r)), words.locale)} onAdd={(id) => addRoom(store.get("place", id)!)} />
      <Add title={t.thingsLeft} all={byName(things, words.locale)} onAdd={addThing} />
      <Add title={t.between} all={INDOORS.map((kind) => ({ id: kind, name: words.shape.kinds[kind] }))} onAdd={(kind) => addOpening(kind as OpeningKind)} />
      <button type="button" class="primary wide below" onClick={onDone}>
        {words.map.done}
      </button>
    </>
  );
}

/** What can be put on the plan with a tap. */
function Add({ title, all, onAdd }: { title: string; all: { id: string; name: string }[]; onAdd: (id: string) => void }) {
  if (all.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <div class="chips">
        {all.map(({ id, name }) => (
          <button key={id} type="button" onClick={() => onAdd(id)}>
            <Icon name="plus" /> {name}
          </button>
        ))}
      </div>
    </section>
  );
}
