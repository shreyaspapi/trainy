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
}

/// This phone's own share: the code friends enter and the key that updates it.
struct MyShare: Codable {
    let code: String
    let key: String
    /// What was last sent, so unchanged trains aren't sent again.
    var sent: ShareRequest?
    var sentAt: Date?
}

/// Something worth telling the user about one of their trains.
struct AppAlert: Codable, Identifiable, Hashable {
    var id = UUID()
    let title: String
    let body: String
    let date: Date
}

/// A train that was looked up and can be added to My Trains.
struct PendingTrip {
    let trip: Trip
    let saved: SavedTrip
    let train: TrainDTO?
    let pnr: PNRDTO?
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

    var userName: String { didSet { defaults.set(userName, forKey: Keys.name) } }
    var notifyPlatform: Bool { didSet { defaults.set(notifyPlatform, forKey: Keys.notifyPlatform) } }
    var notifyDelays: Bool { didSet { defaults.set(notifyDelays, forKey: Keys.notifyDelays) } }
    var notifyChart: Bool { didSet { defaults.set(notifyChart, forKey: Keys.notifyChart) } }
    var notifyArrival: Bool { didSet { defaults.set(notifyArrival, forKey: Keys.notifyArrival) } }

    // MARK: What the screens read

    private(set) var trips: [Trip] = []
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

    var alerts: [AppAlert] { ownAlerts }

    /// True when the last attempt to reach the server failed.
    var isOffline: Bool {
        if case .offline = status { return true }
        return false
    }

    // MARK: Private state

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private var saved: [SavedTrip]
    @ObservationIgnored private var shareCodes: [String]
    /// Set once the user has shared their trains; kept in step with My Trains.
    private(set) var myShare: MyShare?
    private(set) var friendTrains: [FriendTrain]
    @ObservationIgnored private var fetched: [String: (train: TrainDTO, pnr: PNRDTO?)] = [:]
    /// Per share code: the share and the train chosen to show (nil when none is coming up).
    @ObservationIgnored private var friendData: [String: (share: ShareDTO, shown: (trip: SharedTripDTO, train: TrainDTO)?)] = [:]
    @ObservationIgnored private var friendTrainData: [String: TrainDTO] = [:]
    @ObservationIgnored private var syncingShare = false
    @ObservationIgnored private var lastFetch = Date.distantPast
    @ObservationIgnored private var lastAttempt = Date.distantPast
    @ObservationIgnored private var refreshAgain = false

    private enum Keys {
        static let name = "userName"
        static let notifyPlatform = "notifyPlatform", notifyDelays = "notifyDelays"
        static let notifyChart = "notifyChart", notifyArrival = "notifyArrival"
        static let saved = "savedTrips", shares = "friendShareCodes", myShare = "myShare", friendTrains = "friendTrains"
        static let history = "pastTrips", alerts = "alerts"
        static let dataVersion = "dataVersion"
    }

    init() {
        let defaults = UserDefaults.standard
        defaults.register(defaults: [
            Keys.name: "",
            Keys.notifyPlatform: true, Keys.notifyDelays: true, Keys.notifyChart: true, Keys.notifyArrival: true,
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
        notifyPlatform = defaults.bool(forKey: Keys.notifyPlatform)
        notifyDelays = defaults.bool(forKey: Keys.notifyDelays)
        notifyChart = defaults.bool(forKey: Keys.notifyChart)
        notifyArrival = defaults.bool(forKey: Keys.notifyArrival)
        saved = Self.read([SavedTrip].self, Keys.saved, defaults) ?? []
        shareCodes = defaults.stringArray(forKey: Keys.shares) ?? []
        myShare = Self.read(MyShare.self, Keys.myShare, defaults)
        friendTrains = Self.read([FriendTrain].self, Keys.friendTrains, defaults) ?? []
        history = Self.read([PastTrip].self, Keys.history, defaults) ?? []
        ownAlerts = Self.read([AppAlert].self, Keys.alerts, defaults) ?? []
    }

    private static func read<T: Decodable>(_ type: T.Type, _ key: String, _ defaults: UserDefaults) -> T? {
        defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    private func write<T: Encodable>(_ value: T, _ key: String) {
        if let data = try? JSONEncoder().encode(value) { defaults.set(data, forKey: key) }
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
            await loadTrips(api)
            await loadFriends(api)
            await loadFriendTrains(api)
            lastFetch = Date()
            rebuild()
            await syncShare()
        } catch {
            status = .offline((error as? APIError)?.message ?? "Trainy can't be reached right now.")
        }
        // Offline, this still shows whatever was loaded before.
        rebuild()
    }

    /// Called every half minute: keeps countdowns current and refetches when a train is moving.
    func tick() async {
        if isOffline {
            // Try the server again about once a minute.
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
            guard let train = await fetchTrain(api, number: item.trainNumber, date: item.date) else { continue }
            guard let index = saved.firstIndex(where: { $0.id == item.id }) else { continue }
            if train.date != item.date {
                // The server knows this run under another start date; follow it.
                fetched[item.id] = nil
                if saved.contains(where: { $0.trainNumber == item.trainNumber && $0.date == train.date }) {
                    saved.remove(at: index)
                    continue
                }
                saved[index].date = train.date
            }
            fetched[saved[index].id] = (train, pnr)
        }
        write(saved, Keys.saved)
    }

    private func fetchTrain(_ api: TrainyAPI, number: String, date: String) async -> TrainDTO? {
        do {
            return try await api.train(number: number, date: date)
        } catch let error as APIError where error.kind == .notFound || error.kind == .badRequest {
            return try? await api.train(number: number)
        } catch {
            return nil
        }
    }

    private func loadFriends(_ api: TrainyAPI) async {
        for code in shareCodes {
            guard shareCodes.contains(code) else { continue }
            do {
                let share = try await api.share(code: code)
                friendData[code] = (share, await shownTrip(of: share, api))
            } catch let error as APIError where error.kind == .notFound {
                // The friend stopped sharing, or hasn't used Trainy for weeks.
                friendData[code] = nil
                shareCodes.removeAll { $0 == code }
            } catch {}
        }
        defaults.set(shareCodes, forKey: Keys.shares)
    }

    /// The friend's train worth showing: one on its way now, else the next
    /// one, else the one that most recently arrived.
    private func shownTrip(of share: ShareDTO, _ api: TrainyAPI) async -> (trip: SharedTripDTO, train: TrainDTO)? {
        let now = Date()
        let choice = TripBuilder.tripsToTry(share.trips, today: IST.isoDay(now))
        var arrived: (trip: SharedTripDTO, train: TrainDTO)?
        for trip in choice.recent {
            guard let train = await fetchTrain(api, number: trip.trainNumber, date: trip.date) else { continue }
            if !TripBuilder.trip(train: train, pnr: nil, now: now).hasArrived { return (trip, train) }
            if arrived == nil { arrived = (trip, train) }
        }
        if let next = choice.next, let train = await fetchTrain(api, number: next.trainNumber, date: next.date) {
            return (next, train)
        }
        return arrived
    }

    private func loadFriendTrains(_ api: TrainyAPI) async {
        for item in friendTrains {
            if let train = await fetchTrain(api, number: item.trainNumber, date: item.date) {
                friendTrainData[item.id] = train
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
            let last = data.train.stops.last
            let end = last?.expectedArrival ?? last?.scheduledArrival
            if trip.hasArrived, let end, now.timeIntervalSince(end) > 3 * 3600 {
                archive(TripBuilder.pastTrip(train: data.train, pnr: data.pnr, now: now), savedID: item.id)
                continue
            }
            if let old = previous[trip.id] { noteChanges(from: old, to: trip, at: now) }
            built.append((trip, data.train.stops.first?.scheduledDeparture ?? .distantFuture))
        }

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
        let added: [FriendTrip] = friendTrains.compactMap { item in
            guard let train = friendTrainData[item.id] else { return nil }
            let last = train.stops.last
            if let end = last?.expectedArrival ?? last?.scheduledArrival, now.timeIntervalSince(end) > 24 * 3600 {
                finished.append(item.id)
                return nil
            }
            var friend = TripBuilder.friend(id: item.rowID, name: item.name, fromCode: item.fromCode, toCode: item.toCode, train: train, now: now)
            friend.addedByMe = true
            return friend
        }
        if !finished.isEmpty {
            friendTrains.removeAll { finished.contains($0.id) }
            write(friendTrains, Keys.friendTrains)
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
                found.append(AppAlert(title: "Platform changed", body: "\(new.name) now arrives at \(new.toStation) on Platform \(new.arrPlatform), not Platform \(old.arrPlatform).", date: now))
            }
            if !new.isLive, !new.hasArrived, old.depPlatform != new.depPlatform, old.depPlatform != "–", new.depPlatform != "–" {
                found.append(AppAlert(title: "Platform changed", body: "\(new.name) now leaves \(new.fromStation) from Platform \(new.depPlatform), not Platform \(old.depPlatform).", date: now))
            }
        }
        if notifyDelays {
            // One alert when the train becomes late (or later by a whole
            // level), not one for every minute the delay changes.
            let cancelled = new.statusValue == "Cancelled"
            if cancelled, old.statusValue != "Cancelled" {
                found.append(AppAlert(title: "Train cancelled", body: "\(new.number) \(new.name) is cancelled.", date: now))
            } else if !cancelled, new.isLive, old.statusKind != new.statusKind, new.statusKind == .warn || new.statusKind == .bad {
                found.append(AppAlert(title: "Running late", body: "\(new.number) \(new.name): \(new.statusValue).", date: now))
            }
        }
        if notifyChart {
            if !old.chartPrepared, new.chartPrepared {
                let seat = new.seat.map { " Coach \($0.coach), Berth \($0.berth)." } ?? ""
                found.append(AppAlert(title: "Chart prepared", body: "\(new.number) \(new.name).\(seat)", date: now))
            } else if old.statusLabel == "Waitlist", old.statusValue != new.statusValue, !new.isLive {
                found.append(AppAlert(title: "Waitlist moved", body: "\(new.number) \(new.name): \(old.statusValue) → \(new.statusValue).", date: now))
            }
        }
        if notifyArrival, !old.hasArrived, new.hasArrived {
            found.append(AppAlert(title: "Arrived", body: "\(new.name) has reached \(new.toStation).", date: now))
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
            throw APIError(kind: .badRequest, message: "A PNR has 10 digits.")
        }
        let api = api()
        let booking = try await api.pnr(digits)
        guard let train = await fetchTrain(api, number: booking.trainNumber, date: booking.date) else {
            throw APIError(kind: .upstreamUnavailable, message: "The booking was found, but the train's schedule could not be loaded. Try again.")
        }
        return PendingTrip(
            trip: TripBuilder.trip(train: train, pnr: booking, now: Date()),
            saved: SavedTrip(trainNumber: train.number, date: train.date, pnr: digits),
            train: train,
            pnr: booking
        )
    }

    /// Looks a train up by number without adding it yet. `date` is the day
    /// the train starts its journey; without one it is the run that is on the
    /// way now, or else the next one.
    func find(train number: String, date: Date?) async throws -> PendingTrip {
        let digits = number.filter(\.isNumber)
        guard digits.count == 5 else {
            throw APIError(kind: .badRequest, message: "A train number has 5 digits.")
        }
        let train = try await api().train(number: digits, date: date.map(IST.isoDay))
        return PendingTrip(
            trip: TripBuilder.trip(train: train, pnr: nil, now: Date()),
            saved: SavedTrip(trainNumber: train.number, date: train.date, pnr: nil),
            train: train,
            pnr: nil
        )
    }

    func isFollowing(_ pending: PendingTrip) -> Bool {
        trips.contains { $0.id == pending.trip.id }
    }

    func add(_ pending: PendingTrip) {
        guard let train = pending.train else { return }
        saved.removeAll { $0.id == pending.saved.id }
        saved.append(pending.saved)
        fetched[pending.saved.id] = (train, pending.pnr)
        write(saved, Keys.saved)
        rebuild()
        Task { await syncShare() }
    }

    func remove(tripID: String) {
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
            return Loaded(value: rows, message: rows.isEmpty ? "No trains in the next 4 hours." : nil)
        } catch {
            return Loaded(value: [], message: Self.describe(error))
        }
    }

    func trainsBetween(from: String, to: String, date: Date) async -> Loaded<[TrainResult]> {
        do {
            let list = TripBuilder.results(try await api().trainsBetween(from: from, to: to, date: IST.isoDay(date)))
            return Loaded(value: list, message: list.isEmpty ? "No direct trains found for that day." : nil)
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
        let code = text.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.count == 6 else {
            throw APIError(kind: .badRequest, message: "A share code has 6 characters.")
        }
        if code == myShare?.code {
            throw APIError(kind: .badRequest, message: "That's your own code. Send it to a friend instead.")
        }
        let api = api()
        let share = try await api.share(code: code)
        friendData[code] = (share, await shownTrip(of: share, api))
        if !shareCodes.contains(code) { shareCodes.append(code) }
        defaults.set(shareCodes, forKey: Keys.shares)
        rebuild()
        return share.name
    }

    /// Stops following a friend's code, or forgets a train added for a friend.
    func removeFriend(id: String) {
        shareCodes.removeAll { $0 == id }
        friendData[id] = nil
        defaults.set(shareCodes, forKey: Keys.shares)
        if let item = friendTrains.first(where: { $0.rowID == id }) {
            friendTrains.removeAll { $0.id == item.id }
            friendTrainData[item.id] = nil
            write(friendTrains, Keys.friendTrains)
        }
        rebuild()
    }

    /// Follows a train for a friend who doesn't share their own. Shows on the
    /// Friends tab under their name; nobody else sees it.
    func addForFriend(_ pending: PendingTrip, name: String) {
        guard let train = pending.train else { return }
        let item = FriendTrain(
            name: String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(40)),
            trainNumber: pending.saved.trainNumber,
            date: pending.saved.date,
            fromCode: pending.trip.fromCode,
            toCode: pending.trip.toCode
        )
        friendTrains.removeAll { $0.trainNumber == item.trainNumber && $0.date == item.date && $0.name == item.name }
        friendTrains.append(item)
        friendTrainData[item.id] = train
        write(friendTrains, Keys.friendTrains)
        rebuild()
    }

    /// What friends who follow this phone's code see: every train in My Trains
    /// that hasn't arrived yet.
    private var shareRequest: ShareRequest {
        let shared = trips.filter { !$0.hasArrived }.prefix(20).map {
            SharedTripDTO(trainNumber: $0.number, date: $0.journeyDate, fromCode: $0.fromCode, toCode: $0.toCode)
        }
        return ShareRequest(name: String(userName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(40)), trips: Array(shared))
    }

    /// The code friends enter to follow all of this phone's trains. Created
    /// the first time; after that the same code, brought up to date.
    func myShareCode() async throws -> String {
        if let myShare {
            await syncShare()
            return myShare.code
        }
        let request = shareRequest
        guard !request.name.isEmpty else {
            throw APIError(kind: .badRequest, message: "Add your name first, so friends know whose trains these are.")
        }
        let created = try await api().createShare(request)
        let share = MyShare(code: created.code, key: created.key, sent: request, sentAt: Date())
        myShare = share
        write(share, Keys.myShare)
        return created.code
    }

    /// Sends My Trains to the server when they changed since the last time,
    /// and at least once a week so the share doesn't lapse.
    func syncShare() async {
        guard var share = myShare, !syncingShare, !isOffline else { return }
        let request = shareRequest
        let weekOld = Date().timeIntervalSince(share.sentAt ?? .distantPast) > 7 * 24 * 3600
        guard request != share.sent || weekOld, !request.name.isEmpty else { return }
        syncingShare = true
        defer { syncingShare = false }
        do {
            _ = try await api().updateShare(code: share.code, key: share.key, request)
            share.sent = request
            share.sentAt = Date()
            myShare = share
            write(share, Keys.myShare)
        } catch let error as APIError where error.kind == .notFound {
            // Lapsed after weeks without use. Friends need the new code.
            myShare = nil
            defaults.removeObject(forKey: Keys.myShare)
        } catch {}
    }

    /// Deletes this phone's share; friends stop seeing its trains.
    func stopSharing() async throws {
        guard let share = myShare else { return }
        do {
            try await api().deleteShare(code: share.code, key: share.key)
        } catch let error as APIError where error.kind == .notFound {}
        myShare = nil
        defaults.removeObject(forKey: Keys.myShare)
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
        saved = []
        shareCodes = []
        myShare = nil
        friendTrains = []
        history = []
        ownAlerts = []
        fetched = [:]
        friendData = [:]
        friendTrainData = [:]
        for key in [Keys.saved, Keys.shares, Keys.myShare, Keys.friendTrains, Keys.history, Keys.alerts] {
            defaults.removeObject(forKey: key)
        }
        rebuild()
    }

    static func describe(_ error: Error) -> String {
        (error as? APIError)?.message ?? "Something went wrong. Try again."
    }
}
