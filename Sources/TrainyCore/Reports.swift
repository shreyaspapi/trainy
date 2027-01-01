import Foundation

// The two Passport detail pages, worked out from the trips on this phone:
// the Delay Report (how late your trains ran) and Train Stats (which trains,
// classes and berths you travel in). Both take the trips of one period.

/// The kind of service a train is, from its name (or number when the name says nothing).
public enum TrainKind: String, CaseIterable, Sendable {
    case rajdhani = "Rajdhani"
    case vandeBharat = "Vande Bharat"
    case shatabdi = "Shatabdi"
    case duronto = "Duronto"
    case tejas = "Tejas"
    case humsafar = "Humsafar"
    case garibRath = "Garib Rath"
    case superfast = "Superfast"
    case express = "Express"
    case local = "Passenger"

    /// The kind's name on screen (`rawValue` stays English).
    public var title: String {
        switch self {
        case .rajdhani: return tr("Rajdhani")
        case .vandeBharat: return tr("Vande Bharat")
        case .shatabdi: return tr("Shatabdi")
        case .duronto: return tr("Duronto")
        case .tejas: return tr("Tejas")
        case .humsafar: return tr("Humsafar")
        case .garibRath: return tr("Garib Rath")
        case .superfast: return tr("Superfast")
        case .express: return tr("Express")
        case .local: return tr("Passenger")
        }
    }

    public static func of(name: String, number: String) -> TrainKind {
        let n = name.lowercased()
        let byName: [(String, TrainKind)] = [
            ("rajdhani", .rajdhani), ("vande", .vandeBharat), ("shatabdi", .shatabdi),
            ("duronto", .duronto), ("tejas", .tejas), ("humsafar", .humsafar), ("garib", .garibRath),
        ]
        if let match = byName.first(where: { n.contains($0.0) }) { return match.1 }
        if n.contains(" sf ") || n.hasSuffix(" sf") || n.contains("superfast") { return .superfast }
        // Indian Railways numbers: 12xxx and 22xxx are superfast, 1xxxx other
        // mail/express, 5xxxx–7xxxx passenger and local trains.
        switch number.first ?? " " {
        case "1" where number.hasPrefix("12"), "2": return .superfast
        case "5", "6", "7": return .local
        default: return .express
        }
    }
}

// MARK: - Delay Report

public struct DelayBand: Identifiable, Sendable, Equatable {
    public enum Tone: Sendable { case good, warn, bad, worst, muted }
    public let label: String
    public let count: Int
    public let percent: Int
    public let tone: Tone
    public var id: String { label }
}

/// How often one train (or station) was late: `late` of `total` arrivals.
public struct LateShare: Identifiable, Sendable, Equatable {
    public let code: String
    public let name: String
    public let late: Int
    public let total: Int
    public var percent: Int { total == 0 ? 0 : Int((Double(late) / Double(total) * 100).rounded()) }
    public var id: String { code }
}

public struct DelayedTrain: Identifiable, Sendable, Equatable {
    public let number: String
    public let name: String
    public let minutes: Int
    public var id: String { number }
}

public struct DelayReport: Sendable {
    /// A train counts as late when it arrives more than this many minutes behind.
    public static let lateAfterMinutes = 5

    /// Journeys whose delay is known (cancelled ones included).
    public let journeys: Int
    /// Journeys left out because their delay was never seen.
    public let unknown: Int
    public let late: Int
    public let lateMinutes: Int
    public let averageLateMinutes: Int
    public let worst: PastTrip?
    public let bands: [DelayBand]
    public let mostDelayed: [DelayedTrain]
    public let byTrain: [LateShare]
    public let byStation: [LateShare]
    /// Late arrivals, latest delay first.
    public let lateTrips: [PastTrip]

    public var latePercent: Int { journeys == 0 ? 0 : Int((Double(late) / Double(journeys) * 100).rounded()) }
    /// The station where trains were late most often (at least one late arrival).
    public var worstStation: LateShare? {
        byStation.filter { $0.late > 0 }.max { ($0.percent, $0.total) < ($1.percent, $1.total) }
    }

    public init(_ all: [PastTrip]) {
        // Trips whose delay was never seen are left out of every figure here.
        unknown = all.filter { $0.delayUnknown == true && $0.cancelled != true }.count
        let trips = all.filter { $0.delayUnknown != true || $0.cancelled == true }
        let ran = trips.filter { $0.cancelled != true }
        let isLate = { (t: PastTrip) in t.delayMinutes > Self.lateAfterMinutes }
        let lateOnes = ran.filter(isLate)
        journeys = trips.count
        late = lateOnes.count
        lateMinutes = lateOnes.reduce(0) { $0 + $1.delayMinutes }
        averageLateMinutes = lateOnes.isEmpty ? 0 : lateMinutes / lateOnes.count
        worst = lateOnes.max { $0.delayMinutes < $1.delayMinutes }
        lateTrips = lateOnes.sorted { $0.delayMinutes != $1.delayMinutes ? $0.delayMinutes > $1.delayMinutes : $0.date > $1.date }

        let cancelled = trips.count - ran.count
        let ranges: [(String, ClosedRange<Int>, DelayBand.Tone)] = [
            (tr("On Time"), 0...Self.lateAfterMinutes, .good),
            (tr("Up to 15m"), (Self.lateAfterMinutes + 1)...15, .warn),
            (tr("15–60m Late"), 16...60, .warn),
            (tr("1–3h Late"), 61...180, .bad),
            (tr("3h+ Late"), 181...Int.max, .worst),
        ]
        let total = max(trips.count, 1)
        let pct = { (n: Int) in Int((Double(n) / Double(total) * 100).rounded()) }
        bands = ranges.map { label, range, tone in
            let n = ran.filter { range.contains($0.delayMinutes) }.count
            return DelayBand(label: label, count: n, percent: pct(n), tone: tone)
        } + [DelayBand(label: tr("Cancelled"), count: cancelled, percent: pct(cancelled), tone: .muted)]

        let trains = Dictionary(grouping: ran, by: \.number)
        mostDelayed = trains.map { number, list in
            DelayedTrain(number: number, name: Format.shortTrainName(list[0].name), minutes: list.filter(isLate).reduce(0) { $0 + $1.delayMinutes })
        }
        .filter { $0.minutes > 0 }
        .sorted { $0.minutes > $1.minutes }
        .prefix(3)
        .map { $0 }

        byTrain = Self.shares(trains.map { number, list in
            LateShare(code: number, name: Format.shortTrainName(list[0].name), late: list.filter(isLate).count, total: list.count)
        })
        byStation = Self.shares(Dictionary(grouping: ran, by: \.toCode).map { code, list in
            LateShare(code: code, name: list[0].toCity, late: list.filter(isLate).count, total: list.count)
        })
    }

    private static func shares(_ list: [LateShare]) -> [LateShare] {
        list.sorted { ($0.percent, $0.total, $1.code) > ($1.percent, $1.total, $0.code) }
    }
}

// MARK: - Train Stats

public struct Tally: Identifiable, Sendable, Equatable {
    public let name: String
    public let count: Int
    public let percent: Int
    public var id: String { name }
}

public struct RiddenTrain: Identifiable, Sendable, Equatable {
    public let number: String
    public let name: String
    public let kind: TrainKind
    public let journeys: Int
    public let minutes: Int
    public let km: Int
    public var id: String { number }
}

public struct KindShare: Identifiable, Sendable, Equatable {
    public let kind: TrainKind
    public let journeys: Int
    public let minutes: Int
    public let km: Int
    public var id: String { kind.rawValue }
}

public struct TrainStats: Sendable {
    public let journeys: Int
    /// Every train ridden, most ridden first.
    public let trains: [RiddenTrain]
    public let kinds: [KindShare]
    public let classes: [Tally]
    public let berths: [Tally]
    public let longest: PastTrip?
    public let shortest: PastTrip?

    public var mostRidden: RiddenTrain? { trains.first }
    /// Trains taken more than once.
    public var regulars: [RiddenTrain] { trains.filter { $0.journeys > 1 } }
    /// "57% Rajdhani": the most common kind of train, by journeys.
    public var topKindShare: String? {
        guard let top = kinds.first, journeys > 0 else { return nil }
        return tr("%lld%% %@", Int((Double(top.journeys) / Double(journeys) * 100).rounded()), top.kind.title)
    }

    public static var classNames: [(code: String, name: String)] { [
        ("1A", tr("First AC")), ("2A", tr("Second AC")), ("3A", tr("Third AC")), ("3E", tr("AC Economy")),
        ("EC", tr("Executive Chair")), ("CC", tr("AC Chair Car")), ("SL", tr("Sleeper")), ("2S", tr("Second Sitting")),
    ] }
    public static let berthNames = ["Lower", "Middle", "Upper", "Side Lower", "Side Upper", "Seat"]

    public init(_ all: [PastTrip]) {
        let trips = all.filter { $0.cancelled != true }
        journeys = trips.count
        let total = max(trips.count, 1)
        let pct = { (n: Int) in Int((Double(n) / Double(total) * 100).rounded()) }

        trains = Dictionary(grouping: trips, by: \.number).map { number, list in
            RiddenTrain(
                number: number,
                name: Format.shortTrainName(list[0].name),
                kind: TrainKind.of(name: list[0].name, number: number),
                journeys: list.count,
                minutes: list.reduce(0) { $0 + $1.durationMinutes },
                km: list.reduce(0) { $0 + $1.distanceKm }
            )
        }
        .sorted { ($0.journeys, $0.minutes, $1.number) > ($1.journeys, $1.minutes, $0.number) }

        kinds = Dictionary(grouping: trips) { TrainKind.of(name: $0.name, number: $0.number) }
            .map { kind, list in
                KindShare(kind: kind, journeys: list.count, minutes: list.reduce(0) { $0 + $1.durationMinutes }, km: list.reduce(0) { $0 + $1.distanceKm })
            }
            .sorted { ($0.journeys, $0.minutes) > ($1.journeys, $1.minutes) }

        let byClass = Dictionary(grouping: trips) { $0.classCode.uppercased() }.mapValues(\.count)
        classes = Self.classNames.map { Tally(name: "\($0.name) (\($0.code))", count: byClass[$0.code] ?? 0, percent: pct(byClass[$0.code] ?? 0)) }

        let byBerth = Dictionary(grouping: trips.compactMap { Self.berth($0.berthType) }) { $0 }.mapValues(\.count)
        berths = Self.berthNames.map { Tally(name: Self.berthTitle($0), count: byBerth[$0] ?? 0, percent: pct(byBerth[$0] ?? 0)) }

        let timed = trips.filter { $0.durationMinutes > 0 }
        longest = timed.max { $0.durationMinutes < $1.durationMinutes }
        shortest = timed.count > 1 ? timed.min { $0.durationMinutes < $1.durationMinutes } : nil
    }

    /// Reads the berth the way PNRs write it ("LB", "SU", "Side Lower", "WS"…).
    public static func berth(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let s = raw.uppercased().replacingOccurrences(of: " ", with: "")
        switch s {
        case "LB", "LOWER", "L": return "Lower"
        case "MB", "MIDDLE", "M": return "Middle"
        case "UB", "UPPER", "U": return "Upper"
        case "SL", "SLB", "SIDELOWER": return "Side Lower"
        case "SU", "SUB", "SIDEUPPER": return "Side Upper"
        case "WS", "MS", "AS", "CB", "WINDOW", "AISLE", "SEAT", "WINDOWSEAT", "AISLESEAT", "MIDDLESEAT": return "Seat"
        default: return nil
        }
    }

    /// A name from `berthNames` in the app's language.
    public static func berthTitle(_ name: String) -> String {
        switch name {
        case "Lower": return tr("Lower")
        case "Middle": return tr("Middle")
        case "Upper": return tr("Upper")
        case "Side Lower": return tr("Side Lower")
        case "Side Upper": return tr("Side Upper")
        case "Seat": return tr("Seat")
        default: return name
        }
    }
}
