# Apps for iPhone and Apple Watch

A prototype: Workout as an app for iPhone, which can do what a web app can't.
You sign in with your passkey as in the browser, it saves workouts to Apple
Health, and it has Apple Watch record them with heart rate and calories.

The app for iPhone is a thin shell. It shows the web app at its own address in
a web view, so everything else is the web app as it is, and a new version of
that needs no new version of this. The app for Apple Watch is small as well: it
records a workout, and that's all.

They stay thin on purpose. Whoever changes the web app can run it and its tests
anywhere. What's in Swift only gets compiled, by CI on a Mac, and whether it
works shows on a phone and a wrist. So what's decided is decided in the web
app, where it's tested, and the apps here only do the few things that take
Apple's own code.

| | |
| --- | --- |
| `shell` | What every such app for iPhone has, in Swift: the web view (`WebApp.swift`), what the web app can ask (`HealthBridge.swift`), workouts in Apple Health (`Workouts.swift`), and hearing from the watch (`WatchLink.swift`) |
| `watch` | What every such app for Apple Watch has: recording a workout (`Recorder.swift`), and its screen (`Recording.swift`) |
| `workout` | Workout's apps: their name, icon and address, and what they say when iOS asks about Health |
| `build` | Builds them for the simulator, as CI does on a Mac |

## Run it on your phone

It takes a Mac with Xcode, and an Apple Account in the Apple Developer Program.

1. Open `ios/workout/Workout.xcodeproj` in Xcode. Under Xcode, Settings, Accounts, add your Apple Account.
2. The team that signs the apps is in `ios/workout/Config.xcconfig`. If yours is another, see below. Xcode makes the certificates and registers the apps and the devices by itself, the first time it builds for them.
3. Connect the iPhone by cable and choose it at the top of the window. The first time, the phone asks to trust the Mac, and to turn on Developer Mode, which is under Settings, Privacy & Security, and restarts it. The watch asks the same when Xcode first installs something on it.
4. Run it, with the button at the top left.
5. The app for the watch comes with the one for the phone. If it isn't on the watch after a minute, install it from the Watch app on the phone, under *Available Apps*. Or choose the scheme WorkoutWatch and the watch at the top of Xcode's window, and run that.

For a server of your own, make `ios/workout/Local.xcconfig` with its address, a name for the app that nobody else has, and the id of your team, which is under Membership details at developer.apple.com/account:

```
APP_HOST = workout.example.com
APP_ID = com.example.workout
DEVELOPMENT_TEAM = ABCDE12345
```

And have the server name the app, so that it may use the passkeys made there: the setting `WORKOUT_APPLE_APPS`, as `ABCDE12345.com.example.workout`.

A free Apple Account can't sign an app that names an address. To try the rest with one, take *Associated Domains* out of the target Workout under *Signing & Capabilities*, and choose your team there and for WorkoutWatch. The app is then without an account, and stops opening after 7 days until it's run from Xcode again.

## What to try

This is what the prototype is for, as it only shows on a phone and a wrist.

1. **Signing in.** Under Account, sign in with the passkey you use in the browser. iOS should offer it as it does in Safari. Then what you logged elsewhere should be there. If iOS says that the app isn't associated with the address, see below.
2. **Apple Health.** Under Account, *Save workouts to Apple Health*, and allow all that it asks for. Log a set, finish the workout, and look for it in Fitness and in Health, as strength training with the right times. Delete the workout in Workout, and it should go there too. *Save earlier workouts too* saves all of them.
3. **Apple Watch.** With that turned on, start a workout on the phone. The watch should tap your wrist and show the time, heart rate and calories, and the phone the heart rate next to the time, at the top. Finish on the phone: the watch should say that it saved, and Fitness should have one workout for it, with a heart rate, and not a second one without.
4. **When they lose each other.** Apple's own way for the phone and the watch to follow a workout together has been failing for some since iOS 26. If the phone shows no heart rate, or says that it couldn't reach the watch, end the workout with the button on the watch. Health should still get one workout, though for up to a minute it may have two.
5. **Without a connection.** Open the app once, then turn on flight mode, close the app from the app switcher, and open it again. It should start and log as usual.
6. **Staying signed in.** See that you're still signed in, and that what you logged is there, after a few days and after the phone was restarted.
7. **Files.** *Export backup* should offer to save the file, and *Import backup* should take one.

Signing in with a login provider isn't there: it opens the browser and not the app.

When something doesn't work: under Account, the part about Apple Health has the last thing that Health or the watch answered. Xcode's console has more, under the categories `health` and `watch`. Safari on the Mac can look into the web view, under Develop and the phone's name.

## How it works

The web app asks, and the app answers. `web/platform/native.ts` finds who answers, as `window.webkit.messageHandlers`, and in a browser there's nobody. Each thing asked is one thing done. Times are Unix milliseconds.

| The web app asks | The app answers |
| --- | --- |
| `{ask: "allow"}` | `{allowed}`, after asking the person about what iOS never asked them |
| `{ask: "list", from}` | `{workouts: [{start, end, by, id?}]}`: every workout that the phone saved for the web app (`by: "phone"`, with the web app's `id` for it), and everyone's that ended since `from` (`"watch"` for this app's on Apple Watch, `"other"` for the rest) |
| `{ask: "save", id, start, end}` | `{}`, after saving it as strength training in place of what it saved for `id` before |
| `{ask: "delete", id}` | `{deleted}`, how many it deleted of what the phone saved for `id` |
| `{ask: "record"}` | `{}`, after starting the app on Apple Watch, which starts recording |
| `{ask: "stop", save}` | `{stopped}`, whether the watch could be told to end, and to save or throw away what it has |
| `{ask: "recording"}` | `{state, heartRate?, energy?}`, with `state` one of `no`, `starting`, `yes` and `lost` |

What can't be done is an error with the reason.

`apps/workout/web/src/health.ts` is what Workout makes of it. Each time it starts, changes or is looked at again, it lists what Health has, and saves, replaces and deletes so that each finished workout is there once. It remembers nothing about Health, so it doesn't matter on which device a workout was added, moved or deleted, or whether the app was installed again. A workout that the watch recorded for most of that time counts, and so does one of another app, such as Apple's own on the watch: then the phone saves none.

- **Health has the times and the type, not what was lifted.** It has no fields for sets, reps and weights. What the phone saves has no calories either, as only the watch measures them.
- **An app can only delete what it saved itself**, and a workout there can't be changed. So a changed one is deleted and saved again.
- **The watch's workout is the watch's.** It begins when the watch starts, a few seconds after the workout here, and it stays in Health when the workout is deleted here.
- **The watch records, and watchOS measures.** The app starts a workout session for strength training, and the heart rate and calories are what the watch makes of it, as in Apple's own Workout app. The phone starts the watch's app, and can't start Apple's.
- **A passkey belongs to the web app's address**, and iOS only lets an app use it if the two name each other. The app names the address with the capability Associated Domains (`App.entitlements`). The server names the app at `/.well-known/apple-app-site-association`, from its setting `<APP>_APPLE_APPS`. Apple's servers read that, not the phone, when the app is installed, and keep what they read for a day or so. So an app that was installed before the server named it has to be deleted and installed again, and a change on the server takes a while.
- **The web app's address is an app-bound domain** (`Info.plist`), as a web view only runs a service worker for those. Other addresses open in the browser.
- **Only the web app's own page may ask**, and not a frame in it or another address.

## Not there yet

Signing in with a login provider. Sets on the watch: it shows nothing of what's logged, and logs nothing. Deleting the watch's workout from here. Anything while the app for iPhone isn't open, such as ending the watch's workout when the workout was finished on another device. Logging from the Lock Screen.
