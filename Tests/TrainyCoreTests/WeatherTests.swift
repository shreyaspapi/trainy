import Foundation
import Testing
@testable import TrainyCore

@Suite struct WeatherTests {
    private let morning = Fixtures.date("2026-12-10T08:00:00+05:30")

    private func hour(_ offsetHours: Double, _ celsius: Double, rain: Double = 0) -> ForecastHour {
        ForecastHour(
            date: morning.addingTimeInterval(offsetHours * 3600),
            celsius: celsius, symbol: "cloud.sun.fill", condition: "Partly Cloudy", precipitationChance: rain
        )
    }

    private func end(_ city: String, _ celsius: Double, rain: Double = 0, at offsetHours: Double = 0) -> EndWeather {
        EndWeather(code: String(city.prefix(4)).uppercased(), city: city, time: morning.addingTimeInterval(offsetHours * 3600), hour: hour(offsetHours, celsius, rain: rain))
    }

    @Test func picksTheClosestHourWithinNinetyMinutes() {
        let hours = [hour(0, 20), hour(1, 22), hour(2, 24)]
        #expect(JourneyWeather.hour(nearest: morning.addingTimeInterval(40 * 60), in: hours)?.celsius == 22)
        #expect(JourneyWeather.hour(nearest: morning.addingTimeInterval(-80 * 60), in: hours)?.celsius == 20)
        // More than 90 minutes from every hour: no forecast rather than a wrong one.
        #expect(JourneyWeather.hour(nearest: morning.addingTimeInterval(-2 * 3600), in: hours) == nil)
        #expect(JourneyWeather.hour(nearest: morning, in: []) == nil)
    }

    @Test func forecastsOnlyFromAnHourAgoToTenDaysAhead() {
        #expect(JourneyWeather.canForecast(morning.addingTimeInterval(-30 * 60), now: morning))
        #expect(!JourneyWeather.canForecast(morning.addingTimeInterval(-2 * 3600), now: morning))
        #expect(JourneyWeather.canForecast(morning.addingTimeInterval(9 * 24 * 3600), now: morning))
        #expect(!JourneyWeather.canForecast(morning.addingTimeInterval(11 * 24 * 3600), now: morning))
    }

    @Test func formatsDegreesAndRain() {
        #expect(JourneyWeather.degrees(27.6) == "28°")
        #expect(JourneyWeather.degrees(-0.4) == "0°")
        #expect(JourneyWeather.rain(0.6) == "60% rain")
        #expect(JourneyWeather.rain(0.1) == nil)
    }

    @Test func rainAtArrivalComesFirst() {
        let advice = JourneyWeather.advice(departure: end("Mumbai", 30, rain: 0.7), arrival: end("Delhi", 41, rain: 0.6, at: 15))
        #expect(advice?.title == "Rain likely in Delhi")
        #expect(advice?.detail.hasPrefix("60% chance around 23:00") == true)
        #expect(JourneyWeather.advice(departure: end("Mumbai", 30, rain: 0.7), arrival: end("Delhi", 20))?.title == "Rain likely in Mumbai")
    }

    @Test func heatThenATemperatureDropThenCold() {
        #expect(JourneyWeather.advice(departure: end("Mumbai", 30), arrival: end("Delhi", 42))?.title == "Very hot in Delhi")
        let drop = JourneyWeather.advice(departure: end("Mumbai", 29), arrival: end("Delhi", 14))
        #expect(drop?.title == "Colder in Delhi")
        #expect(drop?.detail == "14° when you arrive, 15° colder than Mumbai. Keep a warm layer handy.")
        #expect(JourneyWeather.advice(departure: nil, arrival: end("Shimla", 4))?.title == "Cold in Shimla")
    }

    @Test func saysNothingWhenTheWeatherIsUnremarkable() {
        #expect(JourneyWeather.advice(departure: end("Mumbai", 28, rain: 0.3), arrival: end("Delhi", 22)) == nil)
        #expect(JourneyWeather.advice(departure: nil, arrival: nil) == nil)
    }

    @Test func aBuiltTripKnowsWhenAndWhereItsEndsAre() throws {
        let train = try Fixtures.decode(TrainDTO.self, Fixtures.runningTrain)
        let trip = TripBuilder.trip(train: train, pnr: nil, now: Fixtures.date("2026-12-09T22:10:00+05:30"))
        #expect(trip.depTime == Fixtures.date("2026-12-09T17:00:00+05:30"))
        #expect(trip.arrTime == Fixtures.date("2026-12-10T08:32:00+05:30"))
        #expect(trip.fromCoordinate == Coordinate(latitude: 18.97, longitude: 72.82))
        #expect(trip.toCoordinate == Coordinate(latitude: 28.64, longitude: 77.22))
    }
}
