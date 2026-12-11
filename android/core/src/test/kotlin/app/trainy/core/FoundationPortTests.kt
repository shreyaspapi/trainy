package app.trainy.core

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Kotlin-only checks that the port behaves like Foundation where it had to be rebuilt. */
class FoundationPortTests {
    @Test
    fun fixturesDecode() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        assertEquals(4, train.stops.size)
        assertNull(train.stops[0].scheduledArrival)
        assertNull(train.stops[0].passing)
        assertEquals(Fixtures.date("2026-12-09T11:30:00Z"), train.stops[0].scheduledDeparture)
        assertEquals("Near Godhra", train.live?.description)
        Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        assertEquals(0.82, Fixtures.decode(PNRDTO.serializer(), Fixtures.waitlistPNR).confirmationChance)
        Fixtures.decode(PNRDTO.serializer(), Fixtures.confirmedPNR)
        Fixtures.decode(PNRDTO.serializer(), Fixtures.midRoutePNR)
        assertEquals(4, Fixtures.decode(BoardDTO.serializer(), Fixtures.board).rows.size)
        val between = Fixtures.decode(ListSerializer(BetweenDTO.serializer()), Fixtures.between)
        assertEquals("2026-12-14", between[0].startDate)
        assertNull(between[1].startDate)
        assertEquals(12.4, Fixtures.decode(PunctualityDTO.serializer(), Fixtures.punctuality).averageDelayMinutes)
        assertEquals(2, Fixtures.decode(ShareDTO.serializer(), Fixtures.share).trips.size)
        assertEquals(43, Fixtures.decode(CreatedShareDTO.serializer(), Fixtures.createdShare).key.length)
    }

    @Test
    fun datesNeedSecondsAndAnOffset() {
        assertEquals(Fixtures.date("2026-12-09T11:30:00Z"), TrainyAPI.parseDate("2026-12-09T17:00:00.250+05:30")?.minusMillis(250))
        assertNull(TrainyAPI.parseDate("2026-12-09T17:00:00"))
        assertNull(TrainyAPI.parseDate("2026-12-09T17:00+05:30"))
        assertNull(TrainyAPI.parseDate("2026-12-09"))
    }

    @Test
    fun unwrapsTheEnvelopeAndMapsErrors() = runTest {
        val stub = StubTransport(Fixtures.envelope(Fixtures.share))
        val api = TrainyAPI(URI("http://example.test:8787"), stub)
        assertEquals("K7Q2MX", api.share(code = "k7q2mx").code)
        assertEquals("/v1/shares/K7Q2MX", stub.requests[0].url.encodedPath)

        stub.reply = TransportResponse(Fixtures.runningTrain.toByteArray(), 200) // a bare payload
        api.train(number = "12951", date = "2026-12-09", from = "brc")
        assertEquals("date=2026-12-09&from=BRC", stub.requests[1].url.encodedQuery)
        api.train(number = "12951", from = "brc")
        assertNull(stub.requests[2].url.encodedQuery)

        assertEquals(APIError.Kind.notFound, TrainyAPI.error(from = ByteArray(0), status = 404).kind)
        assertEquals(APIError.Kind.server, TrainyAPI.error(from = """{"error":{"code":"odd","message":"x"}}""".toByteArray(), status = 404).kind)
        assertEquals(APIError.Kind.notRunning, TrainyAPI.error(from = """{"error":{"code":"not_running","message":"x"}}""".toByteArray(), status = 422).kind)
        assertEquals("The server answered with an error (503).", TrainyAPI.error(from = ByteArray(0), status = 503).message)

        stub.reply = TransportResponse("nope".toByteArray(), 200)
        try {
            api.share(code = "X")
        } catch (error: APIError) {
            assertEquals(APIError.Kind.decoding, error.kind)
        }
        stub.failure = java.io.IOException("down")
        try {
            api.share(code = "X")
        } catch (error: APIError) {
            assertEquals(APIError.Kind.offline, error.kind)
        }
    }

    @Test
    fun encodesLikeSwift() {
        val trip = SharedTripDTO("12951", "2026-12-09", "MMCT", "NDLS")
        assertEquals("""{"name":"A","trips":[]}""", TrainyJson.encodeToString(ShareRequest.serializer(), ShareRequest("A", emptyList())))
        val removing = TrainyJson.encodeToString(ShareRequest.serializer(), ShareRequest("A", listOf(trip), removesPassport = true))
        assertTrue(removing.endsWith(""""passport":null}"""), removing)
        assertTrue(TrainyJson.decodeFromString(ShareRequest.serializer(), removing).removesPassport)
        assertFalse(TrainyJson.decodeFromString(ShareRequest.serializer(), """{"name":"A","trips":[]}""").removesPassport)

        assertEquals(
            """{"platform":true,"delays":false,"chart":false,"arrival":false,"journey":false}""",
            TrainyJson.encodeToString(DevicePrefs.serializer(), DevicePrefs(platform = true, delays = false, chart = false, arrival = false)),
        )
        assertEquals(
            """{"trainNumber":"1","date":"d","fromCode":"A","toCode":"B","pnr":null}""",
            TrainyJson.encodeToString(DeviceTrip.serializer(), DeviceTrip("1", "d", "A", "B", null)),
        )
        val passport = SharePassportDTO(updatedAt = "u", firstTrip = null, periods = emptyList(), stationCodes = emptyList(), recent = emptyList(), hideFromLeaderboards = false)
        assertEquals(
            """{"updatedAt":"u","firstTrip":null,"periods":[],"stationCodes":[],"recent":[]}""",
            TrainyJson.encodeToString(SharePassportDTO.serializer(), passport),
        )
        assertTrue(TrainyJson.encodeToString(SharePassportDTO.serializer(), passport.copy(hideFromLeaderboards = true)).contains("\"hideFromLeaderboards\":true"))
        assertEquals("\"24h\"", TrainyJson.encodeToString(ClockStyle.serializer(), ClockStyle.twentyFour))

        val friends = (1..25).map { DeviceFriendTrip("1", "d", "A", "B", "x".repeat(50), "f$it", if (it == 1) FriendAlertLevel.none else FriendAlertLevel.basics) }
        val registration = DeviceRegistration(PushEnvironment.sandbox, DevicePrefs(false, false, false, false), emptyList(), friends)
        assertEquals(20, registration.friendTrips.size)
        assertEquals(40, registration.friendTrips[0].name.length)
        assertTrue(registration.isWorthSending)
    }

    @Test
    fun formatsLikeFoundation() {
        val date = Fixtures.date("2026-12-09T17:00:00+05:30")
        assertEquals("Wed", IST.weekday(date))
        assertEquals("Wed, 9 Dec 2026", IST.longDate(date))
        assertEquals("Wed 9 Dec", IST.shortDate(date))
        assertEquals("Dec 9, 2026", IST.monthDayYear(date))
        assertEquals("2026-12-09", IST.isoDay(Fixtures.date("2026-12-09T23:59:00+05:30")))
        assertEquals(Fixtures.date("2026-12-09T00:00:00+05:30"), IST.date(isoDay = "2026-12-09"))
        assertEquals(2026, IST.year(date))
        assertEquals(3.0, 2.5.rounded())
        assertEquals(-3.0, (-2.5).rounded())
        assertEquals("-1,234,567", Format.grouped(-1234567))
        assertEquals("852 463 1907", Format.pnr("8524631907"))
        assertEquals("Bengaluru", Format.city(fromStation = " KSR Bengaluru "))
        assertEquals("Konark", Format.shortTrainName("Konark SF Express"))
        assertEquals("AM", Format.initials("aarav  mehta khan"))
        assertEquals(Format.Countdown("10h", "22 MINUTES"), Format.countdown(minutes = 622))
        assertEquals("1d 18h", Format.span(minutes = 2520))
    }

    @Test
    fun tripLinksRoundTrip() {
        val ref = PushTripRef(trainNumber = "12951", date = "2026-12-09")
        assertEquals("trainy://train/12951/2026-12-09", ref.url.toString())
        assertEquals(ref, PushTripRef.fromUrl(ref.url))
        val odd = PushTripRef(trainNumber = "12 9?", date = "2026-12-09")
        assertEquals("trainy://train/12%209%3F/2026-12-09", odd.url.toString())
        assertEquals(odd, PushTripRef.fromUrl(odd.url))
        assertNull(PushTripRef.fromUrl(URI("https://train/1/2")))
        val payload = mapOf("trip" to mapOf("trainNumber" to "1", "date" to "d"), "friend" to mapOf("friendID" to "F"))
        assertEquals(PushTripRef("1", "d", friendID = "F"), PushTripRef.fromUserInfo(payload))
        assertEquals("00ff10", PushToken.hex(byteArrayOf(0, -1, 16)))
    }

    @Test
    fun wakeAlarmRingsOnlyOvernight() {
        val dep = Fixtures.date("2026-12-09T17:00:00+05:30")
        val arr = Fixtures.date("2026-12-10T08:32:00+05:30")
        assertEquals(Fixtures.date("2026-12-10T07:47:00+05:30"), WakeAlarm.fireDate(dep, arr, now = dep))
        assertNull(WakeAlarm.fireDate(dep, Fixtures.date("2026-12-10T12:00:00+05:30"), now = dep))
        assertNull(WakeAlarm.fireDate(Fixtures.date("2026-12-10T06:00:00+05:30"), arr, now = dep))
    }
}
