package app.trainy.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WeatherTests {
    private val morning = Fixtures.date("2026-12-10T08:00:00+05:30")

    private fun hour(offsetHours: Double, celsius: Double, rain: Double = 0.0): ForecastHour =
        ForecastHour(
            date = morning.addingTimeInterval(offsetHours * 3600),
            celsius = celsius, symbol = "cloud.sun.fill", condition = "Partly Cloudy", precipitationChance = rain,
        )

    private fun end(city: String, celsius: Double, rain: Double = 0.0, at: Double = 0.0): EndWeather =
        EndWeather(code = city.take(4).uppercase(), city = city, time = morning.addingTimeInterval(at * 3600), hour = hour(at, celsius, rain = rain))

    @Test
    fun picksTheClosestHourWithinNinetyMinutes() {
        val hours = listOf(hour(0.0, 20.0), hour(1.0, 22.0), hour(2.0, 24.0))
        assertEquals(22.0, JourneyWeather.hour(nearest = morning.addingTimeInterval(40.0 * 60), hours = hours)?.celsius)
        assertEquals(20.0, JourneyWeather.hour(nearest = morning.addingTimeInterval(-80.0 * 60), hours = hours)?.celsius)
        // More than 90 minutes from every hour: no forecast rather than a wrong one.
        assertNull(JourneyWeather.hour(nearest = morning.addingTimeInterval(-2.0 * 3600), hours = hours))
        assertNull(JourneyWeather.hour(nearest = morning, hours = emptyList()))
    }

    @Test
    fun forecastsOnlyFromAnHourAgoToTenDaysAhead() {
        assertTrue(JourneyWeather.canForecast(morning.addingTimeInterval(-30.0 * 60), now = morning))
        assertFalse(JourneyWeather.canForecast(morning.addingTimeInterval(-2.0 * 3600), now = morning))
        assertTrue(JourneyWeather.canForecast(morning.addingTimeInterval(9.0 * 24 * 3600), now = morning))
        assertFalse(JourneyWeather.canForecast(morning.addingTimeInterval(11.0 * 24 * 3600), now = morning))
    }

    @Test
    fun formatsDegreesAndRain() {
        assertEquals("28°", JourneyWeather.degrees(27.6))
        assertEquals("0°", JourneyWeather.degrees(-0.4))
        assertEquals("60% rain", JourneyWeather.rain(0.6))
        assertNull(JourneyWeather.rain(0.1))
    }

    @Test
    fun rainAtArrivalComesFirst() {
        val advice = JourneyWeather.advice(departure = end("Mumbai", 30.0, rain = 0.7), arrival = end("Delhi", 41.0, rain = 0.6, at = 15.0))
        assertEquals("Rain likely in Delhi", advice?.title)
        assertEquals(true, advice?.detail?.startsWith("60% chance around 23:00"))
        assertEquals("Rain likely in Mumbai", JourneyWeather.advice(departure = end("Mumbai", 30.0, rain = 0.7), arrival = end("Delhi", 20.0))?.title)
    }

    @Test
    fun heatThenATemperatureDropThenCold() {
        assertEquals("Very hot in Delhi", JourneyWeather.advice(departure = end("Mumbai", 30.0), arrival = end("Delhi", 42.0))?.title)
        val drop = JourneyWeather.advice(departure = end("Mumbai", 29.0), arrival = end("Delhi", 14.0))
        assertEquals("Colder in Delhi", drop?.title)
        assertEquals("14° when you arrive, 15° colder than Mumbai. Keep a warm layer handy.", drop?.detail)
        assertEquals("Cold in Shimla", JourneyWeather.advice(departure = null, arrival = end("Shimla", 4.0))?.title)
    }

    @Test
    fun saysNothingWhenTheWeatherIsUnremarkable() {
        assertNull(JourneyWeather.advice(departure = end("Mumbai", 28.0, rain = 0.3), arrival = end("Delhi", 22.0)))
        assertNull(JourneyWeather.advice(departure = null, arrival = null))
    }

    @Test
    fun aBuiltTripKnowsWhenAndWhereItsEndsAre() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val trip = TripBuilder.trip(train = train, pnr = null, now = Fixtures.date("2026-12-09T22:10:00+05:30"))
        assertEquals(Fixtures.date("2026-12-09T17:00:00+05:30"), trip.depTime)
        assertEquals(Fixtures.date("2026-12-10T08:32:00+05:30"), trip.arrTime)
        assertEquals(Coordinate(latitude = 18.97, longitude = 72.82), trip.fromCoordinate)
        assertEquals(Coordinate(latitude = 28.64, longitude = 77.22), trip.toCoordinate)
    }
}
