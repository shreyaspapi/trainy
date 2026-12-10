import ActivityKit
import Foundation
import Observation
import SwiftUI
import TrainyCore
import TrainyShared

/// Starts, updates and ends the Lock Screen Live Activity for a followed train.
///
/// Each activity is started with a push token, which goes to the Trainy server
/// (`PUT /v1/live-activities/:token`) so it can keep the activity current while
/// the app is closed. While the app runs, it also updates the activity itself
/// from the data it has just loaded. The token is deleted from the server when
/// the activity ends, whoever ends it.
@MainActor
@Observable
final class LiveActivityCenter {
    static let shared = LiveActivityCenter()

    /// Trips that have a Live Activity on the Lock Screen now.
    private(set) var activeTripIDs: Set<String> = []
    /// Start one by itself for every Pro train leaving within a few hours.
    var autoStart: Bool { didSet { defaults.set(autoStart, forKey: Keys.autoStart) } }
    /// Trips turned on by hand while still far off; they start when due.
    private(set) var scheduled: [String] { didSet { defaults.set(scheduled, forKey: Keys.scheduled) } }
    /// Trips never to start by themselves again: started once already (so one
    /// turned off or swiped away stays off), or turned off before starting.
    private var handled: [String] { didSet { defaults.set(Array(handled.suffix(60)), forKey: Keys.handled) } }

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private var watched: Set<String> = []
    @ObservationIgnored private var ending: Set<String> = []
    /// Per activity: the reading last shown, so unchanged ones aren't sent again.
    @ObservationIgnored private var shown: [String: TrainLiveState] = [:]
    /// Per activity: a push token the server has not accepted yet.
    @ObservationIgnored private var unsent: [String: String] = [:]

    private enum Keys {
        static let tokens = "liveActivityTokens"
        static let autoStart = "liveActivityAutoStart"
        static let scheduled = "liveActivityScheduled"
        static let handled = "liveActivityHandled"
    }

    /// How long before departure a Live Activity starts by itself. iOS ends
    /// one after 8 hours, so starting days early would not last to the trip.
    static let lead: TimeInterval = 3 * 3600

    init() {
        defaults.register(defaults: [Keys.autoStart: true])
        autoStart = defaults.bool(forKey: Keys.autoStart)
        scheduled = defaults.stringArray(forKey: Keys.scheduled) ?? []
        handled = defaults.stringArray(forKey: Keys.handled) ?? []
    }

    var isEnabled: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    func isActive(_ tripID: String) -> Bool { activeTripIDs.contains(tripID) }

    /// True when the trip will go live by itself once its departure is near.
    func isPlanned(_ tripID: String) -> Bool {
        scheduled.contains(tripID) || (autoStart && !handled.contains(tripID))
    }

    func plan(_ tripID: String) {
        if !scheduled.contains(tripID) { scheduled.append(tripID) }
    }

    func cancelPlan(_ tripID: String) {
        scheduled.removeAll { $0 == tripID }
        if !handled.contains(tripID) { handled.append(tripID) }
    }

    private var activities: [Activity<TrainActivityAttributes>] { Activity<TrainActivityAttributes>.activities }

    /// Activity id to the push token the server knows it by.
    private var tokens: [String: String] {
        get { defaults.dictionary(forKey: Keys.tokens) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: Keys.tokens) }
    }

    private var api: TrainyAPI { TrainyAPI(baseURL: AppConfig.server) }

    /// At launch: follow activities started before, and forget the tokens of
    /// ones that ended while the app was closed.
    func resume() {
        for activity in activities { watch(activity) }
        let live = Set(activities.map(\.id))
        for (id, token) in tokens where !live.contains(id) {
            Task { await unregister(activityID: id, token: token) }
        }
        refreshActive()
    }

    // MARK: Starting and ending

    /// Puts `trip` on the Lock Screen. False when Live Activities are off or it can't start.
    @discardableResult
    func start(trip: Trip, train: TrainDTO) -> Bool {
        guard isEnabled else { return false }
        if isActive(trip.id) { return true }
        let info = TrainActivityAttributes.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode)
        let state = TrainLiveState.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: Date())
        guard !state.isFinished else { return false }
        do {
            let activity = try Activity.request(attributes: info, content: content(state), pushType: .token)
            shown[activity.id] = state.essentials
            watch(activity)
            refreshActive()
            // Started once: never started again by itself, so one turned off
            // or swiped away stays off.
            scheduled.removeAll { $0 == trip.id }
            if !handled.contains(trip.id) { handled.append(trip.id) }
            return true
        } catch {
            return false
        }
    }

    /// Takes `tripID` off the Lock Screen.
    func stop(tripID: String) async {
        for activity in activities where activity.attributes.tripID == tripID {
            await end(activity, final: nil, policy: .immediate)
        }
    }

    private func end(_ activity: Activity<TrainActivityAttributes>, final state: TrainLiveState?, policy: ActivityUIDismissalPolicy) async {
        guard ending.insert(activity.id).inserted else { return }
        await activity.end(state.map(content), dismissalPolicy: policy)
        if let token = tokens[activity.id] { await unregister(activityID: activity.id, token: token) }
        shown[activity.id] = nil
        unsent[activity.id] = nil
        refreshActive()
    }

    private func content(_ state: TrainLiveState) -> ActivityContent<TrainLiveState> {
        // A moving train's reading is old after half an hour without news.
        let stale = state.status == .running ? Date().addingTimeInterval(30 * 60) : nil
        return ActivityContent(state: state, staleDate: stale)
    }

    private func refreshActive() {
        activeTripIDs = Set(
            activities
                .filter { $0.activityState == .active || $0.activityState == .stale }
                .filter { !ending.contains($0.id) }
                .map(\.attributes.tripID)
        )
    }

    // MARK: Push tokens

    private func watch(_ activity: Activity<TrainActivityAttributes>) {
        guard watched.insert(activity.id).inserted else { return }
        Task { [weak self] in
            for await data in activity.pushTokenUpdates {
                await self?.register(PushToken.hex(data), for: activity)
            }
        }
        Task { [weak self] in
            for await state in activity.activityStateUpdates {
                guard let self else { return }
                if state == .ended || state == .dismissed {
                    // Ended by the server, by the system or swiped away.
                    if let token = self.tokens[activity.id] { await self.unregister(activityID: activity.id, token: token) }
                    self.unsent[activity.id] = nil
                    self.refreshActive()
                    return
                }
                self.refreshActive()
            }
        }
    }

    private func register(_ token: String, for activity: Activity<TrainActivityAttributes>) async {
        let old = tokens[activity.id]
        guard old != token else { return }
        let info = activity.attributes
        let body = LiveActivityRegistration(
            environment: PushCenter.environment,
            trainNumber: info.trainNumber,
            date: info.date,
            fromCode: info.fromCode,
            toCode: info.toCode
        )
        do {
            try await api.registerLiveActivity(token: token, body)
            tokens[activity.id] = token
            unsent[activity.id] = nil
            if let old { try? await api.unregisterLiveActivity(token: old) }
        } catch {
            unsent[activity.id] = token
        }
    }

    private func unregister(activityID: String, token: String) async {
        do {
            try await api.unregisterLiveActivity(token: token)
        } catch let error as APIError where error.kind == .notFound {
        } catch {
            return // Tried again at the next launch.
        }
        tokens[activityID] = nil
    }

    // MARK: Following the app's data

    /// Called after the trains change: updates running activities, ends the
    /// ones whose train arrived or was removed, and starts due ones.
    func storeChanged(_ store: AppStore) {
        let now = Date()
        for activity in activities where activity.activityState == .active || activity.activityState == .stale {
            guard !ending.contains(activity.id) else { continue }
            let info = activity.attributes
            guard let train = store.train(for: info.tripID) else {
                if store.hasLoaded, !store.trips.contains(where: { $0.id == info.tripID }) {
                    // Removed from My Trains.
                    Task { await end(activity, final: nil, policy: .immediate) }
                }
                continue
            }
            let state = TrainLiveState.make(train: train, fromCode: info.fromCode, toCode: info.toCode, now: now)
            if state.isFinished {
                let policy: ActivityUIDismissalPolicy = state.status == .arrived ? .after(now.addingTimeInterval(30 * 60)) : .default
                Task { await end(activity, final: state, policy: policy) }
            } else if shown[activity.id] != state.essentials {
                shown[activity.id] = state.essentials
                let content = content(state)
                Task { await activity.update(content) }
            }
            if let token = unsent[activity.id] {
                Task { await register(token, for: activity) }
            }
        }
        startDue(store, now: now)
    }

    private func startDue(_ store: AppStore, now: Date) {
        guard isEnabled else { return }
        for trip in store.trips where !trip.hasArrived && !isActive(trip.id) && isPlanned(trip.id) {
            guard store.hasPro(tripID: trip.id), let train = store.train(for: trip.id) else { continue }
            let item = WidgetTrain.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: now)
            let moving = item.state.status == .running || item.state.status == .upcoming
            guard moving, item.departure - now.timeIntervalSince1970 < Self.lead else { continue }
            start(trip: trip, train: train)
        }
        // Forget plans for trains no longer followed.
        let followed = Set(store.trips.map(\.id))
        if store.hasLoaded, scheduled.contains(where: { !followed.contains($0) }) {
            scheduled.removeAll { !followed.contains($0) }
        }
    }
}

/// "Live on Lock Screen" in a train's sheet. Pro; opens the paywall when locked.
struct LiveActivityControl: View {
    @Environment(AppStore.self) private var store
    let trip: Trip
    @State private var showPro = false
    @State private var couldNotStart = false

    private var center: LiveActivityCenter { .shared }

    /// True while departure is too far off to go live yet.
    private var farOff: Bool {
        guard !trip.isLive, let train = store.train(for: trip.id) else { return false }
        let item = WidgetTrain.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: Date())
        return item.departure - Date().timeIntervalSince1970 > LiveActivityCenter.lead
    }

    private var note: String {
        if center.isActive(trip.id) { return "Updates as the train moves, even with Trainy closed." }
        if farOff, center.isPlanned(trip.id) { return "Goes live by itself 3 hours before departure." }
        return "Follow this train from your Lock Screen and Dynamic Island."
    }

    var body: some View {
        if !trip.hasArrived, trip.statusValue != "Cancelled" {
            let locked = !store.hasPro(tripID: trip.id)
            let on = center.isActive(trip.id) || (farOff && center.isPlanned(trip.id))
            Button(action: toggle) {
                HStack(spacing: 12) {
                    Image(systemName: "lock.iphone")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(Color.trainYellow)
                        .frame(width: 30)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Live on Lock Screen").font(.headline)
                        Text(note)
                            .font(.footnote)
                            .foregroundStyle(Color.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 6)
                    if locked {
                        Text("PRO")
                            .font(.caption.weight(.heavy))
                            .foregroundStyle(Color.onYellow)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color.trainYellow, in: Capsule())
                    } else {
                        Toggle("", isOn: .constant(on))
                            .labelsHidden()
                            .tint(Color.green)
                            .allowsHitTesting(false)
                    }
                }
                .padding(14)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityValue(locked ? "Trainy Pro" : (on ? "On" : "Off"))
            .fullScreenCover(isPresented: $showPro) { TrainyProView(tripID: trip.id) }
            .alert("Live Activities are off", isPresented: $couldNotStart) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("Turn on Live Activities for Trainy in Settings, then try again.")
            }
        }
    }

    private func toggle() {
        guard store.hasPro(tripID: trip.id) else {
            showPro = true
            return
        }
        if center.isActive(trip.id) {
            Task { await center.stop(tripID: trip.id) }
        } else if farOff {
            // Too early to go live; it starts by itself when due.
            if center.isPlanned(trip.id) { center.cancelPlan(trip.id) } else { center.plan(trip.id) }
        } else if let train = store.train(for: trip.id), center.start(trip: trip, train: train) {
            return
        } else {
            couldNotStart = true
        }
    }
}
