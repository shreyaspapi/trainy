import EventKit
import Foundation
import Observation
import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

/// Addresses used in Settings.
enum TrainyLinks {
    static let website = URL(string: "https://trainy.co.in")!
    static let privacy = URL(string: "https://trainy.co.in/privacy")!
    static let support = URL(string: "https://trainy.co.in/support")!
    static let coffee = URL(string: "https://buymeacoffee.com/shreyaspapi")!
    static let weatherAttribution = URL(string: "https://weatherkit.apple.com/legal-attribution.html")!
    /// Train data partner; they asked for a "Data by RailRadar" link in the app.
    static let railRadar = URL(string: "https://railradar.in")!

    static let email = "shreyas@trainy.co.in"
    static let phone = "+91 98345 47140"
    static let emailURL = URL(string: "mailto:shreyas@trainy.co.in")!
    static let whatsAppURL = URL(string: "https://wa.me/919834547140")!
    static let callURL = URL(string: "tel:+919834547140")!

    /// Trainy's App Store ID (the number in its apps.apple.com link).
    static let appStoreID: String? = "6845614058"

    /// Where an invite sends people.
    static var appStore: URL {
        appStoreID.flatMap { URL(string: "https://apps.apple.com/app/id\($0)") } ?? website
    }

    /// The App Store page opened straight at "Write a Review".
    static var writeReview: URL? {
        appStoreID.flatMap { URL(string: "https://apps.apple.com/app/id\($0)?action=write-review") }
    }
}

// MARK: - Units and Time

/// 24 or 12-hour times and km or miles. Kept in the App Group so the widget
/// and the Lock Screen format times the same way as the app.
@MainActor
@Observable
final class UnitsSettings {
    static let shared = UnitsSettings()

    private(set) var units: DisplayUnits

    private init() {
        units = DisplayUnits.read(from: SharedContainer.defaults)
    }

    /// Makes the formatters use the saved choice.
    func apply() {
        DisplayUnits.current = units
    }

    /// Saves a new choice and redraws everything that shows times and distances.
    func update(_ new: DisplayUnits, store: AppStore) {
        guard new != units else { return }
        units = new
        new.write(to: SharedContainer.defaults)
        apply()
        store.reformat()
        WidgetCenter.shared.reloadAllTimelines()
    }
}

// MARK: - Calendar Sync

/// Adds an event to the user's calendar for each upcoming train in My Trains,
/// once. Asks only for write-only access, so Trainy never sees the calendar;
/// that also means it can't move or remove an event afterwards, which is why
/// the event's times are the timetable's and the notes say so.
@MainActor
@Observable
final class CalendarSync {
    static let shared = CalendarSync()

    /// The switch on the Calendar Sync page.
    private(set) var isOn: Bool
    private(set) var access: EKAuthorizationStatus
    /// Trains added to the calendar so far.
    private(set) var addedCount = 0
    /// Something to tell the user, shown on the Calendar Sync page.
    private(set) var problem: String?

    /// Made the first time it's needed, so launching with Calendar Sync off costs nothing.
    @ObservationIgnored private var madeStore: EKEventStore?
    @ObservationIgnored private let defaults = UserDefaults.standard
    /// Saved trip ids that already have an event.
    @ObservationIgnored private var added: Set<String>

    private enum Keys {
        static let on = "calendarSyncOn"
        static let added = "calendarSyncAdded"
    }

    private init() {
        isOn = defaults.bool(forKey: Keys.on)
        access = EKEventStore.authorizationStatus(for: .event)
        let saved = Set(defaults.stringArray(forKey: Keys.added) ?? [])
        added = CalendarPlan.prune(saved, today: IST.isoDay(Date()))
        addedCount = added.count
        if added != saved { saveAdded() }
    }

    private var eventStore: EKEventStore {
        if let madeStore { return madeStore }
        let made = EKEventStore()
        madeStore = made
        return made
    }

    var canWrite: Bool { access == .writeOnly || access == .fullAccess }
    var isDenied: Bool { access == .denied || access == .restricted }

    /// Asks for calendar access the first time, then adds every upcoming train.
    func turnOn(_ store: AppStore) async {
        problem = nil
        do {
            let granted = try await eventStore.requestWriteOnlyAccessToEvents()
            refreshAccess()
            guard granted else {
                // The page explains how to allow it in Settings.
                setOn(false)
                return
            }
            setOn(true)
            addMissing(store)
        } catch {
            refreshAccess()
            setOn(false)
            problem = String(localized: "Calendar access couldn't be asked for. Try again.")
        }
    }

    /// Stops adding trains. Events already added stay in the calendar.
    func turnOff() {
        setOn(false)
        problem = nil
    }

    /// Called whenever My Trains changes (see `AppServices`).
    func storeChanged(_ store: AppStore) {
        guard isOn else { return }
        refreshAccess()
        guard canWrite else { return }
        addMissing(store)
    }

    /// Calendar access may have changed in Settings.
    func refreshAccess() {
        access = EKEventStore.authorizationStatus(for: .event)
    }

    private func setOn(_ value: Bool) {
        isOn = value
        defaults.set(value, forKey: Keys.on)
    }

    private func addMissing(_ store: AppStore) {
        let drafts = store.trips.compactMap { trip in
            store.train(for: trip.id).flatMap { CalendarPlan.draft(trip: trip, train: $0) }
        }
        let pending = CalendarPlan.pending(drafts, added: added, now: Date())
        guard !pending.isEmpty else { return }
        guard let calendar = eventStore.defaultCalendarForNewEvents else {
            problem = String(localized: "There's no calendar to add to. Choose a default calendar in the Calendar app's settings.")
            return
        }
        for draft in pending {
            let event = EKEvent(eventStore: eventStore)
            event.calendar = calendar
            event.title = draft.title
            event.startDate = draft.start
            event.endDate = draft.end
            event.timeZone = IST.zone
            event.location = draft.location
            event.notes = draft.notes
            event.url = draft.url
            do {
                try eventStore.save(event, span: .thisEvent, commit: true)
                added.insert(draft.tripID)
                problem = nil
            } catch {
                problem = String(localized: "\(draft.title) couldn't be added to your calendar.")
            }
        }
        addedCount = added.count
        saveAdded()
    }

    private func saveAdded() {
        defaults.set(Array(added), forKey: Keys.added)
    }
}

// MARK: - Export

/// Everything Trainy keeps about you on this phone, as a JSON file to save
/// or send. Never includes the sign-in token or the share key.
enum DataExport {
    private struct File: Encodable {
        struct Train: Encodable {
            let number: String
            let name: String
            let date: String
            let from: String
            let to: String
            let pnr: String?
            let seat: String?
        }

        struct Settings: Encodable {
            let platformAlerts: Bool
            let delayAlerts: Bool
            let chartAlerts: Bool
            let arrivalAlerts: Bool
            let alongTheWayAlerts: Bool
            let wakeUpAlarm: Bool
            let friendAlertsDefault: String
            /// Friends with their own alert level, by name.
            let friendAlerts: [String: String]
            /// Friends this phone hides its trains and Passport from, by name.
            let hiddenFrom: [String]
            let liveActivitiesStartByThemselves: Bool
            let calendarSync: Bool
            let timeFormat: String
            let distanceUnit: String
            let signedInWithApple: Bool
        }

        let exportedAt: Date
        let app: String
        let name: String
        let myTrains: [Train]
        let pastTrips: [PastTrip]
        let friends: [String]
        let settings: Settings
    }

    /// Writes the file to a temporary folder and returns where.
    @MainActor
    static func write(_ store: AppStore) throws -> URL {
        let units = UnitsSettings.shared.units
        var seenFriends = Set<String>()
        // Friends by name only: share codes stay out of the file.
        let names = Dictionary(store.friends.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        var friendAlerts: [String: String] = [:]
        for friend in store.friends {
            if let level = store.ownAlertLevel(for: friend.id) { friendAlerts[friend.name] = level.title }
        }
        let file = File(
            exportedAt: Date(),
            app: "Trainy \(AppVersion.text)",
            name: store.userName,
            myTrains: store.trips.map { trip in
                File.Train(
                    number: trip.number, name: trip.name, date: trip.journeyDate,
                    from: "\(trip.fromStation) (\(trip.fromCode))", to: "\(trip.toStation) (\(trip.toCode))",
                    pnr: trip.hasTicket ? trip.pnr : nil,
                    seat: trip.seat.map { "Coach \($0.coach), Berth \($0.berth)" }
                )
            },
            pastTrips: store.pastTrips,
            friends: store.friends.map(\.name).filter { !$0.isEmpty && seenFriends.insert($0).inserted },
            settings: File.Settings(
                platformAlerts: store.notifyPlatform,
                delayAlerts: store.notifyDelays,
                chartAlerts: store.notifyChart,
                arrivalAlerts: store.notifyArrival,
                alongTheWayAlerts: store.notifyJourney,
                wakeUpAlarm: store.wakeAlarm,
                friendAlertsDefault: store.friendAlertDefault.title,
                friendAlerts: friendAlerts,
                hiddenFrom: store.hiddenFriends.compactMap { names[$0] }.sorted(),
                liveActivitiesStartByThemselves: LiveActivityCenter.shared.autoStart,
                calendarSync: CalendarSync.shared.isOn,
                timeFormat: units.clock.title,
                distanceUnit: units.distance.short,
                signedInWithApple: store.isSignedIn
            )
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        encoder.dateEncodingStrategy = .iso8601
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("Trainy data.json")
        try encoder.encode(file).write(to: url, options: .atomic)
        return url
    }
}

/// `1.1 (12)`
enum AppVersion {
    static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }

    static var build: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
    }

    static var text: String { "\(version) (\(build))" }
}
