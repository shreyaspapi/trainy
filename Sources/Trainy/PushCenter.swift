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
            if let ref { PushCenter.shared.openTripID = ref.tripID }
            completionHandler()
        }
    }
}

/// Keeps the Trainy server told which trains this phone follows and which
/// alerts it wants, so it can send push notifications while the app is closed.
///
/// `PUT /v1/devices/:token` is sent a moment after the trains or the alert
/// switches change (and once per launch), and `DELETE` when there is nothing
/// left to tell this phone about.
@MainActor
@Observable
final class PushCenter {
    static let shared = PushCenter()

    /// A train to open, from a tapped notification, Live Activity or widget.
    var openTripID: String?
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

    private static let registeredKey = "pushRegisteredToken"

    /// The token the server has a registration for, so it can be deleted later.
    private var registeredToken: String? {
        get { defaults.string(forKey: Self.registeredKey) }
        set { defaults.set(newValue, forKey: Self.registeredKey) }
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
        if notificationsAllowed { UIApplication.shared.registerForRemoteNotifications() }
        scheduleSync()
    }

    /// Asks for permission the first time it matters: a train was added or an
    /// alert switched on. Never at first launch.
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
        if let knownTrips, !ids.subtracting(knownTrips).isEmpty { askPermission() }
        if let knownPrefs, Self.switchedOn(from: knownPrefs, to: prefs) { askPermission() }
        knownTrips = ids
        knownPrefs = prefs
        scheduleSync()
    }

    /// Deletes this phone's registration on the server (account deleted or data erased).
    func forgetDevice() async {
        syncTask?.cancel()
        if let store { suppressed = registration(store) }
        lastSent = nil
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
        DevicePrefs(platform: store.notifyPlatform, delays: store.notifyDelays, chart: store.notifyChart, arrival: store.notifyArrival)
    }

    private static func switchedOn(from old: DevicePrefs, to new: DevicePrefs) -> Bool {
        (!old.platform && new.platform) || (!old.delays && new.delays) || (!old.chart && new.chart) || (!old.arrival && new.arrival)
    }

    private func registration(_ store: AppStore) -> DeviceRegistration {
        let trips = store.trips.filter { !$0.journeyDate.isEmpty }.map { trip in
            let pnr = trip.pnr.filter(\.isNumber)
            return DeviceTrip(trainNumber: trip.number, date: trip.journeyDate, fromCode: trip.fromCode, toCode: trip.toCode, pnr: pnr.isEmpty ? nil : pnr)
        }
        var prefs = Self.prefs(of: store)
        // Platform alerts are part of Pro.
        prefs.platform = prefs.platform && store.trips.contains { store.hasPro(tripID: $0.id) }
        return DeviceRegistration(environment: Self.environment, prefs: prefs, trips: trips)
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
        let body = registration(store)
        if let suppressed {
            guard body != suppressed else { return }
            self.suppressed = nil
        }
        if let token = deviceToken, notificationsAllowed, body.isWorthSending {
            guard body != lastSent || registeredToken != token else { return }
            if let old = registeredToken, old != token {
                // APNs gave this phone a new token; the old one is dead.
                try? await api.unregisterDevice(token: old)
            }
            do {
                try await api.registerDevice(token: token, body)
                lastSent = body
                registeredToken = token
            } catch {
                // Tried again on the next change (at most a minute away while trains load).
            }
        } else if let old = registeredToken, deviceToken != nil || !notificationsAllowed {
            // No trains, every alert off, or notifications turned off in Settings.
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
