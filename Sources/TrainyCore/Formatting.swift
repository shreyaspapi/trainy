import Foundation

/// Indian Standard Time helpers. Every time the app shows is station time, so
/// nothing here depends on the phone's own time zone or language.
public enum IST {
    public static let zone = TimeZone(identifier: "Asia/Kolkata") ?? TimeZone(secondsFromGMT: 19_800)!

    public static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar
    }

    private static func formatter(_ format: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = zone
        formatter.dateFormat = format
        return formatter
    }

    private static let timeFormatter = formatter("HH:mm")
    private static let time12Formatter: DateFormatter = {
        let made = formatter("h:mm a")
        made.amSymbol = "am"
        made.pmSymbol = "pm"
        return made
    }()
    private static let weekdayFormatter = formatter("EEE")
    private static let longDateFormatter = formatter("EEE, d MMM yyyy")
    private static let shortDateFormatter = formatter("EEE d MMM")
    private static let monthDayYearFormatter = formatter("MMM d, yyyy")
    private static let isoDayFormatter = formatter("yyyy-MM-dd")

    /// `17:00`, or `5:00 pm` when the user picked 12-hour times
    /// (`DisplayUnits.current`).
    public static func time(_ date: Date) -> String { time(date, clock: DisplayUnits.current.clock) }
    /// `17:00` or `5:00 pm`.
    public static func time(_ date: Date, clock: ClockStyle) -> String {
        switch clock {
        case .twentyFour: return timeFormatter.string(from: date)
        case .twelve: return time12Formatter.string(from: date)
        }
    }
    /// `Wed`
    public static func weekday(_ date: Date) -> String { weekdayFormatter.string(from: date) }
    /// `Wed, 9 Dec 2026`
    public static func longDate(_ date: Date) -> String { longDateFormatter.string(from: date) }
    /// `Wed 9 Dec`
    public static func shortDate(_ date: Date) -> String { shortDateFormatter.string(from: date) }
    /// `Dec 9, 2026`
    public static func monthDayYear(_ date: Date) -> String { monthDayYearFormatter.string(from: date) }
    /// `2026-12-09`
    public static func isoDay(_ date: Date) -> String { isoDayFormatter.string(from: date) }
    /// Midnight IST of a `yyyy-MM-dd` day.
    public static func date(isoDay: String) -> Date? { isoDayFormatter.date(from: isoDay) }

    public static func year(_ date: Date) -> Int { calendar.component(.year, from: date) }

    /// Day and month names in the app's language (`hi`, `ta`, …) with
    /// Western digits. English, the default, keeps the fixed names above.
    /// Set once at launch by the app and widgets.
    public static func useNames(of language: String) {
        guard !language.isEmpty, !language.hasPrefix("en") else { return }
        let locale = Locale(identifier: "\(language)@numbers=latn")
        for formatter in [weekdayFormatter, longDateFormatter, shortDateFormatter, monthDayYearFormatter] {
            formatter.locale = locale
        }
    }
}

public enum Format {
    /// `1d 18h`, `10h 22m`, `14m`. Never negative.
    public static func span(minutes: Int) -> String {
        let total = max(0, minutes)
        let days = total / 1440
        let hours = (total % 1440) / 60
        let mins = total % 60
        if days > 0 { return hours > 0 ? tr("%lldd %lldh", days, hours) : tr("%lldd", days) }
        if hours > 0 { return mins > 0 ? tr("%lldh %lldm", hours, mins) : tr("%lldh", hours) }
        return tr("%lldm", mins)
    }

    /// The two-line countdown in a trip row: (`10h`, `22 MINUTES`).
    public static func countdown(minutes: Int) -> (big: String, small: String) {
        let total = max(0, minutes)
        let days = total / 1440
        let hours = (total % 1440) / 60
        let mins = total % 60
        if days > 0 { return (tr("%lldd", days), hours == 1 ? tr("1 HOUR") : tr("%lld HOURS", hours)) }
        if hours > 0 { return (tr("%lldh", hours), mins == 1 ? tr("1 MINUTE") : tr("%lld MINUTES", mins)) }
        return (tr("%lldm", mins), tr("TO GO"))
    }

    /// `1,386` with Indian-style grouping not used on purpose: railway
    /// distances and fares are short, plain thousands grouping reads fine.
    public static func grouped(_ value: Int) -> String {
        let digits = String(abs(value))
        var out = ""
        for (index, character) in digits.reversed().enumerated() {
            if index > 0 && index % 3 == 0 { out.append(",") }
            out.append(character)
        }
        return (value < 0 ? "-" : "") + String(out.reversed())
    }

    /// A distance measured in kilometres, shown in the unit the user picked
    /// (`DisplayUnits.current`): `1,386 km` or `861 mi`.
    public static func km(_ value: Int) -> String { distance(km: value, unit: DisplayUnits.current.distance) }

    /// The number and the unit apart, for big figures with a smaller unit:
    /// `("1,386", "km")` or `("861", "mi")`.
    public static func kmParts(_ value: Int) -> (number: String, unit: String) {
        switch DisplayUnits.current.distance {
        case .km: return (grouped(value), tr("km"))
        case .miles: return (grouped(Int((Double(value) * DistanceUnit.milesPerKm).rounded())), tr("mi"))
        }
    }

    /// `1,386 km` or `861 mi`.
    public static func distance(km value: Int, unit: DistanceUnit) -> String {
        switch unit {
        case .km: return tr("%@ km", grouped(value))
        case .miles: return tr("%@ mi", grouped(Int((Double(value) * DistanceUnit.milesPerKm).rounded())))
        }
    }

    /// A speed measured in km/h, in the unit the user picked: `118 km/h` or `73 mph`.
    public static func speed(kmh: Double) -> String { speed(kmh: kmh, unit: DisplayUnits.current.distance) }

    public static func speed(kmh: Double, unit: DistanceUnit) -> String {
        switch unit {
        case .km: return tr("%lld km/h", Int(kmh.rounded()))
        case .miles: return tr("%lld mph", Int((kmh * DistanceUnit.milesPerKm).rounded()))
        }
    }

    public static func rupees(_ value: Int) -> String { "₹\(grouped(value))" }

    /// `8524631907` → `852 463 1907`
    public static func pnr(_ raw: String) -> String {
        let digits = raw.filter(\.isNumber)
        guard digits.count == 10 else { return raw }
        let a = digits.prefix(3), b = digits.dropFirst(3).prefix(3), c = digits.suffix(4)
        return "\(a) \(b) \(c)"
    }

    /// `Mumbai Central` → `Mumbai`, `Howrah Jn` → `Howrah`, `KSR Bengaluru` → `Bengaluru`.
    public static func city(fromStation name: String) -> String {
        var city = name.trimmingCharacters(in: .whitespaces)
        for prefix in ["KSR ", "MGR ", "CSMT "] where city.hasPrefix(prefix) {
            city = String(city.dropFirst(prefix.count))
        }
        for suffix in [" Junction", " Jn.", " Jn", " Central", " Cantt", " Cantonment", " Terminus", " Terminal", " City"]
        where city.hasSuffix(suffix) && city.count > suffix.count {
            city = String(city.dropLast(suffix.count))
        }
        return city
    }

    /// `Karnataka Express` → `Karnataka`, `Konark SF Express` → `Konark`; other names are kept.
    public static func shortTrainName(_ name: String) -> String {
        // Longest suffix first, so " SF Express" is not left as " SF".
        for suffix in [" SF Express", " Express", " Exp.", " Exp"] where name.hasSuffix(suffix) && name.count > suffix.count {
            return String(name.dropLast(suffix.count))
        }
        return name
    }

    /// `Aarav Mehta` → `AM`
    public static func initials(_ name: String) -> String {
        let words = name.split(separator: " ").prefix(2)
        let letters = words.compactMap { $0.first }.map { String($0).uppercased() }
        return letters.isEmpty ? "?" : letters.joined()
    }
}
