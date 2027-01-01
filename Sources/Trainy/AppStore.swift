import AuthenticationServices
import CryptoKit
import Foundation
import Observation
import SwiftUI
import TrainyCore

enum AppConfig {
    /// The Trainy API. Every screen's data comes from here.
    static let server = URL(string: "https://api.trainy.co.in")!
}

/// A train the user follows. Only this is stored on the phone; everything
/// shown about it is fetched from the server.
struct SavedTrip: Codable, Hashable, Identifiable {
    let trainNumber: String
    var date: String
    var pnr: String?

    var id: String { "\(trainNumber)-\(date)" }
}

/// A train the user follows for a friend who doesn't share their own trains.
/// It shows on the Friends tab under the friend's name, not in My Trains.
struct FriendTrain: Codable, Hashable, Identifiable {
    var id = UUID().uuidString
    let name: String
    let trainNumber: String
    var date: String
    let fromCode: String
    let toCode: String

    /// Friend rows from shares use the share code as id; these never clash with it.
    var rowID: String { "mine-\(id)" }
    /// Trains added for the same friend share a key and show as one row.
    var key: String { TripBuilder.friendKey(name) }
}

/// This phone's own share: the code friends enter and the key that updates it.
struct MyShare: Codable {
    let code: String
    let key: String
    /// What was last sent, so unchanged trains aren't sent again.
    var sent: ShareRequest?
    var sentAt: Date?
}

/// A signed-in Trainy account. Kept in the Keychain, never logged.
struct AccountSession: Codable {
    let token: String
    let accountID: String
    /// Apple's ID for this person in this app, to ask Apple whether the sign-in still stands.
    let appleUserID: String
}

/// The last readings fetched from the server, kept on disk so saved trains
/// and friends still show (as old data) after a relaunch without a connection.
private struct Readings: Codable {
    struct Saved: Codable {
        let id: String
        let train: TrainDTO
        let pnr: PNRDTO?
    }

    struct Friend: Codable {
        let code: String
        let share: ShareDTO
        let trip: SharedTripDTO?
        let train: TrainDTO?
    }

    var saved: [Saved] = []
    var friends: [Friend] = []
    var friendTrains: [String: TrainDTO] = [:]
    /// When each reading was fetched, keyed by saved trip id, share code or friend train id.
    /// Missing in files written before this was added.
    var fetchedAt: [String: Date]?

    /// In Application Support, which iOS never empties on its own: the wake-up
    /// alarms, the widget and the share all lean on these readings offline.
    static var file: URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("readings.json")
    }

    /// Where older builds kept them. iOS may clear Caches when space runs low.
    static var oldFile: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("readings.json")
    }

    /// Moves readings left in Caches by an older build, once. The file keeps
    /// its modification date, which stands in for missing fetch times.
    static func moveOldFile() {
        let manager = FileManager.default
        guard manager.fileExists(atPath: oldFile.path) else { return }
        if manager.fileExists(atPath: file.path) {
            try? manager.removeItem(at: oldFile)
        } else {
            try? manager.moveItem(at: oldFile, to: file)
        }
    }
}

/// Something worth telling the user about one of their trains.
struct AppAlert: Codable, Identifiable, Hashable {
    var id = UUID()
    let title: String
    let body: String
    let date: Date
}

/// A train in My Trains with nothing to show: its first load hasn't worked,
/// or the server no longer has the run. Listed so it can still be removed.
struct UnloadedTrip: Identifiable, Hashable {
    let id: String
    let trainNumber: String
    /// The run's start date, `yyyy-MM-dd`.
    let date: String
    /// True when the server says this run doesn't exist or doesn't leave that day.
    let unavailable: Bool
}

/// A train that was looked up and can be added to My Trains.
struct PendingTrip {
    let trip: Trip
    let saved: SavedTrip
    let train: TrainDTO?
    let pnr: PNRDTO?
    /// When the train's reading was taken: an old one the server fell back on is dated then.
    var readAt: Date?
}

enum ServerStatus: Equatable {
    case notChecked
    case checking
    case online(provider: String, used: Int?, limit: Int?)
    case offline(String)
}

/// A list loaded for one screen, with what to say when it could not be loaded.
struct Loaded<Value> {
    var value: Value
    var isSample = false
    var message: String?
}

/// Everything the screens show, and the only place that talks to the server.
///
/// When the server can't be reached it keeps showing the last data it loaded
/// and tries again about once a minute.
@MainActor
@Observable
final class AppStore {
    // MARK: Settings (kept between launches)

    var userName: String {
        didSet {
            defaults.set(userName, forKey: Keys.name)
            scheduleSync()
        }
    }
    /// False until the welcome screen has been seen once.
    var hasOnboarded: Bool { didSet { defaults.set(hasOnboarded, forKey: Keys.onboarded) } }
    var notifyPlatform: Bool { didSet { defaults.set(notifyPlatform, forKey: Keys.notifyPlatform) } }
    var notifyDelays: Bool { didSet { defaults.set(notifyDelays, forKey: Keys.notifyDelays) } }
    var notifyChart: Bool { didSet { defaults.set(notifyChart, forKey: Keys.notifyChart) } }
    var notifyArrival: Bool { didSet { defaults.set(notifyArrival, forKey: Keys.notifyArrival) } }
    /// Along the way: leaving the boarding station and the user's stop being next.
    var notifyJourney: Bool { didSet { defaults.set(notifyJourney, forKey: Keys.notifyJourney) } }
    /// An alarm before the user's stop on overnight trains (see `WakeAlarmCenter`).
    var wakeAlarm: Bool { didSet { defaults.set(wakeAlarm, forKey: Keys.wakeAlarm) } }
    /// Alerts about friends' trains, unless a friend has their own setting.
    var friendAlertDefault: FriendAlertLevel { didSet { defaults.set(friendAlertDefault.rawValue, forKey: Keys.friendAlertDefault) } }
    /// Per friend row (share code, or a train added for a friend): their own alert level.
    private(set) var friendAlertLevels: [String: FriendAlertLevel] {
        didSet { if let data = try? JSONEncoder().encode(friendAlertLevels) { defaults.set(data, forKey: Keys.friendAlertLevels) } }
    }
    /// Friends this phone's trains and Passport are hidden from.
    private(set) var hiddenFriends: Set<String> { didSet { defaults.set(Array(hiddenFriends), forKey: Keys.hiddenFriends) } }
    /// Friends who added this phone's code (so sharing goes both ways).
    private(set) var followerCodes: Set<String> { didSet { defaults.set(Array(followerCodes), forKey: Keys.followerCodes) } }
    /// Who can open this phone's Passport, and which parts friends see.
    /// Kept on this phone; the share sends only what it allows.
    var passportSharing: PassportSharing {
        didSet {
            guard passportSharing != oldValue else { return }
            if let data = try? JSONEncoder().encode(passportSharing) { defaults.set(data, forKey: Keys.passportSharing) }
            Task { await syncShare() }
        }
    }

    // MARK: What the screens read

    private(set) var trips: [Trip] = []
    /// Trains in My Trains that have no reading to build a row from.
    private(set) var unloadedTrips: [UnloadedTrip] = []
    private(set) var friends: [FriendTrip] = []
    private(set) var status: ServerStatus = .notChecked
    private(set) var isLoading = false
    /// False until the first attempt to load has finished.
    private(set) var hasLoaded = false
    private var history: [PastTrip]
    private var ownAlerts: [AppAlert]

    var initials: String { Format.initials(userName) }

    /// Finished journeys for the Passport.
    var pastTrips: [PastTrip] { history }

    /// Every train in My Trains, including ones whose data has not loaded, so
    /// `trips` missing one does not mean it was removed.
    var savedTripIDs: Set<String> { Set(saved.map(\.id)) }

    /// True while some train in My Trains has nothing to show yet: before its
    /// first load, or after its request failed with no earlier reading to
    /// fall back on. `trips` is then shorter than My Trains, and must not be
    /// taken as the whole list (by the share, push registration or widget).
    var tripsIncomplete: Bool {
        saved.contains { fetched[$0.id] == nil && !unfetchable.contains($0.id) }
    }

    var alerts: [AppAlert] { ownAlerts }

    /// True when the last attempt to reach the server failed.
    var isOffline: Bool {
        if case .offline = status { return true }
        return false
    }

    /// Set while some of the trains shown could not be refreshed (offline, or
    /// the server is up but train requests fail): when the oldest one shown was fetched.
    private(set) var staleSince: Date?
    /// Set when the server answered but some train requests failed, even when
    /// nothing was loaded before (so there is no `staleSince`).
    private(set) var refreshFailed = false

    // MARK: Private state

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private var saved: [SavedTrip]
    @ObservationIgnored private var shareCodes: [String]
    /// Friend codes whose share already knows this phone added it, so their phone adds this one back.
    @ObservationIgnored private var toldFriends: Set<String>
    /// Friends removed here; they are not added back when they appear among the followers.
    @ObservationIgnored private var removedFriends: Set<String>
    /// Per saved train: the last arrival delay a live reading showed, in minutes.
    @ObservationIgnored private var seenDelays: [String: Int]
    /// Set once the user has shared their trains; kept in step with My Trains.
    /// Lives in the Keychain, so the code survives reinstalling the app.
    private(set) var myShare: MyShare? {
        didSet {
            Keychain.setValue(myShare, Keys.myShare)
            scheduleSync()
        }
    }
    /// Set while signed in with Apple; everything above then syncs to the account.
    private(set) var session: AccountSession? { didSet { Keychain.setValue(session, Keys.session) } }
    /// Said once on Profile after the account was signed out from elsewhere.
    var accountNotice: String?
    /// When this phone and the account last agreed.
    private(set) var lastSynced: Date? { didSet { defaults.set(lastSynced, forKey: Keys.lastSynced) } }
    @ObservationIgnored private var syncTask: Task<Void, Never>?
    @ObservationIgnored private var pushing = false
    @ObservationIgnored private var applyingRemote = false
    @ObservationIgnored private var lastPull = Date.distantPast
    @ObservationIgnored private var checkedApple = false
    /// Set while signing out or deleting the account: the token is being
    /// ended on purpose, so a 401 meanwhile is no news to the user.
    @ObservationIgnored private var endingSession = false
    private(set) var friendTrains: [FriendTrain]
    @ObservationIgnored private var fetched: [String: (train: TrainDTO, pnr: PNRDTO?)] = [:]
    /// Per share code: the share and the train chosen to show (nil when none is coming up).
    @ObservationIgnored private var friendData: [String: (share: ShareDTO, shown: (trip: SharedTripDTO, train: TrainDTO)?)] = [:]
    @ObservationIgnored private var friendTrainData: [String: TrainDTO] = [:]
    /// When each reading above was fetched, keyed like the three dictionaries.
    @ObservationIgnored private var fetchedAt: [String: Date] = [:]
    /// Train requests that failed during the current load.
    @ObservationIgnored private var failedFetches = 0
    /// Trains the server answered during the current load with an old reading
    /// it kept (the provider could not be asked): shown, but as old.
    @ObservationIgnored private var staleAnswers = 0
    /// Saved trains the server says never leave on their date. They can't be
    /// shown, and asking again won't help, so they don't hold anything up.
    @ObservationIgnored private var unfetchable: Set<String> = []
    @ObservationIgnored private var syncingShare = false
    @ObservationIgnored private var lastFetch = Date.distantPast
    @ObservationIgnored private var lastAttempt = Date.distantPast
    @ObservationIgnored private var refreshAgain = false

    private enum Keys {
        static let name = "userName"
        static let notifyPlatform = "notifyPlatform", notifyDelays = "notifyDelays"
        static let notifyChart = "notifyChart", notifyArrival = "notifyArrival"
        static let notifyJourney = "notifyJourney", wakeAlarm = "wakeAlarm"
        static let friendAlertDefault = "friendAlertDefault", friendAlertLevels = "friendAlertLevels"
        static let hiddenFriends = "hiddenFriendCodes", followerCodes = "followerCodes", passportSharing = "passportSharing"
        static let saved = "savedTrips", shares = "friendShareCodes", myShare = "myShare", friendTrains = "friendTrains"
        static let toldFriends = "toldFriendCodes", removedFriends = "removedFriendCodes", seenDelays = "seenDelays"
        static let history = "pastTrips", alerts = "alerts"
        static let dataVersion = "dataVersion"
        // Renamed when the welcome screen was redesigned, so it shows once more.
        static let onboarded = "welcomeSeen", session = "session"
        static let syncedAt = "syncedAt", syncedHash = "syncedHash", lastSynced = "lastSynced"
        /// The account the trains, friends and Passport on this phone belong to.
        static let dataOwner = "dataOwner"
    }

    init() {
        let defaults = UserDefaults.standard
        defaults.register(defaults: [
            Keys.name: "",
            Keys.notifyPlatform: true, Keys.notifyDelays: true, Keys.notifyChart: true, Keys.notifyArrival: true,
            Keys.notifyJourney: false, Keys.wakeAlarm: false, Keys.friendAlertDefault: FriendAlertLevel.arrived.rawValue,
        ])
        // Builds before 1.0 seeded demo trains, friends and journeys from a
        // development server. Clear them once so the app starts empty.
        if defaults.integer(forKey: Keys.dataVersion) < 2 {
            for key in [Keys.saved, Keys.shares, Keys.history, Keys.alerts, Keys.name,
                        "myShareCodes", "seededSampleTrips", "serverAddress", "useSampleData"] {
                defaults.removeObject(forKey: key)
            }
            defaults.set(2, forKey: Keys.dataVersion)
        }
        userName = defaults.string(forKey: Keys.name) ?? ""
        hasOnboarded = defaults.bool(forKey: Keys.onboarded)
        session = Keychain.value(AccountSession.self, Keys.session)
        lastSynced = defaults.object(forKey: Keys.lastSynced) as? Date
        notifyPlatform = defaults.bool(forKey: Keys.notifyPlatform)
        notifyDelays = defaults.bool(forKey: Keys.notifyDelays)
        notifyChart = defaults.bool(forKey: Keys.notifyChart)
        notifyArrival = defaults.bool(forKey: Keys.notifyArrival)
        notifyJourney = defaults.bool(forKey: Keys.notifyJourney)
        wakeAlarm = defaults.bool(forKey: Keys.wakeAlarm)
        friendAlertDefault = FriendAlertLevel(rawValue: defaults.string(forKey: Keys.friendAlertDefault) ?? "") ?? .arrived
        friendAlertLevels = Self.read([String: FriendAlertLevel].self, Keys.friendAlertLevels, defaults) ?? [:]
        hiddenFriends = Set(defaults.stringArray(forKey: Keys.hiddenFriends) ?? [])
        followerCodes = Set(defaults.stringArray(forKey: Keys.followerCodes) ?? [])
        passportSharing = Self.read(PassportSharing.self, Keys.passportSharing, defaults) ?? .standard
        saved = Self.read([SavedTrip].self, Keys.saved, defaults) ?? []
        shareCodes = defaults.stringArray(forKey: Keys.shares) ?? []
        toldFriends = Set(defaults.stringArray(forKey: Keys.toldFriends) ?? [])
        removedFriends = Set(defaults.stringArray(forKey: Keys.removedFriends) ?? [])
        seenDelays = defaults.dictionary(forKey: Keys.seenDelays) as? [String: Int] ?? [:]
        // Builds from December 2026 kept the share in UserDefaults; move it
        // over, unless the Keychain already has one (a reinstall's survivor).
        let keychainShare = Keychain.value(MyShare.self, Keys.myShare)
        let oldShare = Self.read(MyShare.self, Keys.myShare, defaults)
        myShare = keychainShare ?? oldShare
        if let oldShare {
            if keychainShare == nil { Keychain.setValue(oldShare, Keys.myShare) }
            defaults.removeObject(forKey: Keys.myShare)
        }
        friendTrains = Self.read([FriendTrain].self, Keys.friendTrains, defaults) ?? []
        history = Self.read([PastTrip].self, Keys.history, defaults) ?? []
        ownAlerts = Self.read([AppAlert].self, Keys.alerts, defaults) ?? []
        // Signed in before the owner was kept: the lists are that account's.
        if let session, defaults.string(forKey: Keys.dataOwner) == nil {
            defaults.set(session.accountID, forKey: Keys.dataOwner)
        }
        // 24 or 12-hour times, km or miles, before any row is built.
        UnitsSettings.shared.apply()
        restoreReadings()
        rebuild()
    }

    /// Builds every row again from the data already loaded, for example after
    /// Units and Time changed.
    func reformat() {
        rebuild()
    }

    /// Shows the last readings until fresh ones arrive.
    private func restoreReadings() {
        Readings.moveOldFile()
        guard let data = try? Data(contentsOf: Readings.file),
              let readings = try? JSONDecoder().decode(Readings.self, from: data) else { return }
        for item in readings.saved where saved.contains(where: { $0.id == item.id }) {
            fetched[item.id] = (item.train, item.pnr)
        }
        for item in readings.friends where shareCodes.contains(item.code) {
            let shown = item.trip.flatMap { trip in item.train.map { (trip: trip, train: $0) } }
            friendData[item.code] = (item.share, shown)
        }
        for item in friendTrains {
            friendTrainData[item.id] = readings.friendTrains[item.id]
        }
        let written = (try? FileManager.default.attributesOfItem(atPath: Readings.file.path))?[.modificationDate] as? Date
        for key in readingKeys {
            fetchedAt[key] = readings.fetchedAt?[key] ?? written
        }
        // Old until the first load says otherwise.
        staleSince = oldestReading()
    }

    /// Keys of everything that can show a reading right now.
    private var readingKeys: [String] {
        saved.map(\.id) + shareCodes + friendTrains.map(\.id)
    }

    private func oldestReading() -> Date? {
        readingKeys.compactMap { fetchedAt[$0] }.min()
    }

    private func saveReadings() {
        var readings = Readings()
        readings.saved = saved.compactMap { item in
            fetched[item.id].map { Readings.Saved(id: item.id, train: $0.train, pnr: $0.pnr) }
        }
        readings.friends = shareCodes.compactMap { code in
            friendData[code].map { Readings.Friend(code: code, share: $0.share, trip: $0.shown?.trip, train: $0.shown?.train) }
        }
        readings.friendTrains = friendTrainData.filter { id, _ in friendTrains.contains { $0.id == id } }
        readings.fetchedAt = Dictionary(readingKeys.compactMap { key in fetchedAt[key].map { (key, $0) } }, uniquingKeysWith: { first, _ in first })
        if let data = try? JSONEncoder().encode(readings) {
            var file = Readings.file
            try? data.write(to: file, options: .atomic)
            // Fetched again after a restore, so not worth space in the iCloud backup.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? file.setResourceValues(values)
        }
    }

    private static func read<T: Decodable>(_ type: T.Type, _ key: String, _ defaults: UserDefaults) -> T? {
        defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    private func write<T: Encodable>(_ value: T, _ key: String) {
        if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: key) }
        scheduleSync()
    }

    private func saveShareCodes() {
        defaults.set(shareCodes, forKey: Keys.shares)
        scheduleSync()
    }

    private func api(timeout: TimeInterval = 12) -> TrainyAPI {
        TrainyAPI(baseURL: AppConfig.server, timeout: timeout)
    }

    // MARK: Loading

    /// Checks the server and reloads every saved train and friend.
    func refresh() async {
        // A refresh asked for while one is running (for example when the app
        // comes back to the foreground) runs right after it instead of being lost.
        guard !isLoading else {
            refreshAgain = true
            return
        }
        isLoading = true
        repeat {
            refreshAgain = false
            await load()
        } while refreshAgain
        isLoading = false
        hasLoaded = true
    }

    private func load() async {
        lastAttempt = Date()
        let api = api()
        if case .online = status {} else { status = .checking }

        do {
            let health = try await self.api(timeout: 6).health()
            status = .online(provider: health.provider, used: health.budget?.used, limit: health.budget?.limit)
            await checkAppleSignIn()
            await readAccountOnce()
            // Changes made on another phone, at most every few minutes.
            if session != nil, Date().timeIntervalSince(lastPull) > 300 { await pullSync() }
            failedFetches = 0
            staleAnswers = 0
            await loadTrips(api)
            await linkFriends(api)
            await loadFriends(api)
            await loadFriendTrains(api)
            lastFetch = Date()
            // The server answered but some trains did not: keep their old
            // readings and say how old, instead of passing them off as current.
            refreshFailed = failedFetches > 0
            staleSince = refreshFailed || staleAnswers > 0 ? oldestReading() : nil
            rebuild()
            saveReadings()
            await syncShare()
        } catch {
            status = .offline((error as? APIError)?.message ?? String(localized: "Trainy can't be reached right now."))
            staleSince = oldestReading()
        }
        // Offline, this still shows whatever was loaded before.
        rebuild()
    }

    /// Called every half minute: keeps countdowns current and refetches when a train is moving.
    func tick() async {
        if isOffline || refreshFailed || staleSince != nil {
            // Try again about once a minute.
            if Date().timeIntervalSince(lastAttempt) > 55 { await refresh() }
            return
        }
        rebuild()
        let moving = trips.contains { $0.isLive }
        if Date().timeIntervalSince(lastFetch) > (moving ? 90 : 600) {
            await refresh()
        }
    }

    private func loadTrips(_ api: TrainyAPI) async {
        // Work from a copy: trains can be added or removed while this waits
        // on the network, so positions in `saved` cannot be trusted afterwards.
        for item in saved {
            var pnr = fetched[item.id]?.pnr
            if let number = item.pnr, let fresh = try? await api.pnr(number) { pnr = fresh }
            let result = await fetchTrain(api, number: item.trainNumber, date: item.date)
            guard let index = saved.firstIndex(where: { $0.id == item.id }) else { continue }
            guard case .found(let train, let readAt) = result else {
                // Trains that will never load don't hold up the share, push or widget.
                switch result {
                case .notRunning, .notFound:
                    // Over for days and the server has nothing for it: it will
                    // never show or reach the Passport, so it leaves My Trains.
                    if item.date < IST.isoDay(Date().addingTimeInterval(-Self.forgetUnfetchableAfter)) {
                        saved.removeAll { $0.id == item.id }
                        fetched[item.id] = nil
                        fetchedAt[item.id] = nil
                        unfetchable.remove(item.id)
                        forgetSeenDelay(item.id)
                    } else {
                        unfetchable.insert(item.id)
                    }
                case .found, .failed: break
                }
                continue
            }
            unfetchable.remove(item.id)
            if train.date != item.date {
                // The server knows this run under another start date; follow it.
                fetched[item.id] = nil
                fetchedAt[item.id] = nil
                if let other = saved.firstIndex(where: { $0.trainNumber == item.trainNumber && $0.date == train.date }) {
                    // Already saved under that date: keep one, and whichever booking there is.
                    if saved[other].pnr == nil, let number = item.pnr {
                        saved[other].pnr = number
                        if let pnr {
                            fetched[saved[other].id] = (train, pnr)
                            fetchedAt[saved[other].id] = readAt
                        }
                    }
                    saved.remove(at: index)
                    continue
                }
                saved[index].date = train.date
            }
            fetched[saved[index].id] = (train, pnr)
            fetchedAt[saved[index].id] = readAt
        }
        write(saved, Keys.saved)
    }

    /// The longest runs take about four days; a saved run the server can't
    /// find this long after its start date is over.
    private static let forgetUnfetchableAfter: TimeInterval = 6 * 24 * 3600

    /// What asking for one run of a train came to.
    private enum TrainFetch {
        /// `readAt`: when the reading was taken, which is now unless the
        /// server could only answer with an old one.
        case found(TrainDTO, readAt: Date)
        /// The train doesn't leave on that date; asking again won't help.
        case notRunning
        /// The server doesn't know this train or date (a renumbered train,
        /// a date it no longer serves); asking again won't help either.
        case notFound
        case failed

        var train: TrainDTO? {
            if case .found(let train, _) = self { return train }
            return nil
        }

        var readAt: Date? {
            if case .found(_, let readAt) = self { return readAt }
            return nil
        }
    }

    /// The run starting on `date`. A saved date is never moved to another
    /// run: a train the server can't find under it is a failed refresh, and
    /// one that doesn't leave that day is `notRunning`. With `from`, `date` is
    /// the day the train leaves that station (a booking's boarding date) and
    /// the server finds the run's start date from the timetable.
    private func fetchTrain(_ api: TrainyAPI, number: String, date: String, from: String? = nil) async -> TrainFetch {
        let reading: (train: TrainDTO, meta: ResponseMeta?)?
        do {
            reading = try await api.trainReading(number: number, date: date, from: from)
        } catch let error as APIError where error.kind == .notRunning {
            // A date the train never leaves on: retrying won't help, so it is not a failed refresh.
            return .notRunning
        } catch let error as APIError where error.kind == .notFound || error.kind == .badRequest {
            // Not a network problem either, so it mustn't hold up syncing forever.
            return .notFound
        } catch {
            reading = nil
        }
        guard let reading else {
            failedFetches += 1
            return .failed
        }
        // An old reading kept by the server is shown, but dated when it was
        // taken and counted as old, never passed off as current.
        if reading.meta?.stale == true { staleAnswers += 1 }
        let now = Date()
        return .found(reading.train, readAt: reading.meta?.readingTime(now: now) ?? now)
    }

    /// Friendship goes both ways. Tells every friend's share that this phone
    /// added it (friends added before this existed included), then adds
    /// everyone who added this phone's code, except friends removed here.
    private func linkFriends(_ api: TrainyAPI) async {
        guard isSignedIn else { return }
        for code in shareCodes where !toldFriends.contains(code) {
            await tellFriend(code, api)
        }
        guard let share = myShare, let followers = try? await api.followers(code: share.code, key: share.key) else { return }
        if Set(followers) != followerCodes { followerCodes = Set(followers) }
        // Another phone on the account may have hidden or shown someone.
        if let list = try? await api.hidden(code: share.code, key: share.key) {
            var hidden = Set(list)
            // A removed friend whose hide didn't reach the server: try again.
            for code in removedFriends where !hidden.contains(code) && code != share.code {
                if (try? await api.hide(code: share.code, key: share.key, friend: code)) != nil { hidden.insert(code) }
            }
            if hidden != hiddenFriends { hiddenFriends = hidden }
        }
        var added = false
        for code in followers where !shareCodes.contains(code) && !removedFriends.contains(code) && code != share.code {
            shareCodes.append(code)
            // They added this phone's code, so their share already knows.
            toldFriends.insert(code)
            added = true
        }
        if added { saveShareCodes() }
        saveFriendLinks()
    }

    /// Lets `code`'s owner know this phone added them, creating this phone's
    /// own code first when there is none yet. Best effort: tried again on the
    /// next refresh until it works.
    private func tellFriend(_ code: String, _ api: TrainyAPI) async {
        if myShare == nil { _ = try? await myShareCode() }
        guard let share = myShare else { return }
        do {
            try await api.follow(code: share.code, key: share.key, friend: code)
            toldFriends.insert(code)
            saveFriendLinks()
        } catch {}
    }

    private func saveFriendLinks() {
        defaults.set(Array(toldFriends), forKey: Keys.toldFriends)
        defaults.set(Array(removedFriends), forKey: Keys.removedFriends)
    }

    private func loadFriends(_ api: TrainyAPI) async {
        for code in shareCodes {
            guard shareCodes.contains(code) else { continue }
            do {
                let share = try await api.share(code: code, viewerCode: myShare?.code, viewerKey: myShare?.key)
                let failed = failedFetches
                let shown = await shownTrip(of: share, api)
                if failedFetches == failed {
                    friendData[code] = (share, shown.map { ($0.trip, $0.train) })
                    fetchedAt[code] = shown?.readAt ?? Date()
                } else {
                    // A train request failed: keep the last train shown rather than dropping it.
                    friendData[code] = (share, shown.map { ($0.trip, $0.train) } ?? friendData[code]?.shown)
                }
            } catch let error as APIError where error.kind == .notFound {
                // The friend stopped sharing, or hasn't used Trainy for weeks.
                friendData[code] = nil
                shareCodes.removeAll { $0 == code }
            } catch {
                failedFetches += 1
            }
        }
        saveShareCodes()
    }

    /// The friend's train worth showing: one on its way now, else the next
    /// one, else the one that most recently arrived.
    private func shownTrip(of share: ShareDTO, _ api: TrainyAPI) async -> (trip: SharedTripDTO, train: TrainDTO, readAt: Date)? {
        let now = Date()
        let choice = TripBuilder.tripsToTry(share.trips, today: IST.isoDay(now))
        var arrived: (trip: SharedTripDTO, train: TrainDTO, readAt: Date)?
        for trip in choice.recent {
            guard case .found(let train, let readAt) = await fetchTrain(api, number: trip.trainNumber, date: trip.date) else { continue }
            // Their part of the route: a friend who got off mid-way has arrived while the train runs on.
            if !TripBuilder.trip(train: train, fromCode: trip.fromCode, toCode: trip.toCode, pnr: nil, now: now).hasArrived { return (trip, train, readAt) }
            if arrived == nil { arrived = (trip, train, readAt) }
        }
        if let next = choice.next, case .found(let train, let readAt) = await fetchTrain(api, number: next.trainNumber, date: next.date) {
            return (next, train, readAt)
        }
        return arrived
    }

    private func loadFriendTrains(_ api: TrainyAPI) async {
        for item in friendTrains {
            if case .found(let train, let readAt) = await fetchTrain(api, number: item.trainNumber, date: item.date) {
                friendTrainData[item.id] = train
                fetchedAt[item.id] = readAt
            }
        }
    }

    /// Recomputes everything time-dependent from the data already fetched.
    private func rebuild() {
        let now = Date()
        let previous = Dictionary(trips.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var built: [(trip: Trip, departure: Date)] = []

        for item in saved {
            guard let data = fetched[item.id] else { continue }
            let trip = TripBuilder.trip(train: data.train, pnr: data.pnr, now: now)
            // Once a run is over the provider may answer with the bare
            // timetable (no live part, every delay 0), so remember the last
            // delay a live reading showed for the Passport.
            if let delay = TripBuilder.arrivalDelay(train: data.train, toCode: trip.toCode), seenDelays[item.id] != delay {
                seenDelays[item.id] = delay
                defaults.set(seenDelays, forKey: Keys.seenDelays)
            }
            let ends = TripBuilder.ends(of: data.train, fromCode: trip.fromCode, toCode: trip.toCode)
            if Self.belongsInPassport(trip, train: data.train, now: now) {
                archive(TripBuilder.pastTrip(train: data.train, pnr: data.pnr, now: now, seenDelay: seenDelays[item.id]), savedID: item.id)
                forgetSeenDelay(item.id)
                continue
            }
            if let old = previous[trip.id] { noteChanges(from: old, to: trip, at: now) }
            built.append((trip, ends.origin?.scheduledDeparture ?? ends.origin?.scheduledArrival ?? .distantFuture))
        }

        let unloaded = saved.filter { fetched[$0.id] == nil }.map {
            UnloadedTrip(id: $0.id, trainNumber: $0.trainNumber, date: $0.date, unavailable: unfetchable.contains($0.id))
        }
        if unloaded != unloadedTrips { unloadedTrips = unloaded }

        func rank(_ trip: Trip) -> Int { trip.isLive ? 0 : (trip.hasArrived ? 2 : 1) }
        trips = built
            .sorted { rank($0.trip) != rank($1.trip) ? rank($0.trip) < rank($1.trip) : $0.departure < $1.departure }
            .map(\.trip)
        let shared: [FriendTrip] = shareCodes.compactMap { code in
            guard let data = friendData[code] else { return nil }
            guard let shown = data.shown else { return TripBuilder.idleFriend(share: data.share) }
            let today = IST.isoDay(now)
            let more = data.share.trips.filter { $0 != shown.trip && $0.date >= today }.count
            return TripBuilder.friend(share: data.share, trip: shown.trip, train: shown.train, now: now, moreTrips: more)
        }
        // Trains added for a friend drop off a day after they arrive.
        var finished: [String] = []
        var current: [(item: FriendTrain, train: TrainDTO)] = []
        for item in friendTrains {
            guard let train = friendTrainData[item.id] else { continue }
            let last = TripBuilder.ends(of: train, fromCode: item.fromCode, toCode: item.toCode).dest
            if let end = last?.expectedArrival ?? last?.scheduledArrival ?? last?.expectedDeparture ?? last?.scheduledDeparture,
               now.timeIntervalSince(end) > 24 * 3600 {
                finished.append(item.id)
                continue
            }
            current.append((item, train))
        }
        if !finished.isEmpty {
            let rowsBefore = Dictionary(friendTrains.map { ($0.key, friendRowID($0)) }, uniquingKeysWith: { first, _ in first })
            friendTrains.removeAll { finished.contains($0.id) }
            // A friend's row is named after their first train; when that one
            // drops off, their own alert level moves to the next.
            for (key, old) in rowsBefore {
                guard let next = friendTrains.first(where: { $0.key == key }), next.rowID != old,
                      let level = friendAlertLevels[old] else { continue }
                friendAlertLevels[next.rowID] = level
                friendAlertLevels[old] = nil
            }
            write(friendTrains, Keys.friendTrains)
        }
        // One row per friend, however many trains were added for them.
        var added: [FriendTrip] = []
        var seenKeys: Set<String> = []
        for entry in current where seenKeys.insert(entry.item.key).inserted {
            let group = current.filter { $0.item.key == entry.item.key }
            let trips = group.map { TripBuilder.trip(train: $0.train, fromCode: $0.item.fromCode, toCode: $0.item.toCode, pnr: nil, now: now) }
            guard let index = TripBuilder.shownFriendTrip(trips) else { continue }
            let shown = group[index]
            var friend = TripBuilder.friend(id: friendRowID(shown.item), name: shown.item.name, fromCode: shown.item.fromCode, toCode: shown.item.toCode, train: shown.train, now: now)
            friend.addedByMe = true
            friend.moreTrips = trips.indices.filter { $0 != index && !trips[$0].hasArrived }.count
            added.append(friend)
        }
        friends = shared + added
    }

    private func archive(_ record: PastTrip, savedID: String) {
        if !history.contains(where: { $0.id == record.id }) {
            history.insert(record, at: 0)
            write(history, Keys.history)
        }
        saved.removeAll { $0.id == savedID }
        fetched[savedID] = nil
        write(saved, Keys.saved)
    }

    private func noteChanges(from old: Trip, to new: Trip, at now: Date) {
        var found: [AppAlert] = []
        if notifyPlatform {
            if new.isLive, old.arrPlatform != new.arrPlatform, old.arrPlatform != "–", new.arrPlatform != "–" {
                found.append(AppAlert(title: String(localized: "Platform changed"), body: String(localized: "\(new.name) now arrives at \(new.toStation) on Platform \(new.arrPlatform), not Platform \(old.arrPlatform)."), date: now))
            }
            if !new.isLive, !new.hasArrived, old.depPlatform != new.depPlatform, old.depPlatform != "–", new.depPlatform != "–" {
                found.append(AppAlert(title: String(localized: "Platform changed"), body: String(localized: "\(new.name) now leaves \(new.fromStation) from Platform \(new.depPlatform), not Platform \(old.depPlatform)."), date: now))
            }
        }
        if notifyDelays {
            // One alert when the train becomes late (or later by a whole
            // level), not one for every minute the delay changes.
            let cancelled = new.isCancelled
            if cancelled, !old.isCancelled {
                found.append(AppAlert(title: String(localized: "Train cancelled"), body: String(localized: "\(new.number) \(new.name) is cancelled."), date: now))
            } else if !cancelled, new.isLive, old.statusKind != new.statusKind, new.statusKind == .warn || new.statusKind == .bad {
                found.append(AppAlert(title: String(localized: "Running late"), body: "\(new.number) \(new.name): \(new.statusValue).", date: now))
            }
        }
        if notifyChart {
            if !old.chartPrepared, new.chartPrepared {
                let body = new.seat.map { String(localized: "\(new.number) \(new.name). Coach \($0.coach), Berth \($0.berth).") } ?? "\(new.number) \(new.name)."
                found.append(AppAlert(title: String(localized: "Chart prepared"), body: body, date: now))
            } else if old.statusLabel == tr("Waitlist"), old.statusValue != new.statusValue, !new.isLive {
                found.append(AppAlert(title: String(localized: "Waitlist moved"), body: "\(new.number) \(new.name): \(old.statusValue) → \(new.statusValue).", date: now))
            }
        }
        if notifyArrival, !old.hasArrived, new.hasArrived {
            found.append(AppAlert(title: String(localized: "Arrived"), body: String(localized: "\(new.name) has reached \(new.toStation)."), date: now))
        }
        guard !found.isEmpty else { return }
        ownAlerts = Array((found + ownAlerts).prefix(40))
        write(ownAlerts, Keys.alerts)
    }

    // MARK: Adding and removing trains

    /// Looks a booking up by PNR without adding it yet.
    func find(pnr text: String) async throws -> PendingTrip {
        let digits = text.filter(\.isNumber)
        guard digits.count == 10 else {
            throw APIError(kind: .badRequest, message: String(localized: "A PNR has 10 digits."))
        }
        let api = api()
        let booking = try await api.pnr(digits)
        // The booking's date is the day of boarding, which is after the run's
        // start date for a station reached on day 2 or later.
        let boarding = (booking.boarding ?? booking.from).code
        // Asked of the API directly, not through `fetchTrain`: a lookup must
        // not count as a failed refresh while a load is running.
        let train: TrainDTO
        var meta: ResponseMeta?
        do {
            (train, meta) = try await api.trainReading(number: booking.trainNumber, date: booking.date, from: boarding)
        } catch let error as APIError where error.kind == .notFound || error.kind == .badRequest || error.kind == .notRunning {
            // The run on its way now (or the next one) stands in only when it
            // is the booked run, never today's train for a ticket on another day.
            guard let other = try? await api.trainReading(number: booking.trainNumber),
                  TripBuilder.run(other.train, leaves: boarding, on: booking.date) else {
                let day = IST.date(isoDay: booking.date).map(IST.shortDate) ?? booking.date
                throw APIError(kind: error.kind, message: String(localized: "The booking was found, but Trainy has no running details for train \(booking.trainNumber) on \(day) yet. Try again later."))
            }
            (train, meta) = other
        } catch {
            throw APIError(kind: .upstreamUnavailable, message: String(localized: "The booking was found, but the train's schedule could not be loaded. Try again."))
        }
        let now = Date()
        return PendingTrip(
            trip: TripBuilder.trip(train: train, pnr: booking, now: now),
            saved: SavedTrip(trainNumber: train.number, date: train.date, pnr: digits),
            train: train,
            pnr: booking,
            readAt: meta?.readingTime(now: now) ?? now
        )
    }

    /// Looks a train up by number without adding it yet. `date` is the day
    /// the train starts its journey; without one it is the run that is on the
    /// way now, or else the next one.
    func find(train number: String, date: Date?) async throws -> PendingTrip {
        let digits = number.filter(\.isNumber)
        guard digits.count == 5 else {
            throw APIError(kind: .badRequest, message: String(localized: "A train number has 5 digits."))
        }
        let (train, meta) = try await api().trainReading(number: digits, date: date.map(IST.isoDay))
        let now = Date()
        return PendingTrip(
            trip: TripBuilder.trip(train: train, pnr: nil, now: now),
            saved: SavedTrip(trainNumber: train.number, date: train.date, pnr: nil),
            train: train,
            pnr: nil,
            readAt: meta?.readingTime(now: now) ?? now
        )
    }

    /// The last data loaded for a saved train (for the Live Activity and widget).
    func train(for tripID: String) -> TrainDTO? { fetched[tripID]?.train }

    /// True when the train is in My Trains and, for a booking, already has
    /// this PNR. A PNR found for a train followed without one is still added.
    func isFollowing(_ pending: PendingTrip) -> Bool {
        guard trips.contains(where: { $0.id == pending.trip.id }) else { return false }
        guard let pnr = pending.saved.pnr else { return true }
        return saved.contains { $0.id == pending.saved.id && $0.pnr == pnr }
    }

    /// True when adding `pending` puts its booking on a train already in My Trains.
    func addsBooking(_ pending: PendingTrip) -> Bool {
        pending.saved.pnr != nil && !isFollowing(pending) && trips.contains { $0.id == pending.trip.id }
    }

    /// A train that arrived (or was cancelled) more than three hours ago leaves My Trains for the Passport.
    static func belongsInPassport(_ trip: Trip, train: TrainDTO, now: Date) -> Bool {
        TripBuilder.belongsInPassport(trip, train: train, now: now)
    }

    /// True when adding `pending` puts it in the Passport rather than My Trains (an old booking).
    func goesToPassport(_ pending: PendingTrip) -> Bool {
        guard let train = pending.train else { return false }
        return Self.belongsInPassport(pending.trip, train: train, now: Date())
    }

    func add(_ pending: PendingTrip) {
        guard let train = pending.train else { return }
        saved.removeAll { $0.id == pending.saved.id }
        saved.append(pending.saved)
        fetched[pending.saved.id] = (train, pending.pnr)
        fetchedAt[pending.saved.id] = pending.readAt ?? Date()
        write(saved, Keys.saved)
        rebuild()
        saveReadings()
        Task { await syncShare() }
    }

    private func forgetSeenDelay(_ id: String) {
        guard seenDelays.removeValue(forKey: id) != nil else { return }
        defaults.set(seenDelays, forKey: Keys.seenDelays)
    }

    func remove(tripID: String) {
        forgetSeenDelay(tripID)
        saved.removeAll { $0.id == tripID }
        fetched[tripID] = nil
        write(saved, Keys.saved)
        rebuild()
        Task { await syncShare() }
    }

    // MARK: Screens that load their own list

    func board(station code: String, arrivals: Bool) async -> Loaded<[BoardRow]> {
        do {
            let rows = TripBuilder.board(try await api().board(station: code, arrivals: arrivals), arrivals: arrivals)
            return Loaded(value: rows, message: rows.isEmpty ? String(localized: "No trains in the next 4 hours.") : nil)
        } catch {
            return Loaded(value: [], message: Self.describe(error))
        }
    }

    func trainsBetween(from: String, to: String, date: Date) async -> Loaded<[TrainResult]> {
        do {
            let list = TripBuilder.results(try await api().trainsBetween(from: from, to: to, date: IST.isoDay(date)))
            return Loaded(value: list, message: list.isEmpty ? String(localized: "No direct trains found for that day.") : nil)
        } catch {
            return Loaded(value: [], message: Self.describe(error))
        }
    }

    func punctuality(number: String) async -> Loaded<Punctuality?> {
        do {
            return Loaded(value: TripBuilder.punctuality(try await api().punctuality(number: number)))
        } catch {
            return Loaded(value: nil, message: Self.describe(error))
        }
    }

    func searchStations(_ text: String) async -> [StationRef] {
        let local = SampleData.searchStations(text)
        guard text.trimmingCharacters(in: .whitespaces).count >= 2 else { return local }
        guard let found = try? await api().searchStations(text), !found.isEmpty else { return local }
        return found.map { StationRef(code: $0.code, name: $0.name) }
    }

    func searchTrains(_ text: String) async -> [TrainRef] {
        let local = SampleData.searchTrains(text)
        guard text.trimmingCharacters(in: .whitespaces).count >= 2 else { return local }
        guard let found = try? await api().searchTrains(text), !found.isEmpty else { return local }
        return found.map { TrainRef(number: $0.number, name: $0.name) }
    }

    // MARK: Friends

    /// True when trips can be shared and friends added (needs the server).
    var canShare: Bool { !isOffline }

    /// Follows a friend's trip from the 6-letter code they sent.
    func addFriend(code text: String) async throws -> String {
        guard isSignedIn else {
            throw APIError(kind: .unauthorized, message: String(localized: "Sign in with Apple to add friends."))
        }
        let code = text.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.count == 6 else {
            throw APIError(kind: .badRequest, message: String(localized: "A share code has 6 characters."))
        }
        if code == myShare?.code {
            throw APIError(kind: .badRequest, message: String(localized: "That's your own code. Send it to a friend instead."))
        }
        let api = api()
        let share = try await api.share(code: code, viewerCode: myShare?.code, viewerKey: myShare?.key)
        let shown = await shownTrip(of: share, api)
        friendData[code] = (share, shown.map { ($0.trip, $0.train) })
        fetchedAt[code] = shown?.readAt ?? Date()
        if !shareCodes.contains(code) { shareCodes.append(code) }
        let wasRemoved = removedFriends.remove(code) != nil
        saveShareCodes()
        rebuild()
        saveReadings()
        // Removing them hid this phone's trains; adding them back shows them again.
        if wasRemoved, hiddenFriends.contains(code) { try? await setHidden(false, friend: code) }
        // Their phone adds this one back, so the two of you are friends.
        await tellFriend(code, api)
        return share.name
    }

    /// Stops following a friend's code, or forgets a train added for a friend.
    func removeFriend(id: String) {
        if shareCodes.contains(id) {
            // Don't add them back from the followers, take this phone off
            // their list, and take them off this share's list on the server,
            // so another phone on the same account doesn't add them back either.
            removedFriends.insert(id)
            toldFriends.remove(id)
            saveFriendLinks()
            if let share = myShare {
                // They still have this phone's code, so its trains and
                // Passport are hidden from them too. `linkFriends` tries the
                // hide again if this one doesn't reach the server.
                hiddenFriends.insert(id)
                Task {
                    let api = api()
                    try? await api.unfollow(code: share.code, key: share.key, friend: id)
                    try? await api.removeFollower(code: share.code, key: share.key, follower: id)
                    try? await api.hide(code: share.code, key: share.key, friend: id)
                }
            }
        }
        shareCodes.removeAll { $0 == id }
        friendData[id] = nil
        friendAlertLevels[id] = nil
        saveShareCodes()
        if let item = friendTrains.first(where: { $0.rowID == id }) {
            // Every train added for that friend: they are one row.
            let gone = Set(friendTrains.filter { $0.key == item.key }.map(\.id))
            friendTrains.removeAll { gone.contains($0.id) }
            for train in gone { friendTrainData[train] = nil }
            write(friendTrains, Keys.friendTrains)
        }
        rebuild()
    }

    /// The row of the friend `item` was added for, named after the first
    /// train still kept for them, so it stays put as trains come and go.
    private func friendRowID(_ item: FriendTrain) -> String {
        (friendTrains.first { $0.key == item.key } ?? item).rowID
    }

    /// Follows a train for a friend who doesn't share their own. Shows on the
    /// Friends tab under their name; nobody else sees it. False when it was
    /// not saved (signed out, for example after the session expired).
    func addForFriend(_ pending: PendingTrip, name: String) -> Bool {
        guard isSignedIn, let train = pending.train else { return false }
        let item = FriendTrain(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(utf16: 40),
            trainNumber: pending.saved.trainNumber,
            date: pending.saved.date,
            fromCode: pending.trip.fromCode,
            toCode: pending.trip.toCode
        )
        friendTrains.removeAll { $0.trainNumber == item.trainNumber && $0.date == item.date && $0.name == item.name }
        friendTrains.append(item)
        friendTrainData[item.id] = train
        fetchedAt[item.id] = pending.readAt ?? Date()
        write(friendTrains, Keys.friendTrains)
        rebuild()
        saveReadings()
        return true
    }

    /// What friends who follow this phone's code see: every train in My Trains
    /// that hasn't arrived yet.
    private var shareRequest: ShareRequest {
        let shared = trips.filter { !$0.hasArrived }.prefix(20).map {
            SharedTripDTO(trainNumber: $0.number, date: $0.journeyDate, fromCode: $0.fromCode, toCode: $0.toCode)
        }
        // Only what Passport Sharing allows; with Only me, the server's copy is removed.
        let passport = passportSharing.applied(to: Passport.summary(history))
        return ShareRequest(
            name: userName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(utf16: 40),
            trips: Array(shared),
            passport: passport,
            removesPassport: passport == nil
        )
    }

    // MARK: Friends' Passports, hiding and alerts

    /// A friend's Passport as their share last showed it to this phone.
    func friendPassport(code: String) -> SharePassportDTO? { friendData[code]?.share.passport }

    /// This phone's own Passport in the same form, for "You vs Aarav".
    var myPassport: SharePassportDTO { Passport.summary(history) }

    /// True when `code` also added this phone's code.
    func sharesBothWays(_ code: String) -> Bool { followerCodes.contains(code) }

    /// Friends followed with a code, one per code.
    var friendsWithCodes: [FriendTrip] {
        var seen: Set<String> = []
        return friends.filter { friend in
            guard let code = friend.shareCode else { return false }
            return seen.insert(code).inserted
        }
    }

    /// "Friends this year" on the Passport tab: everyone's distance this
    /// year, this phone included. Empty until a friend's Passport has come in.
    var leaderboard: [LeaderboardEntry] {
        let year = IST.year(Date())
        return PassportLeaderboard.rows(
            me: myPassport.period(year),
            friends: friendsWithCodes.compactMap { friend in
                friend.shareCode.map { .init(id: $0, name: friend.name, passport: friendPassport(code: $0)) }
            },
            year: year
        )
    }

    /// Hides (or shows again) this phone's trains and Passport from one friend.
    func setHidden(_ hidden: Bool, friend code: String) async throws {
        if myShare == nil { _ = try await myShareCode() }
        guard let share = myShare else { return }
        if hidden {
            try await api().hide(code: share.code, key: share.key, friend: code)
            hiddenFriends.insert(code)
        } else {
            try await api().unhide(code: share.code, key: share.key, friend: code)
            hiddenFriends.remove(code)
        }
    }

    /// A friend's own alert level, or nil when they follow the default.
    func ownAlertLevel(for id: String) -> FriendAlertLevel? { friendAlertLevels[id] }

    /// What alerts this phone gets about one friend's trains.
    func alertLevel(for id: String) -> FriendAlertLevel {
        friendAlertLevels[id] ?? friendAlertDefault
    }

    func setAlertLevel(_ level: FriendAlertLevel?, for id: String) {
        friendAlertLevels[id] = level
    }

    /// Friends' trains the server should send alerts about, each at its level.
    var deviceFriendTrips: [DeviceFriendTrip] {
        // `date` is the day the run starts, and the longest runs take about
        // four days, so a friend boarding mid-way is still on it by then.
        let earliest = IST.isoDay(Date().addingTimeInterval(-4 * 24 * 3600))
        var list: [DeviceFriendTrip] = []
        for code in shareCodes {
            guard let share = friendData[code]?.share else { continue }
            let level = alertLevel(for: code)
            guard level != .none else { continue }
            for trip in share.trips where trip.date >= earliest {
                list.append(DeviceFriendTrip(trainNumber: trip.trainNumber, date: trip.date, fromCode: trip.fromCode, toCode: trip.toCode, name: share.name, friendID: code, level: level))
            }
        }
        for item in friendTrains where item.date >= earliest {
            let row = friendRowID(item)
            let level = alertLevel(for: row)
            guard level != .none else { continue }
            list.append(DeviceFriendTrip(trainNumber: item.trainNumber, date: item.date, fromCode: item.fromCode, toCode: item.toCode, name: item.name, friendID: row, level: level))
        }
        // Soonest first, so the cap drops trains far in the future, not the ones running now.
        return Array(list.sorted { $0.date < $1.date }.prefix(DeviceFriendTrip.maxTrips))
    }

    /// The code friends enter to follow all of this phone's trains. Created
    /// the first time; after that the same code, brought up to date.
    func myShareCode() async throws -> String {
        if let myShare {
            await syncShare()
            return myShare.code
        }
        // A code is tied to the account, as friends are: one made signed out
        // can't add back the friends who enter it, and is lost on a new phone.
        guard isSignedIn else {
            throw APIError(kind: .unauthorized, message: String(localized: "Sign in with Apple to get your share code."))
        }
        let request = shareRequest
        guard !request.name.isEmpty else {
            throw APIError(kind: .badRequest, message: String(localized: "Add your name first, so friends know whose trains these are."))
        }
        let api = api()
        let created = try await api.createShare(request)
        myShare = MyShare(code: created.code, key: created.key, sent: request, sentAt: Date())
        // A new code starts with no one hidden on the server; carry over who
        // this phone hides from, so a lapsed or restarted share doesn't undo it.
        for friend in hiddenFriends where friend != created.code {
            try? await api.hide(code: created.code, key: created.key, friend: friend)
        }
        return created.code
    }

    /// Sends My Trains to the server when they changed since the last time,
    /// and at least once a week so the share doesn't lapse. Not while some
    /// train has no reading yet: friends would see it vanish from the share.
    func syncShare() async {
        guard var share = myShare, !syncingShare, !isOffline, !tripsIncomplete else { return }
        let request = shareRequest
        let weekOld = Date().timeIntervalSince(share.sentAt ?? .distantPast) > 7 * 24 * 3600
        guard request != share.sent || weekOld, !request.name.isEmpty else { return }
        syncingShare = true
        defer { syncingShare = false }
        do {
            _ = try await api().updateShare(code: share.code, key: share.key, request)
            // Sharing may have been stopped (or the data erased) while this
            // waited; don't bring a deleted code back.
            guard myShare?.code == share.code else { return }
            share.sent = request
            share.sentAt = Date()
            myShare = share
        } catch let error as APIError where error.kind == .notFound {
            // Lapsed after weeks without use. Friends need the new code.
            if myShare?.code == share.code { myShare = nil }
        } catch {}
    }

    /// Deletes this phone's share; friends stop seeing its trains.
    func stopSharing() async throws {
        guard let share = myShare else { return }
        do {
            try await api().deleteShare(code: share.code, key: share.key)
        } catch let error as APIError where error.kind == .notFound {}
        myShare = nil
    }

    // MARK: Account (Sign in with Apple)

    var isSignedIn: Bool { session != nil }

    /// The email Trainy replies to for support: typed on Profile, or else the
    /// one shared through Sign in with Apple. `nil` until the account is read.
    private(set) var accountEmail: String?
    @ObservationIgnored private var readAccount = false

    /// Sets (or, when blank, removes) the email Trainy replies to for support.
    func setAccountEmail(_ text: String) async throws {
        guard let session else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let account = try await api().setEmail(trimmed.isEmpty ? nil : trimmed, token: session.token)
            guard self.session?.token == session.token else { return }
            accountEmail = account.email
        } catch let error as APIError where error.kind == .unauthorized {
            sessionExpired(token: session.token)
            throw error
        } catch let error as APIError where error.kind == .badRequest {
            throw APIError(kind: .badRequest, message: String(localized: "That doesn't look like an email address."))
        }
    }

    /// Once a launch: the account's support email, for Profile.
    private func readAccountOnce() async {
        guard let session, !readAccount else { return }
        guard let account = try? await api().account(token: session.token), self.session?.token == session.token else { return }
        readAccount = true
        accountEmail = account.email
    }

    /// Signs in with what Apple returned, then joins this phone's trains with
    /// the account's: nothing on either side is lost. Lists left by another
    /// account are cleared instead, never joined.
    func signIn(with credential: ASAuthorizationAppleIDCredential) async throws {
        guard let tokenData = credential.identityToken, let identityToken = String(data: tokenData, encoding: .utf8) else {
            throw APIError(kind: .unauthorized, message: String(localized: "Sign in with Apple did not finish. Please try again."))
        }
        let code = credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) }
        let api = api()
        let created = try await api.signInWithApple(identityToken: identityToken, authorizationCode: code)
        // The account's copy must be in hand before this phone is signed in:
        // once it is, the first sync sends this phone's lists, and on a new
        // phone those are empty. Without the copy that would wipe the backup.
        let remote: SyncedDTO
        do {
            remote = try await api.syncedData(token: created.token)
        } catch {
            try? await api.signOut(token: created.token)
            throw APIError(kind: .offline, message: String(localized: "Signed in, but your backup could not be loaded. Check your connection and try again."))
        }
        let owner = defaults.string(forKey: Keys.dataOwner)
        let sameAccount = owner == created.account.id
        if owner != nil, !sameAccount {
            // What's on this phone belongs to another account (signed out
            // from elsewhere, say): it is never joined with this one's.
            clearLists()
            userName = ""
        }
        session = AccountSession(token: created.token, accountID: created.account.id, appleUserID: credential.user)
        accountNotice = nil
        accountEmail = created.account.email
        readAccount = true
        // Apple shares the name only on the very first sign-in.
        if userName.trimmingCharacters(in: .whitespaces).isEmpty, let given = credential.fullName?.givenName, !given.isEmpty {
            userName = given
        }
        // Lists made signed out join the account's; the same account's lists
        // join what changed on its other phones since this one last synced.
        let joined = SyncDataDTO.merge(base: sameAccount ? syncedBase : nil, local: syncData, remote: remote.data)
        setSynced(at: remote.updatedAt, hash: remote.data.map(Self.fingerprint), base: remote.data)
        defaults.set(created.account.id, forKey: Keys.dataOwner)
        apply(joined)
        lastPull = Date()
        await pushSync()
        await refresh()
    }

    /// Signs this phone out: the latest changes are backed up first, then the
    /// account's trains, friends, Passport and share code leave this phone,
    /// so the next person to sign in here doesn't get them. Signing in again
    /// brings them back. Throws, and stays signed in, when the backup fails.
    func signOut() async throws {
        guard let session else { return }
        endingSession = true
        defer { endingSession = false }
        syncTask?.cancel()
        // A save already on its way finishes first, then anything left is sent.
        while pushing { try? await Task.sleep(for: .milliseconds(200)) }
        await pushSync()
        guard self.session?.token == session.token else { return }
        guard Self.fingerprint(syncData) == syncedHash else {
            throw APIError(kind: .offline, message: String(localized: "Your latest changes couldn't be backed up, so you're still signed in. Check your connection and try again."))
        }
        // Signed out here first, so a sync still on its way that hears the
        // token is gone doesn't say "You were signed out".
        endSession()
        clearLists()
        userName = ""
        // Whatever is added from now on belongs to no account until the next sign-in.
        defaults.removeObject(forKey: Keys.dataOwner)
        setSyncedBase(nil)
        Task { await PushCenter.shared.forgetDevice() }
        try? await api().signOut(token: session.token)
    }

    /// Deletes the account and everything kept with it on the server,
    /// including the share code. This phone's trains stay here.
    func deleteAccount() async throws {
        guard let session else { return }
        endingSession = true
        defer { endingSession = false }
        syncTask?.cancel()
        do {
            try await api().deleteAccount(token: session.token)
        } catch let error as APIError where error.kind == .unauthorized {}
        // Signed out first: the token is dead, and the changes below must not
        // try to sync with it (a 401 would say "You were signed out").
        endSession()
        if let share = myShare {
            // The server deleted the share that was synced; make sure this one
            // goes too. It is forgotten here even if the request fails: a
            // share nobody updates lapses on its own.
            try? await api().deleteShare(code: share.code, key: share.key)
            myShare = nil
        }
        // What stays on this phone belongs to no account now; signing in
        // again (a new account) takes it along.
        defaults.removeObject(forKey: Keys.dataOwner)
        setSyncedBase(nil)
        await PushCenter.shared.forgetDevice()
    }

    private func endSession() {
        syncTask?.cancel()
        session = nil
        accountEmail = nil
        readAccount = false
        lastSynced = nil
        setSynced(at: nil, hash: nil)
    }

    /// Called when the server or Apple no longer accepts the sign-in made
    /// with `token`. Ignored for a session already ended or being ended here.
    private func sessionExpired(token: String) {
        guard !endingSession, session?.token == token else { return }
        endSession()
        accountNotice = String(localized: "You were signed out. Sign in again to keep your trains backed up.")
    }

    /// Once a launch: a sign-in revoked in Settings (or the Apple ID gone) signs the app out.
    private func checkAppleSignIn() async {
        guard let session, !checkedApple else { return }
        checkedApple = true
        let state: ASAuthorizationAppleIDProvider.CredentialState? = await withCheckedContinuation { continuation in
            ASAuthorizationAppleIDProvider().getCredentialState(forUserID: session.appleUserID) { state, error in
                continuation.resume(returning: error == nil ? state : nil)
            }
        }
        if state == .revoked || state == .notFound { sessionExpired(token: session.token) }
    }

    /// Everything that follows the account to a new phone.
    private var syncData: SyncDataDTO {
        SyncDataDTO(
            name: userName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(utf16: 40),
            savedTrips: saved.map { SyncTripDTO(trainNumber: $0.trainNumber, date: $0.date, pnr: $0.pnr) },
            friendCodes: shareCodes,
            friendTrains: friendTrains.filter { !$0.name.isEmpty }.map {
                SyncFriendTrainDTO(id: $0.id, name: $0.name, trainNumber: $0.trainNumber, date: $0.date, fromCode: $0.fromCode, toCode: $0.toCode)
            },
            pastTrips: history.map { $0.thinnedForSync() },
            myShare: myShare.map { SyncShareDTO(code: $0.code, key: $0.key) }
        ).trimmed()
    }

    /// The account's `updatedAt` and a fingerprint of what was last sent or
    /// received, so unchanged data isn't sent again and another phone's
    /// changes are noticed.
    private var syncedAt: String? { defaults.string(forKey: Keys.syncedAt) }
    private var syncedHash: String? { defaults.string(forKey: Keys.syncedHash) }

    /// `base` is the account's copy as of `updatedAt`, to tell this phone's
    /// own changes from another phone's when both saved.
    private func setSynced(at updatedAt: String?, hash: String?, base: SyncDataDTO?? = .none) {
        defaults.set(updatedAt, forKey: Keys.syncedAt)
        defaults.set(hash, forKey: Keys.syncedHash)
        if case .some(let base) = base { setSyncedBase(base) }
    }

    /// The account's copy as this phone last saved or read it. Kept in a file:
    /// with a long Passport it runs to hundreds of kilobytes.
    private var syncedBase: SyncDataDTO? {
        guard let data = try? Data(contentsOf: Self.syncedBaseFile) else { return nil }
        return try? JSONDecoder().decode(SyncDataDTO.self, from: data)
    }

    private func setSyncedBase(_ base: SyncDataDTO?) {
        var file = Self.syncedBaseFile
        guard let base, let data = try? JSONEncoder().encode(base) else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        try? data.write(to: file, options: .atomic)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? file.setResourceValues(values)
    }

    private static var syncedBaseFile: URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("synced-base.json")
    }

    private static func fingerprint(_ data: SyncDataDTO) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        guard let json = try? encoder.encode(data) else { return "" }
        return SHA256.hash(data: json).map { String(format: "%02x", $0) }.joined()
    }

    /// Sends this phone's data a moment after the last change.
    private func scheduleSync() {
        guard session != nil, !applyingRemote else { return }
        syncTask?.cancel()
        syncTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await self?.pushSync()
        }
    }

    private func pushSync() async {
        guard !pushing else { return }
        pushing = true
        defer { pushing = false }
        var conflicts = 0
        // Changes made while a save was on its way go in the next round.
        while let session = self.session {
            let data = syncData
            let hash = Self.fingerprint(data)
            guard hash != syncedHash else { return }
            do {
                // Only over the copy this phone last read, so a save from here
                // can't undo what another phone saved in the meantime.
                let saved = try await api().saveData(data, token: session.token, replacing: syncedAt)
                guard self.session?.token == session.token else { return }
                setSynced(at: saved.updatedAt, hash: hash, base: data)
                lastSynced = Date()
            } catch let error as APIError where error.kind == .conflict {
                // Another phone saved first: join its changes with these, then save again.
                conflicts += 1
                guard conflicts <= 3, await takeRemoteChanges(session) else { return }
            } catch let error as APIError where error.kind == .unauthorized {
                sessionExpired(token: session.token)
                return
            } catch {
                return
            }
        }
    }

    /// Reads what another phone saved and joins this phone's unsent changes
    /// with it. False when it couldn't be read.
    private func takeRemoteChanges(_ session: AccountSession) async -> Bool {
        do {
            let remote = try await api().syncedData(token: session.token)
            guard self.session?.token == session.token else { return false }
            take(remote)
            return true
        } catch let error as APIError where error.kind == .unauthorized {
            sessionExpired(token: session.token)
            return false
        } catch {
            return false
        }
    }

    /// Takes in the account's copy. Changes made here since the last sync
    /// are done again on top of it (see `SyncDataDTO.merge(base:local:remote:)`)
    /// and sent by the next push; with none, the copy is used as it is, so a
    /// train removed on the other phone goes here too.
    private func take(_ remote: SyncedDTO) {
        guard let data = remote.data else { return }
        let local = syncData
        if Self.fingerprint(local) != syncedHash {
            apply(SyncDataDTO.merge(base: syncedBase, local: local, remote: data))
            setSynced(at: remote.updatedAt, hash: Self.fingerprint(data), base: data)
        } else {
            apply(data)
            setSynced(at: remote.updatedAt, hash: Self.fingerprint(syncData), base: data)
        }
    }

    /// Takes in what another phone saved (see `take`).
    private func pullSync() async {
        guard let session else { return }
        lastPull = Date()
        do {
            let remote = try await api().syncedData(token: session.token)
            guard self.session?.token == session.token else { return }
            if remote.data != nil, remote.updatedAt != syncedAt { take(remote) }
            lastSynced = Date()
            await pushSync()
        } catch let error as APIError where error.kind == .unauthorized {
            sessionExpired(token: session.token)
        } catch {}
    }

    /// Replaces this phone's lists with `data`.
    private func apply(_ data: SyncDataDTO) {
        applyingRemote = true
        defer { applyingRemote = false }
        if !data.name.isEmpty, data.name != userName { userName = data.name }
        // The server's lists are taken as they come, so duplicates are dropped
        // here: two rows with one id would trap when the readings are saved.
        saved = Self.unique(data.savedTrips.map { SavedTrip(trainNumber: $0.trainNumber, date: $0.date, pnr: $0.pnr) }, by: \.id)
        fetched = fetched.filter { id, _ in saved.contains { $0.id == id } }
        shareCodes = Self.unique(data.friendCodes, by: \.self)
        friendData = friendData.filter { code, _ in shareCodes.contains(code) }
        friendTrains = Self.unique(data.friendTrains.map {
            FriendTrain(id: $0.id, name: $0.name, trainNumber: $0.trainNumber, date: $0.date, fromCode: $0.fromCode, toCode: $0.toCode)
        }, by: \.id)
        friendTrainData = friendTrainData.filter { id, _ in friendTrains.contains { $0.id == id } }
        history = Self.unique(data.pastTrips, by: \.id)
        if data.myShare?.code != myShare?.code || data.myShare?.key != myShare?.key {
            myShare = data.myShare.map { MyShare(code: $0.code, key: $0.key) }
        }
        write(saved, Keys.saved)
        write(friendTrains, Keys.friendTrains)
        write(history, Keys.history)
        defaults.set(shareCodes, forKey: Keys.shares)
        rebuild()
    }

    /// The first of each run of items sharing a key, in order.
    private static func unique<T, Key: Hashable>(_ items: [T], by key: KeyPath<T, Key>) -> [T] {
        var seen = Set<Key>()
        return items.filter { seen.insert($0[keyPath: key]).inserted }
    }

    // MARK: Housekeeping

    func clearAlerts() {
        ownAlerts = []
        write(ownAlerts, Keys.alerts)
    }

    /// Forgets every saved train, friend, alert and past trip on this phone.
    func resetData() {
        if let share = myShare {
            // Best effort: friends should stop seeing the trains too.
            Task { try? await api().deleteShare(code: share.code, key: share.key) }
        }
        Task { await PushCenter.shared.forgetDevice() }
        clearLists()
        // Signed in, the backup is emptied too.
        scheduleSync()
    }

    /// Forgets the trains, friends, share code, Passport and alerts on this
    /// phone (not the settings). The server's copies are left as they are.
    private func clearLists() {
        saved = []
        shareCodes = []
        toldFriends = []
        removedFriends = []
        seenDelays = [:]
        hiddenFriends = []
        followerCodes = []
        friendAlertLevels = [:]
        myShare = nil
        passportSharing = .standard
        friendTrains = []
        history = []
        ownAlerts = []
        fetched = [:]
        friendData = [:]
        friendTrainData = [:]
        fetchedAt = [:]
        unfetchable = []
        failedFetches = 0
        // Nothing left to be old or missing, so no banner stays up.
        staleSince = nil
        refreshFailed = false
        for key in [Keys.saved, Keys.shares, Keys.friendTrains, Keys.history, Keys.alerts, Keys.toldFriends, Keys.removedFriends, Keys.seenDelays] {
            defaults.removeObject(forKey: key)
        }
        try? FileManager.default.removeItem(at: Readings.file)
        try? FileManager.default.removeItem(at: Readings.oldFile)
        rebuild()
    }

    static func describe(_ error: Error) -> String {
        (error as? APIError)?.message ?? String(localized: "Something went wrong. Try again.")
    }
}
