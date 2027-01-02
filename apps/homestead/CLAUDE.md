# Homestead

What's special about this app. The top of the repository says how to work on every app, and docs/framework.md what they're built on.

- Everything belongs to a `property`, which is also what is shared. It works without an account.
- **The app knows no property.** Buildings, rooms, things and what's good to know about them are all data that people or an assistant put in. Nothing about a certain place goes in the code.
- **It's in English and Swedish.** Every text of its own is in `web/src/words/en.ts` and `sv.ts`, which have the same type, so a text that's missing in one fails the type check. Screens take them from `words`. What people write isn't translated. Swedish has two genders, so write what works for both: "togs bort", not "är borttagen".
- **Places are in places**: rooms in buildings, by `inside`. Two people can put places in each other without knowing, so only `web/src/places.ts` says what's in what.
- A thing whose place is gone is still found, under "Without a place". A guide or a contact about something that's gone is still among the property's.
- **A guide is one text in Markdown**, `guide.text`, which `web/platform/markdown.ts` reads and `web/src/guides.ts` knows the rest about. It links to what's on the property as `[the pump](thing:<id>)`, also `place:`, `guide:` and `contact:`, and shows a photo as `![what it shows](file:<id>)`, of a `file` that's about the guide. Nothing that people write becomes HTML.
- **What's ticked in a guide isn't in its text**, so that ticking never changes what someone is writing. Each is a `tick`, whose id follows from the guide and the words next to the box, and it's synced, so that two people who close the house together see each other's ticks. Never change how those ids are made.
- **`step` is from before guides had a text.** A guide without text is still read from its steps, and gets a text from them when someone changes it. Nothing makes new steps, and the type stays, as people have files with them. `testdata/saved` has one.
- **A photo is a `file`, which only has the id of the photo itself** as `upload`. Devices keep the photos and send them by `web/platform/uploads`, and the server has them outside the database, by `uploads` in `server/app.ts`. Devices make photos smaller before they keep them. A `file` never gets another `upload`: a new photo is a new `file`.
- **When a task is due is never stored.** It follows from the task and the log, by `web/platform/due.ts`, which Chores has too. A line in the log (`record`) with a task is all that says that the task was done. So deleting the line means that it wasn't. Its id is made of the task's and the day, so two people who tick the same task mean the same. `web/src/upkeep.ts` has all of it, for the screens and for the tools.
- The log stays when a task, a thing or a place is deleted. Tasks go with what they're about.
- Deleting a place deletes what's in it, and undo brings all of it back. Nothing asks first.
- `/` opens the property that was open last on the device. `/properties` lists them.
- **Assistants fill it in** with `server/tools.ts`. When people can write something new in the app, give assistants a tool for it too, and say so in `instructions`, in the README and in `agents` in `web/src/shared.tsx`, which is what people allow.
- **The map is drawn from data.** A building's shape is fields of its `place`, its doors and windows are `opening`s, and what's around it is `ground`. `web/src/shapes.ts` reads them, with something usual for what's missing, and `web/src/drawing.ts` works out the drawing without a browser. Everything is in metres. On the plot, x goes east and y goes south. In a building, both count from its back left corner, as if it wasn't turned.
- **New kinds of roof, wall, ground or opening** go in the lists in `shapes.ts`. Older versions leave out what they don't know, or draw something usual.
