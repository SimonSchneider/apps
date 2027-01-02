import { Account as Shared } from "platform/ui/account.tsx";
import { useUploadCounts } from "platform/ui/photo.tsx";
import { useApp } from "../ui/context.tsx";
import { words } from "../words.ts";

/** What every app has, and whether this device has all photos. */
export function Account() {
  const app = useApp();
  const { waiting, missing } = useUploadCounts(app.uploads);
  const t = words.photos.account;
  const has = app.store.all("file").length > 0;
  return (
    <Shared
      {...app}
      waiting={waiting > 0 ? t.unsent(waiting) : undefined}
      rows={
        (has || waiting > 0) && (
          <li>
            <span>{t.title}</span>
            <span class="hint">{[waiting > 0 && t.toSend(waiting), missing > 0 && t.toFetch(missing)].filter((part) => !!part).join(" · ") || t.all}</span>
          </li>
        )
      }
    />
  );
}
