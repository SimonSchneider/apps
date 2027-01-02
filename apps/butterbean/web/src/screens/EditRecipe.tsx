import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { api } from "../api.ts";
import { toBlob } from "../photos/photos.ts";
import { parseServings } from "../recipes/ingredient.ts";
import { parseIngredientLines, parseStepLines, toText } from "../recipes/lines.ts";
import { cleanTags, createRecipe, moveRecipe, readRecipe, spellTag, updateRecipe, type FullRecipe, type RecipeContent } from "../recipes/recipes.ts";
import { maxLength } from "../schema.ts";
import { saveDraft, savedDraft, type RecipeDraft } from "../session.ts";
import { useApp, useStore } from "../ui/context.tsx";
import { Photo } from "../ui/photo.tsx";
import { above, goBack, navigate } from "platform/ui/router.tsx";
import { Screen } from "../ui/widgets.tsx";
import { Missing } from "./Missing.tsx";
import { NewShared } from "./NewShared.tsx";
import { TagField } from "./Tags.tsx";

export function NewRecipe() {
  return <RecipeForm title="New recipe" back={above("/recipes", "/books/:id")} book={new URLSearchParams(location.search).get("book") ?? undefined} draft={useDraft("new")} />;
}

export function EditRecipe(props: { id: string }) {
  const store = useStore();
  const draft = useDraft(props.id);
  const [read, setRead] = useState(() => readRecipe(store, props.id));
  // What the user starts from, which was earlier if they go on with what they left. Only their changes to it are saved.
  const first = draft.saved?.before ?? read;
  if (!first) {
    const loaded = readRecipe(store, props.id); // it may still be syncing
    if (loaded) setRead(loaded);
    return <Missing what="recipe" back="/recipes" />;
  }
  if (!store.get("recipe", props.id) || !store.can("editor", first.recipe.scope)) return <Missing what="recipe" back="/recipes" />;
  return <RecipeForm title="Edit recipe" back={`/recipes/${props.id}`} book={first.recipe.scope} before={first} draft={draft} />;
}

/** What the form of a recipe held when it was left without saving, which is kept on this device. */
export interface Draft {
  saved: RecipeDraft | undefined;
  /** Keeps what the form holds now, or nothing once that's saved or as it was. */
  keep: (draft: RecipeDraft | undefined) => void;
  /** Throws away what's kept, so that the form starts over. */
  discard: () => void;
}

/** @param name the id of a saved recipe, or what kind of new one it is */
export function useDraft(name: string): Draft {
  const { user, toast } = useApp();
  const [saved, setSaved] = useState(() => savedDraft(user.id, name));
  const set = (draft: RecipeDraft | undefined) => {
    saveDraft(user.id, name, draft);
    setSaved(draft);
  };
  return {
    saved,
    keep: (draft) => saveDraft(user.id, name, draft),
    discard: () => {
      const dropped = savedDraft(user.id, name); // with what was typed since
      set(undefined);
      if (dropped) toast({ text: "Discarded what wasn’t saved", action: { label: "Undo", run: () => set(dropped) } });
    },
  };
}

/** The recipe as text, the way it's edited. */
function toDraft(content: RecipeContent | undefined) {
  const f = content?.fields;
  return {
    title: f?.title ?? "",
    servings: [f?.servings, f?.servingsUnit || (f?.servings && (f.servings === 1 ? "serving" : "servings"))].filter(Boolean).join(" "),
    prep: f?.prepMinutes?.toString() ?? "",
    cook: f?.cookMinutes?.toString() ?? "",
    ingredients: toText(content?.ingredients ?? []),
    steps: toText(content?.steps ?? [], "steps"),
    tag: "", // one that is written but not added yet
    notes: f?.notes ?? "",
    sourceUrl: f?.sourceUrl ?? "",
  };
}

interface FormProps {
  title: string;
  back: string;
  book?: string | undefined;
  before?: FullRecipe;
  start?: RecipeContent | undefined;
  /** The address of a photo that may be the right one, to get right away and show. */
  suggestedPhoto?: string | undefined;
  notice?: ComponentChildren;
  draft: Draft;
}

/**
 * Edits a saved recipe, or a new one that may start from an import. What's typed
 * is kept on the device until it's saved, so leaving the form loses nothing.
 */
export function RecipeForm(props: FormProps) {
  // Starts over when what was kept is discarded, or brought back.
  return <Form key={props.draft.saved ? "kept" : "new"} {...props} />;
}

function Form(props: FormProps) {
  const store = useStore();
  const { photos, toast } = useApp();
  const { before } = props;
  const { saved } = props.draft;
  // What the form starts from. Only something else is worth keeping.
  const [clean, setClean] = useState(() => ({
    text: toDraft(before ? { ...before, fields: before.recipe, tags: before.tags.map((t) => t.name) } : props.start),
    tags: cleanTags(before ? before.tags.map((t) => t.name) : (props.start?.tags ?? [])),
    photo: before?.recipe.photo ?? "",
  }));
  const [photo, setPhoto] = useState(saved?.photo ?? clean.photo);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState(() => ({ ...clean.text, ...(saved?.text as Partial<typeof clean.text> | undefined) }));
  const [tags, setTags] = useState(saved?.tags ?? clean.tags);
  const [suggestion, setSuggestion] = useState<"loading" | "failed" | undefined>(props.suggestedPhoto ? "loading" : undefined);
  useEffect(() => {
    const url = props.suggestedPhoto;
    if (!url) return;
    void (async () => {
      try {
        const id = await photos.add(await (/^https?:/.test(url) ? api.importPhoto(url) : toBlob(url)));
        setPhoto((chosen) => chosen || id);
        setClean((c) => (c.photo ? c : { ...c, photo: id })); // they didn't choose it
        setSuggestion(undefined);
      } catch {
        setSuggestion("failed");
      }
    })();
  }, []);
  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    try {
      setPhoto(await photos.add(file));
    } catch {
      toast({ text: "Couldn’t use that photo. Try another one." });
    }
    setReading(false);
  };

  // A copied image can be pasted anywhere in the form. Text copied from some
  // programs comes with a picture of itself, which nobody means.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file || e.clipboardData?.getData("text/plain")) return;
      e.preventDefault();
      void choosePhoto(file);
    };
    addEventListener("paste", paste);
    return () => removeEventListener("paste", paste);
  }, []);
  const books = store
    .all("book")
    .filter((b) => store.can("editor", b.id))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const [chosen, setBook] = useState(saved ? saved.book : props.book);
  const [makingBook, setMakingBook] = useState(false);
  const among = (id: string | undefined) => books.find((b) => b.id === id)?.id ?? books[0]?.id;
  const book = among(chosen);
  const changed = photo !== clean.photo || book !== among(props.book) || JSON.stringify([draft, tags]) !== JSON.stringify([clean.text, clean.tags]);
  // At once, as the page may be gone the next moment.
  useLayoutEffect(() => {
    props.draft.keep(changed ? { text: draft, tags, photo, book, before, start: props.start } : undefined);
  }, [changed, draft, tags, photo, book]);
  if (!book) {
    return (
      <Screen title={props.title} back={props.back}>
        <div class="empty">
          <p>{props.start?.fields.title ? `“${props.start.fields.title}” needs a recipe book to go in.` : "Recipes go in a recipe book. Make your first one to start."}</p>
          <button type="button" class="primary" onClick={() => setMakingBook(true)}>
            New recipe book
          </button>
        </div>
        {makingBook && <NewShared type="book" title="New recipe book" action="Create book" name="Recipes" onClose={() => setMakingBook(false)} onCreated={setBook} />}
      </Screen>
    );
  }

  const field = (name: keyof typeof draft) => ({
    value: draft[name],
    onInput: (e: { currentTarget: { value: string } }) => {
      const { value } = e.currentTarget;
      setDraft((d) => ({ ...d, [name]: value }));
    },
  });
  const minutes = (text: string) => (Number(text) > 0 ? Math.round(Number(text)) : null);

  const save = () => {
    if (!draft.title.trim() || reading) return;
    const content: RecipeContent = {
      fields: {
        ...props.start?.fields,
        title: draft.title.trim(),
        ...parseServings(draft.servings),
        prepMinutes: minutes(draft.prep),
        cookMinutes: minutes(draft.cook),
        notes: draft.notes.trim(),
        sourceUrl: draft.sourceUrl.trim(),
        photo,
      },
      ingredients: before && draft.ingredients === toText(before.ingredients) ? before.ingredients : parseIngredientLines(draft.ingredients),
      steps: before && draft.steps === toText(before.steps, "steps") ? before.steps : parseStepLines(draft.steps),
      tags: [...tags, spellTag(store, draft.tag.trim())],
    };
    let id: string;
    if (before) {
      updateRecipe(store, before, content);
      id = before.recipe.id;
      const recipe = store.get("recipe", id);
      if (recipe && book !== recipe.scope) id = moveRecipe(store, recipe, book);
    } else {
      id = createRecipe(store, book, content);
      if (!photo && content.fields.photoUrl) void photos.import([{ recipe: id, urls: [content.fields.photoUrl] }]);
    }
    props.draft.keep(undefined);
    // Back to the recipe, which has another address if it was moved.
    if (before) goBack(`/recipes/${id}`, id === before.recipe.id ? undefined : `/recipes/${id}`);
    else navigate(`/recipes/${id}`, { replace: true });
  };

  return (
    <Screen
      title={props.title}
      back={props.back}
      saves
      action={
        <button type="submit" form="recipe" class="primary" disabled={reading}>
          Save
        </button>
      }
    >
      {props.notice && <p class="hint">{props.notice}</p>}
      {saved && (
        <p class="kept">
          <span>{before ? "Your changes from earlier aren’t saved yet." : "This is from earlier, and isn’t saved yet."}</span>
          <button type="button" onClick={props.draft.discard}>
            {before ? "Discard changes" : "Start over"}
          </button>
        </p>
      )}
      <form
        id="recipe"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label class="field">
          <span>Name</span>
          <input {...field("title")} maxLength={maxLength.recipe.title} required />
        </label>
        {books.length > 1 && (
          <label class="field">
            <span>Recipe book</span>
            <select value={book} onChange={(e) => setBook(e.currentTarget.value)}>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div class="field">
          <span>Photo</span>
          {photo && <Photo id={photo} class="photo" alt="The chosen photo" />}
          {!photo && !props.suggestedPhoto && props.start?.fields.photoUrl && <span>The one from the website is added when you save.</span>}
          {!photo && suggestion === "loading" && <span>Getting the photo from the page…</span>}
          {!photo && suggestion === "failed" && <span>Couldn’t get the photo from the page. Copy the photo there and paste it here, or save it and choose it.</span>}
          <div class="photo-buttons">
            <label class="button">
              {reading ? "Reading…" : photo ? "Change photo" : "Choose a photo"}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  void choosePhoto(e.currentTarget.files?.[0]);
                  e.currentTarget.value = ""; // so that the same one can be chosen again
                }}
              />
            </label>
            {photo && (
              <button type="button" onClick={() => setPhoto("")}>
                Remove photo
              </button>
            )}
          </div>
        </div>
        <label class="field">
          <span>Ingredients</span>
          <textarea {...field("ingredients")} rows={8} placeholder={"2 dl red lentils\n1 onion > finely chopped"} aria-describedby="ingredients-hint" />
        </label>
        <p class="hint" id="ingredients-hint">
          One per line. <code># Sauce</code> starts a part. <code>1 onion &gt; finely chopped</code> adds how to prepare it.
        </p>
        <label class="field">
          <span>Steps, one per line</span>
          <textarea {...field("steps")} rows={8} />
        </label>
        <div class="columns">
          <label class="field">
            <span>Makes</span>
            <input {...field("servings")} maxLength={100} placeholder="4 servings" />
          </label>
          <label class="field">
            <span>Prep, min</span>
            <input {...field("prep")} type="number" inputMode="numeric" min="0" max="100000" />
          </label>
          <label class="field">
            <span>Cooking, min</span>
            <input {...field("cook")} type="number" inputMode="numeric" min="0" max="100000" />
          </label>
        </div>
        <TagField tags={tags} text={draft.tag} onTags={setTags} onText={(tag) => setDraft((d) => ({ ...d, tag }))} />
        <label class="field">
          <span>Notes</span>
          <textarea {...field("notes")} rows={3} maxLength={maxLength.recipe.notes} />
        </label>
        <label class="field">
          <span>Web address</span>
          <input {...field("sourceUrl")} type="url" maxLength={maxLength.recipe.sourceUrl} />
        </label>
        <button type="submit" class="primary wide" disabled={reading}>
          Save recipe
        </button>
      </form>
    </Screen>
  );
}
