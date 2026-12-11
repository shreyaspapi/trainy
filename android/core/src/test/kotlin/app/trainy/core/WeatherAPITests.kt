package app.trainy.core

import kotlinx.coroutines.test.runTest
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

class WeatherAPITests {
    private val base = URI("http://example.test:8787")

    private val json = """
        {
          "current": {"celsius": 27.4, "conditionCode": "Drizzle", "condition": "Drizzle", "precipitationIntensity": 0.8},
          "hours": [
            {"date": "2026-12-12T05:00:00+05:30", "celsius": 18.2, "conditionCode": "Clear", "condition": "Clear", "precipitationChance": 0},
            {"date": "2026-12-12T06:00:00+05:30", "celsius": 19.6, "conditionCode": "Thunderstorms", "condition": "Thunderstorms", "precipitationChance": 0.7}
          ],
          "attribution": {"serviceName": "Apple Weather", "legalPageURL": "https://developer.apple.com/weatherkit/data-source-attribution/"}
        }
    """.trimIndent()

    @Test
    fun weatherAsksForTheRoundedPlaceAndDecodes() = runTest {
        val transport = StubTransport(json.toByteArray())
        val api = TrainyAPI(base, transport)
        val weather = api.weather(Coordinate(latitude = 28.642854, longitude = 77.219581))

        val url = transport.requests.single().url
        assertEquals("/v1/weather", url.encodedPath)
        assertEquals("28.6429", url.queryParameter("lat"))
        assertEquals("77.2196", url.queryParameter("lon"))
        assertEquals("true", url.queryParameter("hours"))

        assertEquals(27.4, weather.current.celsius)
        assertEquals("Drizzle", weather.current.conditionCode)
        assertEquals(0.8, weather.current.precipitationIntensity)
        assertEquals("Apple Weather", weather.attribution.serviceName)

        val hours = weather.forecastHours
        assertEquals(2, hours.size)
        assertEquals(Fixtures.date("2026-12-12T00:30:00Z"), hours[1].date)
        assertEquals("Thunderstorms", hours[1].symbol)
        assertEquals(0.7, hours[1].precipitationChance)
        // The hour nearest a 06:10 arrival is the 06:00 one.
        assertEquals(hours[1], JourneyWeather.hour(nearest = Fixtures.date("2026-12-12T06:10:00+05:30"), hours = hours))
    }

    @Test
    fun currentOnlyLeavesHoursEmpty() = runTest {
        val body = """{"current":{"celsius":30,"conditionCode":"Clear","condition":"Clear","precipitationIntensity":0},"hours":[],
            "attribution":{"serviceName":"Apple Weather","legalPageURL":"https://developer.apple.com/weatherkit/data-source-attribution/"}}"""
        val transport = StubTransport(body.toByteArray())
        val weather = TrainyAPI(base, transport).weather(Coordinate(latitude = -1.0, longitude = 0.00001), hours = false)
        assertEquals("false", transport.requests.single().url.queryParameter("hours"))
        assertEquals("-1.0000", transport.requests.single().url.queryParameter("lat"))
        assertEquals("0.0000", transport.requests.single().url.queryParameter("lon"))
        assertTrue(weather.hours.isEmpty())
    }

    @Test
    fun anUnconfiguredServerIsUpstreamUnavailable() = runTest {
        val body = """{"error":{"code":"upstream_unavailable","message":"Weather is not set up on this server."}}"""
        try {
            TrainyAPI(base, StubTransport(body.toByteArray(), status = 503)).weather(Coordinate(latitude = 1.0, longitude = 2.0))
            fail("expected an error")
        } catch (e: APIError) {
            assertEquals(APIError.Kind.upstreamUnavailable, e.kind)
        }
    }
}
