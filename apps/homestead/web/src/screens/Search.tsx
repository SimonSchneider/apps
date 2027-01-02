import { useEffect, useRef, useState } from "preact/hooks";
import type { Part } from "platform/search.ts";
import { cameBack, keep, kept, Link } from "platform/ui/router.tsx";
import { isManual, pagesOf, type Manual, type Page } from "../manuals.ts";
import { keepWords } from "../read-manual.ts";
import { search, type Hit, type Kind } from "../search.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { manualUrl } from "../ui/manuals.tsx";
import { contactUrl, entryUrl, guideUrl, placeUrl, taskUrl, thingUrl } from "../ui/parts.tsx";
import { Icon, Screen, type IconName } from "../ui/widgets.tsx";
import { day, words } from "../words.ts";
import { Missing } from "./Missing.tsx";

const ICONS: Record<Hit["open"]["kind"], IconName> = { place: "place", thing: "thing", guide: "guide", task: "upkeep", record: "check", contact: "person", manual: "manual" };

function urlOf(scope: string, { kind, id, page }: Hit["open"]): string {
  const row = { id, scope };
  if (kind === "manual") return manualUrl(row) + (page ? `?page=${page}` : "");
  return { place: placeUrl, thing: thingUrl, guide: guideUrl, task: taskUrl, record: entryUrl, contact: contactUrl }[kind](row);
}

/**
 * What the manuals say, for those whose text is on this device. Those without
 * a text yet get one read here, one after the other, by whoever may change
 * the property. Returns how many are still to be read.
 */
function usePages(scope: string, manuals: Manual[]): { pages: ReadonlyMap<string, readonly Page[]>; unread: number } {
  const store = useStore();
  const { uploads } = useApp();
  const [pages, setPages] = useState<ReadonlyMap<string, readonly Page[]>>(new Map());
  /** Counts up when a file arrives, to read those that weren't on the device. */
  const [arrived, setArrived] = useState(0);
  const texts = manuals.map((manual) => `${manual.id} ${manual.words}`).join();
  const unread = manuals.filter((manual) => !manual.words);
  const canRead = store.can("editor", scope);
  useEffect(() => uploads.subscribe(() => setArrived((n) => n + 1)), [uploads]);
  useEffect(() => {
    let here = true;
    void (async () => {
      const read = new Map<string, readonly Page[]>();
      for (const manual of manuals) {
        const its = await pagesOf(uploads, manual);
        if (its) read.set(manual.id, its);
      }
      if (here) setPages(read);
    })();
    return () => {
      here = false;
    };
  }, [texts, arrived, uploads]);
  useEffect(() => {
    if (!canRead) return;
    let here = true;
    void (async () => {
      for (const manual of unread) if (here) await keepWords(store, uploads, manual);
    })();
    return () => {
      here = false;
    };
    // Again when a file arrives: the manual itself may not have been on this device.
  }, [unread.map((manual) => manual.id).join(), canRead, arrived]);
  return { pages, unread: canRead ? unread.length : 0 };
}

const Marked = ({ parts }: { parts: Part[] }) => <>{parts.map((part) => (part.found ? <mark>{part.text}</mark> : part.text))}</>;

/** Search: what on the property has the words that someone types. */
export function Search({ id }: { id: string }) {
  const store = useStore();
  // Coming back from something that was found, the search is as it was left.
  const [query, setQuery] = useState(() => (typeof kept() === "string" ? (kept() as string) : ""));
  const field = useRef<HTMLInputElement>(null);
  const { pages, unread } = usePages(id, store.all("file", id).filter(isManual));
  useEffect(() => {
    // The keyboard is for a new search, not in the way of one that's come back to.
    if (!cameBack()) field.current?.focus();
  }, []);
  const property = store.get("property", id);
  if (!property) return <Missing thing />;
  const t = words.search;
  const titles: Record<Kind, string> = {
    place: words.property.places,
    thing: words.place.things,
    fact: words.facts.title,
    guide: words.guides.title,
    task: words.upkeep.title,
    record: words.log.title,
    contact: words.contacts.title,
    manual: words.manuals.title,
  };
  const found = search(store, id, query, pages, words.locale);
  const asked = query.trim().length > 0;
  return (
    <Screen title={t.title} back={`/p/${id}`}>
      <input
        ref={field}
        type="search"
        class="search"
        aria-label={t.label(property.name)}
        placeholder={t.label(property.name)}
        value={query}
        autocomplete="off"
        enterKeyHint="search"
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          keep(e.currentTarget.value);
        }}
      />
      {!asked && <p class="lead">{t.hint}</p>}
      {asked && found.length === 0 && <p class="lead">{t.nothing}</p>}
      {unread > 0 && <p class="lead">{t.reading(unread)}</p>}
      {found.map(({ kind, hits, more }) => (
        <section key={kind}>
          <h2>{titles[kind]}</h2>
          <ul class="rows found">
            {hits.map((hit) => {
              const detail = [hit.where, hit.day && day(hit.day), hit.page && t.page(hit.page)].filter((part) => !!part).join(" · ");
              return (
                <li key={`${hit.id} ${hit.page ?? ""}`}>
                  <Link href={urlOf(id, hit.open)} class="row-link">
                    <span class="tile">
                      <Icon name={ICONS[hit.open.kind]} />
                    </span>
                    <span>
                      <Marked parts={hit.title.length > 0 ? hit.title : [{ text: words.manuals.untitled, found: false }]} />
                      {detail && <small>{detail}</small>}
                      {hit.says && (
                        <small class="says">
                          <Marked parts={hit.says} />
                        </small>
                      )}
                      {hit.morePages && <small>{t.morePages(hit.morePages)}</small>}
                    </span>
                    <Icon name="next" />
                  </Link>
                </li>
              );
            })}
          </ul>
          {more > 0 && <p class="lead">{t.more(more)}</p>}
        </section>
      ))}
    </Screen>
  );
}
