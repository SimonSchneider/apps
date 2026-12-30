# Adding data

Say an app needs recipe books that can be shared, with recipes in them.

1. Add the types to `Types` in the app's `internal/schema/schema.go`:

   ```go
   {Name: "book", Root: true, Fields: []Field{
   	{Name: "name", Kind: String, Max: 100},
   }},
   {Name: "recipe", Fields: []Field{
   	{Name: "title", Kind: String, Max: 200},
   	{Name: "servings", Kind: Number},
   }},
   ```

2. Run `make generate`. It writes `web/src/schema.gen.ts`, which nobody edits by hand.

That's all. There's no migration and no endpoint. The types now sync, merge, work offline, and follow the sharing of their scope. Use them in a screen:

```tsx
const store = useStore(); // renders again on every change

const book = store.createRoot("book", { name: "Weekdays" });
const id = store.create("recipe", book, { title: "Bean stew" });

const recipe = store.get("recipe", id); // undefined once deleted or unshared
store.all("recipe", book); // one book's recipes; without the book, all of them
if (recipe) {
  store.update(recipe, { servings: 4 }); // only name the fields that change
  store.remove(recipe);
  store.restore(recipe); // to undo that
}
store.batch(() => { … }); // many edits at once: all or nothing, and one render
store.can("editor", book); // whether to offer editing at all
```

A new root type also needs a place in the app's screens for sharing and invitations.

## Choosing types and fields

- **Root or not?** Make it a root type if people will share it by itself. Otherwise put it in the scope whose members should see it.
- **One field per thing people edit.** Fields merge separately, but within a field the last write wins, unless `Merge` in the schema says how to combine two changes. Give one to text that people write and would miss, and pass `store.update` the row that they saw. Anything list-like, such as ingredients, should be entities of its own, or two people's additions will overwrite each other.
- **At most one of something?** Then derive its id from what makes it unique, starting with the scope's id or a globally unique parent's, and write it with `store.put`. Two devices that create it offline end up with one entity instead of two. Ids can have at most 64 characters.
- **References** (`Ref`) are ids. The entity may be deleted, not have arrived yet, or be in a scope the user can't see, so always handle `undefined`.
- **Every field can be missing.** Then it has its default: `""`, `false` or `null`.
- **Never rename or remove a field or type, or change its kind.** Devices may hold offline edits from an older version, which would be rejected. Add a new field instead.

## Tests

- `make test` checks that the generated file is current.
- Sync itself is covered, so a new type doesn't need sync tests. Add a browser test in the app's `e2e` for the feature.
- If you change merging, add a case to `merge.json` or `conflicts.json` in `internal/platform/testdata`. The tests of the web app and those in `tests/server` both run it, as merging is written in TypeScript and in Go.
