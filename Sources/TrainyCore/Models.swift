import Foundation

// The shapes the screens draw. Everything here is already formatted for
// display; `TripBuilder` produces these from backend data and `SampleData`
// holds a built-in set for when no server is reachable.

/// Colour meaning of a status. The UI maps this to an actual colour.
public enum StatusKind: Sendable {
    case good, warn, bad, hot, neutral
}

public enum StopState: Sendable {
    case departed, next, upcoming
}

public struct Coordinate: Hashable, Codable, Sendable {
    public let latitude: Double
    public let longitude: Double

    public init(latitude: Double, longitude: Double) {
        self.latitude = latitude
        self.longitude = longitude
    }
}

public struct Stop: Identifiable {
    public let id = UUID()
    public let code: String
    public let name: String
    public let time: String
    public let delay: String
    public let delayKind: StatusKind
    public let platform: String
    public let km: Int
    public let state: StopState
    public let eta: String
    public let coordinate: Coordinate
    /// Stations up to the next stop that the train runs through without stopping.
    public var passing: [PassingStation] = []
}

public enum PassingState: Sendable {
    case passed, next, upcoming
}

/// A station the train runs through without stopping, between two stops.
public struct PassingStation: Identifiable, Hashable, Sendable {
    public var id: String { code }
    public let code: String
    public let name: String
    /// Estimated time it passes, `HH:mm` IST, or "–" when unknown.
    public let time: String
    public let km: Int
    public let state: PassingState
    /// Where the station is, when the server knows; helps tell if you are on the line.
    public let coordinate: Coordinate?

    public init(code: String, name: String, time: String, km: Int, state: PassingState, coordinate: Coordinate? = nil) {
        self.code = code
        self.name = name
        self.time = time
        self.km = km
        self.state = state
        self.coordinate = coordinate
    }
}

public struct Seat {
    public let coach: String
    public let berth: Int
    public let berthType: String
    public let className: String
    public let classCode: String
}

public struct Passenger: Identifiable {
    public let id = UUID()
    public let name: String
    public let booked: String
    public let current: String
    public let kind: StatusKind
}

public struct Trip: Identifiable {
    public let id: String
    public let number: String
    public let name: String
    public let shortName: String
    public let fromCity: String
    public let toCity: String
    public let fromStation: String
    public let toStation: String
    public let fromCode: String
    public let toCode: String
    public let dep: String
    public let arr: String
    public let depDay: String
    public let arrDay: String
    public let depPlatform: String
    public let arrPlatform: String
    public let countdownBig: String
    public let countdownSmall: String
    public let statusLabel: String
    public let statusValue: String
    public let statusKind: StatusKind
    public let headline: String
    public let isLive: Bool
    public let progress: Double
    public let liveText: String
    public let nextText: String
    public let speed: String
    public let toGo: String
    public let route: [Coordinate]
    /// Index in `route` up to which the train has already travelled.
    public var liveIndex: Int?
    /// Exact reported position when the backend gives one.
    public var livePosition: Coordinate? = nil
    public let stops: [Stop]
    public let seat: Seat?
    public let formation: [String]
    public let pnr: String
    public let date: String
    public let duration: String
    public let distance: String
    public let chart: String
    public let chartPrepared: Bool
    public let confirmChance: Double?
    public let fare: String
    public let passengers: [Passenger]
    /// Journey start date as `yyyy-MM-dd`, used to ask the backend again.
    public var journeyDate: String = ""
    /// True once the train has reached the destination.
    public var hasArrived: Bool = false
    /// True when the train doesn't run.
    public var isCancelled: Bool = false
    /// True when this trip comes from the built-in sample set, not the server.
    public var isSample: Bool = false
    /// When the train is expected to leave the traveller's station and reach
    /// theirs, and where those two stations are. Used for the weather.
    public var depTime: Date? = nil
    public var arrTime: Date? = nil
    public var fromCoordinate: Coordinate? = nil
    public var toCoordinate: Coordinate? = nil
    /// When the train is booked to leave the traveller's station and reach
    /// theirs. `depTime` and `arrTime` move with a delay; these do not.
    public var depScheduledTime: Date? = nil
    public var arrScheduledTime: Date? = nil
    /// How many minutes late the train runs, the figure `statusValue` shows.
    public var delayMinutes: Int = 0

    public var nextStop: Stop? { stops.first { $0.state == .next } }

    /// The station the train runs through next, while it is between two stops
    /// and that station comes before the next stop. `nil` otherwise.
    public var nextPassingStation: PassingStation? {
        guard isLive else { return nil }
        return stops.lazy.flatMap(\.passing).first { $0.state == .next }
    }

    /// "Next station: Dahod · 23:01" while the next station is one without a stop; empty otherwise.
    public var nextStationText: String {
        guard let station = nextPassingStation else { return "" }
        return station.time == "–" ? tr("Next station: %@", station.name) : tr("Next station: %@ · %@", station.name, station.time)
    }

    /// Where to draw the train on the map.
    public var position: Coordinate? {
        if let livePosition { return livePosition }
        guard let liveIndex, route.indices.contains(liveIndex) else { return nil }
        return route[liveIndex]
    }

    /// The part of the route already covered, ending at the train.
    public var coveredRoute: [Coordinate] {
        guard let liveIndex, route.indices.contains(liveIndex) else { return [] }
        var covered = Array(route[...liveIndex])
        if let livePosition, livePosition != covered.last { covered.append(livePosition) }
        return covered
    }

    public var hasTicket: Bool { !pnr.isEmpty }
}

public struct FriendTrip: Identifiable {
    public let id: String
    public let name: String
    public let initials: String
    public let colorHex: UInt32
    public let train: String
    public let fromCode: String
    public let dep: String
    public let toCode: String
    public let arr: String
    public let status: String
    public let kind: StatusKind
    public let travelling: Bool
    public let route: [Coordinate]
    public let position: Coordinate?
    /// Where the friend boards and gets off, when the server knows the stops'
    /// coordinates. `route` is the whole train's line, which can run further.
    public var fromCoordinate: Coordinate? = nil
    public var toCoordinate: Coordinate? = nil
    /// Share code this friend's trip was added with; nil for sample friends.
    public var shareCode: String? = nil
    /// Other trains this friend has coming up besides the one shown.
    public var moreTrips: Int = 0
    /// True for a train you added yourself on a friend's behalf.
    public var addedByMe = false
}

public struct BoardRow: Identifiable {
    public let id = UUID()
    public let time: String
    public let name: String
    public let number: String
    public let place: String
    public let status: String
    public let kind: StatusKind
    public let platform: String
    public var hot = false
    public var cancelled = false
    /// When the train is due, so boards that cross midnight sort in order
    /// (`time` alone would put 00:15 before 22:45). Missing on sample rows.
    public var scheduledTime: Date? = nil
}

public struct ClassAvailability: Identifiable {
    public let id = UUID()
    public let code: String
    public let status: String
    public let fare: String
    public let kind: StatusKind
}

public struct TrainResult: Identifiable {
    public let id = UUID()
    public let number: String
    public let name: String
    public let times: String
    public let duration: String
    public let title: String
    public let punctuality: String
    public let punctualityKind: StatusKind
    public let classes: [ClassAvailability]
    /// `yyyy-MM-dd` the run left its origin: the date to follow it by.
    public var startDate: String? = nil
}

public struct AlertItem: Identifiable {
    public let id = UUID()
    public let title: String
    public let time: String
    public let body: String
}

public struct StationRef: Identifiable, Hashable, Sendable {
    public var id: String { code }
    public let code: String
    public let name: String

    public init(code: String, name: String) {
        self.code = code
        self.name = name
    }
}

public struct TrainRef: Identifiable, Hashable, Sendable {
    public var id: String { number }
    public let number: String
    public let name: String

    public init(number: String, name: String) {
        self.number = number
        self.name = name
    }
}

/// Delay history of one train, as the Punctuality screen shows it.
public struct Punctuality {
    public let averageDelay: Int
    public let onTimePercent: Int?
    public let stations: [(name: String, minutes: Int)]
    public let lastRuns: [(day: String, delay: String)]
    public let disruptions: [(title: String, detail: String)]
    /// Delay of every recent run, in minutes (0 or less is on time).
    public var runDelays: [Int] = []

    /// How recent runs arrived, for the Arrival Forecast.
    public var forecast: ArrivalForecast { ArrivalForecast(delays: runDelays) }
}

/// Share of recent runs in each delay band.
public struct ArrivalForecast: Sendable {
    public struct Band: Sendable, Identifiable {
        public let label: String
        public let share: Double
        public let kind: StatusKind
        public var id: String { label }
    }

    public let observed: Int
    /// Share of runs more than 5 minutes late.
    public let lateShare: Double
    /// Average delay of the late runs, in minutes.
    public let averageLate: Int
    public let bands: [Band]

    public init(delays: [Int]) {
        observed = delays.count
        let late = delays.filter { $0 > 5 }
        lateShare = delays.isEmpty ? 0 : Double(late.count) / Double(delays.count)
        averageLate = late.isEmpty ? 0 : Int((Double(late.reduce(0, +)) / Double(late.count)).rounded())
        func share(_ test: (Int) -> Bool) -> Double {
            delays.isEmpty ? 0 : Double(delays.filter(test).count) / Double(delays.count)
        }
        bands = [
            Band(label: tr("On time"), share: share { $0 <= 5 }, kind: .good),
            Band(label: tr("Up to 15m late"), share: share { (6...15).contains($0) }, kind: .warn),
            Band(label: tr("15–30m late"), share: share { (16...30).contains($0) }, kind: .warn),
            Band(label: tr("30–60m late"), share: share { (31...60).contains($0) }, kind: .bad),
            Band(label: tr("Over 1h late"), share: share { $0 > 60 }, kind: .bad),
        ]
    }
}

/// One finished journey, kept on the phone for the Passport.
public struct PastTrip: Identifiable, Codable, Hashable, Sendable {
    public var id: String { "\(number)-\(date)" }
    public let number: String
    public let name: String
    public let fromCode: String
    public let toCode: String
    public let fromCity: String
    public let toCity: String
    /// `yyyy-MM-dd`
    public let date: String
    public let distanceKm: Int
    public let durationMinutes: Int
    public let delayMinutes: Int
    public let classCode: String
    /// The line travelled, for the Passport map. Missing on trips saved by older versions.
    public var route: [Coordinate]?
    /// "Lower", "Middle", "Upper", "Side Lower", "Side Upper", "Window"… when the PNR said.
    public var berthType: String?
    /// True when the train was cancelled instead of running.
    public var cancelled: Bool?
    /// True when no live reading of the run was ever seen (for example a booking
    /// added after the journey), so `delayMinutes` is not a real figure. Delay
    /// stats leave these trips out instead of counting them as on time.
    public var delayUnknown: Bool?

    public init(
        number: String, name: String, fromCode: String, toCode: String, fromCity: String, toCity: String,
        date: String, distanceKm: Int, durationMinutes: Int, delayMinutes: Int, classCode: String,
        route: [Coordinate]? = nil, berthType: String? = nil, cancelled: Bool? = nil, delayUnknown: Bool? = nil
    ) {
        self.route = route
        self.berthType = berthType
        self.cancelled = cancelled
        self.delayUnknown = delayUnknown
        self.number = number
        self.name = name
        self.fromCode = fromCode
        self.toCode = toCode
        self.fromCity = fromCity
        self.toCity = toCity
        self.date = date
        self.distanceKm = distanceKm
        self.durationMinutes = durationMinutes
        self.delayMinutes = delayMinutes
        self.classCode = classCode
    }
}
