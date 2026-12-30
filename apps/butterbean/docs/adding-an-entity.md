# Adding a synced entity to Butterbean

[Adding data](../../../docs/adding-data.md) says how it works in every app. Here there's also this:

- `store.createRoot` takes a household to share the new thing with, as in `store.createRoot("book", { name: "Weekdays" }, householdId)`.
- For a new root type, let [Sharing.tsx](../web/src/screens/Sharing.tsx) and [Invite.tsx](../web/src/screens/Invite.tsx) handle it.
- If an id is made of another entity's id or a user's, as a rating's is, add it to `derived` in [transfer.ts](../web/src/transfer.ts), as an import gives everything new ids. If it combines several references, update both the import and the move.
- When adding a type that can be removed during replacement, give it a name or group in [Move.tsx](../web/src/screens/Move.tsx). Test copying into an existing destination, replacement after a concurrent edit, and revival of a deleted row with default values.
- If you change how edits are combined, add a case to `testdata/conflicts.json`.
