import Foundation

// Passport Sharing (who can open this phone's Passport, and which parts
// friends see) and the friends leaderboard on the Passport tab.

/// Server features the app can't use yet. Each one hides a control whose
/// effect needs a change on the server; flip it once the server has it.
public enum ServerFeatures {
    /// Passport Sharing › Friends leaderboard. Turning it off sets
    /// `SharePassportDTO.hideFromLeaderboards`, but the server drops fields it
    /// doesn't know (`PassportBody` in `backend/src/http/validation.ts`), so
    /// friends would never get it. Until the server keeps that field, the
    /// switch is hidden: anyone who shares their stats is on the leaderboard.
    public static let leaderboardOptOut = false
}

/// Who can open this phone's Passport, and what friends see of it.
/// Kept on this phone only.
public struct PassportSharing: Codable, Hashable, Sendable {
    public enum Audience: String, Codable, CaseIterable, Hashable, Sendable {
        /// Everyone who follows you with your code.
        case friends
        /// Nobody: the Passport isn't sent with your share.
        case onlyMe
    }

    public var audience: Audience
    /// The card's figures, the map and the years.
    public var stats: Bool
    /// The recent journeys, by month.
    public var pastTrips: Bool
    /// Time lost to delays and how often trains ran late.
    public var delays: Bool
    /// Being ranked on friends' leaderboards (needs `stats`).
    public var leaderboard: Bool

    public init(audience: Audience = .friends, stats: Bool = true, pastTrips: Bool = true, delays: Bool = true, leaderboard: Bool = true) {
        self.audience = audience
        self.stats = stats
        self.pastTrips = pastTrips
        self.delays = delays
        self.leaderboard = leaderboard
    }

    public static let standard = PassportSharing()

    /// True when friends can open the Passport at all.
    public var isShared: Bool { audience == .friends && (stats || pastTrips) }

    /// Short summary for a settings row: `Friends`, `Only me`.
    public var summary: String { isShared ? "Friends" : "Only me" }

    /// What friends get of `summary`: nil when they get nothing, and the
    /// share should then remove the Passport the server has.
    public func applied(to summary: SharePassportDTO) -> SharePassportDTO? {
        guard isShared else { return nil }
        var shared = summary
        if !stats {
            shared.periods = []
            shared.stationCodes = []
            shared.firstTrip = nil
        }
        if !pastTrips {
            shared.recent = []
        }
        if !delays {
            shared.periods = shared.periods.map { period in
                var copy = period
                copy.delayedTrips = 0
                copy.delayMinutes = 0
                copy.knownDelays = 0
                return copy
            }
            shared.recent = shared.recent.map { trip in
                var copy = trip
                copy.delayMinutes = nil
                return copy
            }
        }
        shared.hideFromLeaderboards = stats && !leaderboard ? true : nil
        return shared
    }
}

/// One row of "Friends this year".
public struct LeaderboardEntry: Hashable, Sendable, Identifiable {
    /// The friend's share code, or `me`.
    public let id: String
    public let name: String
    public let isMe: Bool
    public let rank: Int
    public let distanceKm: Double
    public let trips: Int
    /// This row's distance as a share of the longest, 0...1, for its bar.
    public let share: Double

    public var tripsText: String { trips == 1 ? "1 trip" : "\(trips) trips" }
}

public enum PassportLeaderboard {
    /// A friend as the leaderboard needs them.
    public struct Friend: Sendable {
        public let id: String
        public let name: String
        public let passport: SharePassportDTO?

        public init(id: String, name: String, passport: SharePassportDTO?) {
            self.id = id
            self.name = name
            self.passport = passport
        }
    }

    /// Everyone's distance in `year`, longest first. `me` is this phone's
    /// figures for that year (nil when it has no trips in it). Friends whose
    /// Passport isn't shared (or has no figures) are left out. Empty unless
    /// at least one friend is on it, since a leaderboard of one says nothing.
    public static func rows(me: PassportPeriodDTO?, friends: [Friend], year: Int) -> [LeaderboardEntry] {
        struct Item { let id: String; let name: String; let isMe: Bool; let km: Double; let trips: Int }
        var items: [Item] = []
        for friend in friends {
            guard let passport = friend.passport, passport.hideFromLeaderboards != true,
                  !passport.periods.isEmpty else { continue }
            // A friend with no trips this year is still on it, at zero.
            let period = passport.period(year)
            let first = friend.name.split(separator: " ").first.map(String.init) ?? friend.name
            items.append(Item(id: friend.id, name: first, isMe: false, km: period?.distanceKm ?? 0, trips: period?.trips ?? 0))
        }
        guard !items.isEmpty else { return [] }
        items.append(Item(id: "me", name: "You", isMe: true, km: me?.distanceKm ?? 0, trips: me?.trips ?? 0))
        let sorted = items.sorted { a, b in
            if a.km != b.km { return a.km > b.km }
            if a.trips != b.trips { return a.trips > b.trips }
            if a.isMe != b.isMe { return a.isMe }
            return a.name < b.name
        }
        let longest = sorted.first?.km ?? 0
        return sorted.enumerated().map { index, item in
            LeaderboardEntry(
                id: item.id, name: item.name, isMe: item.isMe, rank: index + 1,
                distanceKm: item.km, trips: item.trips,
                share: longest > 0 ? item.km / longest : 0
            )
        }
    }
}
