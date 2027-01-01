package app.trainy.services

import app.trainy.core.DevicePrefs
import app.trainy.core.DeviceRegistration
import app.trainy.core.DeviceTrip
import app.trainy.core.L10n
import app.trainy.core.PushEnvironment
import app.trainy.core.PushPlatform
import app.trainy.core.TrainLiveState
import app.trainy.core.TrainyJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The FCM data messages of backend/docs/android-client.md, and the registration body. */
class PushMessagesTest {
    private val own = mapOf(
        "kind" to "platform", "title" to "12951 Mumbai Rajdhani", "body" to "Platform 5 at Mumbai Central",
        "threadId" to "12951-2026-12-09", "trainNumber" to "12951", "date" to "2026-12-09", "fromCode" to "MMCT", "toCode" to "NDLS",
    )

    private val friend = mapOf(
        "kind" to "friendArrived", "title" to "Aarav's train has arrived", "body" to "12951 Mumbai Rajdhani reached New Delhi at 08:41, 9 min late.",
        "threadId" to "friend-K7Q2MX-12951-2026-12-09", "trainNumber" to "12951", "date" to "2026-12-09", "fromCode" to "NDLS", "toCode" to "MMCT",
        "friendID" to "K7Q2MX", "friendName" to "Aarav",
    )

    @Test
    fun ownAlertOpensItsTrain() {
        val alert = PushMessages.alert(own)!!
        assertEquals(AlertChannel.platform, alert.channel)
        assertEquals("12951 Mumbai Rajdhani", alert.title)
        assertEquals("Platform 5 at Mumbai Central", alert.body)
        assertEquals("12951-2026-12-09", alert.group)
        assertEquals("12951-2026-12-09", alert.tripID)
        assertNull(alert.friendID)
    }

    @Test
    fun friendAlertShowsTheFriend() {
        val alert = PushMessages.alert(friend)!!
        assertEquals(AlertChannel.friends, alert.channel)
        assertEquals("K7Q2MX", alert.friendID)
        assertEquals("friend-K7Q2MX-12951-2026-12-09", alert.group)
    }

    @Test
    fun everyKindHasTheChannelOfItsSwitch() {
        val expected = mapOf(
            "platform" to AlertChannel.platform, "delay" to AlertChannel.delays, "cancelled" to AlertChannel.delays,
            "chart" to AlertChannel.chart, "approaching" to AlertChannel.arrival, "arrival" to AlertChannel.arrival,
            "departed" to AlertChannel.journey, "nextStop" to AlertChannel.journey,
            "friendCancelled" to AlertChannel.friends, "friendDeparted" to AlertChannel.friends, "friendDelay" to AlertChannel.friends,
            "friendApproaching" to AlertChannel.friends, "friendPlatform" to AlertChannel.friends,
        )
        for ((kind, channel) in expected) assertEquals(kind, channel, AlertChannel.forKind(kind, friend = false))
    }

    @Test
    fun unknownKindIsAPlainAlert() {
        val alert = PushMessages.alert(own + ("kind" to "somethingNew"))!!
        assertEquals(AlertChannel.journey, alert.channel)
        assertEquals("Platform 5 at Mumbai Central", alert.body)
        assertEquals(AlertChannel.friends, PushMessages.alert(friend + ("kind" to "somethingNew"))!!.channel)
    }

    @Test
    fun repeatsOfOneKindReplaceEachOther() {
        val first = PushMessages.alert(own)!!
        val again = PushMessages.alert(own + ("body" to "Platform 6 at Mumbai Central"))!!
        val other = PushMessages.alert(own + ("kind" to "delay"))!!
        assertEquals(first.notificationID, again.notificationID)
        assertNotEquals(first.notificationID, other.notificationID)
    }

    @Test
    fun keyedBodyAndFriendTitleAreShownInTheAppLanguage() {
        val keyed = friend + mapOf(
            "bodyKey" to "%@ reached %@ at %@, %@ min late.",
            "bodyArgs" to "[\"12951 Mumbai Rajdhani\",\"New Delhi\",\"08:41\",\"9\"]",
            "titleKey" to "%@'s train has arrived",
            "titleArgs" to "[\"Aarav\"]",
        )
        // Without a translation: the key filled with the values, the same English as `body`.
        val english = PushMessages.alert(keyed)!!
        assertEquals(friend["title"], english.title)
        assertEquals(friend["body"], english.body)

        val before = L10n.lookup
        L10n.lookup = { key ->
            when (key) {
                "%@ reached %@ at %@, %@ min late." -> "%1\$@ %3\$@ बजे %2\$@ पहुँची, %4\$@ मिनट देर से।"
                "%@'s train has arrived" -> "%@ की ट्रेन पहुँच गई"
                else -> null
            }
        }
        try {
            val hindi = PushMessages.alert(keyed)!!
            assertEquals("Aarav की ट्रेन पहुँच गई", hindi.title)
            assertEquals("12951 Mumbai Rajdhani 08:41 बजे New Delhi पहुँची, 9 मिनट देर से।", hindi.body)
            // Unreadable values, or no key (an older server): the English text.
            assertEquals(friend["body"], PushMessages.alert(keyed + ("bodyArgs" to "not json"))!!.body)
            assertEquals(friend["body"], PushMessages.alert(keyed - "bodyKey")!!.body)
            assertEquals(friend["title"], PushMessages.alert(keyed - "titleKey")!!.title)
        } finally {
            L10n.lookup = before
        }
    }

    @Test
    fun liveAndCheckAndEmptyAreNotAlerts() {
        assertNull(PushMessages.alert(mapOf("kind" to "live", "title" to "x")))
        assertNull(PushMessages.alert(mapOf("kind" to "check")))
        assertNull(PushMessages.alert(mapOf("kind" to "delay", "trainNumber" to "12951")))
    }

    @Test
    fun liveUpdateIsRead() {
        val data = mapOf(
            "kind" to "live", "event" to "update",
            "state" to "{\"status\":\"running\",\"delayMinutes\":20,\"nextStopName\":\"Kota Jn\",\"nextStopArrival\":1796853900,\"destinationArrival\":1796872920,\"platform\":\"3\",\"progress\":0.324,\"updatedAt\":1796834400}",
            "trainNumber" to "12951", "date" to "2026-12-09", "fromCode" to "MMCT", "toCode" to "NDLS",
            "timestamp" to "1796834400", "staleDate" to "1796836200",
        )
        val live = PushMessages.live(data)!!
        assertEquals("12951-2026-12-09", live.tripID)
        assertFalse(live.ending)
        assertEquals(TrainLiveState.Status.running, live.state.status)
        assertEquals(20, live.state.delayMinutes)
        assertEquals("Kota Jn", live.state.nextStopName)
        assertEquals("3", live.state.platform)
        assertEquals(1796834400.0, live.timestamp!!, 0.0)
        assertEquals(1796836200.0, live.staleDate!!, 0.0)
        assertNull(live.dismissalDate)
    }

    @Test
    fun liveEndAndBadState() {
        val end = mapOf(
            "kind" to "live", "event" to "end",
            "state" to "{\"status\":\"arrived\",\"delayMinutes\":0,\"nextStopName\":null,\"nextStopArrival\":null,\"destinationArrival\":1796872920,\"platform\":\"3\",\"progress\":1,\"updatedAt\":1796872920}",
            "trainNumber" to "12951", "date" to "2026-12-09", "fromCode" to "MMCT", "toCode" to "NDLS",
            "timestamp" to "1796872920", "staleDate" to "1796873820", "dismissalDate" to "1796873820",
        )
        val live = PushMessages.live(end)!!
        assertTrue(live.ending)
        assertEquals(1796873820.0, live.dismissalDate!!, 0.0)
        assertNull(PushMessages.live(end + ("state" to "not json")))
        assertNull(PushMessages.live(end - "trainNumber"))
    }

    @Test
    fun androidRegistrationSaysAndroidAndNoEnvironment() {
        val trip = DeviceTrip(trainNumber = "12951", date = "2026-12-09", fromCode = "MMCT", toCode = "NDLS", pnr = null)
        val prefs = DevicePrefs(platform = false, delays = true, chart = true, arrival = true)
        val android = TrainyJson.encodeToString(
            DeviceRegistration.serializer(),
            DeviceRegistration(environment = null, prefs = prefs, trips = listOf(trip), platform = PushPlatform.android),
        )
        assertTrue(android, android.contains("\"platform\":\"android\""))
        assertFalse(android, android.contains("environment"))
        // iOS-shaped bodies are unchanged: no platform key.
        val ios = TrainyJson.encodeToString(
            DeviceRegistration.serializer(),
            DeviceRegistration(environment = PushEnvironment.production, prefs = prefs, trips = listOf(trip)),
        )
        assertTrue(ios, ios.startsWith("{\"environment\":\"production\",\"prefs\":{\"platform\":false"))
        assertFalse(ios, ios.contains("android"))
    }
}
