import Foundation
import Observation
import SwiftUI
import TrainyCore
import UIKit
import UserNotifications

/// Receives the APNs device token and notification taps.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        // The device token is needed for Live Activities even without alert
        // permission. Listening starts here, not in a view, because iOS can
        // launch Trainy in the background to hand over a Live Activity the
        // server started.
        application.registerForRemoteNotifications()
        Task { @MainActor in LiveActivityCenter.shared.listen() }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = PushToken.hex(deviceToken)
        Task { @MainActor in PushCenter.shared.deviceToken = token }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // Nothing to do: without a token the server simply has nowhere to send.
    }

    /// Alerts still show while Trainy is open.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    /// Tapping an alert opens its train when it is in My Trains.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let ref = PushTripRef(userInfo: response.notification.request.content.userInfo)
        Task { @MainActor in
            if let friend = ref?.friendID {
                PushCenter.shared.openFriendID = friend
            } else if let ref {
                PushCenter.shared.openTripID = ref.tripID
            }
            completionHandler()
        }
    }
}

/// Keeps the Trainy server told which trains this phone follows and which
/// alerts it wants, so it can send push notifications while the app is closed.
///
/// `PUT /v1/devices/:token` is sent a moment after the trains or the alert
/// switches change (and once per launch), and `DELETE` when there is nothing
/// left to tell this phone about. The registration also stays while Live
/// Activities need it: the server only follows a Live Activity whose phone is
/// registered (with every alert off when notifications aren't allowed).
@MainActor
@Observable
final class PushCenter {
    static let shared = PushCenter()

    /// A train to open, from a tapped notification, Live Activity or widget.
    var openTripID: String?
    /// A friend to show, from a tapped alert about their train.
    var openFriendID: String?
    private(set) var authorization: UNAuthorizationStatus = .notDetermined

    var notificationsAllowed: Bool {
        authorization == .authorized || authorization == .provisional || authorization == .ephemeral
    }

    /// Which APNs gateway this build's tokens belong to.
    static var environment: PushEnvironment {
        #if DEBUG
        return .sandbox
        #else
        return .production
        #endif
    }

    @ObservationIgnored var deviceToken: String? {
        didSet { if deviceToken != oldValue { scheduleSync() } }
    }

    @ObservationIgnored private weak var store: AppStore?
    @ObservationIgnored private let defaults = UserDefaults.standard
    /// What the server last accepted. Kept in memory only, so every launch sends once.
    @ObservationIgnored private var lastSent: DeviceRegistration?
    /// Set after the registration was deleted on purpose (account deleted, data
    /// erased): nothing is sent again until the trains or switches change.
    @ObservationIgnored private var suppressed: DeviceRegistration?
    @ObservationIgnored private var syncTask: Task<Void, Never>?
    @ObservationIgnored private var syncing = false
    @ObservationIgnored private var syncAgain = false
    @ObservationIgnored private var knownTrips: Set<String>?
    @ObservationIgnored private var knownPrefs: DevicePrefs?
    @ObservationIgnored private var knownFriends: Set<String>?

    private static let registeredKey = "pushRegisteredToken"

    /// The token the server has a registration for, so it can be deleted later.
    private var registeredToken: String? {
        get { defaults.string(forKey: Self.registeredKey) }
        set { defaults.set(newValue, forKey: Self.registeredKey) }
    }

    /// The device token the server knows this phone by. Live Activity and
    /// push-to-start registrations name it. Kept across launches, so it is
    /// there even when iOS launches Trainy in the background.
    var serverDeviceToken: String? { registeredToken }

    /// Something other than the store changed what should be registered (Live
    /// Activities). `force` sends the registration again even when unchanged
    /// (the server said it no longer knows this phone).
    func needsSync(force: Bool = false) {
        if force { lastSent = nil }
        scheduleSync()
    }

    private var api: TrainyAPI { TrainyAPI(baseURL: AppConfig.server) }

    func attach(_ store: AppStore) async {
        self.store = store
        await refreshAuthorization()
    }

    /// Reads the notification permission again (it can change in Settings) and
    /// asks APNs for this phone's token when allowed.
    func refreshAuthorization() async {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        authorization = settings.authorizationStatus
        // Asked for even without permission: Live Activities need it too.
        UIApplication.shared.registerForRemoteNotifications()
        scheduleSync()
    }

    /// Asks for permission the first time it matters: a train or a friend was
    /// added, or an alert switched on. Never at first launch.
    func askPermission() {
        guard authorization == .notDetermined else { return }
        Task {
            _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
            await refreshAuthorization()
        }
    }

    /// Called whenever the trains or the alert switches may have changed.
    func storeChanged() {
        guard let store else { return }
        let ids = Set(store.trips.map(\.id))
        let prefs = Self.prefs(of: store)
        // Friends with alerts on: someone who only follows friends is asked too.
        let friends = Set(store.deviceFriendTrips.map(\.friendID))
        if let knownTrips, !ids.subtracting(knownTrips).isEmpty { askPermission() }
        if let knownPrefs, Self.switchedOn(from: knownPrefs, to: prefs) { askPermission() }
        if let knownFriends, !friends.subtracting(knownFriends).isEmpty { askPermission() }
        knownTrips = ids
        knownPrefs = prefs
        knownFriends = friends
        scheduleSync()
    }

    /// Deletes this phone's registration on the server (account deleted or data erased).
    func forgetDevice() async {
        syncTask?.cancel()
        if let store { suppressed = registration(store) }
        lastSent = nil
        // The server drops the push-to-start token with the device.
        LiveActivityCenter.shared.deviceForgotten()
        guard let token = registeredToken ?? deviceToken else { return }
        do {
            try await api.unregisterDevice(token: token)
            registeredToken = nil
        } catch let error as APIError where error.kind == .notFound {
            registeredToken = nil
        } catch {}
    }

    /// Opens a `trainy://train/...` link from the Live Activity or widget.
    func open(_ url: URL) {
        if let ref = PushTripRef(url: url) { openTripID = ref.tripID }
    }

    // MARK: Registration

    private static func prefs(of store: AppStore) -> DevicePrefs {
        DevicePrefs(platform: store.notifyPlatform, delays: store.notifyDelays, chart: store.notifyChart, arrival: store.notifyArrival, journey: store.notifyJourney)
    }

    private static func switchedOn(from old: DevicePrefs, to new: DevicePrefs) -> Bool {
        (!old.platform && new.platform) || (!old.delays && new.delays) || (!old.chart && new.chart)
            || (!old.arrival && new.arrival) || (!old.journey && new.journey)
    }

    private func registration(_ store: AppStore) -> DeviceRegistration {
        var prefs = Self.prefs(of: store)
        // Alerts can't show without permission: the server is then told none are wanted.
        if !notificationsAllowed { prefs = DevicePrefs(platform: false, delays: false, chart: false, arrival: false) }
        let friendTrips = notificationsAllowed ? store.deviceFriendTrips : []
        let trips = store.trips.filter { !$0.journeyDate.isEmpty }.map { trip in
            let pnr = trip.pnr.filter(\.isNumber)
            // Platform alerts are part of Pro, unlocked per train: a Journey Pass covers only its own.
            return DeviceTrip(
                trainNumber: trip.number, date: trip.journeyDate, fromCode: trip.fromCode, toCode: trip.toCode,
                pnr: pnr.isEmpty ? nil : pnr, platform: prefs.platform && store.hasPro(tripID: trip.id)
            )
        }
        prefs.platform = trips.contains { $0.platform == true }
        return DeviceRegistration(environment: Self.environment, prefs: prefs, trips: trips, friendTrips: friendTrips)
    }

    /// Whether the server should keep a registration for this phone: alerts to
    /// send (about the user's trains or friends'), or Live Activities it
    /// follows or starts.
    private func isWanted(_ body: DeviceRegistration) -> Bool {
        if !body.friendTrips.isEmpty { return true }
        guard !body.trips.isEmpty else { return false }
        return body.prefs.any || LiveActivityCenter.shared.needsServer
    }

    private func scheduleSync() {
        syncTask?.cancel()
        syncTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await self?.sync()
        }
    }

    private func sync() async {
        guard !syncing else {
            syncAgain = true
            return
        }
        syncing = true
        defer { syncing = false }
        repeat {
            syncAgain = false
            await syncOnce()
        } while syncAgain
    }

    private func syncOnce() async {
        guard let store else { return }
        // While some train in My Trains has no reading, `trips` is short of
        // it: sending now would drop it from the server's watch list, or
        // delete the registration outright. The next load tries again.
        guard !store.tripsIncomplete else { return }
        let body = registration(store)
        if let suppressed {
            guard body != suppressed else { return }
            self.suppressed = nil
        }
        let wanted = isWanted(body)
        if let token = deviceToken, wanted {
            guard body != lastSent || registeredToken != token else { return }
            if let old = registeredToken, old != token {
                // APNs gave this phone a new token; the old one is dead.
                try? await api.unregisterDevice(token: old)
            }
            do {
                try await api.registerDevice(token: token, body)
                lastSent = body
                registeredToken = token
                // Live Activity tokens waiting for a registered device can go now.
                LiveActivityCenter.shared.deviceRegistered()
            } catch {
                // Tried again on the next change (at most a minute away while trains load).
            }
        } else if !wanted, let old = registeredToken, deviceToken != nil || !notificationsAllowed {
            // No trains, or no alerts wanted and no Live Activity to follow.
            do {
                try await api.unregisterDevice(token: old)
                registeredToken = nil
                lastSent = nil
            } catch let error as APIError where error.kind == .notFound {
                registeredToken = nil
                lastSent = nil
            } catch {}
        }
    }
}
