import AlarmKit
import Foundation
import Observation
import SwiftUI
import TrainyCore

/// Rings an alarm before the user's stop on overnight trains, using AlarmKit
/// so it sounds even in Silent mode or a Focus. Alarms follow the expected
/// arrival as of the latest reading: each time the trains refresh, one that
/// moved by a delay is set again. AlarmKit alarms are fixed, so a delay that
/// comes in while Trainy can't refresh leaves the alarm where it was.
@MainActor
@Observable
final class WakeAlarmCenter {
    static let shared = WakeAlarmCenter()

    struct Metadata: AlarmMetadata {}

    private struct Planned: Codable, Equatable {
        let id: UUID
        let fire: Date
    }

    /// Trips whose alarm iOS refused to set at the last try. Tried again at
    /// every refresh; Settings says so meanwhile.
    private(set) var failedTripIDs: Set<String> = []

    /// Per trip id: the alarm set for it.
    @ObservationIgnored private var planned: [String: Planned]
    @ObservationIgnored private var applying: Task<Void, Never>?
    /// The Wake-up Alarm switch, as last seen.
    @ObservationIgnored private var switchedOn = false
    /// Trains that don't run: their alarms go, even minutes before ringing.
    @ObservationIgnored private var cancelled: Set<String> = []
    @ObservationIgnored private var pending: [String: (fire: Date, title: String)]?
    private static let key = "wakeAlarms"

    private init() {
        planned = UserDefaults.standard.data(forKey: Self.key)
            .flatMap { try? JSONDecoder().decode([String: Planned].self, from: $0) } ?? [:]
    }

    var isAuthorized: Bool { AlarmManager.shared.authorizationState == .authorized }
    var isDenied: Bool { AlarmManager.shared.authorizationState == .denied }

    /// Asks for permission to set alarms the first time it's switched on.
    func requestAccess() async -> Bool {
        switch AlarmManager.shared.authorizationState {
        case .authorized: return true
        case .denied: return false
        default: return (try? await AlarmManager.shared.requestAuthorization()) == .authorized
        }
    }

    /// The alarms the trains need right now; nothing when switched off.
    func storeChanged(_ store: AppStore) {
        // While some train has no reading, `trips` is short of it, and its
        // alarm would be cancelled after one failed refresh. Keep what is set;
        // switching the alarm off still goes through.
        guard !(store.wakeAlarm && store.tripsIncomplete) else { return }
        var wanted: [String: (fire: Date, title: String)] = [:]
        switchedOn = store.wakeAlarm
        if store.wakeAlarm, isAuthorized {
            let now = Date()
            for trip in store.trips {
                if let fire = WakeAlarm.fireDate(for: trip, now: now) {
                    wanted[trip.id] = (fire, WakeAlarm.title(station: trip.toStation))
                }
            }
        }
        pending = wanted
        cancelled = Set(store.trips.filter(\.isCancelled).map(\.id))
        guard applying == nil else { return }
        applying = Task { await applyPending() }
    }

    /// Waits until the alarms are set as last asked for.
    func finish() async { await applying?.value }

    private func applyPending() async {
        defer { applying = nil }
        while let wanted = pending {
            pending = nil
            await apply(wanted)
        }
    }

    private func apply(_ wanted: [String: (fire: Date, title: String)]) async {
        let now = Date()
        for (tripID, alarm) in planned {
            if alarm.fire < now.addingTimeInterval(-3600) {
                // Rang long ago: just forget it.
                planned[tripID] = nil
                continue
            }
            // Switching the alarm off in Settings always cancels it.
            if switchedOn, WakeAlarm.keeps(fire: alarm.fire, next: wanted[tripID]?.fire, cancelled: cancelled.contains(tripID), now: now) { continue }
            try? AlarmManager.shared.cancel(id: alarm.id)
            planned[tripID] = nil
        }
        var failed: Set<String> = []
        for (tripID, next) in wanted where planned[tripID] == nil {
            let id = UUID()
            let alert = AlarmPresentation.Alert(
                title: "\(next.title)",
                stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.circle")
            )
            let attributes = AlarmAttributes<Metadata>(presentation: AlarmPresentation(alert: alert), tintColor: Color.trainYellow)
            let configuration = AlarmManager.AlarmConfiguration<Metadata>(schedule: .fixed(next.fire), attributes: attributes)
            do {
                _ = try await AlarmManager.shared.schedule(id: id, configuration: configuration)
                planned[tripID] = Planned(id: id, fire: next.fire)
            } catch {
                failed.insert(tripID)
            }
        }
        if failed != failedTripIDs { failedTripIDs = failed }
        if let data = try? JSONEncoder().encode(planned) { UserDefaults.standard.set(data, forKey: Self.key) }
    }
}
