import Foundation

/// 24-hour (`17:00`) or 12-hour (`5:00 pm`) times.
public enum ClockStyle: String, Codable, CaseIterable, Sendable {
    case twentyFour = "24h"
    case twelve = "12h"

    public var title: String { self == .twentyFour ? tr("24-hour") : tr("12-hour") }
}

/// Kilometres or miles, for distances and speeds.
public enum DistanceUnit: String, Codable, CaseIterable, Sendable {
    case km
    case miles

    public var title: String { self == .km ? tr("Kilometres") : tr("Miles") }
    public var short: String { self == .km ? tr("km") : tr("miles") }

    static let milesPerKm = 0.621371
}

/// How times and distances are shown, picked in Settings > Units and Time.
///
/// Most of what the screens show is formatted ahead of time (`TripBuilder`
/// builds strings), so the formatters in `IST` and `Format` read
/// `DisplayUnits.current` instead of taking it as an argument. The app sets
/// it at launch and rebuilds its rows when it changes; the widget extension
/// reads it from the App Group, where the app keeps it.
public struct DisplayUnits: Hashable, Codable, Sendable {
    public var clock: ClockStyle
    public var distance: DistanceUnit

    public init(clock: ClockStyle = .twentyFour, distance: DistanceUnit = .km) {
        self.clock = clock
        self.distance = distance
    }

    /// 24-hour, km.
    public static let standard = DisplayUnits()

    /// `24-hour · km`
    public var summary: String { "\(clock.title) · \(distance.short)" }

    // MARK: The choice in use

    private static let lock = NSLock()
    nonisolated(unsafe) private static var shared = DisplayUnits.standard

    /// What every time and distance on screen is formatted with.
    public static var current: DisplayUnits {
        get { scoped ?? lock.withLock { shared } }
        set { lock.withLock { shared = newValue } }
    }

    /// Overrides `current` for one task only (`DisplayUnits.$scoped.withValue`),
    /// so tests running side by side don't change each other's formatting.
    @TaskLocal public static var scoped: DisplayUnits?

    // MARK: Kept between launches

    public static let clockKey = "unitsClock"
    public static let distanceKey = "unitsDistance"

    /// The saved choice; the standard one for anything missing or unknown.
    public static func read(from defaults: UserDefaults) -> DisplayUnits {
        DisplayUnits(
            clock: defaults.string(forKey: clockKey).flatMap(ClockStyle.init(rawValue:)) ?? .twentyFour,
            distance: defaults.string(forKey: distanceKey).flatMap(DistanceUnit.init(rawValue:)) ?? .km
        )
    }

    public func write(to defaults: UserDefaults) {
        defaults.set(clock.rawValue, forKey: Self.clockKey)
        defaults.set(distance.rawValue, forKey: Self.distanceKey)
    }
}
