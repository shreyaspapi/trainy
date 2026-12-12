package app.trainy.core

import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

// Ported from SettingsTests.swift.

class UnitsTests {
    private val fivePM = Fixtures.date("2026-12-09T17:00:00+05:30")
    private val justAfterMidnight = Fixtures.date("2026-12-10T00:25:00+05:30")

    @Test
    fun formatsTimesBothWays() {
        assertEquals("17:00", IST.time(fivePM, clock = ClockStyle.twentyFour))
        assertEquals("5:00 pm", IST.time(fivePM, clock = ClockStyle.twelve))
        assertEquals("00:25", IST.time(justAfterMidnight, clock = ClockStyle.twentyFour))
        assertEquals("12:25 am", IST.time(justAfterMidnight, clock = ClockStyle.twelve))
        assertEquals("12:05 pm", IST.time(Fixtures.date("2026-12-10T12:05:00+05:30"), clock = ClockStyle.twelve))
    }

    @Test
    fun formatsDistancesAndSpeedsBothWays() {
        assertEquals("1,386 km", Format.distance(km = 1386, unit = DistanceUnit.km))
        assertEquals("861 mi", Format.distance(km = 1386, unit = DistanceUnit.miles))
        assertEquals("0 mi", Format.distance(km = 0, unit = DistanceUnit.miles))
        assertEquals("118 km/h", Format.speed(kmh = 118.0, unit = DistanceUnit.km))
        assertEquals("73 mph", Format.speed(kmh = 118.0, unit = DistanceUnit.miles))
    }

    @Test
    fun defaultsTo24HourAndKm() {
        assertEquals(DisplayUnits(clock = ClockStyle.twentyFour, distance = DistanceUnit.km), DisplayUnits.standard)
        assertEquals("24-hour · km", DisplayUnits.standard.summary)
        assertEquals("12-hour · miles", DisplayUnits(clock = ClockStyle.twelve, distance = DistanceUnit.miles).summary)
    }

    @Test
    fun keepsTheChoiceInUserDefaults() {
        val defaults = InMemoryKeyValueStore()
        assertEquals(DisplayUnits.standard, DisplayUnits.read(from = defaults))
        DisplayUnits(clock = ClockStyle.twelve, distance = DistanceUnit.miles).write(to = defaults)
        assertEquals(DisplayUnits(clock = ClockStyle.twelve, distance = DistanceUnit.miles), DisplayUnits.read(from = defaults))
        defaults.set("furlongs", forKey = DisplayUnits.distanceKey)
        assertEquals(DistanceUnit.km, DisplayUnits.read(from = defaults).distance)
    }

    @Test
    fun tripRowsFollowTheChoice() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.confirmedPNR)
        val now = Fixtures.date("2026-12-09T22:10:00+05:30")

        val metric = DisplayUnits.withScoped(DisplayUnits.standard) { TripBuilder.trip(train = train, pnr = pnr, now = now) }
        assertEquals("17:00", metric.dep)
        assertEquals("1,386 km", metric.distance)
        assertEquals("118 km/h", metric.speed)
        assertEquals("17:00", metric.stops.firstOrNull()?.time)

        val imperial = DisplayUnits.withScoped(DisplayUnits(clock = ClockStyle.twelve, distance = DistanceUnit.miles)) {
            TripBuilder.trip(train = train, pnr = pnr, now = now)
        }
        assertEquals("5:00 pm", imperial.dep)
        assertEquals("8:32 am", imperial.arr)
        assertEquals("861 mi", imperial.distance)
        assertEquals("73 mph", imperial.speed)
        assertEquals("5:00 pm", imperial.stops.firstOrNull()?.time)
    }
}

class CalendarPlanTests {
    @Test
    fun titleAndNotes() {
        assertEquals(
            "12951 Mumbai Rajdhani · MMCT to NDLS",
            CalendarPlan.title(number = "12951", name = "Mumbai Rajdhani", fromCode = "MMCT", toCode = "NDLS"),
        )
        val full = CalendarPlan.notes(
            fromStation = "Mumbai Central", toStation = "New Delhi", pnr = "852 463 1907", coach = "B4", berth = 23, berthType = "Side Lower",
        )
        assertEquals(
            """
            Mumbai Central to New Delhi
            PNR 852 463 1907
            Coach B4, Berth 23 (Side Lower)
            Timetable times when this was added. Open Trainy for live running.
            """.trimIndent(),
            full,
        )
        val bare = CalendarPlan.notes(fromStation = "New Delhi", toStation = "KSR Bengaluru", pnr = "", coach = null, berth = null, berthType = null)
        assertEquals("New Delhi to KSR Bengaluru\nTimetable times when this was added. Open Trainy for live running.", bare)
    }

    @Test
    fun draftUsesTheTimetableForTheTravellersOwnStops() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.upcomingTrain)
        val now = Fixtures.date("2026-12-16T10:00:00+05:30")
        val trip = TripBuilder.trip(train = train, pnr = null, now = now)
        val draft = assertNotNull(CalendarPlan.draft(trip = trip, train = train))
        assertEquals("12628-2026-12-18", draft.tripID)
        assertEquals("12628 Karnataka Express · NDLS to SBC", draft.title)
        assertEquals(Fixtures.date("2026-12-18T20:20:00+05:30"), draft.start)
        assertEquals(Fixtures.date("2026-12-20T13:40:00+05:30"), draft.end)
        assertEquals("New Delhi", draft.location)
        assertEquals("trainy://train/12628/2026-12-18", draft.url.toString())
    }

    @Test
    fun draftKeepsScheduledTimesWhenRunningLate() {
        val train = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        val pnr = Fixtures.decode(PNRDTO.serializer(), Fixtures.confirmedPNR)
        val trip = TripBuilder.trip(train = train, pnr = pnr, now = Fixtures.date("2026-12-09T12:00:00+05:30"))
        val draft = assertNotNull(CalendarPlan.draft(trip = trip, train = train))
        assertEquals(Fixtures.date("2026-12-09T17:00:00+05:30"), draft.start)
        assertEquals(Fixtures.date("2026-12-10T08:32:00+05:30"), draft.end)
        assertTrue(draft.notes.contains("PNR 852 463 1907"))
        assertTrue(draft.notes.contains("Coach B4, Berth 23 (Side Lower)"))
    }

    @Test
    fun addsOnlyTrainsNotYetLeftAndNotAddedBefore() {
        val now = Fixtures.date("2026-12-10T09:00:00+05:30")
        fun draft(id: String, hoursFromNow: Double): CalendarEventDraft =
            CalendarEventDraft(
                tripID = id, title = id, start = now.addingTimeInterval(hoursFromNow * 3600),
                end = now.addingTimeInterval((hoursFromNow + 5) * 3600), location = "", notes = "",
                url = URI("trainy://train/1/2"),
            )
        val drafts = listOf(
            draft("12951-2026-12-09", hoursFromNow = -16.0), // already left
            draft("12628-2026-12-18", hoursFromNow = 200.0), // added before
            draft("12302-2026-12-11", hoursFromNow = 30.0),
            draft("12302-2026-12-11", hoursFromNow = 30.0), // the same train twice
        )
        val pending = CalendarPlan.pending(drafts, added = setOf("12628-2026-12-18"), now = now)
        assertEquals(listOf("12302-2026-12-11"), pending.map { it.tripID })
    }

    @Test
    fun forgetsTripsLongPast() {
        val added = setOf("12951-2026-12-09", "12628-2026-08-01", "odd")
        assertEquals(setOf("12951-2026-12-09", "odd"), CalendarPlan.prune(added, today = "2026-12-10"))
    }
}

class TicketTextTests {
    @Test
    fun readsAnIRCTCSMS() {
        val sms = "PNR:8524631907,TRN:12951,DOJ:09-12-26,3A,MMCT-NDLS,Dep:17:00,\nAarav,B4 23,\nFare:3085,SC+PG:35.4\nCustomer care 14646"
        assertEquals(listOf("8524631907"), TicketText.pnrs(sms))
    }

    @Test
    fun readsAnEmailWithGroupedDigitsAndAPhoneNumber() {
        val email = """
            Booking confirmed. PNR No. : 852 463 1907
            Train No./Name: 12951 / MUMBAI RAJDHANI
            Contact: 9834547140
        """.trimIndent()
        assertEquals(listOf("8524631907"), TicketText.pnrs(email))
    }

    @Test
    fun findsSeveralBookingsOnceEach() {
        val text = "PNR 8524631907 confirmed. PNR-6312084475 waitlisted. Again: pnr 8524631907"
        assertEquals(listOf("8524631907", "6312084475"), TicketText.pnrs(text))
    }

    @Test
    fun withoutTheWordPNRTakesStandaloneTenDigitNumbersButNotPhones() {
        val text = "Your booking 2457719036 for 18 Dec. Mob: 9834547140. Ref 123456789012."
        assertEquals(listOf("2457719036"), TicketText.pnrs(text))
    }

    @Test
    fun ignoresNumbersOfTheWrongLength() {
        assertTrue(TicketText.pnrs("PNR 85246319").isEmpty())
        assertTrue(TicketText.pnrs("PNR 852463190712").isEmpty())
        assertTrue(TicketText.pnrs("Nothing to see here").isEmpty())
        // "PNR" inside another word is not the label.
        assertEquals(listOf("2457719036"), TicketText.pnrs("XPNR 12345 and 2457719036"))
    }
}
