// What the web app asks about Apple Health, and the answers. The web app finds
// this as window.webkit.messageHandlers.health: web/platform/native.ts. What it
// asks is in the app's own code, such as apps/workout/web/src/health.ts.
//
//   {ask: "allow"}                       -> {allowed}
//   {ask: "workouts", workouts, removed} -> {saved, removed, failed, there}
import WebKit

@MainActor
final class HealthBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let host: String
    private let workouts = Workouts()

    init(host: String) {
        self.host = host
    }

    /// The second value is what went wrong, which the web app gets as an error.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        // Only the web app itself may ask, and not a frame inside it.
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.`protocol` == "https", origin.host == host else { return (nil, "not from the web app") }
        guard let body = message.body as? [String: Any], let ask = body["ask"] as? String else { return (nil, "not understood") }
        switch ask {
        case "allow":
            return (["allowed": await workouts.allow()], nil)
        case "workouts":
            let finished = (body["workouts"] as? [[String: Any]] ?? []).compactMap(Finished.init)
            let taken = await workouts.take(finished, removed: body["removed"] as? [String] ?? [])
            return (["saved": taken.saved, "removed": taken.removed, "failed": taken.failed, "there": taken.there], nil)
        default:
            return (nil, "unknown: \(ask)")
        }
    }
}
