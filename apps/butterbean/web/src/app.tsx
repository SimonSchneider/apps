import { useMemo } from "preact/hooks";
import { openSession as openShared, useStatus, type Session as SharedSession } from "platform/session.ts";
import { Passkeys } from "platform/ui/account.tsx";
import { Invite } from "platform/ui/signin.tsx";
import { api, type User } from "./api.ts";
import { Photos } from "./photos/photos.ts";
import { PhotoStorage } from "./photos/storage.ts";
import { Account } from "./screens/Account.tsx";
import { Agents, Connect } from "./screens/Agents.tsx";
import { Categories } from "./screens/Categories.tsx";
import { Households } from "./screens/Households.tsx";
import { ImportAnyList } from "./screens/ImportAnyList.tsx";
import { ImportRecipe } from "./screens/ImportRecipe.tsx";
import { List } from "./screens/List.tsx";
import { Lists } from "./screens/Lists.tsx";
import { Missing } from "./screens/Missing.tsx";
import { Cook } from "./screens/Cook.tsx";
import { EditRecipe, NewRecipe } from "./screens/EditRecipe.tsx";
import { Plan } from "./screens/Plan.tsx";
import { Swipe } from "./screens/Swipe.tsx";
import { Recipe } from "./screens/Recipe.tsx";
import { Book, Recipes } from "./screens/Recipes.tsx";
import { Rules } from "./screens/Rules.tsx";
import { Sidebar } from "./screens/Sidebar.tsx";
import { Sharing } from "./screens/Sharing.tsx";
import { Shop, Shops } from "./screens/Shops.tsx";
import { Move } from "./screens/Move.tsx";
import { Offers } from "./offers/offers.ts";
import { RegularPrices } from "./offers/regular.ts";
import { Offers as OffersScreen } from "./screens/Offers.tsx";
import { namesToPrice } from "./recipes/cost.ts";
import { forgetPlaces } from "./session.ts";
import type { Store } from "platform/sync/store.ts";
import type { SyncStatus } from "platform/sync/syncer.ts";
import { AppContext, type App as AppValue } from "./ui/context.tsx";
import { Link, match, usePath } from "platform/ui/router.tsx";
import { showToast, Toasts } from "platform/ui/toast.tsx";
import { Icon } from "./ui/widgets.tsx";
import { useWide } from "./ui/wide.ts";

/** Besides what every app has: photos, offers and prices. */
export interface Session extends SharedSession {
  offers: Offers;
  regularPrices: RegularPrices;
  photos: Photos;
}

/** Opens the on-device data and starts syncing. Works offline. */
export async function openSession(user: User): Promise<Session> {
  const session = await openShared(user, {
    adopt: false,
    async forget(user) {
      forgetPlaces();
      photoStorage.close();
      await PhotoStorage.delete(user);
    },
  });
  const { storage, store } = session;
  const offers = await Offers.open(api, {
    loadOffers: async () => (await storage.saved("offers")) ?? {},
    saveOffers: (offers) => storage.save("offers", offers),
  });
  const regularPrices = await RegularPrices.open(api, {
    loadPrices: async () => (await storage.saved("prices3")) ?? {},
    savePrices: (prices) => storage.save("prices3", prices),
  });
  const photoStorage = await PhotoStorage.open(user.id);
  const photos = new Photos(store, photoStorage, api);
  session.onSynced = () => {
    // Recipes come before their photos, in both directions.
    if (document.visibilityState === "visible") void photos.sync();
    priceRecipes(store, regularPrices);
  };
  return Object.assign(session, { offers, regularPrices, photos });
}

let pricedAt = 0;

/** Has the server look up what the ingredients of all recipes cost, a bit every day, before anyone opens them. */
function priceRecipes(store: Store, regularPrices: RegularPrices): void {
  if (document.visibilityState !== "visible" || Date.now() - pricedAt < 3_600_000) return;
  const names = namesToPrice(store);
  if (names.length === 0) return;
  pricedAt = Date.now();
  void regularPrices.refresh(names);
}

export function App({ session }: { session: Session }) {
  const { user, store, offers, regularPrices, photos, signOut } = session;
  const status = useStatus(session) as SyncStatus; // there's always someone signed in
  const value = useMemo<AppValue>(() => ({ user: user!, store, offers, regularPrices, photos, status, toast: showToast, signOut }), [session, status]);
  return (
    <AppContext.Provider value={value}>
      <Screens onJoined={() => session.live!.request()} />
      <Toasts />
    </AppContext.Provider>
  );
}

function Screens(props: { onJoined: () => void }) {
  const path = usePath();
  const wide = useWide();
  // Nothing else to look at while cooking.
  const side = wide && !match("/recipes/:id/cook", path);
  return (
    <>
      {side && <Sidebar path={path} />}
      <CurrentScreen path={path} tabs={!wide} onJoined={props.onJoined} />
    </>
  );
}

function CurrentScreen(props: { path: string; tabs: boolean; onJoined: () => void }) {
  const { path } = props;
  let params: Record<string, string> | undefined;
  if ((params = match("/lists/:id", path))) return <List key={path} id={params["id"]!} />;
  if ((params = match("/lists/:id/categories", path))) return <Categories list={params["id"]!} />;
  if ((params = match("/lists/:id/stores", path))) return <Shops list={params["id"]!} />;
  if ((params = match("/lists/:id/stores/:shop/offers", path))) return <OffersScreen list={params["id"]!} shop={params["shop"]!} />;
  if ((params = match("/lists/:id/stores/:shop", path))) return <Shop key={path} list={params["id"]!} id={params["shop"]!} />;
  if (path === "/recipes/new") return <NewRecipe />;
  if (path === "/recipes/import") return <ImportRecipe />;
  if (path === "/recipes/anylist") return <ImportAnyList />;
  if ((params = match("/recipes/:id/edit", path))) return <EditRecipe key={path} id={params["id"]!} />;
  if ((params = match("/recipes/:id/cook", path))) return <Cook key={path} id={params["id"]!} />;
  if ((params = match("/recipes/:id", path))) return <Recipe key={path} id={params["id"]!} />;
  if ((params = match("/books/:id", path))) return <Book key={path} id={params["id"]!} />;
  if (path === "/plan/swipe") return <Swipe />;
  if (path === "/account/ingredients") return <Rules />;
  if (path === "/account/passkeys") return <Passkeys />;
  if (path === "/account/assistants") return <Agents />;
  if (path === "/connect") return <Connect />;
  if (path === "/account/move") return <Move />;
  if ((params = match("/sharing/:id", path))) return <Sharing key={path} id={params["id"]!} />;
  if ((params = match("/invite/:token", path))) return <Invite token={params["token"]!} onAccepted={props.onJoined} />;
  return (
    <>
      {path === "/" ? <Lists /> : path === "/recipes" ? <Recipes /> : path === "/plan" ? <Plan view="calendar" /> : path === "/plan/queue" ? <Plan view="queue" /> : path === "/households" ? <Households /> : path === "/account" ? <Account /> : <Missing what="page" back="/" />}
      {props.tabs && <Tabs path={path} />}
    </>
  );
}

function Tabs({ path }: { path: string }) {
  return (
    <nav class="tabs">
      <Tab href="/" path={path} icon="list" label="Lists" />
      <Tab href="/recipes" path={path} icon="recipe" label="Recipes" />
      <Tab href="/plan" path={path === "/plan/queue" ? "/plan" : path} icon="plan" label="Plan" />
      <Tab href="/households" path={path} icon="home" label="Households" />
      <Tab href="/account" path={path} icon="account" label="Account" />
    </nav>
  );
}

function Tab(props: { href: string; path: string; icon: "list" | "recipe" | "plan" | "home" | "account"; label: string }) {
  return (
    <Link href={props.href} aria-current={props.href === props.path ? "page" : undefined}>
      <Icon name={props.icon} />
      {props.label}
    </Link>
  );
}
