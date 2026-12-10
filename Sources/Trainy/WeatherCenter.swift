import CoreLocation
import Foundation
import Observation
import TrainyCore
import WeatherKit

/// The forecast at both ends of a journey, from Apple's WeatherKit, for the
/// times the train is there. Each station's hours are kept for half an hour,
/// so reopening a train doesn't ask again.
@MainActor @Observable
final class WeatherCenter {
    static let shared = WeatherCenter()

    struct Ends: Equatable {
        var departure: EndWeather?
        var arrival: EndWeather?
        var isEmpty: Bool { departure == nil && arrival == nil }
    }

    /// By trip ID.
    private(set) var ends: [String: Ends] = [:]
    /// Apple's Weather mark and legal page; WeatherKit's terms ask for both next to the forecast.
    private(set) var markURL: URL?
    private(set) var legalURL: URL?

    @ObservationIgnored private var cache: [String: (fetched: Date, hours: [ForecastHour])] = [:]

    func load(for trip: Trip) async {
        guard !trip.isSample, !trip.hasArrived else {
            // Nothing to forecast once the train is in; drop what was shown.
            ends[trip.id] = nil
            return
        }
        let now = Date()
        // Once on board, the departure end is behind you.
        let departure = trip.isLive ? nil : await end(code: trip.fromCode, city: trip.fromCity, at: trip.depTime, coordinate: trip.fromCoordinate, now: now)
        let arrival = await end(code: trip.toCode, city: trip.toCity, at: trip.arrTime, coordinate: trip.toCoordinate, now: now)
        ends[trip.id] = Ends(departure: departure, arrival: arrival)
        if markURL == nil, departure != nil || arrival != nil, let attribution = try? await WeatherService.shared.attribution {
            markURL = attribution.combinedMarkDarkURL
            legalURL = attribution.legalPageURL
        }
    }

    private func end(code: String, city: String, at time: Date?, coordinate: Coordinate?, now: Date) async -> EndWeather? {
        guard let time, let coordinate, JourneyWeather.canForecast(time, now: now),
              let hours = await hours(code: code, coordinate: coordinate, around: time, now: now),
              let hour = JourneyWeather.hour(nearest: time, in: hours) else { return nil }
        return EndWeather(code: code, city: city, time: time, hour: hour)
    }

    private func hours(code: String, coordinate: Coordinate, around time: Date, now: Date) async -> [ForecastHour]? {
        // One entry per station and hour asked about.
        let key = "\(code)|\(Int(time.timeIntervalSince1970 / 3600))"
        if let cached = cache[key], now.timeIntervalSince(cached.fetched) < 1800 { return cached.hours }
        let location = CLLocation(latitude: coordinate.latitude, longitude: coordinate.longitude)
        do {
            let forecast = try await WeatherService.shared.weather(
                for: location,
                including: .hourly(startDate: time.addingTimeInterval(-2 * 3600), endDate: time.addingTimeInterval(2 * 3600))
            )
            let hours = forecast.forecast.map { hour in
                ForecastHour(
                    date: hour.date,
                    celsius: hour.temperature.converted(to: .celsius).value,
                    symbol: hour.symbolName,
                    condition: hour.condition.description,
                    precipitationChance: hour.precipitationChance
                )
            }
            cache[key] = (now, hours)
            return hours
        } catch {
            return nil
        }
    }
}
