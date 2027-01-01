import ActivityKit
import Foundation
import Observation
import SwiftUI
import TrainyCore
import TrainyShared

/// Starts, updates and ends the Lock Screen Live Activity for a followed train.
///
/// Each activity has a push token, which goes to the Trainy server
/// (`PUT /v1/live-activities/:token`, with this phone's device token) so it
/// can keep the activity current while the app is closed. While the app runs,
/// it also updates the activity itself from the data it has just loaded. The
/// token is deleted from the server when the activity ends, whoever ends it.
///
/// Trains set to go live are started by the server (push-to-start): the app
/// sends its push-to-start token with those trips
/// (`PUT /v1/live-activities/start-tokens/:token`), the server starts each
/// about 3 hours before departure, and iOS hands the new activity to the app
/// through `Activity.activityUpdates`, where its update token is registered
/// as usual. When Trainy is open at that time it starts the activity itself,
/// and the server then skips it.
@MainActor
@Observable
final class LiveActivityCenter {
    static let shared = LiveActivityCenter()

    /// Trips that have a Live Activity on the Lock Screen now.
    private(set) var activeTripIDs: Set<String> = []
    /// Trips whose Live Activity the server is following (it has the activity's token).
    private(set) var serverTripIDs: Set<String> = []
    /// Trips the server will start by itself, as it last confirmed.
    private(set) var remoteStartTripIDs: Set<String> = []
    /// Start one by itself for every train leaving within a few hours.
    var autoStart: Bool {
        didSet {
            defaults.set(autoStart, forKey: Keys.autoStart)
            syncStartToken()
        }
    }
    /// Trips turned on by hand while still far off; they start when due.
    private(set) var scheduled: [String] { didSet { defaults.set(scheduled, forKey: Keys.scheduled) } }
    /// Trips never to start by themselves again: started once already (so one
    /// turned off or swiped away stays off), or turned off before starting.
    private var handled: [String] { didSet { defaults.set(Array(handled.suffix(60)), forKey: Keys.handled) } }

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private weak var store: AppStore?
    @ObservationIgnored private var listening = false
    @ObservationIgnored private var watched: Set<String> = []
    @ObservationIgnored private var ending: Set<String> = []
    /// Per activity: the reading last shown, so unchanged ones aren't sent again.
    @ObservationIgnored private var shown: [String: TrainLiveState] = [:]
    /// Per activity: a push token the server has not accepted yet.
    @ObservationIgnored private var unsent: [String: String] = [:]
    /// The push-to-start token iOS gave this launch, and what the server last accepted for it.
    @ObservationIgnored private var startToken: String?
    @ObservationIgnored private var startSent: StartTokenRegistration?
    @ObservationIgnored private var startSync: Task<Void, Never>?

    private enum Keys {
        static let tokens = "liveActivityTokens"
        static let linked = "liveActivityDevices"
        static let startToken = "liveActivityStartToken"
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

    /// True when the server will start the trip's Live Activity by itself.
    func startsRemotely(_ tripID: String) -> Bool { remoteStartTripIDs.contains(tripID) }

    /// True when the trip's Live Activity keeps updating with Trainy closed.
    func followedByServer(_ tripID: String) -> Bool { serverTripIDs.contains(tripID) }

    func plan(_ tripID: String) {
        if !scheduled.contains(tripID) { scheduled.append(tripID) }
        syncStartToken()
    }

    func cancelPlan(_ tripID: String) {
        scheduled.removeAll { $0 == tripID }
        if !handled.contains(tripID) { handled.append(tripID) }
        syncStartToken()
    }

    /// True while the server needs this phone's device registration: it
    /// follows a Live Activity, or may start one.
    var needsServer: Bool {
        guard isEnabled else { return false }
        if !activeTripIDs.isEmpty { return true }
        guard let store else { return false }
        return !startTrips(store).isEmpty
    }

    private var activities: [Activity<TrainActivityAttributes>] { Activity<TrainActivityAttributes>.activities }

    /// Activity id to the push token the server knows it by.
    private var tokens: [String: String] {
        get { defaults.dictionary(forKey: Keys.tokens) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: Keys.tokens) }
    }

    /// Activity id to the device token its registration named.
    private var linked: [String: String] {
        get { defaults.dictionary(forKey: Keys.linked) as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: Keys.linked) }
    }

    private var api: TrainyAPI { TrainyAPI(baseURL: AppConfig.server) }

    /// At launch, before any view: hears about activities the server started
    /// (iOS may launch Trainy in the background for that) and about the
    /// push-to-start token.
    func listen() {
        guard !listening else { return }
        listening = true
        for activity in activities { watch(activity) }
        Task { [weak self] in
            for await activity in Activity<TrainActivityAttributes>.activityUpdates {
                self?.adopt(activity)
            }
        }
        Task { [weak self] in
            for await data in Activity<TrainActivityAttributes>.pushToStartTokenUpdates {
                self?.startToken = PushToken.hex(data)
                self?.syncStartToken()
            }
        }
        refreshActive()
    }

    /// At launch: follow activities started before, and forget the tokens of
    /// ones that ended while the app was closed.
    func resume() {
        listen()
        let live = Set(activities.map(\.id))
        for (id, token) in tokens where !live.contains(id) {
            Task { await unregister(activityID: id, token: token) }
        }
        refreshActive()
    }

    /// A new activity: one the server started, or one this app just started.
    private func adopt(_ activity: Activity<TrainActivityAttributes>) {
        let tripID = activity.attributes.tripID
        if !watched.contains(activity.id) {
            // Started by the server while the app had started one too: keep one per train.
            let twin = activities.contains {
                $0.id != activity.id && $0.attributes.tripID == tripID && ($0.activityState == .active || $0.activityState == .stale)
            }
            if twin {
                Task { await end(activity, final: nil, policy: .immediate) }
                return
            }
        }
        watch(activity)
        // Started once: never started again by itself.
        scheduled.removeAll { $0 == tripID }
        if !handled.contains(tripID) { handled.append(tripID) }
        refreshActive()
        syncStartToken()
    }

    // MARK: Starting and ending

    /// Puts `trip` on the Lock Screen. False when Live Activities are off or it can't start.
    @discardableResult
    func start(trip: Trip, train: TrainDTO) -> Bool {
        guard isEnabled else { return false }
        if isActive(trip.id) { return true }
        let info = trip.liveActivityAttributes(train: train)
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
            // The server no longer needs to start it.
            syncStartToken()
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
        let running = activities
            .filter { $0.activityState == .active || $0.activityState == .stale }
            .filter { !ending.contains($0.id) }
        let active = Set(running.map(\.attributes.tripID))
        let known = tokens
        let followed = Set(running.filter { known[$0.id] != nil }.map(\.attributes.tripID))
        if followed != serverTripIDs { serverTripIDs = followed }
        if active != activeTripIDs {
            activeTripIDs = active
            // The device registration may now be needed, or no longer.
            PushCenter.shared.needsSync()
        }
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
        guard let device = PushCenter.shared.serverDeviceToken else {
            // The server follows a Live Activity only for a registered phone: sent once it is.
            unsent[activity.id] = token
            PushCenter.shared.needsSync()
            return
        }
        let old = tokens[activity.id]
        guard old != token || linked[activity.id] != device else { return }
        let info = activity.attributes
        let body = LiveActivityRegistration(
            environment: PushCenter.environment,
            deviceToken: device,
            trainNumber: info.trainNumber,
            date: info.date,
            fromCode: info.fromCode,
            toCode: info.toCode
        )
        do {
            try await api.registerLiveActivity(token: token, body)
            tokens[activity.id] = token
            linked[activity.id] = device
            unsent[activity.id] = nil
            if let old, old != token { try? await api.unregisterLiveActivity(token: old) }
            refreshActive()
        } catch let error as APIError where error.kind == .notFound {
            // The server no longer knows this phone: register it again, then this.
            unsent[activity.id] = token
            PushCenter.shared.needsSync(force: true)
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
        linked[activityID] = nil
    }

    /// The phone's device registration was accepted: sends what waited for it.
    func deviceRegistered() {
        let device = PushCenter.shared.serverDeviceToken
        for activity in activities where !ending.contains(activity.id) {
            if let token = unsent[activity.id] ?? (linked[activity.id] != device ? tokens[activity.id] : nil) {
                Task { await register(token, for: activity) }
            }
        }
        syncStartToken()
    }

    /// The device registration was deleted on purpose (account deleted, data
    /// erased); the server dropped the start token with it.
    func deviceForgotten() {
        startSync?.cancel()
        startSent = nil
        remoteStartTripIDs = []
        defaults.removeObject(forKey: Keys.startToken)
    }

    // MARK: Push-to-start

    /// Trains set to go live that aren't live yet: the ones the server may start.
    private func startTrips(_ store: AppStore) -> [ActivityTrip] {
        store.trips
            .filter { !$0.hasArrived && !$0.isCancelled && !$0.journeyDate.isEmpty }
            .filter { !isActive($0.id) && isPlanned($0.id) }
            .map { ActivityTrip(trainNumber: $0.number, date: $0.journeyDate, fromCode: $0.fromCode, toCode: $0.toCode) }
    }

    private func syncStartToken() {
        startSync?.cancel()
        startSync = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await self?.sendStartToken()
        }
    }

    /// Tells the server which trains to start: `PUT` with the list, or
    /// `DELETE` when there are none.
    private func sendStartToken() async {
        // While some train has no reading, `trips` is short of it: the list
        // would drop it, or the token be deleted, after one failed refresh.
        guard let store, store.hasLoaded, !store.tripsIncomplete, let token = startToken else { return }
        let trips = isEnabled ? startTrips(store) : []
        let registered = defaults.string(forKey: Keys.startToken)
        if trips.isEmpty {
            remoteStartTripIDs = []
            guard let registered else { return }
            do {
                try await api.unregisterStartToken(token: registered)
            } catch let error as APIError where error.kind == .notFound {
            } catch {
                return // Tried again on the next change.
            }
            defaults.removeObject(forKey: Keys.startToken)
            startSent = nil
            return
        }
        guard let device = PushCenter.shared.serverDeviceToken else {
            remoteStartTripIDs = []
            PushCenter.shared.needsSync()
            return
        }
        let body = StartTokenRegistration(environment: PushCenter.environment, deviceToken: device, trips: trips)
        guard body != startSent || registered != token else { return }
        if let registered, registered != token { try? await api.unregisterStartToken(token: registered) }
        do {
            try await api.registerStartToken(token: token, body)
            startSent = body
            defaults.set(token, forKey: Keys.startToken)
            remoteStartTripIDs = Set(body.trips.map(\.tripID))
        } catch let error as APIError where error.kind == .notFound {
            remoteStartTripIDs = []
            PushCenter.shared.needsSync(force: true)
        } catch {
            // The server keeps the list it had; tried again on the next change.
        }
    }

    // MARK: Following the app's data

    /// Called after the trains change: updates running activities, ends the
    /// ones whose train arrived or was removed, and starts due ones.
    func storeChanged(_ store: AppStore) {
        self.store = store
        let now = Date()
        for activity in activities where activity.activityState == .active || activity.activityState == .stale {
            guard !ending.contains(activity.id) else { continue }
            let info = activity.attributes
            guard let train = store.train(for: info.tripID) else {
                // No reading right now. Only a train that is no longer in My
                // Trains ends the activity; one whose request failed, or whose
                // cached reading was evicted, keeps it until the next load.
                if store.hasLoaded, !store.savedTripIDs.contains(info.tripID) {
                    Task { await end(activity, final: nil, policy: .immediate) }
                }
                continue
            }
            // A booking added since it started can name other stops than the
            // train's ends. An activity's stops can't change, so it starts
            // again with the booked ones rather than count down to the wrong stop.
            if let trip = store.trips.first(where: { $0.id == info.tripID }),
               trip.fromCode != info.fromCode || trip.toCode != info.toCode {
                restart(activity, trip: trip, train: train)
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

    /// Ends `activity` and starts one for `trip`'s own stops in its place.
    private func restart(_ activity: Activity<TrainActivityAttributes>, trip: Trip, train: TrainDTO) {
        Task {
            await end(activity, final: nil, policy: .immediate)
            // Arrived at the booked stop already: nothing to follow.
            let state = TrainLiveState.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: Date())
            guard !state.isFinished else { return }
            start(trip: trip, train: train)
        }
    }

    private func startDue(_ store: AppStore, now: Date) {
        guard isEnabled else { return }
        for trip in store.trips where !trip.hasArrived && !isActive(trip.id) && isPlanned(trip.id) {
            guard let train = store.train(for: trip.id) else { continue }
            let item = WidgetTrain.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: now)
            let moving = item.state.status == .running || item.state.status == .upcoming
            guard moving, item.departure - now.timeIntervalSince1970 < Self.lead else { continue }
            start(trip: trip, train: train)
        }
        // Forget plans for trains no longer followed (not ones merely without a reading yet).
        let followed = store.savedTripIDs
        if store.hasLoaded, scheduled.contains(where: { !followed.contains($0) }) {
            scheduled.removeAll { !followed.contains($0) }
        }
        // Trains added, removed, bought or arrived change what the server may start.
        syncStartToken()
    }
}

/// "Live on Lock Screen" in a train's sheet.
struct LiveActivityControl: View {
    @Environment(AppStore.self) private var store
    let trip: Trip
    @State private var startProblem: StartProblem?

    /// Why the activity did not start, with the right advice for each.
    private enum StartProblem: Identifiable {
        case disabled, failed
        var id: Self { self }
        var title: String { self == .disabled ? String(localized: "Live Activities are off") : String(localized: "Couldn't go live") }
        var message: String {
            self == .disabled
                ? String(localized: "Turn on Live Activities for Trainy in Settings, then try again.")
                : String(localized: "The Lock Screen card could not be started just now. Try again in a moment.")
        }
    }

    private var center: LiveActivityCenter { .shared }

    /// True while departure is too far off to go live yet.
    private var farOff: Bool {
        guard !trip.isLive, let train = store.train(for: trip.id) else { return false }
        let item = WidgetTrain.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: Date())
        return item.departure - Date().timeIntervalSince1970 > LiveActivityCenter.lead
    }

    /// Says only what will happen: the server's part only once it has confirmed it.
    private var note: String {
        if center.isActive(trip.id) {
            return center.followedByServer(trip.id)
                ? String(localized: "Updates as the train moves, even with Trainy closed.")
                : String(localized: "Updates as the train moves while Trainy is open.")
        }
        if farOff, center.isPlanned(trip.id) {
            if !center.isEnabled { return String(localized: "Live Activities are off for Trainy in Settings.") }
            return center.startsRemotely(trip.id)
                ? String(localized: "Goes live by itself about 3 hours before departure.")
                : String(localized: "Goes live if you open Trainy in the 3 hours before departure.")
        }
        return String(localized: "Follow this train from your Lock Screen and Dynamic Island.")
    }

    var body: some View {
        if !trip.hasArrived, !trip.isCancelled {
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
                        Toggle("", isOn: .constant(on))
                            .labelsHidden()
                            .tint(Color.green)
                            .allowsHitTesting(false)
                }
                .padding(14)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityValue(on ? "On" : "Off" as LocalizedStringKey)
            .alert(
                startProblem?.title ?? "",
                isPresented: Binding(get: { startProblem != nil }, set: { if !$0 { startProblem = nil } }),
                presenting: startProblem
            ) { _ in
                Button("OK", role: .cancel) {}
            } message: { problem in
                Text(problem.message)
            }
        }
    }

    private func toggle() {
        if center.isActive(trip.id) {
            Task { await center.stop(tripID: trip.id) }
        } else if farOff {
            // Too early to go live; the server (or the app, if open) starts it when due.
            if center.isPlanned(trip.id) { center.cancelPlan(trip.id) } else { center.plan(trip.id) }
        } else if let train = store.train(for: trip.id), center.start(trip: trip, train: train) {
            return
        } else {
            startProblem = center.isEnabled ? .failed : .disabled
        }
    }
}

extension Trip {
    /// The fixed part of this trip's Live Activity, with what only the app
    /// knows: the departure time, the seat and the boarding line.
    func liveActivityAttributes(train: TrainDTO) -> TrainActivityAttributes {
        var info = TrainActivityAttributes.make(train: train, fromCode: fromCode, toCode: toCode)
        // The departure time on the Lock Screen card when a push doesn't give it.
        info.departure = WidgetTrain.make(train: train, fromCode: fromCode, toCode: toCode, now: Date()).departure
        info.seat = liveActivitySeat
        info.boardingNote = liveActivityNote
        return info
    }

    /// Coach and berth for the Lock Screen card: `B4 · 23`.
    var liveActivitySeat: String? {
        seat.map { "\($0.coach) · \($0.berth)" }
    }

    /// The Lock Screen card's line before departure: `Chart prepared · Coach
    /// B4 in the middle`, or whichever half is known.
    var liveActivityNote: String? {
        var parts: [String] = []
        if chartPrepared { parts.append(String(localized: "Chart prepared")) }
        if let coach = seat?.coach {
            if let position = coachPosition, coaches.count > 1 {
                // Where to stand, as in the train's sheet.
                let share = Double(position - 1) / Double(coaches.count - 1)
                if share < 0.34 {
                    parts.append(String(localized: "Coach \(coach) near the engine"))
                } else if share < 0.67 {
                    parts.append(String(localized: "Coach \(coach) in the middle"))
                } else {
                    parts.append(String(localized: "Coach \(coach) towards the rear"))
                }
            } else {
                parts.append(String(localized: "Coach \(coach)"))
            }
        }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }
}
