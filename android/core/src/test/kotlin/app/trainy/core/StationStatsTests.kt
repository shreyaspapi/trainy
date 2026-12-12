package app.trainy.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.Serializable
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class StationStatsTests {
    companion object {
        /** The shape `GET /v1/stations/stats` answers with (backend contract.ts). */
        val json = """
        { "data": { "window": "3h", "region": "all", "generatedAt": "2026-12-09T22:10:00+05:30",
          "stations": [
            { "code": "NDLS", "name": "New Delhi", "region": "north", "lat": 28.64, "lon": 77.22,
              "departures": { "count": 12, "onTimePercent": 41, "averageDelayMinutes": 72, "cancelledPercent": 4 },
              "arrivals": { "count": 8, "onTimePercent": 38, "averageDelayMinutes": 52, "cancelledPercent": 0 }, "severity": "major" },
            { "code": "MMCT", "name": "Mumbai Central", "region": "west", "lat": 18.97, "lon": 72.82,
              "departures": { "count": 10, "onTimePercent": 92, "averageDelayMinutes": 3, "cancelledPercent": 0 },
              "arrivals": null, "severity": "good" },
            { "code": "XYZ", "name": "Somewhere", "region": null, "lat": null, "lon": null,
              "departures": null, "arrivals": { "count": 2, "onTimePercent": 50, "averageDelayMinutes": 20, "cancelledPercent": 0 }, "severity": "minor" }
          ] }, "meta": { "source": "trainy" } }
        """.trimIndent()
    }

    @Test
    fun decodesAndAsksTheRightURL() = runTest {
        val stub = StubTransport(json.toByteArray(), status = 200)
        val api = TrainyAPI(baseURL = URI("https://api.example.test"), transport = stub)
        val stats = api.stationStats(window = StatsWindow.today, region = StatsRegion.north)
        val url = stub.requests.first().url
        assertEquals("/v1/stations/stats", url.encodedPath)
        val items = url.queryParameterNames.map { "$it=${url.queryParameter(it) ?: ""}" }.toSet()
        assertEquals(setOf("window=today", "region=north"), items)
        assertEquals(3, stats.stations.size)
        val delhi = stats.stations[0]
        assertEquals(StationSeverity.major, delhi.severity)
        assertEquals(40, delhi.onTimePercent)
        assertEquals(20, delhi.trains)
        assertNull(stats.stations[2].coordinate)
        assertNull(stats.stations[1].arrivals)
    }

    @Serializable
    private class Envelope(val data: StationStatsDTO)

    @Test
    fun groupsWorstFirstAndLeavesMineOut() {
        val stats = Fixtures.decode(Envelope.serializer(), json).data
        val groups = StationBoardSummary.groups(stats.stations, mine = setOf("MMCT"))
        assertEquals(listOf("Major Issues", "Minor Delays"), groups.map { it.title })
        assertEquals("On time", StationBoardSummary.delay(0))
        assertEquals("3h", StatsWindow.threeHours.rawValue)
    }
}
