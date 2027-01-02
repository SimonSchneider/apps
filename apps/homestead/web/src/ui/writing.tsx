// Where a guide's text is written: a field for the Markdown, and buttons for
// what's awkward to type on a phone.
import { useEffect, useRef, useState } from "preact/hooks";
import { NotAPhoto } from "platform/uploads/photo.ts";
import { insert, insertLine, linkTo, mark, newLine, startLines, type Writing } from "platform/writing.ts";
import { addressOf, saveText, type Guide, type Linked } from "../guides.ts";
import { byName } from "../places.ts";
import { maxLength } from "../schema.ts";
import { words } from "../words.ts";
import { useApp, useStore } from "./context.tsx";
import { PDF } from "./manuals.tsx";
import { pathName } from "./parts.tsx";
import { keepPhoto } from "./photos.tsx";
import { Icon, Sheet, type IconName } from "./widgets.tsx";

/**
 * Changes a guide's text, from the guide as it was when they began. Leaving
 * the screen saves what's written, as people expect of a phone. Only Cancel
 * doesn't.
 */
export function GuideEditor({ from, onClose }: { from: Guide; onClose: () => void }) {
  const store = useStore();
  const { uploads, toast } = useApp();
  const [text, setText] = useState(from.text);
  const [linking, setLinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  /** The photos that were put in while writing, which are gone again if they aren't in the text in the end. */
  const added = useRef<string[]>([]);
  const written = useRef(text);
  written.current = text;
  const ended = useRef(false);
  const t = words.guides.writing;

  const end = (save: boolean) => {
    if (ended.current) return;
    ended.current = true;
    saveText(store, from, save ? written.current : from.text, added.current);
  };
  useEffect(() => () => end(true), []);

  /** Does what a button is for, to what's selected in the field, or what was. */
  const change = (how: (writing: Writing) => Writing | undefined, selected?: Pick<Writing, "start" | "end">): boolean => {
    const el = field.current!;
    const changed = how({ text: el.value, start: selected?.start ?? el.selectionStart, end: selected?.end ?? el.selectionEnd });
    if (!changed) return false;
    if (changed.text.length > maxLength.guide.text) {
      toast({ text: t.noRoom });
      return true;
    }
    el.value = changed.text;
    el.focus();
    el.setSelectionRange(changed.start, changed.end);
    setText(changed.text);
    return true;
  };

  // A link is written once the sheet that it was chosen in is gone. While it's open, the field can't take the focus,
  // and a field that's written to then takes no typing afterwards. It goes where the cursor was before the sheet,
  // which the field forgets.
  const selected = useRef<Pick<Writing, "start" | "end"> | undefined>(undefined);
  const picked = useRef<((writing: Writing) => Writing) | undefined>(undefined);
  useEffect(() => {
    if (!linking && picked.current) change(picked.current, selected.current);
    picked.current = undefined;
  }, [linking]);

  const addPhotos = async (chosen: Blob[]) => {
    setBusy(true);
    try {
      for (const photo of chosen) {
        const kept = await keepPhoto(uploads, photo);
        // They may have left meanwhile, and then there's no text to put it in.
        if (ended.current) return;
        const file = store.create("file", from.scope, { about: from.id, ...kept, createdAt: Date.now() });
        added.current.push(file);
        change((writing) => insertLine(writing, `![](${addressOf("file", file)})`));
      }
    } catch (err) {
      toast({ text: err instanceof NotAPhoto ? words.photos.notPhoto : words.photos.noRoom });
    } finally {
      setBusy(false);
    }
  };

  const tool = (label: string, shown: { icon: IconName } | { sign: string }, how: (writing: Writing) => Writing) => (
    // The field keeps the focus, so that a phone's keys stay up.
    <button type="button" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={() => change(how)}>
      {"icon" in shown ? <Icon name={shown.icon} /> : <span aria-hidden="true">{shown.sign}</span>}
    </button>
  );
  return (
    <form
      class="writing"
      onSubmit={(e) => {
        e.preventDefault();
        end(true);
        onClose();
      }}
    >
      {/* Above the field and not under it, where they'd be far away in a long text. */}
      <div class="above">
        <div class="buttons even">
          <button
            type="button"
            onClick={() => {
              end(false);
              onClose();
            }}
          >
            {words.cancel}
          </button>
          <button type="submit" class="primary">
            {words.save}
          </button>
        </div>
      <div class="tools" role="toolbar" aria-label={t.tools}>
        {tool(t.heading, { sign: "H" }, (writing) => startLines(writing, "## "))}
        {tool(t.bold, { sign: "B" }, (writing) => mark(writing, "**"))}
        {tool(t.list, { icon: "list" }, (writing) => startLines(writing, "- "))}
        {tool(t.boxes, { icon: "guide" }, (writing) => startLines(writing, "- [ ] "))}
        <button type="button" aria-label={t.link} title={t.link} onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            selected.current = { start: field.current!.selectionStart, end: field.current!.selectionEnd };
            setLinking(true);
          }}
        >
          <Icon name="link" />
        </button>
        <label class="button picker" aria-disabled={busy} title={t.photo}>
          <Icon name="camera" />
          <input
            type="file"
            accept="image/*"
            multiple
            aria-label={t.photo}
            disabled={busy}
            onChange={(e) => {
              const chosen = [...(e.currentTarget.files ?? [])];
              e.currentTarget.value = ""; // so that the same one can be chosen again
              if (chosen.length > 0) void addPhotos(chosen);
            }}
          />
        </label>
      </div>
      </div>
      <textarea
        ref={field}
        aria-label={t.text}
        placeholder={t.hint}
        rows={Math.max(10, text.split("\n").length + 2)}
        value={text}
        maxLength={maxLength.guide.text}
        onInput={(e) => setText(e.currentTarget.value)}
        onBeforeInput={(e) => {
          // Enter, also from a phone's keys.
          if ((e as InputEvent).inputType === "insertLineBreak" && change(newLine)) e.preventDefault();
        }}
      />
      <p class="hint">{t.help}</p>
      {linking && (
        <LinkSheet
          guide={from}
          onClose={() => setLinking(false)}
          onPick={(name, address) => {
            picked.current = (writing) => insert(writing, linkTo(writing.text.slice(writing.start, writing.end).trim() || name, address));
            setLinking(false);
          }}
        />
      )}
    </form>
  );
}

/** Everything on the property that a guide's text can link to, to choose from. */
function LinkSheet({ guide, onPick, onClose }: { guide: Guide; onPick: (name: string, address: string) => void; onClose: () => void }) {
  const store = useStore();
  const [search, setSearch] = useState("");
  const t = words.guides.writing;
  const { scope } = guide;
  const places = store.all("place", scope);
  const groups: { kind: Linked | "file"; title: string; icon: IconName; rows: { id: string; name: string }[] }[] = [
    { kind: "place", title: words.property.places, icon: "place", rows: places.map((place) => ({ id: place.id, name: pathName(places, place) })) },
    { kind: "thing", title: words.place.things, icon: "thing", rows: store.all("thing", scope) },
    { kind: "guide", title: words.guides.title, icon: "guide", rows: store.all("guide", scope).filter((other) => other.id !== guide.id) },
    { kind: "contact", title: words.contacts.title, icon: "person", rows: store.all("contact", scope) },
    { kind: "file", title: words.manuals.title, icon: "manual", rows: store.all("file", scope).filter((file) => file.format === PDF && file.name) },
  ];
  const wanted = search.trim().toLocaleLowerCase(words.locale);
  const found = groups.map((group) => ({ ...group, rows: byName(group.rows.filter((row) => row.name.toLocaleLowerCase(words.locale).includes(wanted)), words.locale) })).filter((group) => group.rows.length > 0);
  return (
    <Sheet title={t.linkTo} onClose={onClose}>
      <input type="search" aria-label={t.search} placeholder={t.search} value={search} autocomplete="off" enterKeyHint="search" onInput={(e) => setSearch(e.currentTarget.value)} />
      {found.length === 0 && <p class="lead">{t.nothing}</p>}
      {found.map((group) => (
        <section key={group.kind}>
          <h2>{group.title}</h2>
          <ul class="rows">
            {group.rows.map((row) => (
              <li key={row.id}>
                {/* By the name of what it is, and not of the place it's in. */}
                <button type="button" class="row-link" onClick={() => onPick(store.get(group.kind, row.id)?.name ?? row.name, addressOf(group.kind, row.id))}>
                  <span class="tile">
                    <Icon name={group.icon} />
                  </span>
                  <span>{row.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Sheet>
  );
}
