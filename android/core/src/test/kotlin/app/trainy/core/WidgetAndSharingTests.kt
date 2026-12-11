package app.trainy.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WidgetLinesTests {
    companion object {
        val info = TrainActivityAttributes(
            trainNumber = "12951", trainName = "Mumbai Rajdhani", date = "2026-12-09",
            fromCode = "MMCT", toCode = "NDLS", fromName = "Mumbai Central", toName = "New Delhi",
        )

        /** 17:00 IST on 9 Dec 2026. */
        val departure: Instant = IST.date(isoDay = "2026-12-09")!!.addingTimeInterval(17.0 * 3600)
        val arrival: Instant = departure.addingTimeInterval((15.0 * 60 + 32) * 60)

        fun state(
            status: TrainLiveState.Status, next: String? = "Ratlam Jn", nextAt: Instant? = null, delay: Int = 0,
            platform: String? = "3", progress: Double = 0.4,
        ): TrainLiveState = TrainLiveState(
            status = status, delayMinutes = delay, nextStopName = next,
            nextStopArrival = (nextAt ?: departure.addingTimeInterval(7.0 * 3600 + 25 * 60)).timeIntervalSince1970,
            destinationArrival = arrival.timeIntervalSince1970, platform = platform, progress = progress, updatedAt = 0.0,
        )
    }

    @Test
    fun runningTrainReadsLikeTheDepartureBoard() {
        val now = arrivalMinus(minutes = 10 * 60 + 22)
        val lines = WidgetLines(info = info, state = state(TrainLiveState.Status.running), departure = departure.timeIntervalSince1970, now = now)
        assertEquals(WidgetLines.Phase.running, lines.phase)
        assertEquals("On time", lines.status)
        assertEquals("Arrives in", lines.countdownLabel)
        assertEquals("10h 22m", lines.countdown)
        assertEquals("Left 17:00", lines.departureLine)
        assertEquals("Arrives 08:32", lines.arrivalLine)
        assertEquals("Next stop", lines.stopLabel)
        assertEquals("Ratlam Jn 00:25", lines.stop)
        assertEquals("Next Ratlam Jn 00:25", lines.nextLine)
        assertEquals("Platform 3 · in 10h 22m", lines.platformLine)
        assertEquals(0.4, lines.progress)
    }

    @Test
    fun nextStopThatIsYoursShowsJustItsName() {
        val state = state(TrainLiveState.Status.running, next = "New Delhi", nextAt = arrival, progress = 0.97)
        val lines = WidgetLines(info = info, state = state, departure = null, now = arrivalMinus(minutes = 14))
        assertEquals("New Delhi", lines.stop)
        assertEquals("14m", lines.countdown)
        assertEquals("", lines.departureLine)
        assertEquals("Next New Delhi", lines.nextLine)
    }

    @Test
    fun beforeDepartureCountsToLeaving() {
        val now = departure.addingTimeInterval(-(42.0 * 3600))
        val state = state(TrainLiveState.Status.upcoming, next = "Mumbai Central", nextAt = departure, platform = "5", progress = 0.0)
        val lines = WidgetLines(info = info, state = state, departure = departure.timeIntervalSince1970, now = now)
        assertEquals(WidgetLines.Phase.upcoming, lines.phase)
        assertEquals("Leaves in", lines.countdownLabel)
        assertEquals("1d 18h", lines.countdown)
        assertEquals("Leaves 17:00", lines.departureLine)
        assertEquals("Boarding", lines.stopLabel)
        assertEquals("Mumbai Central", lines.stop)
        assertEquals("Platform 5 · in 1d 18h", lines.platformLine)
    }

    @Test
    fun anOldReadingAfterDepartureCountsAsOnTheWay() {
        val now = departure.addingTimeInterval(3600.0)
        val state = state(TrainLiveState.Status.upcoming, next = "Mumbai Central", nextAt = departure, progress = 0.0)
        val lines = WidgetLines(info = info, state = state, departure = departure.timeIntervalSince1970, now = now)
        assertEquals(WidgetLines.Phase.running, lines.phase)
        assertEquals("Arrives in", lines.countdownLabel)
        assertEquals("New Delhi", lines.stop)
        assertEquals(0.0, lines.progress)
    }

    @Test
    fun arrivedAndCancelled() {
        val after = arrival.addingTimeInterval(600.0)
        val arrived = WidgetLines(info = info, state = state(TrainLiveState.Status.arrived, progress = 1.0), departure = null, now = after)
        assertEquals("Arrived", arrived.status)
        assertEquals("–", arrived.countdown)
        assertEquals("Arrived 08:32", arrived.arrivalLine)
        assertEquals("Platform 3 · Arrived", arrived.platformLine)
        assertEquals(1.0, arrived.progress)

        val cancelled = WidgetLines(info = info, state = state(TrainLiveState.Status.cancelled, platform = null), departure = null, now = after)
        assertEquals("Cancelled", cancelled.status)
        assertEquals("Not running", cancelled.arrivalLine)
        assertEquals("Cancelled", cancelled.platformLine)
    }

    @Test
    fun dueNowSaysSo() {
        val lines = WidgetLines(info = info, state = state(TrainLiveState.Status.running, platform = null), departure = null, now = arrival.addingTimeInterval(20.0))
        assertEquals("Now", lines.countdown)
        assertEquals("Arriving now", lines.platformLine)
    }

    private fun arrivalMinus(minutes: Int): Instant = arrival.addingTimeInterval(-minutes.toDouble() * 60)
}

class WidgetSnapshotListTests {
    companion object {
        fun train(number: String, departure: Double, arrival: Double, status: TrainLiveState.Status): WidgetTrain =
            WidgetTrain(
                info = TrainActivityAttributes(trainNumber = number, trainName = "T", date = "2026-12-09", fromCode = "A", toCode = "B", fromName = "A", toName = "B"),
                departure = departure,
                state = TrainLiveState(
                    status = status, delayMinutes = 0, nextStopName = null, nextStopArrival = null,
                    destinationArrival = arrival, platform = null, progress = 0.0, updatedAt = 0.0,
                ),
            )
    }

    @Test
    fun laterTrainsLeaveOutTheOneShownAndFinishedOnes() {
        val now = 1_000_000.0
        val snapshot = WidgetSnapshot(trains = listOf(
            train("12302", departure = now + 42 * 3600, arrival = now + 59 * 3600, status = TrainLiveState.Status.upcoming),
            train("12951", departure = now - 3600, arrival = now + 10 * 3600, status = TrainLiveState.Status.running),
            train("12628", departure = now + 9 * 86400, arrival = now + 10 * 86400, status = TrainLiveState.Status.upcoming),
            train("11111", departure = now - 86400, arrival = now - 50000, status = TrainLiveState.Status.arrived),
        ), writtenAt = now)
        val date = instantSince1970(now)
        assertEquals("12951", snapshot.current(at = date)?.info?.trainNumber)
        assertEquals(listOf("12951", "12302", "12628"), snapshot.remaining(at = date).map { it.info.trainNumber })
        assertEquals(listOf("12302", "12628"), snapshot.later(at = date, limit = 2).map { it.info.trainNumber })
        assertEquals(listOf("12302"), snapshot.later(at = date, limit = 1).map { it.info.trainNumber })
    }

    @Test
    fun timelineRedrawsEveryMinuteAtFirst() {
        val now = instantSince1970(1_000_030.0)
        val event = now.timeIntervalSince1970 + 7 * 3600 + 17
        val dates = WidgetSnapshot.timelineDates(from = now, events = listOf(event, now.timeIntervalSince1970 - 5, now.timeIntervalSince1970 + 13 * 3600))
        assertEquals(now, dates.first())
        assertEquals(1_000_020.0 + 60, dates[1].timeIntervalSince1970)
        assertTrue(dates.contains(instantSince1970(event)))
        assertFalse(dates.contains(instantSince1970(now.timeIntervalSince1970 + 13 * 3600)))
        assertEquals(dates.sorted(), dates)
        assertTrue(dates.size < 160)
    }

    @Test
    fun oldSnapshotsWithoutABookingStillDecode() {
        val json = """
        {"trains":[{"info":{"trainNumber":"12951","trainName":"Mumbai Rajdhani","date":"2026-12-09","fromCode":"MMCT","toCode":"NDLS","fromName":"Mumbai Central","toName":"New Delhi"},
        "departure":1797000000,"state":{"status":"upcoming","delayMinutes":0,"destinationArrival":1797050000,"progress":0,"updatedAt":0}}],"writtenAt":1797000000}
        """.trimIndent()
        val snapshot = TrainyJson.decodeFromString(WidgetSnapshot.serializer(), json)
        assertNull(snapshot.trains.firstOrNull()?.booking)
        assertNull(snapshot.trains.firstOrNull()?.info?.departure)
    }
}

class PassportSharingTests {
    companion object {
        val summary = SharePassportDTO(
            updatedAt = "2026-11-23T00:00:00+05:30",
            firstTrip = "2025-03-03",
            periods = listOf(
                PassportPeriodDTO(key = "all", trips = 24, distanceKm = 18420.0, minutes = 19000, stations = 41, states = 14, overnight = 6, delayedTrips = 5, delayMinutes = 472, knownDelays = 7),
                PassportPeriodDTO(key = "2026", trips = 20, distanceKm = 15000.0, minutes = 15000, stations = 30, states = 10, overnight = 5, delayedTrips = 4, delayMinutes = 300, knownDelays = 6),
            ),
            stationCodes = listOf("MMCT", "NDLS"),
            recent = listOf(PassportRecentDTO(month = "2026-11", trainNumber = "12951", trainName = "Mumbai Rajdhani", fromCode = "MMCT", toCode = "NDLS", delayMinutes = 19, cancelled = false)),
        )
    }

    @Test
    fun everythingByDefault() {
        assertEquals(summary, PassportSharing.standard.applied(to = summary))
        assertEquals("Friends", PassportSharing.standard.summary)
    }

    @Test
    fun onlyMeSendsNothing() {
        val sharing = PassportSharing(audience = PassportSharing.Audience.onlyMe)
        assertNull(sharing.applied(to = summary))
        assertEquals("Only me", sharing.summary)
        assertNull(PassportSharing(stats = false, pastTrips = false).applied(to = summary))
    }

    @Test
    fun eachPartCanBeLeftOut() {
        val noDelays = PassportSharing(delays = false).applied(to = summary)!!
        assertTrue(noDelays.periods.all { it.delayMinutes == 0 && it.delayedTrips == 0 && it.knownDelays == 0 })
        assertEquals(18420.0, noDelays.periods.firstOrNull()?.distanceKm)
        assertNull(noDelays.recent.firstOrNull()?.delayMinutes)

        val noTrips = PassportSharing(pastTrips = false).applied(to = summary)!!
        assertTrue(noTrips.recent.isEmpty())
        assertEquals(2, noTrips.periods.size)

        val noStats = PassportSharing(stats = false).applied(to = summary)!!
        assertTrue(noStats.periods.isEmpty())
        assertTrue(noStats.stationCodes.isEmpty())
        assertNull(noStats.firstTrip)
        assertEquals(1, noStats.recent.size)

        val offBoard = PassportSharing(leaderboard = false).applied(to = summary)!!
        assertEquals(true, offBoard.hideFromLeaderboards)
    }

    @Test
    fun leaderboardFlagIsSentOnlyWhenSet() {
        val plain = TrainyJson.encodeToJsonElement(SharePassportDTO.serializer(), summary).jsonObject
        assertNull(plain["hideFromLeaderboards"])
        val hidden = summary.copy(hideFromLeaderboards = true)
        val flagged = TrainyJson.encodeToJsonElement(SharePassportDTO.serializer(), hidden).jsonObject
        assertEquals(true, flagged["hideFromLeaderboards"]?.jsonPrimitive?.booleanOrNull)
    }

    @Test
    fun onlyMeRemovesThePassportOnTheServer() {
        val request = ShareRequest(name = "Shreyas", trips = emptyList(), passport = null, removesPassport = true)
        val data = TrainyJson.encodeToString(ShareRequest.serializer(), request)
        val obj = TrainyJson.parseToJsonElement(data).jsonObject
        assertTrue(obj.containsKey("passport"))
        assertEquals(JsonNull, obj["passport"])
        // Kept on the phone as the last request sent, and read back the same.
        assertEquals(request, TrainyJson.decodeFromString(ShareRequest.serializer(), data))

        val keep = TrainyJson.parseToJsonElement(TrainyJson.encodeToString(ShareRequest.serializer(), ShareRequest(name = "Shreyas", trips = emptyList()))).jsonObject
        assertFalse(keep.containsKey("passport"))
        val full = ShareRequest(name = "Shreyas", trips = emptyList(), passport = summary)
        assertEquals(full, TrainyJson.decodeFromString(ShareRequest.serializer(), TrainyJson.encodeToString(ShareRequest.serializer(), full)))
    }
}

class PassportLeaderboardTests {
    companion object {
        fun passport(km: Double, trips: Int, year: Int = 2026): SharePassportDTO = SharePassportDTO(
            updatedAt = "2026-11-23T00:00:00+05:30", firstTrip = "2026-01-01",
            periods = listOf(
                PassportPeriodDTO(key = "all", trips = trips + 3, distanceKm = km + 1000, minutes = 0, stations = 0, states = 0, overnight = 0, delayedTrips = 0, delayMinutes = 0, knownDelays = 0),
                PassportPeriodDTO(key = year.toString(), trips = trips, distanceKm = km, minutes = 0, stations = 0, states = 0, overnight = 0, delayedTrips = 0, delayMinutes = 0, knownDelays = 0),
            ),
            stationCodes = emptyList(), recent = emptyList(),
        )

        val me = PassportPeriodDTO(key = "2026", trips = 24, distanceKm = 18420.0, minutes = 0, stations = 0, states = 0, overnight = 0, delayedTrips = 0, delayMinutes = 0, knownDelays = 0)
    }

    @Test
    fun rankedByDistanceWithYouAmongThem() {
        val rows = PassportLeaderboard.rows(me = me, friends = listOf(
            PassportLeaderboard.Friend(id = "PN", name = "Priya Nair", passport = passport(9870.0, trips = 14)),
            PassportLeaderboard.Friend(id = "AM", name = "Aarav Mehta", passport = passport(21300.0, trips = 31)),
            PassportLeaderboard.Friend(id = "RG", name = "Rohan Gupta", passport = passport(4150.0, trips = 6)),
        ), year = 2026)
        assertEquals(listOf("Aarav", "You", "Priya", "Rohan"), rows.map { it.name })
        assertEquals(listOf(1, 2, 3, 4), rows.map { it.rank })
        assertEquals(1.0, rows[0].share)
        assertTrue(abs(rows[1].share - 18420.0 / 21300.0) < 0.0001)
        assertTrue(rows[1].isMe)
        assertEquals("14 trips", rows[2].tripsText)
    }

    @Test
    fun friendsWithoutAPassportAreLeftOut() {
        val hidden = passport(30000.0, trips = 40).copy(hideFromLeaderboards = true)
        val statsOff = passport(1.0, trips = 1).copy(periods = emptyList())
        val rows = PassportLeaderboard.rows(me = null, friends = listOf(
            PassportLeaderboard.Friend(id = "A", name = "A", passport = null),
            PassportLeaderboard.Friend(id = "B", name = "B", passport = hidden),
            PassportLeaderboard.Friend(id = "C", name = "C", passport = statsOff),
        ), year = 2026)
        assertTrue(rows.isEmpty())
    }

    @Test
    fun aQuietYearCountsAsZero() {
        val rows = PassportLeaderboard.rows(me = null, friends = listOf(
            PassportLeaderboard.Friend(id = "AM", name = "Aarav", passport = passport(500.0, trips = 1, year = 2025)),
        ), year = 2026)
        assertEquals(2, rows.size)
        assertTrue(rows.all { it.distanceKm == 0.0 && it.share == 0.0 })
        assertEquals(true, rows.firstOrNull()?.isMe)
    }
}
