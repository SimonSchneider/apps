// Apple Watch, as the phone knows it. The phone can start this app's own app
// on the watch, which then records a workout: ../watch has that. The watch
// mirrors the workout to the phone, and through that the phone hears the heart
// rate and the calories, and tells the watch when the workout is over.
//
// Since iOS 26 the two sometimes lose each other, which Apple knows about
// (developer.apple.com/forums/thread/804276). Nothing here depends on it: the
// watch has a button of its own to end the workout, and the web app finds the
// watch's workout in Health whether or not the phone heard of it.
import HealthKit
import os

@MainActor
final class WatchLink: NSObject, HKWorkoutSessionDelegate {
    /// One for the app. It has to be there from when the app starts, as the watch
    /// may start mirroring a workout while no screen of the app is open.
    static let shared = WatchLink()

    private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "shell", category: "watch")
    private let store = HKHealthStore()
    /// The watch's workout, as long as the phone hears from it.
    private var session: HKWorkoutSession?
    /// no, starting (asked, and not heard from yet), yes, or lost.
    private var state = "no"
    private var heartRate: Double?
    private var energy: Double?

    private override init() {
        super.init()
        guard HKHealthStore.isHealthDataAvailable() else { return }
        store.workoutSessionMirroringStartHandler = { [weak self] mirrored in
            Task { @MainActor in self?.took(mirrored) }
        }
    }

    /// What the web app gets when it asks how the watch is doing.
    var recording: [String: Any] {
        var json: [String: Any] = ["state": state]
        if let heartRate { json["heartRate"] = heartRate }
        if let energy { json["energy"] = energy }
        return json
    }

    /// Starts the app on the watch, which starts recording. Throws when there's no watch, or the app isn't on it.
    func record() async throws {
        guard HKHealthStore.isHealthDataAvailable() else { throw HealthProblem("this device has no Apple Health") }
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        try await store.startWatchApp(toHandle: configuration)
        if session == nil { state = "starting" }
        heartRate = nil
        energy = nil
    }

    /// Tells the watch that the workout is over, and whether to keep it. Returns whether the watch could be told.
    func stop(save: Bool) async -> Bool {
        defer {
            state = "no"
            heartRate = nil
            energy = nil
        }
        guard let session else { return false }
        do {
            try await session.sendToRemoteWorkoutSession(data: JSONSerialization.data(withJSONObject: ["end": save]))
            return true
        } catch {
            log.error("telling the watch to end: \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    private func took(_ mirrored: HKWorkoutSession) {
        session = mirrored
        mirrored.delegate = self
        state = "yes"
    }

    private func heard(_ data: [Data]) {
        for data in data {
            guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
            if let value = json["heartRate"] as? Double { heartRate = value }
            if let value = json["energy"] as? Double { energy = value }
        }
    }

    private func left(_ now: String) {
        session = nil
        if state != "no" { state = now }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        guard toState == .ended else { return }
        Task { @MainActor in self.left("no") }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        let text = error.localizedDescription
        Task { @MainActor in self.log.error("the watch's workout: \(text, privacy: .public)") }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didDisconnectFromRemoteDeviceWithError error: Error?) {
        Task { @MainActor in self.left("lost") }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {
        Task { @MainActor in self.heard(data) }
    }
}
