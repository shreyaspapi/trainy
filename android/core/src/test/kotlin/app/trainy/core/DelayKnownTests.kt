package app.trainy.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DelayKnownTests {
    private fun past(number: String, delay: Int, unknown: Boolean? = null, cancelled: Boolean? = null): PastTrip =
        PastTrip(
            number = number, name = "Test Exp", fromCode = "CSMT", toCode = "AWB", fromCity = "Mumbai", toCity = "Sambhajinagar",
            date = "2026-12-0${number.takeLast(1)}", distanceKm = 375, durationMinutes = 420, delayMinutes = delay, classCode = "CC",
            cancelled = cancelled, delayUnknown = unknown,
        )

    /**
     * The running fixture with its live part taken out: what the provider
     * sends for a run that is already over.
     */
    private fun timetableOnly(): TrainDTO {
        val json = TrainyJson.parseToJsonElement(Fixtures.runningTrain).jsonObject
        val trimmed = JsonObject(json.filterKeys { it != "live" })
        return Fixtures.decode(TrainDTO.serializer(), trimmed.toString())
    }

    @Test
    fun aRunWithoutALiveReadingHasAnUnknownDelay() {
        val trip = TripBuilder.pastTrip(train = timetableOnly(), pnr = null, now = Fixtures.date("2026-12-11T10:00:00+05:30"))
        assertEquals(true, trip.delayUnknown)
        assertEquals(0, trip.delayMinutes)
    }

    @Test
    fun theLastDelaySeenLiveIsUsedWhenTheFinalReadingHasNone() {
        val trip = TripBuilder.pastTrip(train = timetableOnly(), pnr = null, now = Fixtures.date("2026-12-11T10:00:00+05:30"), seenDelay = 75)
        assertNull(trip.delayUnknown)
        assertEquals(75, trip.delayMinutes)
    }

    @Test
    fun arrivalDelayNeedsALiveReading() {
        assertNull(TripBuilder.arrivalDelay(train = timetableOnly(), toCode = "NDLS"))
        val running = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        assertEquals(0, TripBuilder.arrivalDelay(train = running, toCode = "NDLS"))
        assertEquals(2, TripBuilder.arrivalDelay(train = running, toCode = "RTM"))
    }

    @Test
    fun aTimetableOnlyReadingAfterArrivalTimeCountsAsArrived() {
        // The provider drops the live part once the run is over; the train must still reach the Passport.
        val trip = TripBuilder.trip(train = timetableOnly(), pnr = null, now = Fixtures.date("2026-12-10T12:00:00+05:30"))
        assertTrue(trip.hasArrived)
    }

    @Test
    fun aRunSeenLiveKeepsItsDelay() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val trip = TripBuilder.pastTrip(train = train, pnr = null, now = Fixtures.date("2026-12-11T10:00:00+05:30"))
        assertNull(trip.delayUnknown)
    }

    @Test
    fun unknownDelaysAreLeftOutOfTheReport() {
        val report = DelayReport(listOf(past("11", delay = 90), past("12", delay = 0, unknown = true), past("13", delay = 0)))
        assertEquals(2, report.journeys)
        assertEquals(1, report.unknown)
        assertEquals(1, report.late)
        assertEquals(50, report.latePercent)
        assertEquals(1, report.bands.firstOrNull { it.label == "On Time" }?.count)
    }

    @Test
    fun aReportOfOnlyUnknownDelaysHasNoJourneys() {
        val report = DelayReport(listOf(past("11", delay = 0, unknown = true)))
        assertEquals(0, report.journeys)
        assertEquals(1, report.unknown)
        assertEquals(0, report.latePercent)
    }

    @Test
    fun cancelledTripsStillCount() {
        val report = DelayReport(listOf(past("11", delay = 0, unknown = true, cancelled = true), past("12", delay = 20)))
        assertEquals(2, report.journeys)
        assertEquals(0, report.unknown)
        assertEquals(1, report.bands.lastOrNull()?.count)
    }

    @Test
    fun passportDelayLeavesUnknownTripsOut() {
        val stats = Passport.stats(listOf(past("11", delay = 45, unknown = true), past("12", delay = 30)), year = null)
        assertEquals("30m", stats.delayHours)
    }

    @Test
    fun oldSavedTripsWithoutTheFieldStillDecode() {
        val json = """
        {"number":"12071","name":"Jan Shatabdi","fromCode":"CSMT","toCode":"AWB","fromCity":"Mumbai","toCity":"Sambhajinagar",
         "date":"2026-12-01","distanceKm":375,"durationMinutes":400,"delayMinutes":0,"classCode":"CC"}
        """
        val trip = TrainyJson.decodeFromString(PastTrip.serializer(), json)
        assertNull(trip.delayUnknown)
    }
}
