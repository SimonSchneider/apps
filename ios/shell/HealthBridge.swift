// What the web app asks about Apple Health and Apple Watch, and the answers.
// The web app finds this as window.webkit.messageHandlers.health:
// web/platform/native.ts. What it asks, and what it makes of the answers, is in
// the app's own code, such as apps/workout/web/src/health.ts, where it's
// tested. So this only does one thing at a time. Times are Unix milliseconds.
//
//   {ask: "allow"}                 -> {allowed}
//   {ask: "list", from}            -> {workouts: [{start, end, by, id?}]}
//   {ask: "save", id, start, end}  -> {}
//   {ask: "delete", id}            -> {deleted}
//   {ask: "record"}                -> {}       starts a workout on Apple Watch
//   {ask: "stop", save}            -> {stopped}
//   {ask: "recording"}             -> {state, heartRate?, energy?}
//
// What fails is an error with the reason, which the web app shows.
import WebKit

@MainActor
final class HealthBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let host: String
    private let workouts = Workouts()
    private let watch = WatchLink.shared

    init(host: String) {
        self.host = host
    }

    /// The second value is what went wrong, which the web app gets as an error.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        // Only the web app itself may ask, and not a frame inside it.
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.`protocol` == "https", origin.host == host else { return (nil, "not from the web app") }
        guard let body = message.body as? [String: Any], let ask = body["ask"] as? String else { return (nil, "not understood") }
        let time = { (key: String) in (body[key] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) } }
        do {
            switch ask {
            case "allow":
                return (["allowed": await workouts.allow()], nil)
            case "list":
                guard let from = time("from") else { return (nil, "list from when?") }
                return (["workouts": try await workouts.list(from: from).map(\.json)], nil)
            case "save":
                guard let id = body["id"] as? String, !id.isEmpty, let start = time("start"), let end = time("end") else { return (nil, "save what?") }
                try await workouts.save(id, start: start, end: end)
                return ([String: Any](), nil)
            case "delete":
                guard let id = body["id"] as? String, !id.isEmpty else { return (nil, "delete what?") }
                return (["deleted": try await workouts.delete(id)], nil)
            case "record":
                try await watch.record()
                return ([String: Any](), nil)
            case "stop":
                return (["stopped": await watch.stop(save: body["save"] as? Bool ?? true)], nil)
            case "recording":
                return (watch.recording, nil)
            default:
                return (nil, "unknown: \(ask)")
            }
        } catch {
            return (nil, error.localizedDescription)
        }
    }
}
