import { useState } from "preact/hooks";
import { errorMessage, loginUrl } from "../api.ts";
import { exportPlans, importPlans, readPlans } from "../plan/transfer.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Backups, useOffered } from "platform/ui/account.tsx";
import { Link, navigate } from "platform/ui/router.tsx";
import { saveJson } from "platform/ui/save.ts";
import { Confirm, count, Icon, Screen } from "../ui/widgets.tsx";

export function Account() {
  const { user, status, signOut, toast } = useApp();
  const waiting = useStore().unsyncedCount;
  const [confirming, setConfirming] = useState(false);
  const { passkeys, agents } = useOffered();
  if (!user || status === "local") {
    return (
      <Screen title="Konto" back="/">
        <p class="lead">Dina planer finns bara på den här enheten. Med ett konto synkas de till dina andra enheter, och du kan dela dem med andra.</p>
        <a class="button primary wide" href={loginUrl("/")}>
          Logga in
        </a>
        <InFile />
      </Screen>
    );
  }
  const leave = () => signOut().catch((err) => toast({ text: errorMessage(err) }));
  return (
    <Screen title="Konto" back="/">
      <ul class="rows">
        <li>
          <span>
            {user.name}
            {user.email && <small>{user.email}</small>}
          </span>
        </li>
        <li>
          <span>Synk</span>
          <span class="hint">
            {waiting > 0
              ? `${count(waiting, "ändring", "ändringar")} väntar`
              : { synced: "Allt är synkat", syncing: "Synkar…", offline: "Offline", signedOut: "Utloggad" }[status]}
          </span>
        </li>
        {passkeys && (
          <li>
            <Link href="/account/passkeys" class="row-link">
              <span>
                Nycklar
                <small>Logga in på andra enheter, eller ta bort en förlorad</small>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        )}
        {agents && (
          <li>
            <Link href="/account/assistants" class="row-link">
              <span>
                AI-assistenter
                <small>Låt till exempel Claude läsa och ändra planer</small>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        )}
      </ul>
      <InFile />
      <Backups />
      <button type="button" class="wide" onClick={() => (waiting > 0 ? setConfirming(true) : void leave())}>
        Logga ut
      </button>
      {confirming && (
        <Confirm
          title="Logga ut nu?"
          text={`${count(waiting, "ändring", "ändringar")} på den här enheten har inte nått servern än och går förlorade.`}
          action="Logga ut ändå"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void leave();
          }}
        />
      )}
    </Screen>
  );
}

/** Keeping plans in a file, and getting them back. */
function InFile() {
  const store = useStore();
  const { toast } = useApp();
  const save = () => saveJson(`parplan-${new Date().toLocaleDateString("sv-SE")}.json`, exportPlans(store));
  const read = async (file: File | undefined) => {
    if (!file) return;
    const saved = readPlans(await file.text().catch(() => ""));
    if (!saved) return toast({ text: "Filen är ingen säkerhetskopia från Parplan." });
    const plans = importPlans(store, saved);
    if (plans.length === 0) return toast({ text: "Det finns inga planer i filen." });
    navigate(plans.length === 1 ? `/plans/${plans[0]}` : "/plans");
    toast({ text: plans.length === 1 ? "Planen är inläst" : `${plans.length} planer är inlästa` });
  };
  return (
    <>
      <h2>Säkerhetskopia</h2>
      <p>Spara alla planer som du ser här i en fil. När du läser in den blir de nya planer som är dina egna, och de som redan finns ändras inte.</p>
      <div class="files">
        <button type="button" disabled={store.all("plan").length === 0} onClick={save}>
          Spara en fil
        </button>
        <label class="button">
          Läs in en fil
          <input
            type="file"
            onChange={(e) => {
              void read(e.currentTarget.files?.[0]);
              e.currentTarget.value = ""; // so that the same one can be chosen again
            }}
          />
        </label>
      </div>
    </>
  );
}
