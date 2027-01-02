// The manuals and other papers of a place or a thing, which are PDFs.
import { useState } from "preact/hooks";
import type { Row } from "platform/sync/store.ts";
import { Link } from "platform/ui/router.tsx";
import { isManual, PDF } from "../manuals.ts";
import { inOrder } from "../places.ts";
import { keepWords } from "../read-manual.ts";
import { maxLength } from "../schema.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { Icon } from "./widgets.tsx";

/** The largest that the server takes, see server/app.ts. */
const LARGEST = 25 << 20;

export const manualUrl = (file: Pick<Row<"file">, "id" | "scope">): string => `/p/${file.scope}/manuals/${file.id}`;

/** The manuals of a place or a thing, and a way to add some. */
export function Manuals({ about, scope }: { about: string; scope: string }) {
  const store = useStore();
  const { uploads, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const t = words.manuals;
  const manuals = inOrder(store.all("file", scope).filter((file) => file.about === about && isManual(file)));
  const canEdit = store.can("editor", scope);
  if (manuals.length === 0 && !canEdit) return null;
  const add = async (chosen: File[]) => {
    setBusy(true);
    const added: string[] = [];
    try {
      for (const [i, file] of chosen.entries()) {
        // By what's in it, as the server does.
        if ((await file.slice(0, 5).text()) !== "%PDF-") toast({ text: t.notPdf });
        else if (file.size > LARGEST) toast({ text: t.tooLarge });
        else {
          const upload = await uploads.add(new Blob([file], { type: PDF }));
          // It's called what the file is, until someone says otherwise. In the order in which they were chosen.
          added.push(store.create("file", scope, { about, upload, name: file.name.replace(/\.pdf$/i, "").slice(0, maxLength.file.name), format: PDF, createdAt: Date.now() + i }));
        }
      }
    } catch {
      toast({ text: t.noRoom });
    } finally {
      setBusy(false);
    }
    // Their text is read for search, once all of them are kept.
    for (const id of added) {
      const manual = store.get("file", id);
      if (manual) await keepWords(store, uploads, manual);
    }
  };
  return (
    <section>
      <h2>{t.title}</h2>
      {manuals.length === 0 && <p class="lead">{t.text}</p>}
      <ul class="rows">
        {manuals.map((manual) => (
          <li key={manual.id}>
            <Link href={manualUrl(manual)} class="row-link">
              <span class="tile">
                <Icon name="manual" />
              </span>
              <span>{manual.name || t.untitled}</span>
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
      {canEdit && (
        <label class="button wide picker" aria-disabled={busy}>
          <Icon name="plus" /> {t.add}
          <input
            type="file"
            accept="application/pdf,.pdf"
            multiple
            disabled={busy}
            onChange={(e) => {
              const chosen = [...(e.currentTarget.files ?? [])];
              e.currentTarget.value = ""; // so that the same one can be chosen again
              if (chosen.length > 0) void add(chosen);
            }}
          />
        </label>
      )}
    </section>
  );
}
