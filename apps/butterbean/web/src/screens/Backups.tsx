import type { BackupToken } from "platform/api.ts";
import { useBackupTokens } from "platform/ui/backups.ts";
import { useState } from "preact/hooks";
import { errorMessage } from "../api.ts";
import { useApp } from "../ui/context.tsx";
import { Confirm, CopyLink } from "../ui/widgets.tsx";

/** Tokens that let programs download what the user can see. */
export function Backups() {
  const { toast } = useApp();
  const { tokens, made, failure, create, remove } = useBackupTokens((err) => toast({ text: errorMessage(err) }));
  const [removing, setRemoving] = useState<BackupToken>();
  const date = (ms: number) => new Date(ms).toLocaleDateString();
  return (
    <>
      <h2>Automatic backups</h2>
      <p>With a backup token, a program such as your home server can download everything you see here.</p>
      {failure && <p class="hint">{errorMessage(failure.err)}</p>}
      {tokens && tokens.length > 0 && (
        <ul class="rows" aria-label="Backup tokens">
          {tokens.map((t) => (
            <li key={t.id}>
              <span>
                Backup token
                <small>
                  Added {date(t.createdAt)}, {t.usedAt ? `last used ${date(t.usedAt)}` : "never used"}
                </small>
              </span>
              <button type="button" aria-label={`Remove the backup token from ${date(t.createdAt)}`} onClick={() => setRemoving(t)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {made ? (
        <>
          <CopyLink label="Backup token" what="token" text="Copy the token now, as it’s only shown once. Whoever has it can download your data, but not change anything." url={made} />
          <CopyLink label="Address for backups" what="address" text="The program downloads from this address." url={`${location.origin}/api/backup`} />
        </>
      ) : (
        <button type="button" class="wide" disabled={!tokens} onClick={create}>
          Create a backup token
        </button>
      )}
      {removing && (
        <Confirm
          title="Remove this backup token?"
          text="Whatever uses it can’t download your data anymore. Backups it already made stay."
          action="Remove"
          onClose={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            remove(removing);
          }}
        />
      )}
    </>
  );
}
