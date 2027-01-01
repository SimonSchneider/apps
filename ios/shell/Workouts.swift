// Workouts in Apple Health. The web app says which are finished and which were
// deleted, every time it starts and whenever that changes. This compares it
// with what it saved, and saves, replaces and deletes the difference. So it
// doesn't matter where a workout was added or changed, and what Health didn't
// take is tried again the next time.
//
// Health has a workout's type and times, and nothing about sets, reps or
// weights. No calories either, as nothing here measures them.
import HealthKit
import os

/// A finished workout, as the web app names it.
struct Finished: Sendable {
    let id: String
    let start: Date
    let end: Date
    /// Differs whenever what Health has of it would.
    let times: String

    init?(_ json: [String: Any]) {
        guard let id = json["id"] as? String, !id.isEmpty,
              let start = json["start"] as? Double, let end = json["end"] as? Double, start > 0, end > start else { return nil }
        self.id = id
        self.start = Date(timeIntervalSince1970: start / 1000)
        self.end = Date(timeIntervalSince1970: end / 1000)
        times = "\(Int64(start))-\(Int64(end))"
    }
}

struct Taken: Sendable {
    var saved: [String] = []
    var removed: [String] = []
    var failed: [String] = []
    /// How many workouts of this app are in Health, as far as it knows.
    var there = 0
}

actor Workouts {
    private static let savedKey = "health.workouts.saved"
    private static let goneKey = "health.workouts.gone"
    private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "shell", category: "health")
    private let store = HKHealthStore()
    private let type = HKObjectType.workoutType()
    /// The times of each workout that was saved, by its id. Health can't be asked:
    /// reading takes a permission of its own, and the app can't tell whether it has it.
    private var saved: [String: String]
    /// Deleted workouts that aren't in Health, or no longer.
    private var gone: Set<String>

    init() {
        saved = UserDefaults.standard.dictionary(forKey: Self.savedKey) as? [String: String] ?? [:]
        gone = Set(UserDefaults.standard.stringArray(forKey: Self.goneKey) ?? [])
    }

    private var allowed: Bool {
        HKHealthStore.isHealthDataAvailable() && store.authorizationStatus(for: type) == .sharingAuthorized
    }

    /// Asks the person, which iOS does only the first time. Later it's theirs to change in Settings.
    func allow() async -> Bool {
        guard HKHealthStore.isHealthDataAvailable() else { return false }
        do {
            try await store.requestAuthorization(toShare: [type], read: [])
        } catch {
            log.error("asking for Health: \(error.localizedDescription, privacy: .public)")
        }
        return allowed
    }

    func take(_ finished: [Finished], removed: [String]) async -> Taken {
        var taken = Taken()
        guard allowed else {
            taken.failed = finished.filter { saved[$0.id] != $0.times }.map(\.id)
            taken.there = saved.count
            return taken
        }
        // After the app was installed again it doesn't know what it saved, so
        // every deleted workout is deleted here once.
        for id in removed where saved[id] != nil || !gone.contains(id) {
            guard await delete(id) else { continue }
            if saved.removeValue(forKey: id) != nil { taken.removed.append(id) }
            gone.insert(id)
        }
        for workout in finished where saved[workout.id] != workout.times {
            if await save(workout) {
                saved[workout.id] = workout.times
                gone.remove(workout.id)
                taken.saved.append(workout.id)
            } else {
                taken.failed.append(workout.id)
            }
        }
        UserDefaults.standard.set(saved, forKey: Self.savedKey)
        UserDefaults.standard.set(gone.sorted(), forKey: Self.goneKey)
        taken.there = saved.count
        return taken
    }

    /// Deletes what this app saved for a workout. Health only lets an app delete its own.
    private func delete(_ id: String) async -> Bool {
        let predicate = HKQuery.predicateForObjects(withMetadataKey: HKMetadataKeySyncIdentifier, allowedValues: [id])
        do {
            let count = try await store.deleteObjects(of: type, predicate: predicate)
            log.info("deleted \(count) for \(id, privacy: .public)")
            return true
        } catch {
            log.error("deleting \(id, privacy: .public): \(error.localizedDescription, privacy: .public)")
            return false
        }
    }

    private func save(_ workout: Finished) async -> Bool {
        // A workout is never changed in Health, only replaced. The one from before
        // is deleted first, and the identifier makes Health replace it as well if
        // that didn't work, as the version is always a later one.
        _ = await delete(workout.id)
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        let builder = HKWorkoutBuilder(healthStore: store, configuration: configuration, device: .local())
        do {
            try await builder.beginCollection(at: workout.start)
            try await builder.addMetadata([
                HKMetadataKeySyncIdentifier: workout.id,
                HKMetadataKeySyncVersion: Int(Date().timeIntervalSince1970),
                HKMetadataKeyIndoorWorkout: true,
            ])
            try await builder.endCollection(at: workout.end)
            // Nothing comes back while the phone is locked, and developers report
            // that nothing is saved then either. It's saved again the next time.
            guard try await builder.finishWorkout() != nil else {
                log.error("Health returned no workout for \(workout.id, privacy: .public)")
                return false
            }
            return true
        } catch {
            log.error("saving \(workout.id, privacy: .public): \(error.localizedDescription, privacy: .public)")
            return false
        }
    }
}
