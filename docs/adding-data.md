# Adding data

Say an app needs recipe books that can be shared, with recipes in them.

Add the types to the app's `web/src/schema.ts`, which both the web app and the server use:

```ts
book: {
  root: true,
  fields: { name: text(100) },
},
recipe: {
  fields: { title: text(200), servings: number() },
},
```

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

A new root type also needs a place in the app's screens for sharing and invitations. `People` and `Leave` in `web/platform/ui/people.tsx` are most of it.

## Choosing types and fields

- **Root or not?** Make it a root type if people will share it by itself. Otherwise put it in the scope whose members should see it.
- **One field per thing people edit.** Fields merge separately, but within a field the last write wins, unless `merge` in the schema says how to combine two changes. Give one to text that people write and would miss, and pass `store.update` the row that they saw. Anything list-like, such as ingredients, should be entities of its own, or two people's additions will overwrite each other.
- **At most one of something?** Then derive its id from what makes it unique, starting with the scope's id or a globally unique parent's, and write it with `store.put`. Two devices that create it offline end up with one entity instead of two. Ids can have at most 64 characters.
- **References** (`ref`) are ids. The entity may be deleted, not have arrived yet, or be in a scope the user can't see, so always handle `undefined`.
- **Every field can be missing.** Then it has its default: `""`, `false` or `null`.
- **Never rename or remove a field or type, or change its kind.** Devices may hold offline edits from an older version, which would be rejected. Add a new field instead.

## Files

People can save everything in a file and open it in another account, where it gets new ids. So say in `web/src/files.ts` how things of a new type get theirs, or the type check fails: `"random"`, or a function for an id that's made of something. In `web/test/files.ts`, make an example of the new type. `make test` then checks that all its fields come back. If a field has the id of a photo or another file, say so there as `uploads`, and the file has the photos too. A type can have several such fields. If people write a text that can have ids in it, as in a link to something, say so as `idsWithin`, and a copy links to the copies.

## Tests

- Sync itself is covered, so a new type doesn't need sync tests. Add a browser test in the app's `e2e` for the feature.
- If you change merging, add a case to `merge.json` or `conflicts.json` in `web/platform/test/testdata`. The tests of the web app and those in `tests/server` both run it.
