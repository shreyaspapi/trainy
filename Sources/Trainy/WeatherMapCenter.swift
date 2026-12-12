import CoreLocation
import Foundation
import Observation
import TrainyCore
import WeatherKit

/// Weather on the Map: WeatherKit readings at up to ten stations along one
/// train's route, either now or for the time the train gets there. Each
/// station's reading is kept for 20 minutes, so moving the map doesn't ask again.
@MainActor @Observable
final class WeatherMapCenter {
    static let shared = WeatherMapCenter()

    /// What the map shows now, and for which trip and layer.
    private(set) var spots: [WeatherSpot] = []
    private(set) var shownKey: String?
    private(set) var loading = false

    @ObservationIgnored private var cache: [String: (fetched: Date, spot: WeatherSpot)] = [:]
    /// Counts the loads asked for. A load whose answer comes back after a
    /// newer one was asked (Weather switched off, another train) drops it.
    @ObservationIgnored private var generation = 0

    func load(trip: Trip?, layer: WeatherLayer) async {
        generation += 1
        let current = generation
        guard layer != .none, let trip, !trip.isSample, !trip.hasArrived else {
            spots = []
            shownKey = nil
            loading = false
            return
        }
        let key = "\(trip.id)|\(layer.rawValue)"
        let now = Date()
        var points = RouteWeather.points(stops: trip.stops, fromCode: trip.fromCode, toCode: trip.toCode, departure: trip.depTime, arrival: trip.arrTime)
        // Stations the train has already passed don't matter for a forecast.
        if layer == .forecast { points = points.filter { $0.time > now.addingTimeInterval(-1800) } }
        loading = true
        var result: [WeatherSpot] = []
        await withTaskGroup(of: WeatherSpot?.self) { group in
            for point in points {
                group.addTask { await self.spot(point, layer: layer, now: now) }
            }
            for await spot in group { if let spot { result.append(spot) } }
        }
        // A newer load owns `loading` and the spots.
        guard current == generation else { return }
        loading = false
        guard !Task.isCancelled else { return }
        let order = points.map(\.code)
        spots = result.sorted { (order.firstIndex(of: $0.code) ?? 0) < (order.firstIndex(of: $1.code) ?? 0) }
        shownKey = key
    }

    private func spot(_ point: RoutePoint, layer: WeatherLayer, now: Date) async -> WeatherSpot? {
        let time = layer == .now ? now : point.time
        let cacheKey = "\(point.code)|\(layer.rawValue)|\(Int(time.timeIntervalSince1970 / 3600))"
        if let cached = cache[cacheKey], now.timeIntervalSince(cached.fetched) < 1200 { return cached.spot }
        let location = CLLocation(latitude: point.coordinate.latitude, longitude: point.coordinate.longitude)
        do {
            let spot: WeatherSpot
            if layer == .now {
                let current = try await WeatherService.shared.weather(for: location, including: .current)
                // WeatherKit gives a speed; metres a second to millimetres an hour.
                let intensity = current.precipitationIntensity.converted(to: .metersPerSecond).value * 3_600_000
                spot = WeatherSpot(
                    point: RoutePoint(code: point.code, name: point.name, coordinate: point.coordinate, time: now),
                    symbol: current.symbolName,
                    celsius: current.temperature.converted(to: .celsius).value,
                    precipitationChance: intensity > 0.1 ? 1 : 0,
                    intensity: intensity,
                    stormy: RouteWeather.isStormy(condition: current.condition.description, intensity: intensity)
                )
            } else {
                guard JourneyWeather.canForecast(time, now: now) else { return nil }
                let hours = try await WeatherService.shared.weather(
                    for: location,
                    including: .hourly(startDate: time.addingTimeInterval(-3600), endDate: time.addingTimeInterval(3600))
                )
                guard let hour = hours.forecast.min(by: { abs($0.date.timeIntervalSince(time)) < abs($1.date.timeIntervalSince(time)) }) else { return nil }
                let intensity = hour.precipitationAmount.converted(to: .millimeters).value
                spot = WeatherSpot(
                    point: point,
                    symbol: hour.symbolName,
                    celsius: hour.temperature.converted(to: .celsius).value,
                    precipitationChance: hour.precipitationChance,
                    intensity: intensity,
                    stormy: RouteWeather.isStormy(condition: hour.condition.description, intensity: intensity)
                )
            }
            cache[cacheKey] = (now, spot)
            return spot
        } catch {
            return nil
        }
    }
}
