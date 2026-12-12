package app.trainy.core

import kotlinx.serialization.SerializationStrategy
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FriendPassportTests {
    private fun past(
        date: String, number: String = "12951", from: String = "MMCT", to: String = "NDLS", km: Int = 1384, minutes: Int = 960,
        delay: Int = 0, unknown: Boolean? = null, cancelled: Boolean? = null,
    ): PastTrip = PastTrip(
        number = number, name = "Rajdhani Exp", fromCode = from, toCode = to, fromCity = "Mumbai", toCity = "New Delhi",
        date = date, distanceKm = km, durationMinutes = minutes, delayMinutes = delay, classCode = "3A",
        cancelled = cancelled, delayUnknown = unknown,
    )

    private fun <T> json(serializer: SerializationStrategy<T>, value: T): JsonObject =
        TrainyJson.encodeToJsonElement(serializer, value).jsonObject

    // MARK: Summary

    @Test
    fun summaryHasAllTimeAndEachYear() {
        val summary = Passport.summary(listOf(
            past("2025-06-01", delay = 30),
            past("2026-01-10", from = "NDLS", to = "MMCT", delay = 0),
            past("2026-03-02", number = "12002", from = "NDLS", to = "BPL", km = 700, minutes = 480, unknown = true),
        ))
        assertEquals(listOf("all", "2026", "2025"), summary.periods.map { it.key })
        assertEquals(listOf(2026, 2025), summary.years)
        val all = summary.period(null)
        assertEquals(3, all?.trips)
        assertEquals(2, all?.knownDelays)
        assertEquals(1, all?.delayedTrips)
        assertEquals(30, all?.delayMinutes)
        assertEquals(2, summary.period(2026)?.trips)
        assertEquals("2025-06-01", summary.firstTrip)
        assertEquals("2026-03-02T00:00:00+05:30", summary.updatedAt)
        // Consecutive repeats are dropped from the trail.
        assertEquals(listOf("MMCT", "NDLS", "MMCT", "NDLS", "BPL"), summary.stationCodes)
    }

    @Test
    fun recentIsNewestFirstWithMonthOnly() {
        val summary = Passport.summary(listOf(past("2026-01-10"), past("2026-03-02", delay = 12, cancelled = true)))
        assertEquals(listOf("2026-03", "2026-01"), summary.recent.map { it.month })
        assertEquals(true, summary.recent.firstOrNull()?.cancelled)
    }

    @Test
    fun unknownDelayIsSentAsNull() {
        val summary = Passport.summary(listOf(past("2026-01-10", unknown = true)))
        val encoded = json(SharePassportDTO.serializer(), summary)
        val recent = encoded["recent"]!!.jsonArray.first().jsonObject
        assertEquals(JsonNull, recent["delayMinutes"])
    }

    @Test
    fun emptyPassportSendsNullFirstTrip() {
        val encoded = json(SharePassportDTO.serializer(), Passport.summary(emptyList()))
        assertEquals(JsonNull, encoded["firstTrip"])
        assertEquals(1, (encoded["periods"] as? JsonArray)?.size)
    }

    @Test
    fun summaryRoundTrips() {
        val summary = Passport.summary(listOf(past("2026-01-10", unknown = true), past("2026-02-01", delay = 5)))
        val text = TrainyJson.encodeToString(SharePassportDTO.serializer(), summary)
        assertEquals(summary, TrainyJson.decodeFromString(SharePassportDTO.serializer(), text))
    }

    @Test
    fun badCodesStayOutOfTheTrail() {
        val summary = Passport.summary(listOf(past("2026-01-10", number = "ABC", from = "mmct", to = "NDLS")))
        assertEquals(listOf("NDLS"), summary.stationCodes)
        assertTrue(summary.recent.isEmpty())
    }

    @Test
    fun cancelledTripsCountForNothingButStayInRecent() {
        val summary = Passport.summary(listOf(past("2026-01-10"), past("2026-02-01", cancelled = true)))
        assertEquals(1, summary.period(null)?.trips)
        assertEquals(1384.0, summary.period(null)?.distanceKm)
        assertEquals(2, summary.recent.size)
        assertEquals(true, summary.recent.firstOrNull()?.cancelled)
        // The same figures the owner's own card shows.
        assertEquals(
            Passport.stats(listOf(past("2026-01-10"), past("2026-02-01", cancelled = true)), year = null).trips,
            Passport.stats(summary.period(null)!!, recent = summary.recent).trips,
        )
    }

    @Test
    fun namesAreCutByWhatTheServerCounts() {
        // Devanagari with combining marks: fewer characters than UTF-16 units.
        val long = "क्षि".repeat(30)
        val cut = long.prefix(utf16 = 60)
        assertTrue(cut.length <= 60)
        assertTrue(long.startsWith(cut))
        assertEquals("Rajdhani", "Rajdhani".prefix(utf16 = 60))
        val trip = PastTrip(
            number = "12951", name = long, fromCode = "MMCT", toCode = "NDLS", fromCity = "Mumbai", toCity = "Delhi",
            date = "2026-01-10", distanceKm = 1384, durationMinutes = 960, delayMinutes = 0, classCode = "3A",
        )
        assertTrue(Passport.summary(listOf(trip)).recent.first().trainName.length <= 60)
        val friend = DeviceFriendTrip(
            trainNumber = "12951", date = "2026-12-11", fromCode = "MMCT", toCode = "NDLS", name = long, friendID = "ABC123",
            level = FriendAlertLevel.basics,
        )
        assertTrue(friend.name.length <= 40)
    }

    // MARK: Showing it

    @Test
    fun statsForAFriendsPeriod() {
        val summary = Passport.summary(listOf(past("2026-01-10", delay = 90), past("2026-02-01", delay = 30)))
        val period = summary.period(2026)!!
        val stats = Passport.stats(period, recent = summary.recent)
        assertEquals("2026 TRAINY PASSPORT", stats.title)
        assertEquals("2", stats.trips)
        assertEquals("2", stats.delayHours)
        assertEquals("Rajdhani Exp", stats.topTrain)
        val insights = Passport.insights(period, stationCodes = summary.stationCodes)
        assertEquals(2768, insights.distanceKm)
        assertEquals(1384, insights.averageKm)
    }

    @Test
    fun comparisonRowsAndHeadline() {
        val mine = Passport.period(listOf(past("2026-01-10")), key = "all")
        val theirs = Passport.period(listOf(past("2026-01-10"), past("2026-02-01")), key = "all")
        val rows = PassportComparison.rows(mine = mine, theirs = theirs)
        assertEquals("Distance", rows.firstOrNull()?.label)
        assertTrue(abs((rows.firstOrNull()?.myShare ?: 0.0) - 1.0 / 3.0) < 0.001)
        assertEquals("Aarav is 1,384 km ahead of you", PassportComparison.headline(mine = mine, theirs = theirs, name = "Aarav"))
        assertEquals("You're 1,384 km ahead of Aarav", PassportComparison.headline(mine = theirs, theirs = mine, name = "Aarav"))
        assertNull(PassportComparison.headline(mine = mine, theirs = mine, name = "Aarav"))
        val empty = Passport.period(emptyList(), key = "all")
        assertTrue(PassportComparison.rows(mine = empty, theirs = empty).all { it.myShare == 0.5 })
    }

    // MARK: Alerts

    @Test
    fun registrationCarriesFriendTripsButNotNone() {
        val trips = listOf(
            DeviceFriendTrip(trainNumber = "12951", date = "2026-12-11", fromCode = "MMCT", toCode = "NDLS", name = "Aarav", friendID = "ABC123", level = FriendAlertLevel.basics),
            DeviceFriendTrip(trainNumber = "12002", date = "2026-12-11", fromCode = "NDLS", toCode = "BPL", name = "Meera", friendID = "XYZ789", level = FriendAlertLevel.none),
        )
        val registration = DeviceRegistration(
            environment = PushEnvironment.production,
            prefs = DevicePrefs(platform = false, delays = false, chart = false, arrival = false),
            trips = emptyList(),
            friendTrips = trips,
        )
        assertEquals(1, registration.friendTrips.size)
        assertTrue(registration.isWorthSending)
        val encoded = json(DeviceRegistration.serializer(), registration)
        val first = encoded["friendTrips"]!!.jsonArray.first().jsonObject
        assertEquals("basics", first["level"]?.jsonPrimitive?.content)
        assertEquals("ABC123", first["friendID"]?.jsonPrimitive?.content)
    }

    @Test
    fun journeyPrefIsSent() {
        val prefs = DevicePrefs(platform = false, delays = false, chart = false, arrival = false, journey = true)
        assertTrue(prefs.any)
        assertEquals(true, json(DevicePrefs.serializer(), prefs)["journey"]?.jsonPrimitive?.boolean)
    }

    @Test
    fun friendAlertNamesItsFriend() {
        val ref = PushTripRef.fromUserInfo(mapOf(
            "trip" to mapOf("trainNumber" to "12951", "date" to "2026-12-11"),
            "friend" to mapOf("name" to "Aarav", "friendID" to "ABC123"),
        ))
        assertEquals("ABC123", ref?.friendID)
        assertNull(PushTripRef.fromUserInfo(mapOf("trip" to mapOf("trainNumber" to "12951", "date" to "2026-12-11")))?.friendID)
    }

    @Test
    fun everythingNeedsPro() {
        assertEquals(listOf(FriendAlertLevel.everything), FriendAlertLevel.entries.filter { it.needsPro })
    }

    // MARK: Wake-up alarm

    @Test
    fun wakeAlarmOnlyForOvernightArrivals() {
        val now = Fixtures.date("2026-12-11T12:00:00+05:30")
        val dep = Fixtures.date("2026-12-11T16:00:00+05:30")
        val earlyMorning = Fixtures.date("2026-12-12T05:30:00+05:30")
        assertEquals(Fixtures.date("2026-12-12T04:45:00+05:30"), WakeAlarm.fireDate(departure = dep, arrival = earlyMorning, now = now))
        // Reaching in the evening: awake, no alarm.
        assertNull(WakeAlarm.fireDate(departure = dep, arrival = Fixtures.date("2026-12-11T21:00:00+05:30"), now = now))
        // A short hop at night: no alarm.
        assertNull(WakeAlarm.fireDate(departure = Fixtures.date("2026-12-11T23:00:00+05:30"), arrival = Fixtures.date("2026-12-12T01:00:00+05:30"), now = now))
        // Already past the ringing time.
        assertNull(WakeAlarm.fireDate(departure = dep, arrival = earlyMorning, now = Fixtures.date("2026-12-12T05:00:00+05:30")))
        assertNull(WakeAlarm.fireDate(departure = null, arrival = earlyMorning, now = now))
    }
}
