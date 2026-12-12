package app.trainy.core

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OnBoardTests {
    /** The sample Rajdhani, running near Godhra, made to look like a real trip. */
    private val live: Trip
        get() = SampleData.trips[0].copy(isSample = false)

    private fun c(lat: Double, lon: Double): Coordinate = Coordinate(latitude = lat, longitude = lon)

    @Test
    fun distanceBetweenTwoCities() {
        // Mumbai Central to New Delhi is about 1,150 km in a straight line.
        val d = OnBoard.distance(c(18.97, 72.82), c(28.64, 77.22))
        assertTrue(abs(d - 1_150_000) < 20_000)
    }

    @Test
    fun distanceToLineMeasuresToTheClosestPiece() {
        // A line running north along longitude 75. One degree of longitude
        // at latitude 20 is about 104.6 km, so 0.01 is about 1,046 m.
        val line = listOf(c(19.0, 75.0), c(21.0, 75.0))
        val beside = OnBoard.distance(from = c(20.0, 75.01), toLine = line)!!
        assertTrue(abs(beside - 1_046) < 20)
        // Beyond the end of the line, the distance is to the end point.
        val past = OnBoard.distance(from = c(21.1, 75.0), toLine = line)!!
        assertTrue(abs(past - 11_120) < 50)
        assertNull(OnBoard.distance(from = c(20.0, 75.0), toLine = emptyList()))
    }

    @Test
    fun onTheTrainIsOnBoard() {
        // Right where the train is (Vadodara to Godhra stretch).
        assertTrue(OnBoard.isOnBoard(live, at = live.position!!))
        // About 500 m off the line, still close to the train.
        assertTrue(OnBoard.isOnBoard(live, at = c(22.785, 73.61)))
    }

    @Test
    fun farFromTheLineIsNotOnBoard() {
        // About 5 km off the line next to the train.
        assertFalse(OnBoard.isOnBoard(live, at = c(22.83, 73.61)))
        // At home in Bengaluru.
        assertFalse(OnBoard.isOnBoard(live, at = c(12.97, 77.59)))
    }

    @Test
    fun onTheLineButFarFromTheTrainIsNotOnBoard() {
        // Waiting at Kota, on the same line but hundreds of km ahead.
        assertFalse(OnBoard.isOnBoard(live, at = c(25.18, 75.85)))
    }

    @Test
    fun withoutATrainPositionTheLineIsEnough() {
        val line = listOf(c(19.0, 75.0), c(21.0, 75.0))
        assertTrue(OnBoard.isOnBoard(at = c(20.0, 75.005), isLive = true, lines = listOf(line), trainPosition = null))
        assertFalse(OnBoard.isOnBoard(at = c(20.0, 75.05), isLive = true, lines = listOf(line), trainPosition = null))
    }

    @Test
    fun theClosestDrawingOfTheTrackCounts() {
        // Two stops 200 km apart joined by a straight line, while the track bends
        // 20 km east through a station passed without stopping.
        val straight = listOf(c(19.0, 75.0), c(21.0, 75.0))
        val stations = listOf(c(19.0, 75.0), c(20.0, 75.19), c(21.0, 75.0))
        val rider = c(20.0, 75.19)
        assertFalse(OnBoard.isOnBoard(at = rider, isLive = true, lines = listOf(straight), trainPosition = null))
        assertTrue(OnBoard.isOnBoard(at = rider, isLive = true, lines = listOf(straight, stations), trainPosition = null))
    }

    @Test
    fun stationLineRunsThroughStopsAndPassedStations() {
        val trip = live
        val line = OnBoard.stationLine(trip)
        val passed = trip.stops.flatMap { stop -> stop.passing.mapNotNull { it.coordinate } }
        assertEquals(trip.stops.count { it.coordinate.latitude != 0.0 || it.coordinate.longitude != 0.0 } + passed.size, line.size)
        assertEquals(trip.stops.firstOrNull()?.coordinate, line.firstOrNull())
    }

    @Test
    fun aTrainThatIsNotRunningHasNobodyOnBoard() {
        val line = listOf(c(19.0, 75.0), c(21.0, 75.0))
        assertFalse(OnBoard.isOnBoard(at = c(20.0, 75.0), isLive = false, lines = listOf(line), trainPosition = c(20.0, 75.0)))
        // An upcoming sample trip.
        val upcoming = SampleData.trips.first { !it.isLive && it.route.isNotEmpty() }.copy(isSample = false)
        assertFalse(OnBoard.isOnBoard(upcoming, at = upcoming.route[0]))
        // A route-less live trip has nothing to match against.
        assertFalse(OnBoard.isOnBoard(at = c(20.0, 75.0), isLive = true, lines = listOf(emptyList()), trainPosition = null))
    }

    @Test
    fun sampleTripsNeverCount() {
        val sample = SampleData.trips[0]
        assertFalse(OnBoard.isOnBoard(sample, at = sample.position!!))
    }

    @Test
    fun placingMovesTheTrainToThePhone() {
        val here = c(22.81, 73.95)
        val placed = OnBoard.placing(live, at = here)
        assertEquals(here, placed.position)
        assertEquals(here, placed.coveredRoute.lastOrNull())
        assertEquals(live.id, placed.id)
    }
}
