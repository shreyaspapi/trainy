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
    @ObservationIgnored private var myShares: [String: String]
    @ObservationIgnored private var fetched: [String: (train: TrainDTO, pnr: PNRDTO?)] = [:]
    @ObservationIgnored private var friendData: [String: (share: ShareDTO, train: TrainDTO)] = [:]
    @ObservationIgnored private var lastFetch = Date.distantPast
    @ObservationIgnored private var lastAttempt = Date.distantPast
    @ObservationIgnored private var refreshAgain = false

    private enum Keys {
        static let name = "userName"
        static let notifyPlatform = "notifyPlatform", notifyDelays = "notifyDelays"
        static let notifyChart = "notifyChart", notifyArrival = "notifyArrival"
        static let saved = "savedTrips", shares = "friendShareCodes", myShares = "myShareCodes"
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
            for key in [Keys.saved, Keys.shares, Keys.myShares, Keys.history, Keys.alerts, Keys.name,
                        "seededSampleTrips", "serverAddress", "useSampleData"] {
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
        myShares = Self.read([String: String].self, Keys.myShares, defaults) ?? [:]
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
            lastFetch = Date()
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
                if let train = await fetchTrain(api, number: share.trainNumber, date: share.date) {
                    friendData[code] = (share, train)
                }
            } catch let error as APIError where error.kind == .notFound {
                // The friend stopped sharing or the trip is long over.
                friendData[code] = nil
                shareCodes.removeAll { $0 == code }
            } catch {}
        }
        defaults.set(shareCodes, forKey: Keys.shares)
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
        friends = shareCodes.compactMap { code in
            friendData[code].map { TripBuilder.friend(share: $0.share, train: $0.train, now: now) }
        }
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
    }

    func remove(tripID: String) {
        saved.removeAll { $0.id == tripID }
        fetched[tripID] = nil
        myShares[tripID] = nil
        write(saved, Keys.saved)
        write(myShares, Keys.myShares)
        rebuild()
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
        let api = api()
        let share = try await api.share(code: code)
        guard let train = await fetchTrain(api, number: share.trainNumber, date: share.date) else {
            throw APIError(kind: .upstreamUnavailable, message: "The code is valid, but that train could not be loaded. Try again.")
        }
        friendData[code] = (share, train)
        if !shareCodes.contains(code) { shareCodes.append(code) }
        defaults.set(shareCodes, forKey: Keys.shares)
        rebuild()
        return share.name
    }

    func removeFriend(id: String) {
        shareCodes.removeAll { $0 == id }
        friendData[id] = nil
        defaults.set(shareCodes, forKey: Keys.shares)
        rebuild()
    }

    /// Creates (or reuses) the code a friend can enter to follow this trip.
    func shareCode(for trip: Trip) async throws -> String {
        if let code = myShares[trip.id] { return code }
        let share = try await api().createShare(ShareRequest(
            name: String(userName.prefix(40)),
            trainNumber: trip.number,
            date: trip.journeyDate,
            fromCode: trip.fromCode,
            toCode: trip.toCode
        ))
        myShares[trip.id] = share.code
        write(myShares, Keys.myShares)
        return share.code
    }

    // MARK: Housekeeping

    func clearAlerts() {
        ownAlerts = []
        write(ownAlerts, Keys.alerts)
    }

    /// Forgets every saved train, friend, alert and past trip on this phone.
    func resetData() {
        saved = []
        shareCodes = []
        myShares = [:]
        history = []
        ownAlerts = []
        fetched = [:]
        friendData = [:]
        for key in [Keys.saved, Keys.shares, Keys.myShares, Keys.history, Keys.alerts] {
            defaults.removeObject(forKey: key)
        }
        rebuild()
    }

    static func describe(_ error: Error) -> String {
        (error as? APIError)?.message ?? "Something went wrong. Try again."
    }
}
