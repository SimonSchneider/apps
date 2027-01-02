// Records a workout on Apple Watch: watchOS measures the heart rate and the
// calories, and saves the workout to Apple Health with them. The app for
// iPhone starts this when a workout begins there, and tells it when it's over.
// The workout is mirrored to the phone for that, and to show the heart rate
// there. It can be started and ended on the watch as well, as the two don't
// always reach each other.
import HealthKit
import os
import WatchKit

@MainActor
final class Recorder: NSObject, ObservableObject, HKWorkoutSessionDelegate, HKLiveWorkoutBuilderDelegate {
    static let shared = Recorder()

    enum State: Equatable {
        case idle
        case recording(since: Date)
        case saving
        case saved
        case failed(String)
    }

    @Published private(set) var state = State.idle
    @Published private(set) var heartRate: Double?
    @Published private(set) var energy: Double?

    private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "watch", category: "workout")
    private let store = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    /// Whether the workout is saved when it ends, or thrown away.
    private var keeps = true
    private var told = Date.distantPast

    /// Strength training indoors, as the phone saves it.
    nonisolated static var strength: HKWorkoutConfiguration {
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        return configuration
    }

    /// Starts recording, unless a workout is being recorded already.
    func start(_ configuration: HKWorkoutConfiguration = Recorder.strength) async {
        guard session == nil else { return }
        do {
            try await store.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned)])
            let session = try HKWorkoutSession(healthStore: store, configuration: configuration)
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
            try await begin(session, builder, at: Date())
            WKInterfaceDevice.current().play(.start)
        } catch {
            fail(error)
        }
    }

    /// Picks up the workout that was being recorded when the app crashed.
    func recover() async {
        guard session == nil else { return }
        do {
            guard let session = try await store.recoverActiveWorkoutSession() else { return }
            adopt(session, session.associatedWorkoutBuilder())
            state = .recording(since: session.startDate ?? Date())
            mirror(session)
        } catch {
            log.error("recovering: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Ends the workout, and saves it or throws it away.
    func end(save: Bool) {
        guard let session, case .recording = state else { return }
        keeps = save
        state = .saving
        session.stopActivity(with: Date())
    }

    private func adopt(_ session: HKWorkoutSession, _ builder: HKLiveWorkoutBuilder) {
        session.delegate = self
        builder.delegate = self
        self.session = session
        self.builder = builder
        keeps = true
        heartRate = nil
        energy = nil
    }

    private func begin(_ session: HKWorkoutSession, _ builder: HKLiveWorkoutBuilder, at start: Date) async throws {
        adopt(session, builder)
        session.startActivity(with: start)
        try await builder.beginCollection(at: start)
        state = .recording(since: start)
        mirror(session)
    }

    /// Lets the phone follow the workout. Only once it's running: before that it
    /// fails on watchOS 26, says Apple. Sometimes it never answers, so nothing waits for it.
    private func mirror(_ session: HKWorkoutSession) {
        Task {
            do {
                try await session.startMirroringToCompanionDevice()
            } catch {
                log.error("mirroring: \(error.localizedDescription, privacy: .public)")
            }
        }
    }

    private func fail(_ error: Error) {
        log.error("recording: \(error.localizedDescription, privacy: .public)")
        session?.end()
        session = nil
        builder = nil
        state = .failed(error.localizedDescription)
    }

    /// Once the workout has stopped, what was measured is saved with it.
    private func stopped(at date: Date) async {
        guard let session, let builder else { return }
        do {
            try await builder.endCollection(at: date)
            if keeps {
                try await builder.addMetadata([HKMetadataKeyIndoorWorkout: true])
                _ = try await builder.finishWorkout()
                state = .saved
                WKInterfaceDevice.current().play(.success)
            } else {
                builder.discardWorkout()
                state = .idle
            }
        } catch {
            log.error("saving: \(error.localizedDescription, privacy: .public)")
            state = .failed(error.localizedDescription)
        }
        session.end()
        self.session = nil
        self.builder = nil
    }

    private func measured(heartRate: Double?, energy: Double?) {
        if let heartRate { self.heartRate = heartRate }
        if let energy { self.energy = energy }
        // The phone shows it, a few seconds behind.
        guard let session, Date().timeIntervalSince(told) > 3 else { return }
        told = Date()
        var json: [String: Any] = [:]
        if let heartRate = self.heartRate { json["heartRate"] = heartRate }
        if let energy = self.energy { json["energy"] = energy }
        guard let data = try? JSONSerialization.data(withJSONObject: json) else { return }
        Task { try? await session.sendToRemoteWorkoutSession(data: data) }
    }

    /// What the phone says: {"end": true} to end and save, false to throw it away.
    private func heard(_ data: [Data]) {
        for data in data {
            guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let save = json["end"] as? Bool else { continue }
            end(save: save)
        }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        guard toState == .stopped else { return }
        Task { @MainActor in await self.stopped(at: date) }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in self.fail(error) }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {
        Task { @MainActor in self.heard(data) }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didDisconnectFromRemoteDeviceWithError error: Error?) {
        // It goes on recording, and is ended here.
    }

    nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        let heartRate = workoutBuilder.statistics(for: HKQuantityType(.heartRate))?.mostRecentQuantity()?.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
        let energy = workoutBuilder.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        Task { @MainActor in self.measured(heartRate: heartRate, energy: energy) }
    }

    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}
}

/// What watchOS tells the app: the phone started a workout, or one was going on when the app crashed.
final class RecorderDelegate: NSObject, WKApplicationDelegate {
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        Task { @MainActor in await Recorder.shared.start(workoutConfiguration) }
    }

    func handleActiveWorkoutRecovery() {
        Task { @MainActor in await Recorder.shared.recover() }
    }
}
