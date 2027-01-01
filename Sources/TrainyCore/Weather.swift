import Foundation

/// One hour of a forecast, reduced to what Trainy shows. The app fills it
/// from WeatherKit; this module stays free of it so it can be tested anywhere.
public struct ForecastHour: Hashable, Sendable {
    public let date: Date
    public let celsius: Double
    /// SF Symbol for the conditions, as WeatherKit names it.
    public let symbol: String
    /// For example "Partly Cloudy".
    public let condition: String
    /// Chance of rain or snow in that hour, 0...1.
    public let precipitationChance: Double

    public init(date: Date, celsius: Double, symbol: String, condition: String, precipitationChance: Double) {
        self.date = date
        self.celsius = celsius
        self.symbol = symbol
        self.condition = condition
        self.precipitationChance = precipitationChance
    }
}

/// The weather at one end of a journey, at the time the train is there.
public struct EndWeather: Hashable, Sendable {
    public let code: String
    public let city: String
    public let time: Date
    public let hour: ForecastHour

    public init(code: String, city: String, time: Date, hour: ForecastHour) {
        self.code = code
        self.city = city
        self.time = time
        self.hour = hour
    }
}

/// A Good to Know line about the weather.
public struct WeatherAdvice: Hashable, Sendable {
    public enum Kind: Sendable { case rain, heat, cold }
    public let kind: Kind
    public let title: String
    public let detail: String
}

public enum JourneyWeather {
    /// WeatherKit's hourly forecast reaches about ten days ahead.
    public static let horizon: TimeInterval = 10 * 24 * 3600
    /// An hour's forecast stands for a time at most this far from it.
    public static let tolerance: TimeInterval = 90 * 60
    /// A chance of rain from which Trainy says rain is likely.
    public static let rainLikely = 0.5

    /// True when a forecast is worth asking for: the time is at most an hour
    /// past and within the ten days a forecast covers.
    public static func canForecast(_ time: Date, now: Date) -> Bool {
        time > now.addingTimeInterval(-3600) && time < now.addingTimeInterval(horizon)
    }

    /// The forecast hour closest to `time`, or nil when none is close enough.
    public static func hour(nearest time: Date, in hours: [ForecastHour]) -> ForecastHour? {
        let gap = { (hour: ForecastHour) in abs(hour.date.timeIntervalSince(time)) }
        guard let best = hours.min(by: { gap($0) < gap($1) }), gap(best) <= tolerance else { return nil }
        return best
    }

    /// "28°"
    public static func degrees(_ celsius: Double) -> String { "\(Int(celsius.rounded()))°" }

    /// "60% rain", or nil when rain is unlikely enough not to mention.
    public static func rain(_ chance: Double) -> String? {
        chance >= 0.2 ? tr("%lld%% rain", percent(chance)) : nil
    }

    /// One line for Good to Know when the weather calls for something, else nil.
    /// Rain matters most, then heat, then a big drop in temperature, then cold.
    public static func advice(departure: EndWeather?, arrival: EndWeather?) -> WeatherAdvice? {
        if let a = arrival, a.hour.precipitationChance >= rainLikely {
            return WeatherAdvice(kind: .rain, title: tr("Rain likely in %@", a.city), detail: tr("%lld%% chance around %@, when you arrive. Keep an umbrella handy.", percent(a.hour.precipitationChance), IST.time(a.time)))
        }
        if let d = departure, d.hour.precipitationChance >= rainLikely {
            return WeatherAdvice(kind: .rain, title: tr("Rain likely in %@", d.city), detail: tr("%lld%% chance around %@, when you leave. Give yourself extra time to reach the station.", percent(d.hour.precipitationChance), IST.time(d.time)))
        }
        if let a = arrival, a.hour.celsius >= 40 {
            return WeatherAdvice(kind: .heat, title: tr("Very hot in %@", a.city), detail: tr("%@ when you arrive. Carry water.", degrees(a.hour.celsius)))
        }
        if let d = departure, let a = arrival, d.hour.celsius - a.hour.celsius >= 10 {
            let drop = Int((d.hour.celsius - a.hour.celsius).rounded())
            return WeatherAdvice(kind: .cold, title: tr("Colder in %@", a.city), detail: tr("%@ when you arrive, %lld° colder than %@. Keep a warm layer handy.", degrees(a.hour.celsius), drop, d.city))
        }
        if let a = arrival, a.hour.celsius <= 8 {
            return WeatherAdvice(kind: .cold, title: tr("Cold in %@", a.city), detail: tr("%@ when you arrive. Keep a warm layer handy.", degrees(a.hour.celsius)))
        }
        return nil
    }

    private static func percent(_ chance: Double) -> Int { Int((chance * 100).rounded()) }
}
