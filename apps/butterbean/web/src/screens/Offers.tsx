import { useEffect, useState } from "preact/hooks";
import { builtIn, departmentCategory, guessCategory, type BuiltIn } from "../guess.ts";
import * as lists from "../lists.ts";
import { OfferIndex } from "../offers/match.ts";
import type { Offer } from "../offers/offers.ts";
import type { Row } from "platform/sync/store.ts";
import { useApp, useOffers, useStore } from "../ui/context.tsx";
import { OfferPicture } from "../ui/offer-picture.tsx";
import { Icon, Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";
import { above } from "platform/ui/router.tsx";

/** Whether the server has yet to read this store's offers. Asks again for a minute, as it may be doing that right now. */
export function useWaiting(shop: Row<"shop"> | undefined): boolean {
  const { offers } = useApp();
  const waiting = !!shop?.branch && !offers.status(shop)?.fetchedAt;
  useEffect(() => {
    if (!shop || !waiting) return;
    let left = 6;
    const timer = setInterval(() => (left-- > 0 ? void offers.refresh([shop], 0) : clearInterval(timer)), 10_000);
    return () => clearInterval(timer);
  }, [waiting, shop?.branch]);
  return waiting;
}

/** What's on offer in one store. What's on the list comes first. */
export function Offers(props: { list: string; shop: string }) {
  const store = useStore();
  const offers = useOffers();
  const { toast } = useApp();
  const [search, setSearch] = useState("");
  const shop = store.get("shop", props.shop);
  const status = shop && offers.status(shop);
  const waiting = useWaiting(shop);

  if (!shop || shop.scope !== props.list || !shop.branch) return <Missing what="store" back={`/lists/${props.list}/stores`} />;
  const canEdit = store.can("editor", props.list);
  const all = offers.current(shop);
  const pictures = all.some((o) => o.image); // not every chain has them
  const open = lists.items(store, props.list).filter((i) => !i.checked);
  const listed = new Set(open.flatMap((i) => offers.index(shop).find(lists.meaning(store, i.name, props.list))));
  const forHere = open.filter((i) => lists.itemShops(store, i).some((s) => s.id === shop.id));
  const names = new Set(forHere.map((i) => lists.sameName(i.name)));
  const query = search.trim();
  const byName = new Set(query ? new OfferIndex(all).find(query) : []);
  const found = all.filter((o) => byName.has(o) || `${o.name} ${o.brand ?? ""}`.toLowerCase().includes(query.toLowerCase()));

  const groups = new Map<string, Offer[]>([["On your list", []], ...Object.values(builtIn).map((name): [string, Offer[]] => [name, []]), ["Other", []]]);
  for (const o of found) {
    const guess: BuiltIn | undefined = (o.category && departmentCategory(o.category)) || guessCategory(o.name);
    groups.get(listed.has(o) ? "On your list" : guess ? builtIn[guess] : "Other")!.push(o);
  }
  /** The line that an offer is for, if what it has is on the list already. */
  const lineFor = (o: Offer) => {
    if (!listed.has(o)) return undefined;
    const lines = open.filter((i) => offers.index(shop).find(lists.meaning(store, i.name, props.list)).includes(o));
    return lines.find((i) => lists.sameName(i.name) === lists.sameName(o.name)) ?? lines.find((i) => lists.itemShops(store, i).length === 0) ?? lines[0];
  };
  const taken = (o: Offer) => {
    const its = lists.toChosen(o, shop.id);
    return names.has(lists.sameName(o.name)) || forHere.some((i) => i.offerShop === shop.id && i.offerName === its.name && i.offerDeal === its.deal);
  };
  const add = (o: Offer) => {
    const had = new Set(open.map((i) => i.id));
    const { id } = lists.addItem(store, props.list, { name: o.name, shops: [shop.id], offer: lists.toChosen(o, shop.id) }); // the other stores don't have it
    // A line of its own can go again. One that it joined stays as it is.
    const made = had.has(id) ? undefined : store.get("listItem", id);
    toast({ text: `Added ${o.name} for ${shop.name}`, action: made && !made.checked ? { label: "Undo", run: () => store.remove(made) } : undefined });
  };
  /** Buys what's on the list on this offer, instead of adding it once more. */
  const use = (o: Offer, line: Row<"listItem">) => {
    const undo = lists.chooseOffer(store, line, lists.toChosen(o, shop.id));
    toast({ text: `${line.name} is now only for ${shop.name}`, action: { label: "Undo", run: undo } });
  };
  return (
    <Screen title={`Offers at ${shop.name}`} back={above(`/lists/${props.list}`, "/lists/:id/stores/:shop", "/lists/:id/stores")}>
      {status?.failing && <p class="hint">The store’s website couldn’t be read last time, so these may not be complete.</p>}
      {all.length === 0 && (
        <p class="empty">
          {!status ? "The offers will show up here when you’re online." : waiting ? "The offers haven’t been read yet. They should be here within a day." : "No current offers."}
        </p>
      )}
      {all.length > 0 && (
        <input
          type="search"
          class="search"
          value={search}
          placeholder="Search offers"
          aria-label="Search offers"
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
      )}
      {all.length > 0 && found.length === 0 && <p class="empty">Nothing matches.</p>}
      {[...groups].map(
        ([name, rows]) =>
          rows.length > 0 && (
            <section key={name}>
              <h2 class="group">{name}</h2>
              <ul class="offers" aria-label={name}>
                {rows.map((o) => (
                  <li key={o.id}>
                    {pictures && <OfferPicture image={o.image} />}
                    <div class="about">
                      <strong>{o.name}</strong>
                      <small>{[o.brand, o.size].filter(Boolean).join(" · ")}</small>
                      <span class="deal">{o.deal}</span>
                      <small>{[o.member && "Members only", o.limit, comparison(o), o.to && `Until ${lastDay(o.to)}`].filter(Boolean).join(" · ")}</small>
                    </div>
                    {canEdit && <Take offer={o} taken={taken(o)} line={lineFor(o)} onAdd={() => add(o)} onUse={(line) => use(o, line)} />}
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </Screen>
  );
}

/** Puts an offer on the list. What's there already is bought on it, and isn't added again. */
function Take(props: { offer: Offer; taken: boolean; line: Row<"listItem"> | undefined; onAdd: () => void; onUse: (line: Row<"listItem">) => void }) {
  const { offer, line } = props;
  if (props.taken) return <Icon name="check" />;
  if (line) {
    return (
      <button type="button" aria-label={`Use this offer for ${line.name}`} onClick={() => props.onUse(line)}>
        Use this
      </button>
    );
  }
  return (
    <button type="button" class="icon-button" aria-label={`Add ${offer.name}`} onClick={props.onAdd}>
      <Icon name="plus" />
    </button>
  );
}

function comparison(o: Offer): string | undefined {
  return o.compare && o.unit !== o.comparePer ? `${o.compare.toFixed(2).replace(".", ",")} kr/${o.comparePer}` : undefined;
}

export function lastDay(day: string): string {
  return new Date(`${day}T12:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}
