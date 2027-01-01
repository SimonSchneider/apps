# Apps for iPhone

A prototype: Workout as an app for iPhone, which can do what a web app can't,
such as saving workouts to Apple Health. It's a thin shell. The app shows the
web app at its own address in a web view, so everything else is the web app as
it is, and a new version of that needs no new version of this.

| | |
| --- | --- |
| `shell` | What every such app has, in Swift: the web view (`WebApp.swift`), answers to what the web app asks about Apple Health (`HealthBridge.swift`), and saving workouts there (`Workouts.swift`) |
| `workout` | Workout's app: its name, icon and address, and what it says when iOS asks about Health |
| `build` | Builds them for the simulator, as CI does on a Mac |

## Run it on your phone

It takes a Mac with Xcode, and an Apple Account. A free one will do.

1. Open `ios/workout/Workout.xcodeproj` in Xcode. Under Xcode, Settings, Accounts, add your Apple Account.
2. Select the project at the top of the list on the left, then the target Workout, then *Signing & Capabilities*, and choose your team. Xcode writes that into the project file, so leave that change out of commits.
3. Connect the iPhone by cable and choose it at the top of the window. The first time, the phone asks to trust the Mac, and to turn on Developer Mode, which is under Settings, Privacy & Security, and restarts it.
4. Run it, with the button at the top left. The first time, the phone refuses to open the app until you trust yourself as its developer: Settings, General, VPN & Device Management.

With a free account the app stops opening after 7 days. Run it from Xcode again, and everything in it is still there.

For a server of your own, make `ios/workout/Local.xcconfig` with its address and a name for the app that nobody else has:

```
APP_HOST = workout.example.com
PRODUCT_BUNDLE_IDENTIFIER = com.example.workout
```

## What to try

This is what the prototype is for, as it only shows on a phone.

1. **Apple Health.** Under Account, *Save workouts to Apple Health*, and allow it. Log a set, finish the workout, and look for it in Fitness and in Health, as strength training with the right times. Delete the workout in Workout, and it should go there too. *Save earlier workouts too* saves all of them.
2. **Without a connection.** Open the app once, then turn on flight mode, close the app from the app switcher, and open it again. It should start and log as usual.
3. **Keeping what's logged.** Without an account, what you log is only in the app. See that it's there after a few days, and after the phone was restarted.
4. **Files.** *Export backup* should offer to save the file, and *Import backup* should take one.

Signing in with a passkey can't work yet. A passkey belongs to the web app's address, and iOS only lets an app use it if the app and the address name each other. That takes the capability Associated Domains, which a free account doesn't have, and a file that the server doesn't serve yet. Signing in through a login provider opens the browser and not the app, so that doesn't work either. Until then the app is without an account. To have your own log in it, import a backup.

When something doesn't work: Xcode's console has what Health refused, under the category `health`. Safari on the Mac can look into the web view, under Develop and the phone's name.

## How it works

The web app asks, and the app answers. `web/platform/native.ts` finds who answers, as `window.webkit.messageHandlers`, and in a browser there's nobody. For Apple Health:

| The web app asks | The app answers |
| --- | --- |
| `{ask: "allow"}` | `{allowed}`, after asking the person if iOS never did |
| `{ask: "workouts", workouts: [{id, start, end}], removed: [id]}` | `{saved, removed, failed, there}` |

The web app names all finished workouts and all deleted ones every time, and the app compares that with what it saved. So it doesn't matter on which device a workout was added, moved or deleted, and what Health didn't take is tried again. `apps/workout/web/src/health.ts` is the web app's side of it.

- **Health has the times and the type, not what was lifted.** It has no fields for sets, reps and weights. No calories either, as nothing measures them.
- **An app can only delete what it saved itself**, and a workout there can't be changed. So a changed one is deleted and saved again.
- **The web app's address is an app-bound domain** (`Info.plist`), as a web view only runs a service worker for those. Other addresses open in the browser.
- **Only the web app's own page may ask**, and not a frame in it or another address.

## Not there yet

Signing in, which takes the paid Apple Developer Program. Reading from Health, such as the heart rate of a workout. Telling a workout that an Apple Watch recorded from the same one saved here, which would be there twice. Anything while the app isn't open. Logging from the Lock Screen.
