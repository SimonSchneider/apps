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
  const date = (ms: number) => new Date(ms).toLocaleDateString("sv-SE");
  return (
    <>
      <h2>Automatiska säkerhetskopior</h2>
      <p>Med en kod för säkerhetskopior kan ett program, till exempel på din hemserver, ladda ner alla planer som du ser här.</p>
      {failure && <p class="hint">{errorMessage(failure.err)}</p>}
      {tokens && tokens.length > 0 && (
        <ul class="rows" aria-label="Koder för säkerhetskopior">
          {tokens.map((t) => (
            <li key={t.id}>
              <span>
                Kod för säkerhetskopior
                <small>
                  Skapad {date(t.createdAt)}, {t.usedAt ? `användes senast ${date(t.usedAt)}` : "aldrig använd"}
                </small>
              </span>
              <button type="button" aria-label={`Ta bort koden från ${date(t.createdAt)}`} onClick={() => setRemoving(t)}>
                Ta bort
              </button>
            </li>
          ))}
        </ul>
      )}
      {made ? (
        <>
          <CopyLink label="Ny kod" what="code" text="Kopiera koden nu, för den visas bara en gång. Den som har den kan ladda ner dina planer, men inte ändra något." url={made} />
          <CopyLink label="Adress för säkerhetskopior" what="address" text="Programmet laddar ner från den här adressen." url={`${location.origin}/api/backup`} />
        </>
      ) : (
        <button type="button" class="wide" disabled={!tokens} onClick={create}>
          Skapa en kod
        </button>
      )}
      {removing && (
        <Confirm
          title="Ta bort koden?"
          text="Det som använder den kan inte ladda ner dina planer längre. Kopior som redan finns blir kvar."
          action="Ta bort"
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
