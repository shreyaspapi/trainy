package app.trainy.core

import kotlinx.coroutines.test.runTest
import org.junit.Assume.assumeTrue
import org.junit.Before
import java.net.URI
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlin.time.Duration.Companion.minutes

/**
 * End-to-end check of the app's client against a running Trainy backend that
 * serves its sample data. Skipped unless the address is given:
 *
 *     TRAINY_BACKEND_URL=http://127.0.0.1:8787 ./gradlew :core:test -Ptrainy.live
 *
 * This is what proves the app and the backend agree on the JSON contract.
 */
class LiveBackendTests {
    private val api = TrainyAPI(baseURL = URI(System.getenv("TRAINY_BACKEND_URL") ?: "http://127.0.0.1:8787"))

    @Before
    fun enabled() = assumeTrue(System.getenv("TRAINY_BACKEND_URL") != null)

    @Test
    fun health() = runTest {
        val health = api.health()
        assertEquals("ok", health.status)
        assertEquals("sample", health.provider)
        assertNotNull(health.budget)
    }

    @Test
    fun runningTrainBecomesALiveTrip() = runTest {
        val train = api.train(number = "12951")
        assertEquals("Mumbai Rajdhani", train.name)
        assertEquals(7, train.stops.size)
        assertEquals(1, train.stops.count { it.status == "next" })
        assertTrue(train.route.size >= 2)
        assertEquals("running", train.live?.status)
        assertTrue(train.formation.isNotEmpty())

        val pnr = api.pnr("852 463 1907")
        assertEquals("12951", pnr.trainNumber)
        assertEquals("B4", pnr.passengers.firstOrNull()?.coach)

        val trip = TripBuilder.trip(train = train, pnr = pnr, now = Instant.now())
        assertTrue(trip.isLive)
        assertFalse(trip.hasArrived)
        assertEquals("MMCT", trip.fromCode)
        assertEquals("NDLS", trip.toCode)
        assertEquals("5", trip.depPlatform)
        assertEquals("3", trip.arrPlatform)
        assertEquals("Arrives", trip.statusLabel)
        assertTrue(trip.headline.startsWith("Arrives in "))
        assertTrue(trip.progress > 0.2 && trip.progress < 0.5)
        assertNotNull(trip.position)
        assertNotNull(trip.liveIndex)
        assertEquals("RTM", trip.nextStop?.code)
        assertEquals("4", trip.nextStop?.platform)
        assertEquals("B4", trip.seat?.coach)
        assertEquals(23, trip.seat?.berth)
        assertEquals("852 463 1907", trip.pnr)
        assertEquals("₹3,085", trip.fare)
        assertEquals("1,386 km", trip.distance)
        assertTrue(trip.stops.all { it.coordinate.latitude != 0.0 })
    }

    @Test
    fun upcomingTrainsAndTickets() = runTest {
        val confirmed = api.pnr("6312084475")
        val howrah = api.train(number = confirmed.trainNumber, date = confirmed.date)
        val first = TripBuilder.trip(train = howrah, pnr = confirmed, now = Instant.now())
        assertFalse(first.isLive)
        assertEquals("Confirmed", first.statusValue)
        assertTrue(first.headline.startsWith("Departs in 1d"))
        assertEquals(2, first.passengers.size)
        assertEquals("Howrah", first.toCity)

        val waitlisted = api.pnr("2457719036")
        val karnataka = api.train(number = waitlisted.trainNumber, date = waitlisted.date)
        val second = TripBuilder.trip(train = karnataka, pnr = waitlisted, now = Instant.now())
        assertEquals("Waitlist", second.statusLabel)
        assertEquals("WL 12", second.statusValue)
        assertEquals(0.82, second.confirmChance)
        assertNull(second.seat)
        assertTrue(second.headline.startsWith("Departs in 9d"))
        assertTrue(second.stops.all { it.delay == "Scheduled" })
    }

    @Test
    fun stationBoards() = runTest {
        for (code in listOf("NDLS", "MMCT")) {
            for (arrivals in listOf(false, true)) {
                val board = api.board(station = code, arrivals = arrivals)
                assertEquals(code, board.station.code)
                assertTrue(board.rows.isNotEmpty())
                val rows = TripBuilder.board(board, arrivals = arrivals)
                assertEquals(board.rows.size, rows.size)
                assertTrue(rows.all { it.time.length == 5 && it.name.isNotEmpty() && it.status.isNotEmpty() })
                assertTrue(rows.any { it.platform != "–" })
            }
        }
    }

    /** Tapping any row of a board or of the search results must open a train. */
    @Test
    fun everyListedTrainCanBeOpened() = runTest(timeout = 5.minutes) {
        val numbers = mutableSetOf<String>()
        for (code in listOf("NDLS", "MMCT")) {
            for (arrivals in listOf(false, true)) {
                numbers.addAll(api.board(station = code, arrivals = arrivals, hours = 8).rows.map { it.trainNumber })
            }
        }
        for ((from, to) in listOf("NDLS" to "MMCT", "MMCT" to "NDLS", "NDLS" to "HWH", "HWH" to "NDLS")) {
            numbers.addAll(api.trainsBetween(from = from, to = to, date = IST.isoDay(Instant.now())).map { it.number })
        }
        numbers.addAll(api.searchTrains("express").map { it.number })
        assertTrue(numbers.size >= 20)

        for (number in numbers.sorted()) {
            // Without a date, as when following from a board: the current run.
            val train = api.train(number = number)
            val trip = TripBuilder.trip(train = train, pnr = null, now = Instant.now())
            assertEquals(number, trip.number)
            assertTrue(trip.stops.size >= 3, number)
            assertTrue(trip.route.size >= 2, number)
            assertEquals(train.live?.status == "running", trip.isLive, number)
            if (trip.isLive) {
                assertNotNull(trip.position, number)
                assertEquals(1, trip.stops.count { it.state == StopState.next }, number)
            }
            // With a date, as when following from the route search.
            val tomorrow = IST.isoDay(Instant.now().addingTimeInterval(86_400.0))
            val dated = api.train(number = number, date = tomorrow)
            assertEquals(tomorrow, dated.date, number)
            api.punctuality(number = number)
        }
    }

    @Test
    fun trainsBetweenStations() = runTest {
        val list = api.trainsBetween(from = "ndls", to = "mmct", date = IST.isoDay(Instant.now()))
        assertTrue(list.isNotEmpty())
        val results = TripBuilder.results(list)
        assertEquals(list.size, results.size)
        assertTrue(results.all { it.times.contains("→") && it.number.length == 5 })
    }

    @Test
    fun punctuality() = runTest {
        val value = TripBuilder.punctuality(api.punctuality(number = "12951"))
        assertTrue(value.stations.isNotEmpty())
        assertTrue(value.lastRuns.isNotEmpty())
        assertTrue(value.lastRuns.all { it.day.length == 3 })
    }

    @Test
    fun search() = runTest {
        val trains = api.searchTrains("rajdhani")
        assertTrue(trains.any { it.number == "12951" })
        val stations = api.searchStations("delhi")
        assertTrue(stations.any { it.code == "NDLS" })
    }

    @Test
    fun unknownThingsAreNotFound() = runTest {
        expectError(APIError.Kind.notFound) { api.train(number = "99999") }
        expectError(APIError.Kind.notFound) { api.pnr("1234567890") }
        expectError(APIError.Kind.notFound) { api.share(code = "ZZZZZZ") }
    }

    @Test
    fun invalidRequestsAreRejected() = runTest {
        expectError(APIError.Kind.badRequest) { api.train(number = "12") }
        expectError(APIError.Kind.badRequest) { api.searchTrains("a") }
        expectError(APIError.Kind.badRequest) { api.trainsBetween(from = "NDLS", to = "MMCT", date = "tomorrow") }
    }

    @Test
    fun sharingATripWithAFriend() = runTest {
        val train = api.train(number = "12951")
        val trip = SharedTripDTO(trainNumber = "12951", date = train.date, fromCode = "MMCT", toCode = "NDLS")
        val created = api.createShare(ShareRequest(name = "Test Friend", trips = listOf(trip)))
        assertEquals(6, created.code.length)
        assertEquals("Test Friend", created.name)

        val fetched = api.share(code = created.code.lowercase())
        assertEquals(listOf(trip), fetched.trips)

        val friend = TripBuilder.friend(share = fetched, trip = trip, train = train, now = Instant.now())
        assertTrue(friend.travelling)
        assertEquals("TF", friend.initials)
        assertNotNull(friend.position)

        val emptied = api.updateShare(code = created.code, key = created.key, request = ShareRequest(name = "Test Friend", trips = emptyList()))
        assertTrue(emptied.trips.isEmpty())

        api.deleteShare(code = created.code, key = created.key)
        expectError(APIError.Kind.notFound) { api.share(code = created.code) }
    }

    private suspend fun expectError(kind: APIError.Kind, body: suspend () -> Unit) {
        try {
            body()
            fail("Expected a $kind error")
        } catch (error: APIError) {
            assertEquals(kind, error.kind)
            assertFalse(error.message.isEmpty())
        }
    }
}
