package app.trainy.core

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.assertFalse

class RouteWeatherTests {
    private fun stop(code: String, km: Int): Stop =
        Stop(
            code = code, name = "$code Jn", time = "–", delay = "", delayKind = StatusKind.neutral, platform = "–", km = km,
            state = StopState.upcoming, eta = "", coordinate = Coordinate(latitude = 20 + km.toDouble() / 100, longitude = 75.0),
        )

    @Test
    fun pointsCoverTheTravellersPartWithTimes() {
        val stops = listOf(stop("AAA", km = 0), stop("BBB", km = 100), stop("CCC", km = 300), stop("DDD", km = 500), stop("EEE", km = 700))
        val dep = Fixtures.date("2026-12-11T20:00:00+05:30")
        val arr = Fixtures.date("2026-12-12T00:00:00+05:30")
        val points = RouteWeather.points(stops = stops, fromCode = "BBB", toCode = "DDD", departure = dep, arrival = arr)
        assertEquals(listOf("BBB", "CCC", "DDD"), points.map { it.code })
        assertEquals(Fixtures.date("2026-12-11T22:00:00+05:30"), points[1].time)
        assertEquals(arr, points.lastOrNull()?.time)
        assertTrue(RouteWeather.points(stops = stops, fromCode = "DDD", toCode = "BBB", departure = dep, arrival = arr).isEmpty())
        assertTrue(RouteWeather.points(stops = stops, fromCode = "BBB", toCode = "DDD", departure = null, arrival = arr).isEmpty())
    }

    @Test
    fun longRoutesAreThinnedKeepingBothEnds() {
        val stops = (0 until 40).map { stop("S$it", km = it * 50) }
        val points = RouteWeather.points(stops = stops, fromCode = "S0", toCode = "S39", departure = Instant.now(), arrival = Instant.now().addingTimeInterval(36_000.0))
        assertEquals(RouteWeather.maxPoints, points.size)
        assertEquals("S0", points.firstOrNull()?.code)
        assertEquals("S39", points.lastOrNull()?.code)
    }

    @Test
    fun stormsAndLevels() {
        assertTrue(RouteWeather.isStormy(condition = "Thunderstorms", intensity = 0.0))
        assertTrue(RouteWeather.isStormy(condition = "Rain", intensity = 20.0))
        assertFalse(RouteWeather.isStormy(condition = "Drizzle", intensity = 0.5))
        val point = RoutePoint(code = "RTM", name = "Ratlam Jn", coordinate = Coordinate(latitude = 23.3, longitude = 75.0), time = Fixtures.date("2026-12-12T02:10:00+05:30"))
        val storm = WeatherSpot(point = point, symbol = "cloud.bolt.rain", celsius = 24.0, precipitationChance = 0.8, intensity = 3.0, stormy = true)
        val drizzle = WeatherSpot(point = point, symbol = "cloud.drizzle", celsius = 24.0, precipitationChance = 0.4, intensity = 0.5, stormy = false)
        val dry = WeatherSpot(point = point, symbol = "sun.max", celsius = 30.0, precipitationChance = 0.0, intensity = 0.0, stormy = false)
        assertEquals(3, storm.level)
        assertEquals(1, drizzle.level)
        assertEquals(0, dry.level)
        val now = Fixtures.date("2026-12-11T22:00:00+05:30")
        assertEquals("Storm likely near Ratlam Jn around 02:10. It may slow your train.", RouteWeather.warning(listOf(dry, storm), now = now))
        assertNull(RouteWeather.warning(listOf(dry, drizzle), now = now))
    }
}
