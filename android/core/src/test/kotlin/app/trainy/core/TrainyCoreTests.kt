package app.trainy.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import okio.Buffer
import java.io.IOException
import java.net.URI
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

// Ported from TrainyCoreTests.swift.

class FormattingTests {
    @Test
    fun spans() {
        assertEquals("0m", Format.span(minutes = 0))
        assertEquals("14m", Format.span(minutes = 14))
        assertEquals("1h", Format.span(minutes = 60))
        assertEquals("10h 22m", Format.span(minutes = 622))
        assertEquals("1d", Format.span(minutes = 1440))
        assertEquals("1d 18h", Format.span(minutes = 2520))
        assertEquals("0m", Format.span(minutes = -5))
    }

    @Test
    fun countdowns() {
        assertEquals(Format.Countdown("10h", "22 MINUTES"), Format.countdown(minutes = 622))
        assertEquals(Format.Countdown("1h", "1 MINUTE"), Format.countdown(minutes = 61))
        assertEquals(Format.Countdown("1d", "18 HOURS"), Format.countdown(minutes = 2520))
        assertEquals(Format.Countdown("1d", "1 HOUR"), Format.countdown(minutes = 1500))
        assertEquals(Format.Countdown("9m", "TO GO"), Format.countdown(minutes = 9))
    }

    @Test
    fun numbers() {
        assertEquals("0", Format.grouped(0))
        assertEquals("999", Format.grouped(999))
        assertEquals("1,386", Format.grouped(1386))
        assertEquals("1,234,567", Format.grouped(1234567))
        assertEquals("2,392 km", Format.km(2392))
        assertEquals("₹3,085", Format.rupees(3085))
    }

    @Test
    fun pnrIsGroupedOnlyWhenTenDigits() {
        assertEquals("852 463 1907", Format.pnr("8524631907"))
        assertEquals("852 463 1907", Format.pnr("852 463 1907"))
        assertEquals("12345", Format.pnr("12345"))
    }

    @Test
    fun names() {
        assertEquals("Mumbai", Format.city(fromStation = "Mumbai Central"))
        assertEquals("Howrah", Format.city(fromStation = "Howrah Jn"))
        assertEquals("Bengaluru", Format.city(fromStation = "KSR Bengaluru"))
        assertEquals("New Delhi", Format.city(fromStation = "New Delhi"))
        assertEquals("Karnataka", Format.shortTrainName("Karnataka Express"))
        assertEquals("Mumbai Rajdhani", Format.shortTrainName("Mumbai Rajdhani"))
        assertEquals("AM", Format.initials("Aarav Mehta"))
        assertEquals("P", Format.initials("priya"))
        assertEquals("?", Format.initials(""))
    }

    @Test
    fun timesAreAlwaysIndianTime() {
        val date = Fixtures.date("2026-12-09T11:30:00Z")
        assertEquals("17:00", IST.time(date))
        assertEquals("Wed", IST.weekday(date))
        assertEquals("Wed, 9 Dec 2026", IST.longDate(date))
        assertEquals("2026-12-10", IST.isoDay(Fixtures.date("2026-12-09T20:00:00Z")))
        assertEquals("2026-12-10", IST.date(isoDay = "2026-12-10")?.let { IST.isoDay(it) })
    }
}

class TripBuilderTests {
    private val now = Fixtures.date("2026-12-09T22:10:00+05:30")

    @Test
    fun runningTrainWithConfirmedTicket() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.confirmedPNR)
        val trip = TripBuilder.trip(train = train, pnr = pnr, now = now)

        assertEquals("12951-2026-12-09", trip.id)
        assertTrue(trip.isLive)
        assertFalse(trip.hasArrived)
        assertEquals("Mumbai", trip.fromCity)
        assertEquals("New Delhi", trip.toCity)
        assertEquals("17:00", trip.dep)
        assertEquals("08:32", trip.arr)
        assertEquals("Wed", trip.depDay)
        assertEquals("Thu", trip.arrDay)
        assertEquals("5", trip.depPlatform)
        assertEquals("3", trip.arrPlatform)
        assertEquals("10h", trip.countdownBig)
        assertEquals("22 MINUTES", trip.countdownSmall)
        assertEquals("Arrives in 10h 22m", trip.headline)
        assertEquals("Arrives", trip.statusLabel)
        assertEquals("On Time", trip.statusValue)
        assertEquals(StatusKind.good, trip.statusKind)
        assertEquals("Near Godhra", trip.liveText)
        assertEquals("Next Ratlam Jn 00:27", trip.nextText)
        assertEquals("118 km/h", trip.speed)
        assertEquals("1,386 km", trip.distance)
        assertEquals("15h 32m", trip.duration)
        assertEquals("852 463 1907", trip.pnr)
        assertEquals("₹3,085", trip.fare)
        assertEquals("Prepared", trip.chart)
        assertNull(trip.confirmChance)
        assertEquals("B4", trip.seat?.coach)
        assertEquals(23, trip.seat?.berth)
        assertEquals("B4 · 23", trip.passengers.firstOrNull()?.current)
        assertEquals("2026-12-09", trip.journeyDate)
        assertEquals(listOf("ENG", "A1", "B4", "B3"), trip.formation)

        // 60 of the 197 minutes between Vadodara (392 km) and Ratlam (653 km) have passed.
        val covered = 392 + (653 - 392) * (60.0 / 197.0)
        assertTrue(abs(trip.progress - covered / 1386) < 0.001)
        assertEquals(Format.km((1386 - covered).rounded().toInt()), trip.toGo)

        // The reported position sits on the third route vertex.
        assertEquals(Coordinate(latitude = 22.78, longitude = 73.61), trip.position)
        assertEquals(2, trip.liveIndex)
        assertEquals(3, trip.coveredRoute.size)
    }

    @Test
    fun stopsOfARunningTrain() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val trip = TripBuilder.trip(train = train, pnr = null, now = now)

        assertEquals(listOf(StopState.departed, StopState.departed, StopState.next, StopState.upcoming), trip.stops.map { it.state })
        assertEquals("On time", trip.stops[0].delay)
        assertEquals("Departed", trip.stops[0].eta)
        assertEquals("+4 min", trip.stops[1].delay)
        assertEquals(StatusKind.warn, trip.stops[1].delayKind)
        assertEquals("ETA 00:27", trip.stops[2].delay)
        assertEquals("in 2h 17m", trip.stops[2].eta)
        assertEquals("4", trip.stops[2].platform)
        assertEquals("08:32", trip.stops[3].time)
        assertEquals(1386, trip.stops[3].km)
        assertEquals("RTM", trip.nextStop?.code)
        assertTrue(trip.pnr.isEmpty())
        assertFalse(trip.hasTicket)
        assertEquals("–", trip.fare)
    }

    @Test
    fun upcomingTrainWithWaitlistedTicket() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.waitlistPNR)
        val trip = TripBuilder.trip(train = train, pnr = pnr, now = now)

        assertFalse(trip.isLive)
        assertFalse(trip.hasArrived)
        assertEquals("8d", trip.countdownBig)
        assertEquals("22 HOURS", trip.countdownSmall)
        assertEquals("Departs in 8d 22h", trip.headline)
        assertEquals("Waitlist", trip.statusLabel)
        assertEquals("WL 12", trip.statusValue)
        assertEquals(StatusKind.warn, trip.statusKind)
        assertEquals(0.82, trip.confirmChance)
        assertNull(trip.seat)
        assertEquals(0.0, trip.progress)
        assertNull(trip.position)
        assertEquals("–", trip.speed)
        assertEquals("Bengaluru", trip.toCity)
        assertEquals("Karnataka", trip.shortName)
        assertTrue(trip.stops.all { it.delay == "Scheduled" })
        assertEquals("–", trip.stops[1].platform)
        // No geometry from the backend: the line is drawn through the stops.
        assertEquals(3, trip.route.size)
    }

    @Test
    fun upcomingTrainWithoutTicketShowsDepartureTime() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val trip = TripBuilder.trip(train = train, pnr = null, now = now)
        assertEquals("Departs", trip.statusLabel)
        assertEquals("20:20", trip.statusValue)
        assertEquals(StatusKind.neutral, trip.statusKind)
    }

    @Test
    fun ticketForPartOfTheRouteUsesThatPart() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.midRoutePNR)
        val trip = TripBuilder.trip(train = train, pnr = pnr, now = now)

        assertEquals("BRC", trip.fromCode)
        assertEquals("RTM", trip.toCode)
        assertEquals("21:06", trip.dep)
        assertEquals("00:27", trip.arr)
        assertEquals("261 km", trip.distance)
        assertEquals("Arrives in 2h 17m", trip.headline)
        assertTrue(abs(trip.progress - 60.0 / 197.0) < 0.001)
        assertEquals("–", trip.fare)
    }

    @Test
    fun ticketIsNotLiveBeforeBoarding() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        // Ratlam to New Delhi: the train is still short of Ratlam.
        val later = Fixtures.midRoutePNR
            .replace("\"RTM\", \"name\": \"Ratlam Jn\"", "\"NDLS\", \"name\": \"New Delhi\"")
            .replace("\"BRC\", \"name\": \"Vadodara Jn\"", "\"RTM\", \"name\": \"Ratlam Jn\"")
        val trip = TripBuilder.trip(train = train, pnr = Fixtures.decode(PNRDTO.serializer(), later), now = now)
        assertEquals("RTM", trip.fromCode)
        assertFalse(trip.isLive)
        assertFalse(trip.hasArrived)
        assertTrue(trip.headline.startsWith("Departs in"))
    }

    @Test
    fun ticketArrivesWhileTheTrainRunsOn() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        // Mumbai to Vadodara: the train has already left Vadodara.
        val earlier = Fixtures.midRoutePNR
            .replace("\"BRC\", \"name\": \"Vadodara Jn\"", "\"MMCT\", \"name\": \"Mumbai Central\"")
            .replace("\"RTM\", \"name\": \"Ratlam Jn\"", "\"BRC\", \"name\": \"Vadodara Jn\"")
        val trip = TripBuilder.trip(train = train, pnr = Fixtures.decode(PNRDTO.serializer(), earlier), now = now)
        assertEquals("BRC", trip.toCode)
        assertTrue(trip.hasArrived)
        assertFalse(trip.isLive)
        assertEquals("ARRIVED", trip.countdownSmall)
    }

    @Test
    fun arrivedTrain() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain.replace("\"running\"", "\"arrived\""))
        val trip = TripBuilder.trip(train = train, pnr = null, now = Fixtures.date("2026-12-10T09:00:00+05:30"))
        assertTrue(trip.hasArrived)
        assertFalse(trip.isLive)
        assertEquals(1.0, trip.progress)
        assertEquals("ARRIVED", trip.countdownSmall)
        assertEquals("Arrived at 08:32", trip.headline)
        assertEquals("Arrived", trip.statusLabel)
    }

    @Test
    fun cancelledTrain() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain.replace("\"not_started\"", "\"cancelled\""))
        val trip = TripBuilder.trip(train = train, pnr = null, now = now)
        assertFalse(trip.isLive)
        assertEquals("Cancelled", trip.statusValue)
        assertEquals(StatusKind.bad, trip.statusKind)
        assertEquals("Cancelled", trip.headline)
        assertTrue(trip.stops.all { it.delay == "Cancelled" })
    }

    @Test
    fun lateTrainIsMarkedLate() {
        val json = Fixtures.runningTrain.replace("\"speedKmh\": 118, \"delayMinutes\": 0", "\"speedKmh\": 80, \"delayMinutes\": 75")
        val trip = TripBuilder.trip(train = Fixtures.decode(TrainDTO.serializer(), json), pnr = null, now = now)
        assertEquals("1h 15m Late", trip.statusValue)
        assertEquals(StatusKind.bad, trip.statusKind)
    }

    @Test
    fun positionIsEstimatedWhenTheBackendHasNoCoordinates() {
        val json = Fixtures.runningTrain.replace("\"lat\": 22.78, \"lon\": 73.61, \"speedKmh\": 118", "\"lat\": null, \"lon\": null, \"speedKmh\": null")
        val trip = TripBuilder.trip(train = Fixtures.decode(TrainDTO.serializer(), json), pnr = null, now = now)
        val fraction = 60.0 / 197.0
        val position = assertNotNull(trip.position)
        assertTrue(abs(position.latitude - (22.31 + (23.33 - 22.31) * fraction)) < 0.0001)
        assertTrue(abs(position.longitude - (73.18 + (75.04 - 73.18) * fraction)) < 0.0001)
        assertEquals("–", trip.speed)
        assertEquals(1, trip.liveIndex)
    }

    @Test
    fun stationBoard() {
        val rows = TripBuilder.board(Fixtures.decode(BoardDTO.serializer(), Fixtures.board), arrivals = false)
        assertEquals(4, rows.size)
        assertEquals("Boarding now", rows[0].status)
        assertTrue(rows[0].hot)
        assertEquals("12", rows[0].platform)
        assertEquals("to Sealdah", rows[0].place)
        assertEquals("Expected 17:40 · 25m late", rows[1].status)
        assertEquals(StatusKind.warn, rows[1].kind)
        assertTrue(rows[2].cancelled)
        assertEquals("–", rows[2].platform)
        assertEquals("On Time", rows[3].status)
        assertEquals("–", rows[3].platform)

        val arrivals = TripBuilder.board(Fixtures.decode(BoardDTO.serializer(), Fixtures.board), arrivals = true)
        assertEquals("from New Delhi", arrivals[0].place)
        assertEquals("from –", arrivals[3].place)
    }

    @Test
    fun trainsBetweenStationsAreSortedByDeparture() {
        val results = TripBuilder.results(Fixtures.decode(ListSerializer(BetweenDTO.serializer()), Fixtures.between))
        assertEquals(listOf("12904", "12952", "22210"), results.map { it.number })
        assertEquals("07:20 → 05:05", results[0].times)
        assertEquals("21h 45m", results[0].duration)
        assertEquals("Avg 35m late", results[0].punctuality)
        assertEquals(StatusKind.warn, results[0].punctualityKind)
        assertEquals(StatusKind.warn, results[0].classes[0].kind)
        assertEquals("–", results[0].classes[1].status)
        assertEquals("", results[0].classes[1].fare)
        assertEquals("No delay data", results[1].punctuality)
        assertTrue(results[1].classes.isEmpty())
        assertEquals("Avg 10m late", results[2].punctuality)
        assertEquals("₹2,560", results[2].classes[0].fare)
        assertEquals(StatusKind.good, results[2].classes[0].kind)
        // The run to follow: the day it left its origin, when the server says.
        assertEquals("2026-12-14", results[2].startDate)
        assertNull(results[0].startDate)
    }

    @Test
    fun punctuality() {
        val value = TripBuilder.punctuality(Fixtures.decode(PunctualityDTO.serializer(), Fixtures.punctuality))
        assertEquals(12, value.averageDelay)
        assertEquals(71, value.onTimePercent)
        assertEquals(listOf(9, 14), value.stations.map { it.minutes })
        assertEquals(listOf("Mon", "Tue"), value.lastRuns.map { it.day })
        assertEquals(listOf("0", "+31"), value.lastRuns.map { it.delay })
        assertEquals("Diverted", value.disruptions.firstOrNull()?.title)
    }

    @Test
    fun friendFromAShare() {
        val share = Fixtures.decode(ShareDTO.serializer(), Fixtures.share)
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        assertEquals(2, share.trips.size)
        val friend = TripBuilder.friend(share = share, trip = share.trips[0], train = train, now = now, moreTrips = 1)
        assertEquals("K7Q2MX", friend.id)
        assertEquals("AM", friend.initials)
        assertTrue(friend.travelling)
        assertEquals("12951 Mumbai Rajdhani · Near Godhra", friend.train)
        assertEquals("On Time", friend.status)
        assertEquals("17:00", friend.dep)
        assertEquals("08:32", friend.arr)
        assertNotNull(friend.position)
        assertEquals("K7Q2MX", friend.shareCode)
        assertEquals(1, friend.moreTrips)
        assertFalse(friend.addedByMe)
        // The colour depends only on the code, so it is the same on every launch.
        assertEquals(friend.colorHex, TripBuilder.friend(share = share, trip = share.trips[0], train = train, now = now).colorHex)
        assertEquals(friend.colorHex, TripBuilder.idleFriend(share = share).colorHex)
    }

    @Test
    fun idleFriendHasNoTrain() {
        val share = Fixtures.decode(ShareDTO.serializer(), Fixtures.share)
        val friend = TripBuilder.idleFriend(share = share)
        assertEquals("Aarav Mehta", friend.name)
        assertFalse(friend.travelling)
        assertTrue(friend.route.isEmpty())
        assertNull(friend.position)
    }

    @Test
    fun whichFriendTrainsToTry() {
        fun trip(date: String) = SharedTripDTO(trainNumber = "12951", date = date, fromCode = "MMCT", toCode = "NDLS")
        val trips = listOf(trip("2026-12-20"), trip("2026-12-07"), trip("2026-12-09"), trip("2026-12-08"), trip("2026-12-25"))
        val picked = TripBuilder.tripsToTry(trips, today = "2026-12-09")
        assertEquals(listOf("2026-12-09", "2026-12-08"), picked.recent.map { it.date })
        assertEquals("2026-12-20", picked.next?.date)

        val future = TripBuilder.tripsToTry(listOf(trip("2026-12-25")), today = "2026-12-09")
        assertTrue(future.recent.isEmpty())
        assertEquals("2026-12-25", future.next?.date)
        assertNull(TripBuilder.tripsToTry(emptyList(), today = "2026-12-09").next)
    }

    @Test
    fun pastTripRecord() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.confirmedPNR)
        val record = TripBuilder.pastTrip(train = train, pnr = pnr, now = now)
        assertEquals("12951-2026-12-09", record.id)
        assertEquals(1386, record.distanceKm)
        assertEquals(932, record.durationMinutes)
        assertEquals("3A", record.classCode)
        assertEquals("Mumbai", record.fromCity)
    }

    @Test
    fun emptyTrainDoesNotCrash() {
        val json = """
        { "number": "00000", "name": "Unknown", "date": "2026-12-09",
          "from": { "code": "A", "name": "A" }, "to": { "code": "B", "name": "B" },
          "distanceKm": null, "durationMinutes": null, "stops": [], "route": [], "live": null, "formation": [] }
        """
        val trip = TripBuilder.trip(train = Fixtures.decode(TrainDTO.serializer(), json), pnr = null, now = now)
        assertTrue(trip.stops.isEmpty())
        assertTrue(trip.route.isEmpty())
        assertEquals("–", trip.dep)
        assertNull(trip.position)
    }
}

class APITests {
    private val base = URI("http://example.test:8787")

    private fun body(request: okhttp3.Request): String? {
        val body = request.body ?: return null
        val buffer = Buffer()
        body.writeTo(buffer)
        return buffer.readUtf8()
    }

    @Test
    fun readsTheEnvelope() = runTest {
        val transport = StubTransport(Fixtures.envelope(Fixtures.runningTrain))
        val api = TrainyAPI(baseURL = base, transport = transport)
        val train = api.train(number = "12951", date = "2026-12-09")
        assertEquals("Mumbai Rajdhani", train.name)
        assertEquals(4, train.stops.size)
        val request = assertNotNull(transport.requests.firstOrNull())
        assertEquals("http://example.test:8787/v1/trains/12951?date=2026-12-09", request.url.toString())
        assertEquals("GET", request.method)
    }

    @Test
    fun leavesOutMissingQueryValues() = runTest {
        val transport = StubTransport(Fixtures.envelope(Fixtures.runningTrain))
        TrainyAPI(baseURL = base, transport = transport).train(number = "12951")
        assertEquals("http://example.test:8787/v1/trains/12951", transport.requests.firstOrNull()?.url?.toString())
    }

    @Test
    fun asksForABookingByItsBoardingStation() = runTest {
        val transport = StubTransport(Fixtures.envelope(Fixtures.runningTrain))
        val api = TrainyAPI(baseURL = base, transport = transport)
        api.train(number = "12951", date = "2026-12-10", from = "kota")
        assertEquals("http://example.test:8787/v1/trains/12951?date=2026-12-10&from=KOTA", transport.requests.lastOrNull()?.url?.toString())
        // A station without a date means nothing to the server, so it is not sent.
        api.train(number = "12951", from = "KOTA")
        assertEquals("http://example.test:8787/v1/trains/12951", transport.requests.lastOrNull()?.url?.toString())
    }

    @Test
    fun boardAndBetweenQueries() = runTest {
        val transport = StubTransport(Fixtures.envelope(Fixtures.board))
        val api = TrainyAPI(baseURL = base, transport = transport)
        api.board(station = "ndls", arrivals = true, hours = 2)
        assertEquals("http://example.test:8787/v1/stations/NDLS/board?hours=2&type=arrivals", transport.requests.lastOrNull()?.url?.toString())

        transport.reply = TransportResponse(Fixtures.envelope(Fixtures.between), 200)
        val list = api.trainsBetween(from = "ndls", to = "mmct", date = "2026-12-15")
        assertEquals(3, list.size)
        assertEquals("http://example.test:8787/v1/trains/between?date=2026-12-15&from=NDLS&to=MMCT", transport.requests.lastOrNull()?.url?.toString())
    }

    @Test
    fun pnrIsSentAsDigitsOnly() = runTest {
        val transport = StubTransport(Fixtures.envelope(Fixtures.confirmedPNR))
        val pnr = TrainyAPI(baseURL = base, transport = transport).pnr("852 463 1907")
        assertEquals(1, pnr.passengers.size)
        assertEquals("/v1/pnr/8524631907", transport.requests.firstOrNull()?.url?.encodedPath)
    }

    @Test
    fun mapsServerErrors() = runTest {
        val cases = listOf(
            Triple(404, """{"error":{"code":"not_found","message":"No such train."}}""", APIError.Kind.notFound),
            Triple(404, """{"error":{"code":"not_running","message":"It leaves on Mon, Fri."}}""", APIError.Kind.notRunning),
            Triple(400, """{"error":{"code":"bad_request","message":"Bad number."}}""", APIError.Kind.badRequest),
            Triple(429, """{"error":{"code":"rate_limited","message":"Monthly limit reached."}}""", APIError.Kind.rateLimited),
            Triple(502, """{"error":{"code":"upstream_unavailable","message":"Railway data is down."}}""", APIError.Kind.upstreamUnavailable),
            Triple(500, "not json", APIError.Kind.server),
            Triple(404, "", APIError.Kind.notFound),
        )
        for ((status, body, kind) in cases) {
            val api = TrainyAPI(baseURL = base, transport = StubTransport(body.toByteArray(), status = status))
            try {
                api.train(number = "99999")
                fail("Expected an error for status $status")
            } catch (error: APIError) {
                assertEquals(kind, error.kind)
                assertTrue(error.message.isNotEmpty())
            }
        }
    }

    @Test
    fun networkFailureBecomesOffline() = runTest {
        val transport = StubTransport()
        transport.failure = IOException("The Internet connection appears to be offline.")
        try {
            TrainyAPI(baseURL = base, transport = transport).health()
            fail("Expected an error")
        } catch (error: APIError) {
            assertEquals(APIError.Kind.offline, error.kind)
        }
    }

    @Test
    fun unreadableAnswerBecomesDecodingError() = runTest {
        val api = TrainyAPI(baseURL = base, transport = StubTransport("""{"data":{"nope":true}}""".toByteArray()))
        try {
            api.train(number = "12951")
            fail("Expected an error")
        } catch (error: APIError) {
            assertEquals(APIError.Kind.decoding, error.kind)
        }
    }

    @Test
    fun healthHasNoEnvelope() = runTest {
        val transport = StubTransport("""{"status":"ok","provider":"sample","budget":{"used":3,"limit":100}}""".toByteArray())
        val health = TrainyAPI(baseURL = base, transport = transport).health()
        assertEquals("sample", health.provider)
        assertEquals(3, health.budget?.used)
        assertEquals("/health", transport.requests.firstOrNull()?.url?.encodedPath)
    }

    @Test
    fun createsAShare() = runTest {
        // The backend may answer with or without the envelope; both are read.
        val trip = SharedTripDTO(trainNumber = "12951", date = "2026-12-09", fromCode = "MMCT", toCode = "NDLS")
        for (reply in listOf(Fixtures.createdShare.toByteArray(), Fixtures.envelope(Fixtures.createdShare))) {
            val transport = StubTransport(reply, status = 201)
            val api = TrainyAPI(baseURL = base, transport = transport)
            val share = api.createShare(ShareRequest(name = "Aarav Mehta", trips = listOf(trip)))
            assertEquals("K7Q2MX", share.code)
            assertEquals(43, share.key.length)
            val request = assertNotNull(transport.requests.firstOrNull())
            assertEquals("POST", request.method)
            assertEquals("application/json", request.header("Content-Type"))
            assertNull(request.header("X-Share-Key"))
            val sent = TrainyJson.decodeFromString(ShareRequest.serializer(), assertNotNull(body(request)))
            assertEquals(listOf(trip), sent.trips)
        }
    }

    @Test
    fun updatesAndDeletesAShareWithItsKey() = runTest {
        val transport = StubTransport(Fixtures.envelope(Fixtures.share))
        val api = TrainyAPI(baseURL = base, transport = transport)
        val share = api.updateShare(code = "k7q2mx", key = "secret-key", request = ShareRequest(name = "Aarav Mehta", trips = emptyList()))
        assertEquals(2, share.trips.size)
        val update = assertNotNull(transport.requests.firstOrNull())
        assertEquals("PUT", update.method)
        assertEquals("/v1/shares/K7Q2MX", update.url.encodedPath)
        assertEquals("secret-key", update.header("X-Share-Key"))

        val deleting = StubTransport(ByteArray(0), status = 204)
        TrainyAPI(baseURL = base, transport = deleting).deleteShare(code = "K7Q2MX", key = "secret-key")
        assertEquals("DELETE", deleting.requests.firstOrNull()?.method)
        assertEquals("secret-key", deleting.requests.firstOrNull()?.header("X-Share-Key"))
    }

    @Test
    fun datesWithFractionalSecondsAreRead() {
        assertEquals(TrainyAPI.parseDate("2026-12-09T17:00:00+05:30"), TrainyAPI.parseDate("2026-12-09T17:00:00.000+05:30"))
        assertEquals(TrainyAPI.parseDate("2026-12-09T17:00:00+05:30"), TrainyAPI.parseDate("2026-12-09T11:30:00Z"))
        assertNull(TrainyAPI.parseDate("yesterday"))
    }
}

class PassportTests {
    @Test
    fun allTimeStats() {
        val stats = Passport.stats(SampleData.pastTrips, year = null)
        assertEquals("ALL-TIME TRAINY PASSPORT", stats.title)
        assertEquals("12", stats.trips)
        val distance = SampleData.pastTrips.sumOf { it.distanceKm }
        assertEquals(Format.km(distance), stats.distance)
        assertEquals("Rajdhani Express", stats.topTrain)
        assertEquals("5 trips", stats.topTrainTrips)
        assertTrue(Passport.delayIsInHours(stats))
        assertTrue(stats.delayNote.startsWith("Delayed trains averaged "))
    }

    @Test
    fun oneYear() {
        val stats = Passport.stats(SampleData.pastTrips, year = 2026)
        assertEquals("2026 TRAINY PASSPORT", stats.title)
        assertEquals("6", stats.trips)
        assertEquals("Longest 2,392 km", stats.tripsNote)
        // MMCT, NDLS, HWH, SBC, RKMP, BSB, MAS
        assertEquals("7", stats.stations)
        // Maharashtra, Delhi, West Bengal, Karnataka, Madhya Pradesh, Uttar Pradesh, Tamil Nadu
        assertEquals("7", stats.states)
        assertEquals(listOf(2026, 2025, 2024), Passport.years(SampleData.pastTrips))
    }

    @Test
    fun noTrips() {
        val stats = Passport.stats(emptyList(), year = null)
        assertEquals("0", stats.trips)
        assertEquals("0 km", stats.distance)
        assertEquals("0m", stats.delayHours)
        assertFalse(Passport.delayIsInHours(stats))
        assertEquals("No delayed trains so far", stats.delayNote)
        assertEquals("–", stats.topTrain)
    }

    @Test
    fun sorting() {
        val trips = SampleData.pastTrips
        assertEquals("2026-11-23", Passport.sorted(trips, by = PastTripSort.date).firstOrNull()?.date)
        assertEquals(2845, Passport.sorted(trips, by = PastTripSort.distance).firstOrNull()?.distanceKm)
        assertEquals("Bengaluru", Passport.sorted(trips, by = PastTripSort.from).firstOrNull()?.fromCity)
        assertEquals("12002", Passport.sorted(trips, by = PastTripSort.train).firstOrNull()?.number)
    }
}

class ArrivalForecastTests {
    @Test
    fun bands() {
        val forecast = ArrivalForecast(delays = listOf(4, 0, 22, 9, 0, 31, 12, 75))
        assertEquals(8, forecast.observed)
        assertEquals(5.0 / 8, forecast.lateShare)
        // (22 + 9 + 31 + 12 + 75) / 5 = 29.8
        assertEquals(30, forecast.averageLate)
        val expected = listOf(0.375, 0.25, 0.125, 0.125, 0.125)
        assertEquals(expected, forecast.bands.map { it.share })
        assertTrue(abs(forecast.bands.sumOf { it.share } - 1) < 0.0001)
        assertEquals(7, SampleData.punctuality.forecast.observed)
    }

    @Test
    fun noRuns() {
        val forecast = ArrivalForecast(delays = emptyList())
        assertEquals(0, forecast.observed)
        assertEquals(0.0, forecast.lateShare)
        assertTrue(forecast.bands.all { it.share == 0.0 })
    }
}

class PassportInsightTests {
    @Test
    fun breakdownOfTheSampleYear() {
        val trips = SampleData.pastTrips.filter { it.date.startsWith("2026-") }
        val info = Passport.insights(trips)
        assertEquals(6, info.trips)
        assertEquals(6, info.dayTrips + info.overnight + info.multiDay)
        assertEquals(0, info.dayTrips)
        assertEquals(2, info.multiDay)
        assertEquals(6, info.perWeekday.sum())
        assertEquals(6, info.perMonth.sum())
        // 23 Nov, 14 Sep and 2 Feb 2026 are Mondays.
        assertEquals(3, info.perWeekday[1])
        assertEquals(1, info.perMonth[10])
        assertEquals(1386 + 1451 + 2392 + 707 + 759 + 1661, info.distanceKm)
        assertEquals((info.distanceKm.toDouble() / 6).rounded().toInt(), info.averageKm)
        assertEquals("12002", info.shortest?.number)
        assertEquals("12627", info.longest?.number)
        assertTrue(abs(info.aroundEarth - info.distanceKm.toDouble() / 40_075) < 0.0001)
        assertTrue(abs(info.days * 24 * 60 - info.minutes.toDouble()) < 0.001)
        assertEquals("MAS", info.stationTrail.firstOrNull())
        assertEquals("NDLS", info.stationTrail.lastOrNull())
    }

    @Test
    fun emptyPassport() {
        val info = Passport.insights(emptyList())
        assertEquals(0, info.trips)
        assertEquals(0, info.averageKm)
        assertNull(info.shortest)
        assertTrue(info.stationTrail.isEmpty())
        assertEquals("0", Passport.ratio(0.0))
    }

    @Test
    fun ratios() {
        assertEquals("0.21", Passport.ratio(0.2134))
        assertEquals("0.02", Passport.ratio(0.02))
        assertEquals("0.0021", Passport.ratio(0.0021))
        assertTrue(Passport.ratio(3.45) == "3.5" || Passport.ratio(3.45) == "3.4")
        assertEquals("12", Passport.ratio(12.4))
        assertEquals("1", Passport.ratio(1.0))
    }

    @Test
    fun machineReadableStrip() {
        val issued = Fixtures.date("2026-12-10T11:00:00+05:30")
        val lines = Passport.machineLines(name = "Shreyas Papinwar", period = "All-Time", firstTrip = "2024-12-21", home = "NDLS", issued = issued)
        assertEquals(2, lines.size)
        assertTrue(lines.all { it.length == 44 })
        // The name is shortened so the member date always fits.
        assertEquals("ALL<TIME<<SHREYAS<PA<<MEMBER21DEC24<<@TRAINY", lines[0])
        val short = Passport.machineLines(name = "Shreyas P", period = "2026", firstTrip = "2024-12-21", home = null, issued = issued)
        assertEquals("2026<<SHREYAS<P<<MEMBER21DEC24<<<<<<<@TRAINY", short[0])
        assertTrue(lines[1].startsWith("ISSUED10DEC26NDLS<"))
        assertTrue(lines[1].endsWith("TRAINY.APP"))
        // A very long name is cut, never overflows.
        val long = Passport.machineLines(name = "A".repeat(80), period = "2026", firstTrip = null, home = null, issued = issued)
        assertTrue(long.all { it.length == 44 })
    }
}

class SampleDataTests {
    @Test
    fun sampleTripsAreConsistent() {
        assertEquals(3, SampleData.trips.size)
        for (trip in SampleData.trips) {
            assertTrue(trip.isSample)
            assertEquals(1, trip.stops.count { it.state == StopState.next })
            assertEquals(trip.fromCode, trip.stops.firstOrNull()?.code)
            assertEquals(trip.toCode, trip.stops.lastOrNull()?.code)
            assertTrue(trip.route.size >= 2)
        }
        assertNotNull(SampleData.trips[0].position)
        assertEquals("12951", SampleData.tripForPNR("852 463 1907")?.number)
        assertNull(SampleData.tripForPNR("0000000000"))
    }

    @Test
    fun everyNamedSampleTrainCanBeFollowed() {
        val numbers = SampleData.trains.map { it.number }.toMutableSet()
        numbers.addAll(SampleData.results.map { it.number })
        for (code in listOf("NDLS", "MMCT")) {
            for (arrivals in listOf(false, true)) {
                numbers.addAll(SampleData.board(code, arrivals = arrivals).map { it.number })
            }
        }
        assertTrue(numbers.size > 25)
        for (number in numbers.sorted()) {
            val trip = SampleData.tripForNumber(number) ?: SampleData.generatedTrip(number = number)
            assertNotNull(trip, "train $number cannot be followed")
            assertEquals(number, trip.number)
            assertTrue(trip.isSample)
            assertTrue(trip.stops.size >= 3)
            assertEquals(trip.fromCode, trip.stops.firstOrNull()?.code)
            assertEquals(trip.toCode, trip.stops.lastOrNull()?.code)
            assertTrue(trip.route.size == trip.stops.size || SampleData.trips.any { it.id == trip.id })
            assertTrue(trip.formation.isNotEmpty())
        }
        // The hand-written trips are never replaced by generated ones.
        assertTrue(SampleData.generatedTrainNumbers.toSet().intersect(SampleData.trips.map { it.number }.toSet()).isEmpty())
        assertNull(SampleData.generatedTrip(number = "99999"))
    }

    @Test
    fun generatedTrainOnTheWay() {
        // 12952 leaves New Delhi at 16:55 every day and takes 15 h 40 min.
        val evening = Fixtures.date("2026-12-09T22:10:00+05:30")
        val train = assertNotNull(SampleData.train(number = "12952", now = evening))
        assertEquals("2026-12-09", train.date)
        assertEquals("NDLS", train.from.code)
        assertEquals("MMCT", train.to.code)
        assertEquals(listOf("NDLS", "KOTA", "RTM", "BRC", "ST", "MMCT"), train.stops.map { it.code })
        assertEquals(listOf("departed", "departed", "next", "upcoming", "upcoming", "upcoming"), train.stops.map { it.status })
        assertEquals(Fixtures.date("2026-12-09T16:55:00+05:30"), train.stops.firstOrNull()?.scheduledDeparture)
        assertEquals(Fixtures.date("2026-12-10T08:35:00+05:30"), train.stops.lastOrNull()?.scheduledArrival)
        assertEquals(2, train.stops.lastOrNull()?.day)
        assertEquals("running", train.live?.status)
        assertEquals("Between Kota Jn and Ratlam Jn", train.live?.description)

        val trip = assertNotNull(SampleData.generatedTrip(number = "12952", now = evening))
        assertEquals("12952-2026-12-09", trip.id)
        assertTrue(trip.isLive)
        assertEquals("16:55", trip.dep)
        assertEquals("08:35", trip.arr)
        assertEquals("Arrives in 10h 25m", trip.headline)
        assertEquals(listOf("RTM"), trip.stops.filter { it.state == StopState.next }.map { it.code })
        // Placed between the last and the next stop.
        val position = assertNotNull(trip.position)
        assertTrue(position.latitude in 23.33..25.18)
        assertTrue(position.longitude in 75.04..75.85)
        assertTrue(trip.progress > 0.2 && trip.progress < 0.6)
    }

    @Test
    fun generatedTrainPicksTheRightRun() {
        // Still yesterday's run in the small hours.
        val night = assertNotNull(SampleData.train(number = "12952", now = Fixtures.date("2026-12-10T03:00:00+05:30")))
        assertEquals("2026-12-09", night.date)
        assertEquals("running", night.live?.status)

        // After it has arrived, the next run is today's.
        val noon = Fixtures.date("2026-12-10T12:00:00+05:30")
        val next = assertNotNull(SampleData.train(number = "12952", now = noon))
        assertEquals("2026-12-10", next.date)
        assertNull(next.live)
        assertEquals("next", next.stops.map { it.status }.firstOrNull())
        val waiting = assertNotNull(SampleData.generatedTrip(number = "12952", now = noon))
        assertFalse(waiting.isLive)
        assertEquals("Departs in 4h 55m", waiting.headline)

        // A chosen day keeps the clock time.
        val later = assertNotNull(SampleData.train(number = "12952", date = "2026-12-20", now = noon))
        assertEquals("2026-12-20", later.date)
        assertEquals(Fixtures.date("2026-12-20T16:55:00+05:30"), later.stops.firstOrNull()?.scheduledDeparture)
        assertNull(later.live)

        // A followed run that has finished shows as arrived.
        val done = assertNotNull(SampleData.generatedTrip(number = "12952", date = "2026-12-08", now = noon))
        assertTrue(done.hasArrived)
        assertTrue(done.stops.all { it.state == StopState.departed })
    }

    @Test
    fun search() {
        assertEquals("New Delhi", SampleData.searchStations("ndls").firstOrNull()?.name)
        assertEquals(2, SampleData.searchStations("mumbai").size)
        assertEquals(listOf("12951", "12952", "12953"), SampleData.searchTrains("1295").map { it.number })
        assertEquals(2, SampleData.searchTrains("karnataka").size)
        assertEquals(SampleData.stations.size, SampleData.searchStations("").size)
    }
}

class ReportTests {
    private fun trip(
        number: String, name: String, to: String = "NDLS", date: String = "2026-01-01", minutes: Int = 600, km: Int = 1000,
        delay: Int = 0, cls: String = "3A", berth: String? = null, cancelled: Boolean? = null,
    ): PastTrip =
        PastTrip(
            number = number, name = name, fromCode = "MMCT", toCode = to, fromCity = "Mumbai", toCity = if (to == "NDLS") "New Delhi" else to,
            date = date, distanceKm = km, durationMinutes = minutes, delayMinutes = delay, classCode = cls, berthType = berth, cancelled = cancelled,
        )

    private val trips: List<PastTrip>
        get() = listOf(
            trip("12951", "Mumbai Rajdhani", date = "2026-07-08", delay = 42, berth = "LB"),
            trip("12951", "Mumbai Rajdhani", date = "2026-08-14", delay = 65, berth = "SU"),
            trip("12951", "Mumbai Rajdhani", date = "2026-09-01", delay = 3, cls = "2A", berth = "LB"),
            trip("12627", "Karnataka Express", date = "2026-11-23", minutes = 2030, delay = 211, cls = "SL", berth = "UB"),
            trip("12009", "Shatabdi Express", to = "ADI", date = "2026-03-03", minutes = 385, delay = 18, cls = "CC", berth = "WS"),
            trip("22439", "Vande Bharat Express", to = "SVDK", minutes = 480, delay = 0, cls = "CC"),
            trip("12301", "Howrah Rajdhani", cancelled = true),
        )

    @Test
    fun kinds() {
        assertEquals(TrainKind.rajdhani, TrainKind.of(name = "Mumbai Rajdhani", number = "12951"))
        assertEquals(TrainKind.vandeBharat, TrainKind.of(name = "Vande Bharat Express", number = "22439"))
        assertEquals(TrainKind.superfast, TrainKind.of(name = "Karnataka Express", number = "12627"))
        assertEquals(TrainKind.superfast, TrainKind.of(name = "Golden Temple Mail", number = "12903"))
        assertEquals(TrainKind.express, TrainKind.of(name = "Udyan Express", number = "11301"))
        assertEquals(TrainKind.local, TrainKind.of(name = "Pune Local", number = "66101"))
    }

    @Test
    fun delayReport() {
        val r = DelayReport(trips)
        assertEquals(7, r.journeys)
        assertEquals(4, r.late) // 42, 65, 211, 18; 3 minutes counts as on time
        assertEquals(57, r.latePercent)
        assertEquals(336, r.lateMinutes)
        assertEquals(84, r.averageLateMinutes)
        assertEquals("12627", r.worst?.number)
        assertEquals(listOf(2, 0, 2, 1, 1, 1), r.bands.map { it.count })
        assertEquals("Cancelled", r.bands.lastOrNull()?.label)
        assertEquals(listOf("12627", "12951", "12009"), r.mostDelayed.map { it.number })
        assertEquals(107, r.mostDelayed[1].minutes)
        assertEquals(Pair(2, 3), r.byTrain.firstOrNull { it.code == "12951" }?.let { Pair(it.late, it.total) } ?: Pair(0, 0))
        assertEquals("22439", r.byTrain.lastOrNull()?.code)
        assertEquals("ADI", r.worstStation?.code)
        assertEquals(listOf(211, 65, 42, 18), r.lateTrips.map { it.delayMinutes })
    }

    @Test
    fun emptyDelayReport() {
        val r = DelayReport(emptyList())
        assertTrue(r.journeys == 0 && r.late == 0 && r.latePercent == 0 && r.worst == null)
        assertTrue(r.bands.all { it.percent == 0 })
    }

    @Test
    fun trainStats() {
        val s = TrainStats(trips)
        assertEquals(6, s.journeys) // the cancelled trip is left out
        assertEquals("12951", s.mostRidden?.number)
        assertEquals(3, s.mostRidden?.journeys)
        assertEquals(listOf("12951"), s.regulars.map { it.number })
        assertEquals(TrainKind.rajdhani, s.kinds.firstOrNull()?.kind)
        assertEquals("50% Rajdhani", s.topKindShare)
        assertEquals("12627", s.longest?.number)
        assertEquals("12009", s.shortest?.number)
        assertEquals(2, s.classes.firstOrNull { it.name.endsWith("(CC)") }?.count)
        assertEquals(listOf(2, 0, 1, 0, 1, 1), s.berths.map { it.count })
    }

    @Test
    fun berthNames() {
        assertEquals("Side Lower", TrainStats.berth("Side Lower"))
        assertEquals("Side Lower", TrainStats.berth("sl"))
        assertEquals("Seat", TrainStats.berth("WS"))
        assertNull(TrainStats.berth("??"))
        assertNull(TrainStats.berth(null))
    }
}
