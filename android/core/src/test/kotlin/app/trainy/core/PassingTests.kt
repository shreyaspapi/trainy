package app.trainy.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Stations the train runs through without stopping. */
class PassingTests {
    companion object {
        /** The running 12951 with three stations without a stop between Vadodara and Ratlam. */
        val json = Fixtures.runningTrain.replace(
            "\"platform\": \"1\", \"status\": \"departed\" }",
            """
            "platform": "1", "status": "departed",
              "passing": [
                { "code": "GDA", "name": "Godhra Jn", "lat": 22.78, "lon": 73.61, "distanceKm": 466,
                  "scheduledPass": "2026-12-09T22:02:00+05:30", "expectedPass": "2026-12-09T22:04:00+05:30", "status": "passed" },
                { "code": "DHD", "name": "Dahod", "lat": null, "lon": null, "distanceKm": 540,
                  "scheduledPass": "2026-12-09T22:59:00+05:30", "expectedPass": "2026-12-09T23:01:00+05:30", "status": "next" },
                { "code": "MGN", "name": "Meghnagar", "lat": null, "lon": null, "distanceKm": 567,
                  "scheduledPass": "2026-12-09T23:19:00+05:30", "expectedPass": null, "status": "upcoming" }
              ] }
            """.trimIndent(),
        )
    }

    private val now = Fixtures.date("2026-12-09T22:10:00+05:30")

    private fun train(): TrainDTO = Fixtures.decode(TrainDTO.serializer(), json)

    @Test
    fun decodesThemAndToleratesServersWithout() {
        val passing = assertNotNull(train().stops[1].passing)
        assertEquals(listOf("GDA", "DHD", "MGN"), passing.map { it.code })
        assertEquals(22.78, passing[0].lat)
        assertEquals(Fixtures.date("2026-12-09T23:01:00+05:30"), passing[1].expectedPass)
        assertNull(passing[2].expectedPass)

        // The fixture without the field, as older servers send it.
        val old = Fixtures.decode(TrainDTO.serializer(), Fixtures.runningTrain)
        assertTrue(old.stops.all { it.passing == null })
        val stops = TripBuilder.trip(train = old, pnr = null, now = now).stops
        assertTrue(stops.all { it.passing.isEmpty() })
    }

    @Test
    fun showsThemUnderTheStopBefore() {
        val trip = TripBuilder.trip(train = train(), pnr = null, now = now)
        val passing = trip.stops[1].passing
        assertEquals(listOf("Godhra Jn", "Dahod", "Meghnagar"), passing.map { it.name })
        // Expected time when there is one, else the scheduled one.
        assertEquals(listOf("22:04", "23:01", "23:19"), passing.map { it.time })
        assertEquals(listOf(466, 540, 567), passing.map { it.km })
        assertEquals(listOf(PassingState.passed, PassingState.next, PassingState.upcoming), passing.map { it.state })
        // The stops themselves are unchanged.
        assertEquals(listOf(StopState.departed, StopState.departed, StopState.next, StopState.upcoming), trip.stops.map { it.state })
        assertEquals("RTM", trip.nextStop?.code)
    }

    @Test
    fun nextStationLineWhileBetweenTwoStops() {
        val trip = TripBuilder.trip(train = train(), pnr = null, now = now)
        assertEquals("DHD", trip.nextPassingStation?.code)
        assertEquals("Next station: Dahod · 23:01", trip.nextStationText)
        // The halt keeps its own line.
        assertEquals("Next Ratlam Jn 00:27", trip.nextText)

        // A late train stays where the server put it, even after Dahod's time has gone by.
        val later = TripBuilder.trip(train = train(), pnr = null, now = Fixtures.date("2026-12-09T23:05:00+05:30"))
        assertEquals(listOf(PassingState.passed, PassingState.next, PassingState.upcoming), later.stops[1].passing.map { it.state })
        assertEquals("Next station: Dahod · 23:01", later.nextStationText)
    }

    @Test
    fun clockMovesOnOnlyWithoutAServerPosition() {
        val unplaced = Fixtures.decode(
            TrainDTO.serializer(),
            json.replace(
                "\"expectedPass\": \"2026-12-09T23:01:00+05:30\", \"status\": \"next\"",
                "\"expectedPass\": \"2026-12-09T23:01:00+05:30\", \"status\": \"upcoming\"",
            ),
        )
        // Once Dahod's time has come, Meghnagar is next.
        val later = TripBuilder.trip(train = unplaced, pnr = null, now = Fixtures.date("2026-12-09T23:05:00+05:30"))
        assertEquals(listOf(PassingState.passed, PassingState.passed, PassingState.next), later.stops[1].passing.map { it.state })
        assertEquals("Next station: Meghnagar · 23:19", later.nextStationText)

        // Past them all, the next station is the stop: no extra line.
        val past = TripBuilder.trip(train = unplaced, pnr = null, now = Fixtures.date("2026-12-09T23:40:00+05:30"))
        assertNull(past.nextPassingStation)
        assertEquals("", past.nextStationText)
    }

    @Test
    fun noNextStationLineWhenNotTravelling() {
        val arrived = Fixtures.decode(TrainDTO.serializer(), json.replace("\"running\"", "\"arrived\""))
        val trip = TripBuilder.trip(train = arrived, pnr = null, now = Fixtures.date("2026-12-10T09:00:00+05:30"))
        assertFalse(trip.isLive)
        assertEquals("", trip.nextStationText)
    }

    @Test
    fun statesFollowTheLeg() {
        val stations = listOf(
            PassingDTO(code = "A", name = "A", expectedPass = Fixtures.date("2026-12-09T22:00:00+05:30"), status = "upcoming"),
            PassingDTO(code = "B", name = "B", scheduledPass = Fixtures.date("2026-12-09T22:30:00+05:30"), status = "next"),
            PassingDTO(code = "C", name = "C", status = "upcoming"),
        )
        val passed = PassingState.passed
        val next = PassingState.next
        val upcoming = PassingState.upcoming
        // Behind the train: all passed. Ahead of it: all upcoming, whatever the server said.
        assertEquals(listOf(passed, passed, passed), Passing.states(stations, from = "departed", to = "departed", now = now))
        assertEquals(listOf(upcoming, upcoming, upcoming), Passing.states(stations, from = "next", to = "upcoming", now = now))
        assertEquals(listOf(upcoming, upcoming, upcoming), Passing.states(stations, from = "upcoming", to = "upcoming", now = now))
        // On this leg the server's next station wins, whatever the clock says.
        assertEquals(listOf(passed, next, upcoming), Passing.states(stations, from = "departed", to = "next", now = now))
        assertEquals(listOf(passed, next, upcoming), Passing.states(stations, from = "departed", to = "next", now = Fixtures.date("2026-12-09T23:00:00+05:30")))
        // Without a server position: by the clock, and a station without a time
        // is passed only when the server says so.
        val unplaced = stations.map { PassingDTO(code = it.code, name = it.name, scheduledPass = it.scheduledPass, expectedPass = it.expectedPass, status = "upcoming") }
        assertEquals(listOf(passed, next, upcoming), Passing.states(unplaced, from = "departed", to = "next", now = now))
        assertEquals(listOf(passed, passed, next), Passing.states(unplaced, from = "departed", to = "next", now = Fixtures.date("2026-12-09T23:00:00+05:30")))
        val reported = listOf(unplaced[0], unplaced[1], PassingDTO(code = "C", name = "C", status = "passed"))
        assertEquals(listOf(passed, passed, passed), Passing.states(reported, from = "departed", to = "next", now = Fixtures.date("2026-12-09T23:00:00+05:30")))
    }

    // MARK: Timeline layout

    private val three = listOf(
        PassingStation(code = "GDA", name = "Godhra Jn", time = "22:04", km = 466, state = PassingState.passed),
        PassingStation(code = "DHD", name = "Dahod", time = "23:01", km = 540, state = PassingState.next),
        PassingStation(code = "MGN", name = "Meghnagar", time = "23:19", km = 567, state = PassingState.upcoming),
    )

    @Test
    fun closedGroupAlwaysShowsTheNextStation() {
        assertEquals(
            listOf(Passing.Row.toggle(count = 3, expanded = false), Passing.Row.livePosition, Passing.Row.station(index = 1, highlighted = true)),
            Passing.rows(three, expanded = false, showsLive = true),
        )
        assertEquals(
            listOf(Passing.Row.toggle(count = 3, expanded = false), Passing.Row.station(index = 1, highlighted = true)),
            Passing.rows(three, expanded = false, showsLive = false),
        )
        val ahead = three.map { PassingStation(code = it.code, name = it.name, time = it.time, km = it.km, state = PassingState.upcoming) }
        assertEquals(listOf<Passing.Row>(Passing.Row.toggle(count = 3, expanded = false)), Passing.rows(ahead, expanded = false, showsLive = false))
    }

    @Test
    fun openGroupListsEveryStationWithTheTrainBeforeTheNextOne() {
        assertEquals(
            listOf(
                Passing.Row.toggle(count = 3, expanded = true),
                Passing.Row.station(index = 0, highlighted = false),
                Passing.Row.livePosition,
                Passing.Row.station(index = 1, highlighted = true),
                Passing.Row.station(index = 2, highlighted = false),
            ),
            Passing.rows(three, expanded = true, showsLive = true),
        )
        val passed = three.map { PassingStation(code = it.code, name = it.name, time = it.time, km = it.km, state = PassingState.passed) }
        assertEquals(
            listOf(
                Passing.Row.toggle(count = 3, expanded = true),
                Passing.Row.station(index = 0, highlighted = false),
                Passing.Row.station(index = 1, highlighted = false),
                Passing.Row.station(index = 2, highlighted = false),
                Passing.Row.livePosition,
            ),
            Passing.rows(passed, expanded = true, showsLive = true),
        )
        assertEquals(
            listOf(Passing.Row.toggle(count = 3, expanded = false), Passing.Row.livePosition),
            Passing.rows(passed, expanded = false, showsLive = true),
        )
    }

    @Test
    fun noStationsLeavesTheTimelineAsItWas() {
        assertEquals(listOf<Passing.Row>(Passing.Row.livePosition), Passing.rows(emptyList(), expanded = false, showsLive = true))
        assertEquals(emptyList(), Passing.rows(emptyList(), expanded = true, showsLive = false))
    }

    @Test
    fun summary() {
        assertEquals("1 station without a stop", Passing.summary(count = 1))
        assertEquals("12 stations without a stop", Passing.summary(count = 12))
    }

    @Test
    fun sampleTripShowsTheFeature() {
        val rajdhani = SampleData.trips[0]
        assertEquals("Next station: Dahod · 23:01", rajdhani.nextStationText)
    }
}
