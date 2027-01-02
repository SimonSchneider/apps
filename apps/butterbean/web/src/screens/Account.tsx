import { useState } from "preact/hooks";
import { Account as Shared, AccountRow } from "platform/ui/account.tsx";
import { useApp } from "../ui/context.tsx";
import { useWaitingPhotos } from "../ui/photo.tsx";
import { count, Credit } from "../ui/widgets.tsx";
import { AtHome } from "./AtHome.tsx";

export function Account() {
  const photos = useWaitingPhotos();
  const [atHome, setAtHome] = useState(false);
  const waiting = photos > 0 ? count(photos, "photo") : undefined;
  return (
    <Shared
      {...useApp()}
      back={null}
      waiting={waiting}
      rows={
        <>
          {waiting && (
            <li>
              <span>Photos</span>
              <span class="hint">{waiting} waiting</span>
            </li>
          )}
          <AccountRow onClick={() => setAtHome(true)} title="What’s at home" text="Staples you needn’t buy, and things to use up" />
          <AccountRow href="/account/ingredients" title="Skipped and replaced ingredients" text="What you always leave out or swap in recipes" />
          <AccountRow href="/account/move" title="Export and import" text="Take a household to another Butterbean, recipes and all" />
        </>
      }
    >
      <Credit />
      {atHome && <AtHome always onClose={() => setAtHome(false)} />}
    </Shared>
  );
}
