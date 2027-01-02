import { useState } from "preact/hooks";
import { above, Link } from "platform/ui/router.tsx";
import { byName, kindOf } from "../places.ts";
import { buildingOf, NO_SPOT, spotOf } from "../plans.ts";
import { maxLength } from "../schema.ts";
import { plotOf } from "../plot.ts";
import { fewest, GROUND_KINDS, GROUNDS, groundOf, LIMITS, writePoints, type GroundKind, type GroundShape, type Point } from "../shapes.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { outdoorSpots, PropertyMap, usePlot } from "../ui/map.tsx";
import { Choice, Measure } from "../ui/measures.tsx";
import { PlaceChoice, placeUrl, thingUrl } from "../ui/parts.tsx";
import { plotBox, PlotPlan, squareOf } from "../ui/plan.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { words } from "../words.ts";
import { Missing } from "./Missing.tsx";
import { ShapeRow } from "./Shape.tsx";

/** Where everything on the map is, from above, to move it and add to it. */
export function Map({ id }: { id: string }) {
  const store = useStore();
  const { toast } = useApp();
  const [selected, setSelected] = useState<string>();
  const [corner, setCorner] = useState<number>();
  const [adding, setAdding] = useState<{ kind: GroundKind; points: Point[] }>();
  const plot = usePlot(id, (property) => plotOf(store, property));
  const property = store.get("property", id);
  if (!property) return <Missing thing />;
  const t = words.map;
  if (!store.can("editor", id)) {
    return (
      <Screen title={t.title} back={above(`/p/${id}`, "/p/:property/things/:id")}>
        <PropertyMap property={id} plot={plot} />
      </Screen>
    );
  }
  const building = plot.buildings.find((b) => b.place.id === selected);
  const ground = plot.ground.find((g) => g.id === selected);
  const waiting = byName(store.all("place", id).filter((p) => kindOf(p) === "building" && !plot.buildings.some((b) => b.place.id === p.id)), words.locale);
  const places = store.all("place", id);
  const spots = outdoorSpots(store, id);
  const spot = spots.find((s) => s.thing.id === selected);
  const loose = byName(store.all("thing", id).filter((thing) => !spotOf(places, thing) && !buildingOf(places, places.find((p) => p.id === thing.place))), words.locale);
  const select = (next: string | undefined) => {
    setSelected(next);
    setCorner(undefined);
  };
  const save = (shape: GroundShape, points: Point[]) => {
    const row = store.get("ground", shape.id);
    const text = writePoints(points);
    if (row && text.length <= maxLength.ground.points) store.update(row, { points: text });
    setCorner(undefined);
  };
  const finish = () => {
    if (!adding) return;
    select(store.create("ground", id, { kind: adding.kind, points: writePoints(adding.points), createdAt: Date.now() }));
    setAdding(undefined);
  };
  return (
    <Screen title={t.adjust} back={above(`/p/${id}`, "/p/:property/things/:id")} beside={<PropertyMap property={id} plot={plot} />}>
      <PlotPlan
        plot={plot}
        selected={selected}
        onSelect={select}
        corner={corner}
        onCorner={setCorner}
        onMoveBuilding={(place, [x, y]) => {
          const row = store.get("place", place);
          if (row) store.update(row, { x, y });
          select(place);
        }}
        onMoveGround={save}
        spots={spots}
        onMoveThing={(thing, [x, y]) => {
          store.update(thing, { x, y });
          select(thing.id);
        }}
        onTap={adding && (([x, y]) => setAdding({ ...adding, points: [...adding.points, [Math.round(x * 10) / 10, Math.round(y * 10) / 10]] }))}
      >
        {(view) => {
          const points = adding?.points.map(view.at) ?? [];
          return (
            <g class="adding">
              {adding && GROUNDS[adding.kind].as !== "point" && <polyline points={[...points, ...(GROUNDS[adding.kind].as === "area" && points.length > 2 ? [points[0]!] : [])].map((p) => p.join(",")).join(" ")} />}
              {points.map(([cx, cy], i) => (
                <circle key={i} cx={cx} cy={cy} r={6} />
              ))}
            </g>
          );
        }}
      </PlotPlan>
      {adding ? (
        <>
          <p class="lead under">{t.tap[GROUNDS[adding.kind].as]}</p>
          <div class="buttons even">
            <button type="button" onClick={() => (adding.points.length > 0 ? setAdding({ ...adding, points: adding.points.slice(0, -1) }) : setAdding(undefined))}>
              {adding.points.length > 0 ? t.takeBack : words.cancel}
            </button>
            <button type="button" class="primary" disabled={adding.points.length < fewest(adding.kind)} onClick={finish}>
              {t.done}
            </button>
          </div>
        </>
      ) : (
        <p class="lead under">
          {t.drag} {t.square(squareOf(plotBox(plot, false, spots)))}
        </p>
      )}
      {building && !adding && (
        <ul class="rows">
          <ShapeRow place={building.place} title={building.place.name} />
        </ul>
      )}
      {ground && !adding && (
        <GroundFields
          key={ground.id}
          ground={ground}
          onRemoveCorner={corner !== undefined && ground.points.length > fewest(ground.kind) ? () => save(ground, ground.points.toSpliced(corner, 1)) : undefined}
          onDelete={() => {
            const row = store.get("ground", ground.id)!;
            store.remove(row);
            select(undefined);
            toast({ text: words.gone(ground.name || t.grounds[ground.kind]), action: { label: words.undo, run: () => store.restore(row) } });
          }}
        />
      )}
      {spot && !adding && (
        <section class="chosen">
          <h3>
            <Link href={thingUrl(spot.thing)}>{spot.thing.name}</Link>
          </h3>
          <div class="buttons more">
            <button
              type="button"
              class="danger"
              onClick={() => {
                const { x, y, spotIn } = spot.thing;
                store.update(spot.thing, NO_SPOT);
                toast({ text: words.shape.off(spot.thing.name), action: { label: words.undo, run: () => store.update(store.get("thing", spot.thing.id) ?? spot.thing, { x, y, spotIn }) } });
              }}
            >
              {words.shape.takeOff}
            </button>
          </div>
        </section>
      )}
      {!adding && (
        <>
          {waiting.length > 0 && (
            <>
              <h2>{t.notDrawn}</h2>
              <ul class="rows">
                {waiting.map((place) => (
                  <li key={place.id}>
                    <Link href={`${placeUrl(place)}/shape`} class="row-link">
                      <span class="tile">
                        <Icon name="building" />
                      </span>
                      <span>{place.name}</span>
                      <Icon name="next" />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
          {loose.length > 0 && (
            <>
              <h2>{t.thingsLeft}</h2>
              <div class="chips">
                {loose.map((thing) => (
                  <button
                    key={thing.id}
                    type="button"
                    onClick={() => {
                      const box = plotBox(plot, plot.buildings.length > 0);
                      store.update(thing, { x: Math.round((box.x0 + box.x1) / 2), y: Math.round(box.y1 - 3), floor: null, spotIn: null });
                      select(thing.id);
                      scrollTo({ top: 0 });
                    }}
                  >
                    <Icon name="plus" /> {thing.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <h2>{t.ground}</h2>
          {plot.ground.length === 0 && <p class="lead">{t.noGround}</p>}
          {plot.ground.length > 0 && (
            <div class="chips">
              {plot.ground.map((g) => (
                <button key={g.id} type="button" aria-pressed={g.id === selected} onClick={() => select(g.id === selected ? undefined : g.id)}>
                  {g.name || t.grounds[g.kind]}
                </button>
              ))}
            </div>
          )}
          <label class="field">
            <span>{t.add}</span>
            <select
              value=""
              onChange={(e) => {
                const kind = e.currentTarget.value as GroundKind;
                e.currentTarget.value = "";
                select(undefined);
                setAdding({ kind, points: [] });
                scrollTo({ top: 0 });
              }}
            >
              <option value="" disabled>
                {t.what}
              </option>
              {GROUND_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t.grounds[kind]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </Screen>
  );
}

/** What's chosen on the ground: what it is, how large, and what it opens. */
function GroundFields({ ground, onRemoveCorner, onDelete }: { ground: GroundShape; onRemoveCorner: (() => void) | undefined; onDelete: () => void }) {
  const store = useStore();
  const t = words.map;
  const row = store.get("ground", ground.id);
  const [name, setName] = useState(ground.name);
  if (!row || !groundOf(row)) return null;
  const { as } = GROUNDS[ground.kind];
  return (
    <section class="chosen">
      {/* Only kinds that are drawn the same way, as a tree's points make no lake. */}
      <Choice label={t.what} all={GROUND_KINDS.filter((kind) => GROUNDS[kind].as === as)} names={t.grounds} value={ground.kind} onChange={(kind) => store.update(row, { kind })} />
      {as !== "area" && <Measure label={as === "line" ? t.wide : t.tall} value={ground.size} limits={LIMITS.size} onChange={(size) => store.update(row, { size })} />}
      <label class="field">
        <span>{words.name}</span>
        <input value={name} placeholder={t.nameHint} maxLength={maxLength.ground.name} autocomplete="off" onInput={(e) => setName(e.currentTarget.value)} onBlur={() => name.trim() !== row.name && store.update(row, { name: name.trim() })} />
      </label>
      {as === "area" && <PlaceChoice label={t.opens} none={t.opensNothing} scope={row.scope} value={store.get("place", row.place ?? "") ? row.place : null} onChange={(place) => store.update(row, { place })} />}
      <div class="buttons">
        {onRemoveCorner && (
          <button type="button" onClick={onRemoveCorner}>
            {t.removeCorner}
          </button>
        )}
        <button type="button" class="danger" onClick={onDelete}>
          {t.delete}
        </button>
      </div>
    </section>
  );
}
