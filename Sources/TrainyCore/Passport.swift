import Foundation

/// The numbers on the Passport tab, worked out from finished journeys.
public struct PassportStats {
    public let title: String
    public let trips: String
    public let tripsNote: String
    public let distance: String
    public let distanceNote: String
    public let time: String
    public let stations: String
    public let states: String
    public let delayHours: String
    public let delayNote: String
    public let topTrain: String
    public let topTrainTrips: String
}

public enum PastTripSort: String, CaseIterable, Sendable {
    case date = "Date", from = "From", to = "To", train = "Train", distance = "Distance"
}

public enum Passport {
    public static let earthCircumferenceKm = 40_075.0

    /// Stats for every trip, or only the trips of one year. A cancelled train
    /// was never travelled, so it counts towards nothing here.
    public static func stats(_ all: [PastTrip], year: Int?) -> PassportStats {
        let trips = travelled(year.map { year in all.filter { $0.date.hasPrefix("\(year)-") } } ?? all)
        let distance = trips.reduce(0) { $0 + $1.distanceKm }
        let minutes = trips.reduce(0) { $0 + $1.durationMinutes }
        let stationCodes = Set(trips.flatMap { [$0.fromCode, $0.toCode] })
        let states = Set(stationCodes.compactMap { stateByStation[$0] })
        let delayed = trips.filter { $0.delayMinutes > 0 && $0.delayUnknown != true }
        let delayMinutes = delayed.reduce(0) { $0 + $1.delayMinutes }
        let longest = trips.map(\.distanceKm).max() ?? 0

        var counts: [String: Int] = [:]
        for trip in trips { counts[trip.name, default: 0] += 1 }
        let top = counts.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.first

        let around = Double(distance) / earthCircumferenceKm
        let aroundText = around >= 0.995
            ? tr("%.1f× around the Earth", around)
            : tr("%.2f× around the Earth", around)

        return PassportStats(
            title: year.map { tr("%lld TRAINY PASSPORT", $0) } ?? tr("ALL-TIME TRAINY PASSPORT"),
            trips: "\(trips.count)",
            tripsNote: trips.isEmpty ? tr("No trips yet") : tr("Longest %@", Format.km(longest)),
            distance: Format.km(distance),
            distanceNote: trips.isEmpty ? tr("Add a train to start") : aroundText,
            time: Format.span(minutes: minutes),
            stations: "\(stationCodes.count)",
            states: "\(states.count)",
            delayHours: delayMinutes >= 60 ? "\(delayMinutes / 60)" : tr("%lldm", delayMinutes),
            delayNote: delayed.isEmpty
                ? tr("No delayed trains so far")
                : tr("Delayed trains averaged %@ late", Format.span(minutes: delayMinutes / delayed.count)),
            topTrain: top?.key ?? "–",
            topTrainTrips: top.map { $0.value == 1 ? tr("1 trip") : tr("%lld trips", $0.value) } ?? tr("No trips yet")
        )
    }

    /// True when the delay figure is in whole hours (the card says "hours lost"), false for minutes.
    public static func delayIsInHours(_ stats: PassportStats) -> Bool { stats.delayHours.allSatisfy(\.isNumber) }

    /// The words under the delay figure: "hour lost to delays" for 1, "hours lost
    /// to delays" for more, and "lost to delays" when the figure is in minutes.
    public static func delayLabel(_ stats: PassportStats) -> String {
        guard delayIsInHours(stats) else { return tr("lost to delays") }
        return stats.delayHours == "1" ? tr("hour lost to delays") : tr("hours lost to delays")
    }

    /// The trips that actually ran.
    public static func travelled(_ trips: [PastTrip]) -> [PastTrip] { trips.filter { $0.cancelled != true } }

    public static func sorted(_ trips: [PastTrip], by sort: PastTripSort) -> [PastTrip] {
        switch sort {
        case .date: return trips.sorted { $0.date > $1.date }
        case .from: return trips.sorted { ($0.fromCity, $1.date) < ($1.fromCity, $0.date) }
        case .to: return trips.sorted { ($0.toCity, $1.date) < ($1.toCity, $0.date) }
        case .train: return trips.sorted { ($0.number, $1.date) < ($1.number, $0.date) }
        case .distance: return trips.sorted { $0.distanceKm > $1.distanceKm }
        }
    }

    /// The years that have at least one trip, newest first.
    public static func years(_ trips: [PastTrip]) -> [Int] {
        Set(trips.compactMap { Int($0.date.prefix(4)) }).sorted(by: >)
    }

    /// State (or union territory) of the larger stations. Stations not listed
    /// here simply do not count towards "States".
    public static let stateByStation: [String: String] = [
        "NDLS": "Delhi", "DLI": "Delhi", "NZM": "Delhi", "ANVT": "Delhi", "DEE": "Delhi",
        "MMCT": "Maharashtra", "CSMT": "Maharashtra", "BDTS": "Maharashtra", "LTT": "Maharashtra", "DR": "Maharashtra",
        "BVI": "Maharashtra", "PUNE": "Maharashtra", "NGP": "Maharashtra", "BSL": "Maharashtra", "SUR": "Maharashtra",
        "HWH": "West Bengal", "SDAH": "West Bengal", "KOAA": "West Bengal", "SHM": "West Bengal", "NJP": "West Bengal",
        "MAS": "Tamil Nadu", "MS": "Tamil Nadu", "CBE": "Tamil Nadu", "MDU": "Tamil Nadu", "TPJ": "Tamil Nadu",
        "SBC": "Karnataka", "YPR": "Karnataka", "MYS": "Karnataka", "UBL": "Karnataka", "MAJN": "Karnataka",
        "SC": "Telangana", "HYB": "Telangana", "KCG": "Telangana",
        "BZA": "Andhra Pradesh", "VSKP": "Andhra Pradesh", "TPTY": "Andhra Pradesh", "GTL": "Andhra Pradesh",
        "ADI": "Gujarat", "ST": "Gujarat", "BRC": "Gujarat", "RJT": "Gujarat", "OKHA": "Gujarat",
        "JP": "Rajasthan", "KOTA": "Rajasthan", "JU": "Rajasthan", "AII": "Rajasthan", "UDZ": "Rajasthan",
        "BPL": "Madhya Pradesh", "RKMP": "Madhya Pradesh", "RTM": "Madhya Pradesh", "JBP": "Madhya Pradesh",
        "GWL": "Madhya Pradesh", "INDB": "Madhya Pradesh", "ET": "Madhya Pradesh",
        "LKO": "Uttar Pradesh", "CNB": "Uttar Pradesh", "PRYJ": "Uttar Pradesh", "BSB": "Uttar Pradesh",
        "AGC": "Uttar Pradesh", "VGLJ": "Uttar Pradesh", "DDU": "Uttar Pradesh", "GKP": "Uttar Pradesh", "MTJ": "Uttar Pradesh",
        "PNBE": "Bihar", "GAYA": "Bihar", "DNR": "Bihar", "MFP": "Bihar",
        "DHN": "Jharkhand", "RNC": "Jharkhand", "TATA": "Jharkhand",
        "BBS": "Odisha", "CTC": "Odisha", "PURI": "Odisha", "BAM": "Odisha",
        "TVC": "Kerala", "ERS": "Kerala", "CLT": "Kerala", "SRR": "Kerala",
        "GHY": "Assam", "DBRG": "Assam",
        "ASR": "Punjab", "LDH": "Punjab", "JUC": "Punjab",
        "CDG": "Chandigarh", "UMB": "Haryana", "KLK": "Haryana", "GGN": "Haryana",
        "JAT": "Jammu and Kashmir", "SVDK": "Jammu and Kashmir",
        "DDN": "Uttarakhand", "HW": "Uttarakhand",
        "MAO": "Goa", "VSG": "Goa",
        "R": "Chhattisgarh", "BSP": "Chhattisgarh",
        "SML": "Himachal Pradesh",
    ]
}

/// The figures behind the Passport's Trips, Distance and Time sections.
public struct PassportInsights: Sendable {
    public let trips: Int
    /// Trips shorter than 8 hours.
    public let dayTrips: Int
    /// Trips of 8 to 24 hours.
    public let overnight: Int
    /// Trips longer than a day.
    public let multiDay: Int
    /// Trips per weekday, Sunday first.
    public let perWeekday: [Int]
    /// Trips per month, January first.
    public let perMonth: [Int]

    public let distanceKm: Int
    public let averageKm: Int
    /// How many times around the Earth, to the Moon and around the Sun the distance is.
    public let aroundEarth: Double
    public let toMoon: Double
    public let aroundSun: Double
    public let shortest: PastTrip?
    public let longest: PastTrip?

    public let minutes: Int
    public let days: Double
    public let weeks: Double
    public let months: Double
    public let years: Double

    /// Station codes in the order they were travelled, oldest first.
    public let stationTrail: [String]

    /// Routes travelled most, both directions together, most trips first.
    public let topRoutes: [PassportRoute]
    /// States and union territories visited, most trips first.
    public let states: [PassportState]
    /// Every region of India with how many of its states and UTs were visited.
    public let regions: [PassportRegion]
}

/// One route on the Passport, both directions counted together.
public struct PassportRoute: Sendable, Hashable {
    /// Station codes joined by an en dash, in the direction of the first trip: "MMCT–NDLS".
    public let key: String
    public let trips: Int
}

/// A state or union territory visited, and on how many trips.
public struct PassportState: Sendable, Hashable {
    /// The English name, as in `stateByStation`: the same in every language.
    public let id: String
    /// The name in the app's language, for display.
    public let name: String
    /// Two letters for the badge: "MH", "DL".
    public let code: String
    public let trips: Int
}

/// A region of India with how many of its states and UTs were visited.
public struct PassportRegion: Sendable, Hashable {
    /// The English name, as in `regionStates`: the same in every language.
    public let id: String
    /// The name in the app's language, for display.
    public let name: String
    public let visited: Int
    public let total: Int
}

extension Passport {
    public static let moonDistanceKm = 384_400.0
    /// Length of the Earth's orbit around the Sun.
    public static let sunOrbitKm = 940_000_000.0

    /// Cancelled trips are left out, as in `stats`.
    public static func insights(_ all: [PastTrip]) -> PassportInsights {
        let trips = travelled(all)
        var perWeekday = Array(repeating: 0, count: 7)
        var perMonth = Array(repeating: 0, count: 12)
        for trip in trips {
            guard let day = IST.date(isoDay: trip.date) else { continue }
            perWeekday[IST.calendar.component(.weekday, from: day) - 1] += 1
            perMonth[IST.calendar.component(.month, from: day) - 1] += 1
        }
        let distance = trips.reduce(0) { $0 + $1.distanceKm }
        let minutes = trips.reduce(0) { $0 + $1.durationMinutes }
        let hours = Double(minutes) / 60
        var trail: [String] = []
        for trip in trips.sorted(by: { $0.date < $1.date }) {
            if trail.last != trip.fromCode { trail.append(trip.fromCode) }
            trail.append(trip.toCode)
        }
        let states = statesVisited(trips)
        return PassportInsights(
            trips: trips.count,
            dayTrips: trips.filter { $0.durationMinutes < 8 * 60 }.count,
            overnight: trips.filter { (8 * 60...24 * 60).contains($0.durationMinutes) }.count,
            multiDay: trips.filter { $0.durationMinutes > 24 * 60 }.count,
            perWeekday: perWeekday,
            perMonth: perMonth,
            distanceKm: distance,
            averageKm: trips.isEmpty ? 0 : Int((Double(distance) / Double(trips.count)).rounded()),
            aroundEarth: Double(distance) / earthCircumferenceKm,
            toMoon: Double(distance) / moonDistanceKm,
            aroundSun: Double(distance) / sunOrbitKm,
            shortest: trips.min { ($0.distanceKm, $1.date) < ($1.distanceKm, $0.date) },
            longest: trips.max { ($0.distanceKm, $1.date) < ($1.distanceKm, $0.date) },
            minutes: minutes,
            days: hours / 24,
            weeks: hours / (24 * 7),
            months: hours / (24 * 30.44),
            years: hours / (24 * 365.25),
            stationTrail: trail,
            topRoutes: topRoutes(trips),
            states: states,
            regions: regions(visited: Set(states.map(\.id)))
        )
    }

    /// Trips grouped by route, both directions together, most trips first and
    /// then the most recently travelled. Cancelled trips are left out.
    public static func topRoutes(_ all: [PastTrip]) -> [PassportRoute] {
        struct Group { var key: String; var trips: Int; var last: String }
        var groups: [String: Group] = [:]
        // Oldest first, so a route is named in the direction it was first travelled.
        for trip in travelled(all).sorted(by: { $0.date < $1.date }) {
            let pair = [trip.fromCode, trip.toCode].sorted().joined(separator: "|")
            if groups[pair] == nil {
                groups[pair] = Group(key: "\(trip.fromCode)–\(trip.toCode)", trips: 0, last: trip.date)
            }
            groups[pair]?.trips += 1
            groups[pair]?.last = trip.date
        }
        return groups.values
            .sorted { ($0.trips, $0.last, $1.key) > ($1.trips, $1.last, $0.key) }
            .map { PassportRoute(key: $0.key, trips: $0.trips) }
    }

    /// States and UTs with the trips that touched them, most first. A trip
    /// counts once for each state its boarding or alighting station is in.
    public static func statesVisited(_ all: [PastTrip]) -> [PassportState] {
        var counts: [String: Int] = [:]
        for trip in travelled(all) {
            let states = Set([trip.fromCode, trip.toCode].compactMap { stateByStation[$0] })
            for state in states { counts[state, default: 0] += 1 }
        }
        return counts
            .sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }
            .map { PassportState(id: $0.key, name: tr($0.key), code: stateCodes[$0.key] ?? String($0.key.prefix(2)).uppercased(), trips: $0.value) }
    }

    /// The six regions, each with how many of the given states and UTs are in it.
    public static func regions(visited: Set<String>) -> [PassportRegion] {
        regionStates.map { region in
            PassportRegion(id: region.name, name: tr(region.name), visited: region.states.filter(visited.contains).count, total: region.states.count)
        }
    }

    /// All 36 states and union territories of India, in six regions. Names
    /// are spelled as in `stateByStation`.
    public static let regionStates: [(name: String, states: [String])] = [
        ("North", ["Jammu and Kashmir", "Ladakh", "Himachal Pradesh", "Punjab", "Chandigarh", "Haryana", "Delhi", "Uttarakhand", "Uttar Pradesh", "Rajasthan"]),
        ("West", ["Maharashtra", "Gujarat", "Goa", "Dadra and Nagar Haveli and Daman and Diu"]),
        ("South", ["Andhra Pradesh", "Telangana", "Karnataka", "Kerala", "Tamil Nadu", "Puducherry", "Lakshadweep", "Andaman and Nicobar Islands"]),
        ("East", ["Bihar", "Jharkhand", "West Bengal", "Odisha"]),
        ("Central", ["Madhya Pradesh", "Chhattisgarh"]),
        ("North East", ["Assam", "Arunachal Pradesh", "Nagaland", "Manipur", "Mizoram", "Tripura", "Meghalaya", "Sikkim"]),
    ]

    public static let stateCount = 36

    /// The two-letter codes of the states and UTs, as on vehicle number plates.
    public static let stateCodes: [String: String] = [
        "Jammu and Kashmir": "JK", "Ladakh": "LA", "Himachal Pradesh": "HP", "Punjab": "PB", "Chandigarh": "CH",
        "Haryana": "HR", "Delhi": "DL", "Uttarakhand": "UK", "Uttar Pradesh": "UP", "Rajasthan": "RJ",
        "Maharashtra": "MH", "Gujarat": "GJ", "Goa": "GA", "Dadra and Nagar Haveli and Daman and Diu": "DD",
        "Madhya Pradesh": "MP", "Chhattisgarh": "CG",
        "Bihar": "BR", "Jharkhand": "JH", "West Bengal": "WB", "Odisha": "OD",
        "Assam": "AS", "Arunachal Pradesh": "AR", "Nagaland": "NL", "Manipur": "MN", "Mizoram": "MZ",
        "Tripura": "TR", "Meghalaya": "ML", "Sikkim": "SK",
        "Andhra Pradesh": "AP", "Telangana": "TS", "Karnataka": "KA", "Kerala": "KL", "Tamil Nadu": "TN",
        "Puducherry": "PY", "Lakshadweep": "LD", "Andaman and Nicobar Islands": "AN",
    ]

    /// A ratio written with two significant digits: 0.21, 0.0021, 3.4, 12.
    public static func ratio(_ value: Double) -> String {
        guard value > 0 else { return "0" }
        if value >= 10 { return String(Int(value.rounded())) }
        let digits = max(1, Int(-floor(log10(value))) + 1)
        var text = String(format: "%.\(digits)f", value)
        while text.contains("."), text.hasSuffix("0") { text.removeLast() }
        if text.hasSuffix(".") { text.removeLast() }
        return text
    }

    /// The two machine-readable lines at the bottom of the passport card,
    /// 44 characters each, like the strip in a real passport.
    public static func machineLines(name: String, period: String, firstTrip: String?, home: String?, issued: Date) -> [String] {
        func clean(_ text: String) -> String {
            String(text.uppercased().map { $0.isLetter && $0.isASCII || $0.isNumber ? $0 : "<" })
        }
        func stamp(_ date: Date) -> String {
            let parts = IST.calendar.dateComponents([.day, .month, .year], from: date)
            let months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
            return String(format: "%02d%@%02d", parts.day ?? 1, months[(parts.month ?? 1) - 1], (parts.year ?? 2000) % 100)
        }
        func pad(_ text: String, ending: String = "") -> String {
            let room = 44 - ending.count
            let body = text.count > room ? String(text.prefix(room)) : text + String(repeating: "<", count: room - text.count)
            return body + ending
        }
        let member = firstTrip.flatMap(IST.date(isoDay:)).map { "<<MEMBER\(stamp($0))" } ?? ""
        let ending = "<<@TRAINY"
        // As in a real passport, a long name is shortened rather than the dates.
        let lead = "\(clean(period))<<"
        let room = max(0, 44 - ending.count - lead.count - member.count)
        let first = pad(lead + String(clean(name).prefix(room)) + member, ending: ending)
        let second = pad("ISSUED\(stamp(issued))\(clean(home ?? ""))", ending: "TRAINY.CO.IN")
        return [first, second]
    }
}
