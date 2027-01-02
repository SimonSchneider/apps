// Workouts in Apple Health: listing, saving and deleting them. What should be
// there is decided by the web app, which asks for these one at a time and
// compares the list with its own. Nothing is remembered here.
//
// Health has a workout's type and times, and nothing about sets, reps or
// weights. What the phone saves has no calories either, as nothing on it
// measures them. A workout that Apple Watch recorded has them: WatchLink.swift.
import HealthKit
import os

/// A workout in Health, as the web app gets it. Times are Unix milliseconds.
struct InHealth: Sendable {
    let start: Double
    let end: Double
    /// phone: saved here for a workout of the web app, which id names. watch:
    /// recorded by this app on Apple Watch. other: anyone else's.
    let by: String
    let id: String?

    var json: [String: Any] {
        var json: [String: Any] = ["start": start, "end": end, "by": by]
        if let id { json["id"] = id }
        return json
    }
}

struct HealthProblem: LocalizedError {
    let errorDescription: String?

    init(_ text: String) {
        errorDescription = text
    }
}

actor Workouts {
    private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "shell", category: "health")
    private let store = HKHealthStore()
    private let type = HKObjectType.workoutType()

    /// Asks the person, which iOS does only for what it hasn't asked about before.
    /// Later it's theirs to change in Settings. Saving workouts is what counts:
    /// iOS doesn't tell whether reading was allowed, and without it the lists
    /// only have what this app saved.
    func allow() async -> Bool {
        guard HKHealthStore.isHealthDataAvailable() else { return false }
        do {
            try await store.requestAuthorization(toShare: [type], read: [type, HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned)])
        } catch {
            log.error("asking for Health: \(error.localizedDescription, privacy: .public)")
        }
        return store.authorizationStatus(for: type) == .sharingAuthorized
    }

    /// Every workout that the phone saved for the web app, and everyone's that ended since a time.
    func list(from: Date) async throws -> [InHealth] {
        guard HKHealthStore.isHealthDataAvailable() else { throw HealthProblem("this device has no Apple Health") }
        let saved = HKQuery.predicateForObjects(withMetadataKey: HKMetadataKeySyncIdentifier)
        let late = HKQuery.predicateForSamples(withStart: from, end: nil, options: [])
        let either = NSCompoundPredicate(orPredicateWithSubpredicates: [saved, late])
        let found = try await HKSampleQueryDescriptor(predicates: [.workout(either)], sortDescriptors: [SortDescriptor(\.startDate)]).result(for: store)
        // The app on the watch is named after this one, with more at the end.
        let here = Bundle.main.bundleIdentifier ?? ""
        return found.map { workout in
            let ours = !here.isEmpty && workout.sourceRevision.source.bundleIdentifier.hasPrefix(here)
            let id = workout.metadata?[HKMetadataKeySyncIdentifier] as? String
            return InHealth(
                start: (workout.startDate.timeIntervalSince1970 * 1000).rounded(),
                end: (workout.endDate.timeIntervalSince1970 * 1000).rounded(),
                by: !ours ? "other" : id != nil ? "phone" : "watch",
                id: ours ? id : nil
            )
        }
    }

    /// Deletes what the phone saved for a workout. Health only lets an app delete its own.
    @discardableResult
    func delete(_ id: String) async throws -> Int {
        let predicate = HKQuery.predicateForObjects(withMetadataKey: HKMetadataKeySyncIdentifier, allowedValues: [id])
        return try await store.deleteObjects(of: type, predicate: predicate)
    }

    /// Saves a workout as strength training, in place of what the phone saved for it before.
    func save(_ id: String, start: Date, end: Date) async throws {
        guard end > start else { throw HealthProblem("a workout that ends before it begins") }
        // A workout is never changed in Health, only replaced. The one from before
        // is deleted first, and the identifier makes Health replace it as well if
        // that didn't work, as the version is always a later one.
        do {
            try await delete(id)
        } catch {
            log.info("nothing deleted for \(id, privacy: .public): \(error.localizedDescription, privacy: .public)")
        }
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        let builder = HKWorkoutBuilder(healthStore: store, configuration: configuration, device: .local())
        try await builder.beginCollection(at: start)
        try await builder.addMetadata([
            HKMetadataKeySyncIdentifier: id,
            HKMetadataKeySyncVersion: Int(Date().timeIntervalSince1970),
            HKMetadataKeyIndoorWorkout: true,
        ])
        try await builder.endCollection(at: end)
        // Nothing comes back while the phone is locked, and developers report
        // that nothing is saved then either. The web app tries again.
        guard try await builder.finishWorkout() != nil else { throw HealthProblem("Health saved nothing, as when the phone is locked") }
    }
}
