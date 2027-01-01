import { useEffect, useState } from "preact/hooks";
import { api, errorMessage, type Sharing as SharingInfo } from "../api.ts";
import { categories, shops } from "../lists.ts";
import { maxLength } from "../schema.ts";
import { app } from "platform/app.ts";
import type { Row, Store } from "platform/sync/store.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { NameField } from "platform/ui/fields.tsx";
import { Leave, People, type Leaving } from "platform/ui/people.tsx";
import { useSharing } from "platform/ui/sharing.ts";
import { goBack, Link } from "platform/ui/router.tsx";
import { Confirm, count, Icon, Screen, Sheet } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";

/** Settings and access of any root entity. */
export function Sharing(props: { id: string }) {
  const store = useStore();
  const root = store.get("list", props.id) ?? store.get("book", props.id) ?? store.get("plan", props.id) ?? store.get("household", props.id);
  if (!root) return <Missing what="page" back="/" />;
  return <SharingOf key={root.id} root={root} />;
}

function SharingOf({ root }: { root: Row<"list"> | Row<"book"> | Row<"plan"> | Row<"household"> }) {
  const store = useStore();
  const { user, status } = useApp();
  const sharing = useSharing<SharingInfo>(root.id, store, status);
  const { info, load } = sharing;
  const [confirming, setConfirming] = useState(false);

  const isHousehold = root.type === "household";
  // A household has no other screen, so this one is called what it is. The others are settings of something that has.
  const { noun, title, back, home } = {
    household: { noun: "household", title: root.name, back: "/households", home: "/households" },
    list: { noun: "list", title: "List settings", back: `/lists/${root.id}`, home: "/" },
    book: { noun: "recipe book", title: "Book settings", back: `/books/${root.id}`, home: "/recipes" },
    plan: { noun: "meal plan", title: "Plan settings", back: "/plan", home: "/plan" },
  }[root.type];
  const isOwner = store.can("owner", root.id);
  const scope = store.scope(root.id)!;

  /** What the household would keep using, or lose, if the user left it. */
  const lent = isHousehold ? sharedByMe(store, root.id) : [];
  const mine = store.all("household").sort((a, b) => a.name.localeCompare(b.name));
  // Also those the user isn't in, or has left: they have access all the same.
  const others = info?.households.filter((h) => !mine.some((m) => m.id === h.id)) ?? [];
  return (
    <Screen title={title} back={back}>
      <NameField
        label="Name"
        value={root.name}
        maxLength={maxLength[root.type].name}
        disabled={!store.can("editor", root.id)}
        onSave={(name) => store.update(root as Row<"list">, { name })}
      />

      {root.type === "list" && (
        <ul class="rows">
          <li>
            <Link href={`/lists/${root.id}/stores`} class="row-link">
              <span>
                Stores
                <small>
                  {shops(store, root.id)
                    .map((s) => s.name)
                    .join(", ") || "None yet"}
                </small>
              </span>
              <Icon name="next" />
            </Link>
          </li>
          <li>
            <Link href={`/lists/${root.id}/categories`} class="row-link">
              <span>
                Categories
                <small>{count(categories(store, root.id).length, "section")} in the order you choose</small>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        </ul>
      )}

      <People sharing={sharing} name={root.name} user={user.id} />

      {isHousehold && <SharedWith household={root.id} disabled={!info} />}

      {!isHousehold && isOwner && mine.length + others.length > 0 && (
        <>
          <h2>Households</h2>
          <ul class="rows">
            {mine.map((h) => (
              <ShareSwitch key={h.id} name={`Everyone in ${h.name}`} scope={root.id} household={h.id} on={scope.households.includes(h.id)} disabled={!info} onChanged={load} />
            ))}
            {others.map((h) => (
              <ShareSwitch key={h.id} name={`Everyone in ${h.name}`} hint="You aren’t in this household" scope={root.id} household={h.id} on={true} disabled={false} onChanged={load} />
            ))}
          </ul>
        </>
      )}
      {!isHousehold && !isOwner && info && info.households.length > 0 && (
        <>
          <h2>Households</h2>
          <ul class="rows">
            {info.households.map((h) => (
              <li key={h.id}>
                <span>Everyone in {h.name}</span>
                <span class="hint">{app.texts.people!.roles[h.role]}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div class="danger-zone">
        <Leave sharing={sharing} name={root.name} user={user.id} to={home} ask={lent.length > 0 ? (leaving) => <LeaveHousehold household={root} lent={lent} {...leaving} /> : undefined} />
        {isOwner && (
          <button type="button" class="danger wide" onClick={() => setConfirming(true)}>
            Delete the {noun}
          </button>
        )}
      </div>
      {confirming && (
        <Confirm
          title={`Delete ${root.name}?`}
          text={
            isHousehold
              ? "Its members lose access to everything shared with the household. This can’t be undone."
              : root.type === "book"
                ? "The book and all its recipes disappear for everyone who uses it. This can’t be undone."
                : root.type === "plan"
                  ? "The calendar, the queue and the record of what you cooked disappear for everyone who uses it. This can’t be undone."
                  : "It disappears for everyone who uses it. This can’t be undone."
          }
          action="Delete"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            store.remove(root);
            // Back, as by the arrow. A household was opened from the others. The rest from their own screen,
            // which is gone as well, so the place above takes its turn.
            goBack(home, isHousehold ? undefined : home);
          }}
        />
      )}
    </Screen>
  );
}

/** Before leaving a household that uses things of the user's: whether it keeps them. If taking them away fails, the user is still in it. */
function LeaveHousehold({ household, lent, leave, close }: Leaving & { household: { id: string; name: string }; lent: { id: string; name: string; type: keyof typeof kinds }[] }) {
  const unshare = async () => {
    for (const { id } of lent) await api.unshareWithHousehold(id, household.id);
  };
  return (
    <Sheet title={`Leave ${household.name}?`} onClose={close}>
      <p>You need a new invitation to come back. The household uses these things of yours:</p>
      <ul class="rows">
        {lent.map((e) => (
          <li key={e.id}>
            <span>
              {e.name}
              <small>{kinds[e.type]}</small>
            </span>
          </li>
        ))}
      </ul>
      <div class="choices leaving">
        <button type="button" class="wide" onClick={() => leave()}>
          Leave and keep sharing them
        </button>
        <button type="button" class="wide" onClick={() => leave(unshare)}>
          Leave and stop sharing them
        </button>
        <button type="button" class="wide" onClick={close}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}

/** Gives a household access to something, or takes it away. */
function ShareSwitch(props: { name: string; hint?: string; scope: string; household: string; on: boolean; disabled: boolean; onChanged?: () => Promise<unknown> }) {
  const { toast } = useApp();
  const { scope, household, on } = props;
  // What people flipped it to, until the server's answer has come through.
  const [flipped, setFlipped] = useState<boolean>();
  useEffect(() => setFlipped(undefined), [on]);
  const flip = async (to: boolean) => {
    setFlipped(to);
    try {
      await (to ? api.shareWithHousehold(scope, household, "editor") : api.unshareWithHousehold(scope, household));
      await props.onChanged?.();
    } catch (err) {
      setFlipped(undefined);
      toast({ text: errorMessage(err) });
    }
  };
  return (
    <li>
      <label class="switch">
        <span>
          {props.name}
          {props.hint && <small>{props.hint}</small>}
        </span>
        <input type="checkbox" checked={flipped ?? on} disabled={props.disabled} onChange={(e) => void flip(e.currentTarget.checked)} />
      </label>
    </li>
  );
}

const kinds = { list: "Shopping list", book: "Recipe book", plan: "Meal plan" } as const;
const everything = (store: Store) =>
  (Object.keys(kinds) as (keyof typeof kinds)[]).flatMap((type) => store.all(type).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)));
const isShared = (store: Store, scope: string, household: string) => store.scope(scope)?.households.includes(household) ?? false;
const sharedByMe = (store: Store, household: string) => everything(store).filter((e) => store.can("owner", e.id) && isShared(store, e.id, household));

/** What a household can use, and what the user could let it use. */
function SharedWith(props: { household: string; disabled: boolean }) {
  const store = useStore();
  const rows = everything(store).filter((e) => store.can("owner", e.id) || isShared(store, e.id, props.household));
  if (rows.length === 0) return null;
  return (
    <>
      <h2>What everyone here can use</h2>
      <ul class="rows">
        {rows.map((e) =>
          store.can("owner", e.id) ? (
            <ShareSwitch
              key={e.id}
              name={e.name}
              hint={kinds[e.type]}
              scope={e.id}
              household={props.household}
              on={isShared(store, e.id, props.household)}
              // The server has to know about it first.
              disabled={props.disabled || store.scope(e.id)?.cursor === 0}
            />
          ) : (
            <li key={e.id}>
              <span>
                {e.name}
                <small>{kinds[e.type]}</small>
              </span>
              <span class="hint">Shared</span>
            </li>
          ),
        )}
      </ul>
    </>
  );
}
