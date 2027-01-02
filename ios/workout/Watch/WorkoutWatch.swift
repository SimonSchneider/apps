// Workout for Apple Watch: records the workout that's going on in Workout on
// the phone. ../../watch has everything but the name and the look.
import SwiftUI
import WatchKit

@main
struct WorkoutWatch: App {
    @WKApplicationDelegateAdaptor private var delegate: RecorderDelegate

    var body: some Scene {
        WindowGroup {
            Recording(recorder: .shared, hint: "Start a workout in Workout on your iPhone, or here.")
        }
    }
}
