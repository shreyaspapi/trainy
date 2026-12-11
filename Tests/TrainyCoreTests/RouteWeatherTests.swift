import Foundation
import Testing
@testable import TrainyCore

@Suite struct RouteWeatherTests {
    private func stop(_ code: String, km: Int) -> Stop {
        Stop(code: code, name: "\(code) Jn", time: "–", delay: "", delayKind: .neutral, platform: "–", km: km, state: .upcoming, eta: "", coordinate: Coordinate(latitude: 20 + Double(km) / 100, longitude: 75))
    }

    @Test func pointsCoverTheTravellersPartWithTimes() {
        let stops = [stop("AAA", km: 0), stop("BBB", km: 100), stop("CCC", km: 300), stop("DDD", km: 500), stop("EEE", km: 700)]
        let dep = Fixtures.date("2026-12-11T20:00:00+05:30")
        let arr = Fixtures.date("2026-12-12T00:00:00+05:30")
        let points = RouteWeather.points(stops: stops, fromCode: "BBB", toCode: "DDD", departure: dep, arrival: arr)
        #expect(points.map(\.code) == ["BBB", "CCC", "DDD"])
        #expect(points[1].time == Fixtures.date("2026-12-11T22:00:00+05:30"))
        #expect(points.last?.time == arr)
        #expect(RouteWeather.points(stops: stops, fromCode: "DDD", toCode: "BBB", departure: dep, arrival: arr).isEmpty)
        #expect(RouteWeather.points(stops: stops, fromCode: "BBB", toCode: "DDD", departure: nil, arrival: arr).isEmpty)
    }

    @Test func longRoutesAreThinnedKeepingBothEnds() {
        let stops = (0..<40).map { stop("S\($0)", km: $0 * 50) }
        let points = RouteWeather.points(stops: stops, fromCode: "S0", toCode: "S39", departure: Date(), arrival: Date().addingTimeInterval(36_000))
        #expect(points.count == RouteWeather.maxPoints)
        #expect(points.first?.code == "S0")
        #expect(points.last?.code == "S39")
    }

    @Test func stormsAndLevels() {
        #expect(RouteWeather.isStormy(condition: "Thunderstorms", intensity: 0))
        #expect(RouteWeather.isStormy(condition: "Rain", intensity: 20))
        #expect(!RouteWeather.isStormy(condition: "Drizzle", intensity: 0.5))
        let point = RoutePoint(code: "RTM", name: "Ratlam Jn", coordinate: Coordinate(latitude: 23.3, longitude: 75.0), time: Fixtures.date("2026-12-12T02:10:00+05:30"))
        let storm = WeatherSpot(point: point, symbol: "cloud.bolt.rain", celsius: 24, precipitationChance: 0.8, intensity: 3, stormy: true)
        let drizzle = WeatherSpot(point: point, symbol: "cloud.drizzle", celsius: 24, precipitationChance: 0.4, intensity: 0.5, stormy: false)
        let dry = WeatherSpot(point: point, symbol: "sun.max", celsius: 30, precipitationChance: 0, intensity: 0, stormy: false)
        #expect(storm.level == 3)
        #expect(drizzle.level == 1)
        #expect(dry.level == 0)
        let now = Fixtures.date("2026-12-11T22:00:00+05:30")
        #expect(RouteWeather.warning([dry, storm], now: now) == "Storm likely near Ratlam Jn around 02:10. It may slow your train.")
        #expect(RouteWeather.warning([dry, drizzle], now: now) == nil)
    }
}
