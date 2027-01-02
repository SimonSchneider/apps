// Workout for iPhone: the web app in a web view, with a way to Apple Health
// and Apple Watch.
// ../../shell has everything but the name, the address and the look.
import SwiftUI

@main
struct WorkoutApp: App {
    /// Config.xcconfig has it, and Info.plist passes it on.
    private let host = Bundle.main.object(forInfoDictionaryKey: "AppHost") as? String ?? ""

    init() {
        // Listens for a workout on Apple Watch from the start.
        _ = WatchLink.shared
    }

    var body: some Scene {
        WindowGroup {
            WebApp(host: host)
                .ignoresSafeArea()
                // The web app's own background, until it has drawn.
                .background(Color(red: 13 / 255, green: 14 / 255, blue: 16 / 255))
        }
    }
}
