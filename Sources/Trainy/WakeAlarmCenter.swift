import AlarmKit
import Foundation
import SwiftUI
import TrainyCore

/// Rings an alarm before the user's stop on overnight trains, using AlarmKit
/// so it sounds even in Silent mode or a Focus. Alarms follow the expected
/// arrival: a train running late moves its alarm too.
@MainActor
final class WakeAlarmCenter {
    static let shared = WakeAlarmCenter()

    struct Metadata: AlarmMetadata {}

    private struct Planned: Codable, Equatable {
        let id: UUID
        let fire: Date
    }

    /// Per trip id: the alarm set for it.
    private var planned: [String: Planned]
    private var applying = false
    /// The Wake-up Alarm switch, as last seen.
    private var switchedOn = false
    private var pending: [String: (fire: Date, title: String)]?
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
            for trip in store.trips where !trip.hasArrived && !trip.isSample {
                if let fire = WakeAlarm.fireDate(departure: trip.depTime, arrival: trip.arrTime, now: now) {
                    wanted[trip.id] = (fire, WakeAlarm.title(station: trip.toStation))
                }
            }
        }
        pending = wanted
        guard !applying else { return }
        Task { await applyPending() }
    }

    private func applyPending() async {
        applying = true
        defer { applying = false }
        while let wanted = pending {
            pending = nil
            await apply(wanted)
        }
    }

    private func apply(_ wanted: [String: (fire: Date, title: String)]) async {
        let now = Date()
        for (tripID, alarm) in planned {
            if let next = wanted[tripID], abs(next.fire.timeIntervalSince(alarm.fire)) < WakeAlarm.tolerance { continue }
            if alarm.fire < now.addingTimeInterval(-3600) {
                // Rang long ago: just forget it.
                planned[tripID] = nil
                continue
            }
            // About to ring or ringing now: a trip drops out of `wanted` at
            // that point, which must not silence the alarm. Switching the
            // alarm off in Settings still cancels it.
            if switchedOn, alarm.fire < now.addingTimeInterval(10 * 60) { continue }
            try? AlarmManager.shared.cancel(id: alarm.id)
            planned[tripID] = nil
        }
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
            } catch {}
        }
        if let data = try? JSONEncoder().encode(planned) { UserDefaults.standard.set(data, forKey: Self.key) }
    }
}
