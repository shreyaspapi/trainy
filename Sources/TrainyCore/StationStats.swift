import Foundation

// Stations: how India's big stations are doing right now, from the trains the
// Trainy server already follows (no extra calls to the rail data providers).
//
//     GET /v1/stations/stats?window=3h|today&region=all|north|...

public enum StatsWindow: String, CaseIterable, Identifiable, Sendable {
    case threeHours = "3h", today

    public var id: String { rawValue }
    public var title: String { self == .threeHours ? tr("Now") : tr("Today") }
    public var detail: String { self == .threeHours ? tr("The last 3 hours") : tr("Since midnight") }
}

public enum StatsRegion: String, CaseIterable, Identifiable, Sendable {
    case all, north, west, south, east, central, northeast

    public var id: String { rawValue }
    public var title: String {
        switch self {
        case .all: return tr("All")
        case .north: return tr("North")
        case .west: return tr("West")
        case .south: return tr("South")
        case .east: return tr("East")
        case .central: return tr("Central")
        case .northeast: return tr("Northeast")
        }
    }
}

public enum StationSeverity: String, Codable, Sendable {
    case good, minor, major
}

public struct DelaySummaryDTO: Codable, Hashable, Sendable {
    public let count: Int
    public let onTimePercent: Int
    public let averageDelayMinutes: Int
    public let cancelledPercent: Int

    public init(count: Int, onTimePercent: Int, averageDelayMinutes: Int, cancelledPercent: Int) {
        self.count = count
        self.onTimePercent = onTimePercent
        self.averageDelayMinutes = averageDelayMinutes
        self.cancelledPercent = cancelledPercent
    }
}

public struct StationDelayDTO: Codable, Hashable, Sendable, Identifiable {
    public var id: String { code }
    public let code: String
    public let name: String
    public let region: String?
    public let lat: Double?
    public let lon: Double?
    public let departures: DelaySummaryDTO?
    public let arrivals: DelaySummaryDTO?
    public let severity: StationSeverity

    public init(code: String, name: String, region: String?, lat: Double?, lon: Double?, departures: DelaySummaryDTO?, arrivals: DelaySummaryDTO?, severity: StationSeverity) {
        self.code = code
        self.name = name
        self.region = region
        self.lat = lat
        self.lon = lon
        self.departures = departures
        self.arrivals = arrivals
        self.severity = severity
    }

    public var coordinate: Coordinate? {
        guard let lat, let lon else { return nil }
        return Coordinate(latitude: lat, longitude: lon)
    }

    /// On-time share over departures and arrivals together, or nil with no trains.
    public var onTimePercent: Int? {
        let parts = [departures, arrivals].compactMap { $0 }
        let total = parts.reduce(0) { $0 + $1.count }
        guard total > 0 else { return nil }
        let weighted = parts.reduce(0) { $0 + $1.onTimePercent * $1.count }
        return Int((Double(weighted) / Double(total)).rounded())
    }

    /// Departures and arrivals counted together.
    public var trains: Int { (departures?.count ?? 0) + (arrivals?.count ?? 0) }
}

public struct StationStatsDTO: Codable, Hashable, Sendable {
    public let window: String
    public let region: String
    public let generatedAt: String
    public let stations: [StationDelayDTO]

    public init(window: String, region: String, generatedAt: String, stations: [StationDelayDTO]) {
        self.window = window
        self.region = region
        self.generatedAt = generatedAt
        self.stations = stations
    }
}

public enum StationBoardSummary {
    /// "Major Issues", "Minor Delays" and "Running Well", worst first, each
    /// sorted by how many trains it saw. `mine` (stations on the user's
    /// trains) is shown apart as For You and left out of the groups.
    public static func groups(_ stations: [StationDelayDTO], mine: Set<String>) -> [(title: String, severity: StationSeverity, stations: [StationDelayDTO])] {
        let rest = stations.filter { !mine.contains($0.code) }
        let order: [(String, StationSeverity)] = [(tr("Major Issues"), .major), (tr("Minor Delays"), .minor), (tr("Running Well"), .good)]
        return order.compactMap { title, severity in
            let list = rest.filter { $0.severity == severity }.sorted { $0.trains != $1.trains ? $0.trains > $1.trains : $0.name < $1.name }
            return list.isEmpty ? nil : (title, severity, list)
        }
    }

    /// "1h 12m", "52m" or "On time".
    public static func delay(_ minutes: Int) -> String {
        minutes <= 0 ? tr("On time") : Format.span(minutes: minutes)
    }
}
