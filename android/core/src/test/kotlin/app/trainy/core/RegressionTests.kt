package app.trainy.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.test.runTest
import java.io.IOException
import java.net.URI
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

// Each test here pins down a bug that was found in review, so it stays fixed.

class SegmentTests {
    private val now = Fixtures.date("2026-12-09T22:10:00+05:30")

    /** A friend who got off at Vadodara has arrived, even though the train runs on to Delhi. */
    @Test
    fun friendOnPartOfTheRouteArrivesAtTheirStop() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val friend = TripBuilder.friend(id = "f", name = "Priya Nair", fromCode = "MMCT", toCode = "BRC", train = train, now = now)
        assertFalse(friend.travelling)
        assertEquals("Arrived", friend.status)
        assertEquals("12951 Mumbai Rajdhani · Arrived", friend.train)
        assertEquals("MMCT", friend.fromCode)
        assertEquals("BRC", friend.toCode)
        assertEquals("21:04", friend.arr)
        assertEquals(Coordinate(latitude = 18.97, longitude = 72.82), friend.fromCoordinate)
        assertEquals(Coordinate(latitude = 22.31, longitude = 73.18), friend.toCoordinate)
        // The whole line is still drawn; only the pins mark their own stops.
        assertEquals(5, friend.route.size)
    }

    /** A friend boarding at Ratlam is not travelling yet while the train is still short of it. */
    @Test
    fun friendNotYetBoardedIsNotTravelling() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val friend = TripBuilder.friend(id = "f", name = "Rohan", fromCode = "RTM", toCode = "NDLS", train = train, now = now)
        assertFalse(friend.travelling)
        assertTrue(friend.status.startsWith("in "))
        assertEquals("00:28", friend.dep)
    }

    @Test
    fun cancelledFriendTrainIsMarkedBad() {
        val json = Fixtures.upcomingTrain.replace("\"not_started\"", "\"cancelled\"")
        val train = Fixtures.decode(TrainDTO.serializer(), json)
        val friend = TripBuilder.friend(id = "f", name = "Aarav Mehta", fromCode = "NDLS", toCode = "SBC", train = train, now = now)
        assertEquals("Cancelled", friend.status)
        assertEquals(StatusKind.bad, friend.kind)
        assertEquals("12628 Karnataka Express · Cancelled", friend.train)
        assertFalse(friend.travelling)
    }

    @Test
    fun tripBetweenTwoCodesMatchesATicketForThem() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.midRoutePNR)
        val byCodes = TripBuilder.trip(train = train, fromCode = "BRC", toCode = "RTM", pnr = null, now = now)
        val byTicket = TripBuilder.trip(train = train, pnr = pnr, now = now)
        assertEquals(byTicket.fromCode, byCodes.fromCode)
        assertEquals(byTicket.toCode, byCodes.toCode)
        assertTrue(byCodes.isLive && byTicket.isLive)
        assertEquals(byTicket.distance, byCodes.distance)
        // Codes that are not on the route, or in the wrong order, fall back to the whole train.
        assertEquals("MMCT", TripBuilder.trip(train = train, fromCode = "RTM", toCode = "BRC", pnr = null, now = now).fromCode)
        assertEquals("NDLS", TripBuilder.trip(train = train, fromCode = "XYZ", toCode = null, pnr = null, now = now).toCode)
    }

    @Test
    fun endsOfATrain() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val ends = TripBuilder.ends(of = train, fromCode = "brc", toCode = "rtm")
        assertEquals("BRC", ends.origin?.code)
        assertEquals("RTM", ends.dest?.code)
        val whole = TripBuilder.ends(of = train, fromCode = null, toCode = null)
        assertEquals("MMCT", whole.origin?.code)
        assertEquals("NDLS", whole.dest?.code)
    }

    /** A Passport record for a ticket covering part of the route measures only that part. */
    @Test
    fun pastTripForPartOfTheRoute() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.midRoutePNR)
        val record = TripBuilder.pastTrip(train = train, pnr = pnr, now = Fixtures.date("2026-12-10T09:00:00+05:30"))
        assertEquals("BRC", record.fromCode)
        assertEquals("RTM", record.toCode)
        assertEquals(653 - 392, record.distanceKm)
        // Vadodara 21:06 to Ratlam 00:25.
        assertEquals(199, record.durationMinutes)
        assertEquals(2, record.delayMinutes)
    }

    /**
     * An origin the server gives only an arrival time for still yields a
     * duration from the stop times, as `trip` does, not the train's rough figure.
     */
    @Test
    fun pastTripDurationFallsBackToTheOnlyTimesAStopHas() {
        val json = Fixtures.runningTrain
            .replace(
                "\"scheduledArrival\": null, \"scheduledDeparture\": \"2026-12-09T17:00:00+05:30\"",
                "\"scheduledArrival\": \"2026-12-09T17:00:00+05:30\", \"scheduledDeparture\": null",
            )
            .replace("\"durationMinutes\": 932", "\"durationMinutes\": 900")
        val record = TripBuilder.pastTrip(train = Fixtures.decode(TrainDTO.serializer(), json), pnr = null, now = now)
        assertEquals(932, record.durationMinutes)
    }
}

class LateNotStartedTests {
    /**
     * Two hours past its scheduled arrival the server still says the train
     * has not started: it is badly late, not arrived.
     */
    @Test
    fun severelyDelayedNotStartedTrainIsNotArrived() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val now = Fixtures.date("2026-12-20T15:40:00+05:30")
        val trip = TripBuilder.trip(train = train, pnr = null, now = now)
        assertFalse(trip.hasArrived)
        assertFalse(trip.isLive)
        assertNotEquals("ARRIVED", trip.countdownSmall)

        val state = TrainLiveState.make(train = train, fromCode = null, toCode = null, now = now)
        assertEquals(TrainLiveState.Status.upcoming, state.status)
    }

    /**
     * A day after it should have arrived, with the live feed never catching
     * up, the trip is taken as over so it can move to the Passport.
     */
    @Test
    fun notStartedTrainLongPastArrivalCountsAsArrived() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val now = Fixtures.date("2026-12-21T14:00:00+05:30")
        assertTrue(TripBuilder.trip(train = train, pnr = null, now = now).hasArrived)
        assertEquals(TrainLiveState.Status.arrived, TrainLiveState.make(train = train, fromCode = null, toCode = null, now = now).status)
    }

    /** With no live data at all the old rule stands: past the arrival time means arrived. */
    @Test
    fun trainWithoutLiveDataArrivesOnSchedule() {
        val json = """
        { "number": "12628", "name": "Karnataka Express", "date": "2026-12-18",
          "from": { "code": "NDLS", "name": "New Delhi" }, "to": { "code": "SBC", "name": "KSR Bengaluru" },
          "distanceKm": 2392, "durationMinutes": 2480,
          "stops": [
            { "code": "NDLS", "name": "New Delhi", "lat": 28.64, "lon": 77.22, "distanceKm": 0, "day": 1,
              "scheduledArrival": null, "scheduledDeparture": "2026-12-18T20:20:00+05:30",
              "expectedArrival": null, "expectedDeparture": null, "delayMinutes": null, "platform": "5", "status": "upcoming" },
            { "code": "SBC", "name": "KSR Bengaluru", "lat": 12.98, "lon": 77.57, "distanceKm": 2392, "day": 3,
              "scheduledArrival": "2026-12-20T13:40:00+05:30", "scheduledDeparture": null,
              "expectedArrival": null, "expectedDeparture": null, "delayMinutes": null, "platform": "8", "status": "upcoming" }
          ],
          "route": [], "live": null, "formation": [] }
        """
        val train = Fixtures.decode(TrainDTO.serializer(), json)
        assertNull(train.live)
        assertTrue(TripBuilder.trip(train = train, pnr = null, now = Fixtures.date("2026-12-20T15:40:00+05:30")).hasArrived)
        assertFalse(TripBuilder.trip(train = train, pnr = null, now = Fixtures.date("2026-12-20T13:00:00+05:30")).hasArrived)
    }

    @Test
    fun runningTrainWithoutStopsIsRunning() {
        val json = """
        { "number": "00000", "name": "Unknown", "date": "2026-12-09",
          "from": { "code": "A", "name": "A" }, "to": { "code": "B", "name": "B" },
          "distanceKm": null, "durationMinutes": null, "stops": [], "route": [],
          "live": { "status": "running", "lat": null, "lon": null, "speedKmh": null, "delayMinutes": 12,
                    "lastStationCode": null, "nextStationCode": null, "description": null, "updatedAt": null },
          "formation": [] }
        """
        val train = Fixtures.decode(TrainDTO.serializer(), json)
        val state = TrainLiveState.make(train = train, fromCode = null, toCode = null, now = Instant.now())
        assertEquals(TrainLiveState.Status.running, state.status)
        assertEquals(12, state.delayMinutes)
    }
}

class PassportCancelledTests {
    private fun trip(number: String, date: String, km: Int, minutes: Int, to: String = "NDLS", cancelled: Boolean? = null): PastTrip =
        PastTrip(
            number = number, name = "Train $number", fromCode = "MMCT", toCode = to, fromCity = "Mumbai", toCity = "New Delhi",
            date = date, distanceKm = km, durationMinutes = minutes, delayMinutes = 0, classCode = "3A", cancelled = cancelled,
        )

    @Test
    fun cancelledTripsCountTowardsNothing() {
        val trips = listOf(
            trip("12951", date = "2026-07-08", km = 1386, minutes = 932),
            trip("12951", date = "2026-08-14", km = 1386, minutes = 932, cancelled = true),
            trip("12627", date = "2026-11-23", km = 2392, minutes = 2480, to = "SBC", cancelled = true),
        )
        val stats = Passport.stats(trips, year = null)
        assertEquals("1", stats.trips)
        assertEquals("1,386 km", stats.distance)
        assertEquals(Format.span(minutes = 932), stats.time)
        assertEquals("2", stats.stations)
        assertEquals("2", stats.states)
        assertEquals("1 trip", stats.topTrainTrips)

        val insights = Passport.insights(trips)
        assertEquals(1, insights.trips)
        assertEquals(1386, insights.distanceKm)
        assertEquals("2026-07-08", insights.longest?.date)
        assertEquals(listOf("MMCT", "NDLS"), insights.stationTrail)
        assertEquals(1, Passport.travelled(trips).size)
    }
}

class BoardSortingTests {
    @Test
    fun rowsCarryTheirScheduledTime() {
        val rows = TripBuilder.board(Fixtures.decode(BoardDTO.serializer(), Fixtures.board), arrivals = false)
        assertTrue(rows.all { it.scheduledTime != null })
        assertEquals(Fixtures.date("2026-12-09T16:25:00+05:30"), rows[0].scheduledTime)
    }

    /** At 22:30 a train due at 00:15 comes after one due at 22:45, which the clock text alone gets backwards. */
    @Test
    fun rowsAcrossMidnightSortByDateNotClockText() {
        val json = Fixtures.board
            .replace("2026-12-09T16:25:00+05:30", "2026-12-10T00:15:00+05:30")
            .replace("2026-12-09T17:15:00+05:30", "2026-12-09T22:45:00+05:30")
            .replace("2026-12-09T17:40:00+05:30", "2026-12-09T23:10:00+05:30")
        val rows = TripBuilder.board(Fixtures.decode(BoardDTO.serializer(), json), arrivals = false)
        val byText = rows.sortedBy { it.time }
        val byDate = rows.sortedBy { it.scheduledTime ?: distantPast }
        assertEquals("00:15", byText.firstOrNull()?.time)
        assertEquals("00:15", byDate.lastOrNull()?.time)
        assertEquals("16:50", byDate.firstOrNull()?.time)
    }
}

class DeepLinkTests {
    @Test
    fun oddCharactersMakeALinkInsteadOfCrashing() {
        val ref = PushTripRef(trainNumber = "12 951", date = "2026-12-09 x")
        val url = ref.url
        assertEquals("trainy", url.scheme)
        assertEquals("train", url.host)
        assertEquals("trainy://train/12%20951/2026-12-09%20x", url.toString())
        assertEquals(ref, PushTripRef.fromUrl(url))
    }

    @Test
    fun plainLinkIsUnchanged() {
        val ref = PushTripRef(trainNumber = "12951", date = "2026-12-09")
        assertEquals("trainy://train/12951/2026-12-09", ref.url.toString())
    }
}

class CancellationTests {
    private val base = URI("https://api.example.test")

    @Test
    fun cancelledRequestIsNotReportedAsOffline() = runTest {
        // Swift's URLError(.cancelled): OkHttpTransport turns a cancelled call into a CancellationException.
        val transport = StubTransport()
        transport.failure = CancellationException("Request cancelled")
        try {
            TrainyAPI(baseURL = base, transport = transport).health()
            fail("Expected an error")
        } catch (_: CancellationException) {
        }
    }

    @Test
    fun taskCancellationPassesThrough() = runTest {
        val transport = StubTransport()
        transport.failure = CancellationException()
        try {
            TrainyAPI(baseURL = base, transport = transport).train(number = "12951")
            fail("Expected an error")
        } catch (_: CancellationException) {
        }
    }

    @Test
    fun otherNetworkFailuresAreStillOffline() = runTest {
        val transport = StubTransport()
        transport.failure = IOException("The request timed out.")
        try {
            TrainyAPI(baseURL = base, transport = transport).health()
            fail("Expected an error")
        } catch (error: APIError) {
            assertEquals(APIError.Kind.offline, error.kind)
        }
    }
}

class ShortNameTests {
    @Test
    fun superfastSuffixIsDroppedWhole() {
        assertEquals("Konark", Format.shortTrainName("Konark SF Express"))
        assertEquals("Karnataka", Format.shortTrainName("Karnataka Express"))
        assertEquals("Udyan", Format.shortTrainName("Udyan Exp"))
        assertEquals("Udyan", Format.shortTrainName("Udyan Exp."))
        assertEquals("Express", Format.shortTrainName("Express"))
    }
}
