import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Friends' Passports. The owner's phone works out a summary of its finished
// journeys and sends it with its share; friends read it with their own share
// code and key, and the owner can hide it (and their trains) from one friend.
//
//     GET    /v1/shares/:code          X-Viewer-Code, X-Viewer-Key  -> share with `passport`
//     PUT    /v1/shares/:code/hidden/:friend   X-Share-Key          -> 204
//     DELETE /v1/shares/:code/hidden/:friend   X-Share-Key          -> 204
//     GET    /v1/shares/:code/hidden           X-Share-Key          -> { hidden }

/// One period of a Passport: all time, or one calendar year.
public struct PassportPeriodDTO: Codable, Hashable, Sendable {
    /// `"all"` or a year such as `"2026"`.
    public var key: String
    public var trips: Int
    public var distanceKm: Double
    public var minutes: Int
    public var stations: Int
    public var states: Int
    public var overnight: Int
    /// Trips that arrived late (delay known and above zero).
    public var delayedTrips: Int
    /// Minutes lost on those trips.
    public var delayMinutes: Int
    /// Trips whose delay is known.
    public var knownDelays: Int

    public init(key: String, trips: Int, distanceKm: Double, minutes: Int, stations: Int, states: Int, overnight: Int, delayedTrips: Int, delayMinutes: Int, knownDelays: Int) {
        self.key = key
        self.trips = trips
        self.distanceKm = distanceKm
        self.minutes = minutes
        self.stations = stations
        self.states = states
        self.overnight = overnight
        self.delayedTrips = delayedTrips
        self.delayMinutes = delayMinutes
        self.knownDelays = knownDelays
    }

    /// The year this period covers; nil for all time.
    public var year: Int? { key == "all" ? nil : Int(key) }
}

/// A recent journey on a friend's Passport. Only the month is shared, never
/// the day, PNR, coach or seat.
public struct PassportRecentDTO: Codable, Hashable, Sendable {
    /// `yyyy-MM`.
    public var month: String
    public var trainNumber: String
    public var trainName: String
    public var fromCode: String
    public var toCode: String
    /// nil when the delay isn't known.
    public var delayMinutes: Int?
    public var cancelled: Bool

    public init(month: String, trainNumber: String, trainName: String, fromCode: String, toCode: String, delayMinutes: Int?, cancelled: Bool) {
        self.month = month
        self.trainNumber = trainNumber
        self.trainName = trainName
        self.fromCode = fromCode
        self.toCode = toCode
        self.delayMinutes = delayMinutes
        self.cancelled = cancelled
    }

    private enum CodingKeys: String, CodingKey { case month, trainNumber, trainName, fromCode, toCode, delayMinutes, cancelled }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(month, forKey: .month)
        try container.encode(trainNumber, forKey: .trainNumber)
        try container.encode(trainName, forKey: .trainName)
        try container.encode(fromCode, forKey: .fromCode)
        try container.encode(toCode, forKey: .toCode)
        // The server wants `null`, not a missing key.
        try container.encode(delayMinutes, forKey: .delayMinutes)
        try container.encode(cancelled, forKey: .cancelled)
    }
}

/// What a share carries of its owner's Passport.
public struct SharePassportDTO: Codable, Hashable, Sendable {
    public static let maxPeriods = 30
    public static let maxStations = 1000
    public static let maxRecent = 12

    public var updatedAt: String
    /// `yyyy-MM-dd` of the first journey.
    public var firstTrip: String?
    public var periods: [PassportPeriodDTO]
    /// Stations in the order they were travelled, oldest first.
    public var stationCodes: [String]
    public var recent: [PassportRecentDTO]
    /// True when the owner asked to be left out of friends' leaderboards.
    /// Sent only then. The server doesn't keep it yet (it drops fields it
    /// doesn't know), so for now friends never receive it; see
    /// `ServerFeatures.leaderboardOptOut`.
    public var hideFromLeaderboards: Bool?

    public init(updatedAt: String, firstTrip: String?, periods: [PassportPeriodDTO], stationCodes: [String], recent: [PassportRecentDTO], hideFromLeaderboards: Bool? = nil) {
        self.updatedAt = updatedAt
        self.firstTrip = firstTrip
        self.periods = periods
        self.stationCodes = stationCodes
        self.recent = recent
        self.hideFromLeaderboards = hideFromLeaderboards
    }

    private enum CodingKeys: String, CodingKey { case updatedAt, firstTrip, periods, stationCodes, recent, hideFromLeaderboards }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(updatedAt, forKey: .updatedAt)
        try container.encode(firstTrip, forKey: .firstTrip)
        try container.encode(periods, forKey: .periods)
        try container.encode(stationCodes, forKey: .stationCodes)
        try container.encode(recent, forKey: .recent)
        if hideFromLeaderboards == true { try container.encode(true, forKey: .hideFromLeaderboards) }
    }

    public func period(_ year: Int?) -> PassportPeriodDTO? {
        periods.first { $0.key == (year.map(String.init) ?? "all") }
    }

    /// Years with at least one trip, newest first.
    public var years: [Int] { periods.compactMap(\.year).sorted(by: >) }
}

/// Codes this phone hides its trains and Passport from; only the owner can ask.
public struct ShareHiddenDTO: Codable, Hashable, Sendable {
    public let hidden: [String]
}

// MARK: - Working it out

extension Passport {
    /// The summary sent with this phone's share. It changes only when the
    /// journeys change, so an unchanged Passport isn't sent again.
    public static func summary(_ trips: [PastTrip]) -> SharePassportDTO {
        let sorted = trips.sorted { $0.date < $1.date }
        // The figures count journeys made, as the owner's own card does; a
        // cancelled one still shows in `recent`, marked cancelled.
        let made = travelled(sorted)
        var periods = [period(made, key: "all")]
        for year in years(made).prefix(SharePassportDTO.maxPeriods - 1) {
            periods.append(period(made.filter { $0.date.hasPrefix("\(year)-") }, key: String(year)))
        }
        var codes: [String] = []
        for trip in made {
            for code in [trip.fromCode, trip.toCode] where codes.last != code && isStationCode(code) {
                codes.append(code)
            }
        }
        let recent = sorted.reversed()
            .filter { isTrainNumber($0.number) && isStationCode($0.fromCode) && isStationCode($0.toCode) }
            .prefix(SharePassportDTO.maxRecent)
            .map { trip in
                PassportRecentDTO(
                    month: String(trip.date.prefix(7)),
                    trainNumber: trip.number,
                    trainName: (trip.name.isEmpty ? trip.number : trip.name).prefix(utf16: 60),
                    fromCode: trip.fromCode,
                    toCode: trip.toCode,
                    delayMinutes: trip.delayUnknown == true ? nil : max(0, trip.delayMinutes),
                    cancelled: trip.cancelled == true
                )
            }
        // Tied to the journeys, not the clock: the latest journey's day.
        let last = sorted.last?.date ?? "2026-01-01"
        return SharePassportDTO(
            updatedAt: "\(last)T00:00:00+05:30",
            firstTrip: made.first?.date,
            periods: periods,
            stationCodes: Array(codes.suffix(SharePassportDTO.maxStations)),
            recent: Array(recent)
        )
    }

    public static func period(_ trips: [PastTrip], key: String) -> PassportPeriodDTO {
        let trips = travelled(trips)
        let codes = Set(trips.flatMap { [$0.fromCode, $0.toCode] })
        let known = trips.filter { $0.delayUnknown != true }
        let delayed = known.filter { $0.delayMinutes > 0 }
        return PassportPeriodDTO(
            key: key,
            trips: trips.count,
            distanceKm: Double(trips.reduce(0) { $0 + $1.distanceKm }),
            minutes: trips.reduce(0) { $0 + $1.durationMinutes },
            stations: codes.count,
            states: Set(codes.compactMap { stateByStation[$0] }).count,
            overnight: trips.filter { (8 * 60...24 * 60).contains($0.durationMinutes) }.count,
            delayedTrips: delayed.count,
            delayMinutes: delayed.reduce(0) { $0 + $1.delayMinutes },
            knownDelays: known.count
        )
    }

    private static func isStationCode(_ code: String) -> Bool {
        (1...10).contains(code.count) && code.allSatisfy { ($0.isUppercase || $0.isNumber) && $0.isASCII }
    }

    private static func isTrainNumber(_ number: String) -> Bool {
        number.count == 5 && number.allSatisfy { $0.isNumber && $0.isASCII }
    }

    // MARK: Showing a friend's Passport

    /// The card's figures for one period of a friend's Passport.
    public static func stats(_ period: PassportPeriodDTO, recent: [PassportRecentDTO]) -> PassportStats {
        let distance = Int(period.distanceKm.rounded())
        let around = period.distanceKm / earthCircumferenceKm
        var counts: [String: Int] = [:]
        for trip in recent where period.year == nil || trip.month.hasPrefix("\(period.year!)-") {
            counts[trip.trainName, default: 0] += 1
        }
        let top = counts.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.first
        return PassportStats(
            title: period.year.map { tr("%lld TRAINY PASSPORT", $0) } ?? tr("ALL-TIME TRAINY PASSPORT"),
            trips: "\(period.trips)",
            tripsNote: period.trips == 0 ? tr("No trips yet") : (period.overnight == 1 ? tr("1 overnight") : tr("%lld overnight", period.overnight)),
            distance: Format.km(distance),
            distanceNote: period.trips == 0 ? tr("No trips yet") : (around >= 0.995 ? tr("%.1f× around the Earth", around) : tr("%.2f× around the Earth", around)),
            time: Format.span(minutes: period.minutes),
            stations: "\(period.stations)",
            states: "\(period.states)",
            delayHours: period.delayMinutes >= 60 ? "\(period.delayMinutes / 60)" : tr("%lldm", period.delayMinutes),
            delayNote: period.delayedTrips == 0
                ? tr("No delayed trains so far")
                : tr("Delayed trains averaged %@ late", Format.span(minutes: period.delayMinutes / period.delayedTrips)),
            topTrain: top?.key ?? "–",
            topTrainTrips: top.map { $0.value == 1 ? tr("1 recent trip") : tr("%lld recent trips", $0.value) } ?? tr("No trips yet")
        )
    }

    /// What the passport card needs besides `stats`, from a friend's summary.
    public static func insights(_ period: PassportPeriodDTO, stationCodes: [String]) -> PassportInsights {
        let hours = Double(period.minutes) / 60
        let distance = Int(period.distanceKm.rounded())
        return PassportInsights(
            trips: period.trips,
            dayTrips: 0,
            overnight: period.overnight,
            multiDay: 0,
            perWeekday: Array(repeating: 0, count: 7),
            perMonth: Array(repeating: 0, count: 12),
            distanceKm: distance,
            averageKm: period.trips == 0 ? 0 : distance / period.trips,
            aroundEarth: period.distanceKm / earthCircumferenceKm,
            toMoon: period.distanceKm / moonDistanceKm,
            aroundSun: period.distanceKm / sunOrbitKm,
            shortest: nil,
            longest: nil,
            minutes: period.minutes,
            days: hours / 24,
            weeks: hours / (24 * 7),
            months: hours / (24 * 30.44),
            years: hours / (24 * 365.25),
            stationTrail: stationCodes,
            // A friend's summary carries no routes or states.
            topRoutes: [],
            states: [],
            regions: regions(visited: [])
        )
    }
}

/// One row of "You vs Aarav".
public struct PassportComparison: Hashable, Sendable {
    public let label: String
    public let mine: String
    public let theirs: String
    /// This phone's share of the two, 0...1, for the split bar.
    public let myShare: Double

    public static func rows(mine: PassportPeriodDTO, theirs: PassportPeriodDTO) -> [PassportComparison] {
        func row(_ label: String, _ a: Double, _ b: Double, _ text: (Double) -> String) -> PassportComparison {
            PassportComparison(label: label, mine: text(a), theirs: text(b), myShare: a + b == 0 ? 0.5 : a / (a + b))
        }
        return [
            row(tr("Distance"), mine.distanceKm, theirs.distanceKm) { Format.km(Int($0.rounded())) },
            row(tr("Trips"), Double(mine.trips), Double(theirs.trips)) { "\(Int($0))" },
            row(tr("Time on trains"), Double(mine.minutes), Double(theirs.minutes)) { Format.span(minutes: Int($0)) },
            row(tr("Stations"), Double(mine.stations), Double(theirs.stations)) { "\(Int($0))" },
            row(tr("Lost to delays"), Double(mine.delayMinutes), Double(theirs.delayMinutes)) { Format.span(minutes: Int($0)) },
        ]
    }

    /// "Aarav is 2,880 km ahead of you", or nil when level.
    public static func headline(mine: PassportPeriodDTO, theirs: PassportPeriodDTO, name: String) -> String? {
        let gap = Int((theirs.distanceKm - mine.distanceKm).rounded())
        if gap == 0 { return nil }
        return gap > 0 ? tr("%@ is %@ ahead of you", name, Format.km(gap)) : tr("You're %@ ahead of %@", Format.km(-gap), name)
    }
}

// MARK: - Alerts about friends' trains

/// How much to hear about a friend's train.
public enum FriendAlertLevel: String, Codable, CaseIterable, Hashable, Sendable {
    case none, arrived, basics, everything

    public var title: String {
        switch self {
        case .none: return tr("None")
        case .arrived: return tr("Just Arrived")
        case .basics: return tr("Basics")
        case .everything: return tr("Everything")
        }
    }

    public var detail: String {
        switch self {
        case .none: return tr("No alerts. I'll check their trains in the app.")
        case .arrived: return tr("Only tell me when they reach.")
        case .basics: return tr("Big delays, cancellations, departure, 1 hour before arrival and arrival.")
        case .everything: return tr("Every delay, the platform where they arrive, cancellations, departure and arrival.")
        }
    }

    public var symbol: String {
        switch self {
        case .none: return "bell.slash.fill"
        case .arrived: return "tram.fill"
        case .basics: return "bell.fill"
        case .everything: return "bell.and.waves.left.and.right.fill"
        }
    }

}

/// One friend's train the server watches for this phone.
public struct DeviceFriendTrip: Codable, Hashable, Sendable {
    public static let maxTrips = 20

    public var trainNumber: String
    public var date: String
    public var fromCode: String
    public var toCode: String
    public var name: String
    /// The friend's row on this phone (share code, or the id of a train added for them).
    public var friendID: String
    public var level: FriendAlertLevel

    public init(trainNumber: String, date: String, fromCode: String, toCode: String, name: String, friendID: String, level: FriendAlertLevel) {
        self.trainNumber = trainNumber
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
        self.name = name.prefix(utf16: 40)
        self.friendID = friendID.prefix(utf16: 64)
        self.level = level
    }
}

extension TrainyAPI {
    static let viewerCodeHeader = "X-Viewer-Code"
    static let viewerKeyHeader = "X-Viewer-Key"

    /// A friend's share, read as the owner of `viewerCode` so the server can
    /// include their Passport (and leave out what they hid from this phone).
    public func share(code: String, viewerCode: String?, viewerKey: String?) async throws -> ShareDTO {
        guard let viewerCode, let viewerKey else { return try await share(code: code) }
        let (data, status) = try await rawRequest(
            "GET", "v1/shares/\(code.uppercased())",
            headers: [Self.viewerCodeHeader: viewerCode.uppercased(), Self.viewerKeyHeader: viewerKey]
        )
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(ShareDTO.self, from: data)
    }

    /// Hides this share's trains and Passport from `friend`.
    public func hide(code: String, key: String, friend: String) async throws {
        let (data, status) = try await rawRequest("PUT", "v1/shares/\(code.uppercased())/hidden/\(friend.uppercased())", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// Shows this share to `friend` again.
    public func unhide(code: String, key: String, friend: String) async throws {
        let (data, status) = try await rawRequest("DELETE", "v1/shares/\(code.uppercased())/hidden/\(friend.uppercased())", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
    }

    /// The friends this share is hidden from.
    public func hidden(code: String, key: String) async throws -> [String] {
        let (data, status) = try await rawRequest("GET", "v1/shares/\(code.uppercased())/hidden", headers: [Self.shareKeyHeader: key])
        guard (200..<300).contains(status) else { throw Self.error(from: data, status: status) }
        return try Self.unwrap(ShareHiddenDTO.self, from: data).hidden
    }
}

extension String {
    /// At most `limit` UTF-16 units, cut between characters. The server
    /// counts string length in UTF-16 units, not in characters, so a name in
    /// Devanagari with combining marks would otherwise run over its limit.
    public func prefix(utf16 limit: Int) -> String {
        guard utf16.count > limit else { return self }
        var result = ""
        var used = 0
        for character in self {
            let size = character.utf16.count
            if used + size > limit { break }
            result.append(character)
            used += size
        }
        return result
    }
}
