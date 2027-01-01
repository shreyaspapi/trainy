import Foundation

/// Weather on the map: rain and storms at stations along the user's route,
/// from WeatherKit, either right now or when the train gets there.
public enum WeatherLayer: String, CaseIterable, Identifiable, Sendable {
    case now, forecast, none

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .now: return tr("Rain Now")
        case .forecast: return tr("When You Pass")
        case .none: return tr("None")
        }
    }

    public var detail: String {
        switch self {
        case .now: return tr("Rain and storms right now at stations on your route")
        case .forecast: return tr("The weather at each station for the time your train gets there")
        case .none: return ""
        }
    }
}

/// A station on the route to ask the weather for, and when the train is there.
public struct RoutePoint: Hashable, Sendable {
    public let code: String
    public let name: String
    public let coordinate: Coordinate
    public let time: Date

    public init(code: String, name: String, coordinate: Coordinate, time: Date) {
        self.code = code
        self.name = name
        self.coordinate = coordinate
        self.time = time
    }
}

/// The weather at one point, as the map shows it.
public struct WeatherSpot: Hashable, Sendable, Identifiable {
    public var id: String { code }
    public let code: String
    public let name: String
    public let coordinate: Coordinate
    public let time: Date
    public let symbol: String
    public let celsius: Double
    public let precipitationChance: Double
    /// Rain in millimetres an hour.
    public let intensity: Double
    public let stormy: Bool

    public init(point: RoutePoint, symbol: String, celsius: Double, precipitationChance: Double, intensity: Double, stormy: Bool) {
        code = point.code
        name = point.name
        coordinate = point.coordinate
        time = point.time
        self.symbol = symbol
        self.celsius = celsius
        self.precipitationChance = precipitationChance
        self.intensity = intensity
        self.stormy = stormy
    }

    /// 0 dry, 1 light, 2 moderate, 3 heavy or a storm.
    public var level: Int {
        if stormy || intensity >= 7.6 { return 3 }
        if intensity >= 2.5 { return 2 }
        if intensity > 0.1 || precipitationChance >= JourneyWeather.rainLikely { return 1 }
        return 0
    }
}

public enum RouteWeather {
    /// At most this many stations get a reading, so a long route stays cheap.
    public static let maxPoints = 10

    /// The traveller's stations from `fromCode` to `toCode`, spread evenly
    /// along the way, each with the time the train is expected there:
    /// worked out from the distance travelled between departure and arrival.
    public static func points(stops: [Stop], fromCode: String, toCode: String, departure: Date?, arrival: Date?) -> [RoutePoint] {
        guard let departure, let arrival, arrival > departure,
              let start = stops.firstIndex(where: { $0.code == fromCode }),
              let end = stops.lastIndex(where: { $0.code == toCode }), end > start else { return [] }
        let segment = Array(stops[start...end])
        let firstKm = segment.first!.km
        let span = max(1, segment.last!.km - firstKm)
        let picked = spread(segment, count: maxPoints)
        return picked.map { stop in
            let fraction = min(1, max(0, Double(stop.km - firstKm) / Double(span)))
            return RoutePoint(
                code: stop.code,
                name: stop.name,
                coordinate: stop.coordinate,
                time: departure.addingTimeInterval(arrival.timeIntervalSince(departure) * fraction)
            )
        }
    }

    /// `count` items spread evenly, always keeping the first and the last.
    static func spread<T>(_ items: [T], count: Int) -> [T] {
        guard items.count > count, count >= 2 else { return items }
        return (0..<count).map { items[Int((Double($0) * Double(items.count - 1) / Double(count - 1)).rounded())] }
    }

    /// True for conditions that can slow a train: thunder, a cyclone or very heavy rain.
    public static func isStormy(condition: String, intensity: Double) -> Bool {
        let name = condition.lowercased()
        return name.contains("thunder") || name.contains("hurricane") || name.contains("tropical storm") || intensity >= 15
    }

    /// "Storm likely near Ratlam around 02:10. It may slow your train." for
    /// the first stormy station the train has yet to reach, or nil.
    public static func warning(_ spots: [WeatherSpot], now: Date) -> String? {
        guard let spot = spots.first(where: { $0.stormy && $0.time > now.addingTimeInterval(-1800) }) else { return nil }
        return tr("Storm likely near %@ around %@. It may slow your train.", spot.name, IST.time(spot.time))
    }
}
