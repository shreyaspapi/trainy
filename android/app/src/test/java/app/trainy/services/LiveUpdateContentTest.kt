package app.trainy.services

import app.trainy.core.IST
import app.trainy.core.TrainActivityAttributes
import app.trainy.core.TrainLiveState
import app.trainy.core.instantSince1970
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the Live Update notification says (Figma 11 / 64). */
class LiveUpdateContentTest {
    private val t = 1_796_834_400.0
    private val now = instantSince1970(t)

    private val info = TrainActivityAttributes(
        trainNumber = "12951", trainName = "Mumbai Rajdhani", date = "2026-12-09",
        fromCode = "MMCT", toCode = "NDLS", fromName = "Mumbai Central", toName = "New Delhi",
        departure = t - (5 * 60 + 10) * 60,
    )

    private fun running(delay: Int = 0, platform: String? = "3") = TrainLiveState(
        status = TrainLiveState.Status.running, delayMinutes = delay, nextStopName = "Ratlam Jn",
        nextStopArrival = t + (2 * 60 + 15) * 60, destinationArrival = t + (10 * 60 + 22) * 60,
        platform = platform, progress = 0.5, updatedAt = t,
    )

    @Test
    fun runningAsInTheDesign() {
        val fields = LiveUpdateContent.make(info, running(), now, near = "Near Godhra")
        val arrives = IST.time(instantSince1970(t + (10 * 60 + 22) * 60))
        val next = IST.time(instantSince1970(t + (2 * 60 + 15) * 60))
        assertEquals("Arrives New Delhi $arrives", fields.title)
        assertEquals("On time · Near Godhra · Next Ratlam Jn $next", fields.text)
        assertEquals("12951 Mumbai Rajdhani", fields.subText)
        assertEquals("10h 22m", fields.shortCriticalText)
        assertEquals("3", fields.platform)
        assertEquals(500, fields.progress)
        assertFalse(fields.finished)
    }

    @Test
    fun lateAndStale() {
        val fields = LiveUpdateContent.make(info, running(delay = 25), now, stale = true)
        assertTrue(fields.text, fields.text.startsWith("25m late · Next Ratlam Jn"))
        assertTrue(fields.text, fields.text.endsWith("Updated ${IST.time(now)}"))
    }

    @Test
    fun beforeDeparture() {
        val leaves = t + 42 * 60
        val state = TrainLiveState(
            status = TrainLiveState.Status.upcoming, delayMinutes = 0, nextStopName = "Mumbai Central",
            nextStopArrival = leaves, destinationArrival = t + 16 * 3600, platform = "5", progress = 0.0, updatedAt = t,
        )
        val fields = LiveUpdateContent.make(info.copy(departure = leaves), state, now)
        assertEquals("Leaves Mumbai Central ${IST.time(instantSince1970(leaves))}", fields.title)
        assertEquals("On time · Leaves in 42m", fields.text)
        assertEquals("42m", fields.shortCriticalText)
        assertEquals(0, fields.progress)
    }

    @Test
    fun arrivedAndCancelled() {
        val arrived = running().copy(status = TrainLiveState.Status.arrived, destinationArrival = t - 60, progress = 1.0)
        val a = LiveUpdateContent.make(info, arrived, now)
        assertEquals("Arrived New Delhi ${IST.time(instantSince1970(t - 60))}", a.title)
        assertEquals("Arrived", a.shortCriticalText)
        assertEquals(LiveUpdateContent.MAX, a.progress)
        assertTrue(a.finished)

        val cancelled = running(platform = null).copy(status = TrainLiveState.Status.cancelled)
        val c = LiveUpdateContent.make(info, cancelled, now)
        assertEquals("12951 is not running", c.title)
        assertEquals("This train is not running", c.text)
        // "Cancelled" is too long for the chip; the title and colour say it.
        assertNull(c.shortCriticalText)
        assertNull(c.platform)
        assertTrue(c.finished)
    }

    @Test
    fun chipFitsSevenCharacters() {
        // Nothing to count to: the delay, short.
        val unknown = TrainLiveState(
            status = TrainLiveState.Status.upcoming, delayMinutes = 25, nextStopName = null,
            nextStopArrival = null, destinationArrival = t + 16 * 3600, platform = null, progress = 0.0, updatedAt = t,
        )
        assertEquals("+25m", LiveUpdateContent.make(info.copy(departure = null), unknown, now).shortCriticalText)
        val veryLate = unknown.copy(delayMinutes = 10 * 60 + 30)
        assertEquals("+10h30m", LiveUpdateContent.make(info.copy(departure = null), veryLate, now).shortCriticalText)
        // Every chip fits.
        for (delay in listOf(0, 5, 59, 65, 600, 1500)) {
            val chip = LiveUpdateContent.make(info, running(delay = delay), now).shortCriticalText
            assertTrue("$chip", chip == null || chip.length <= LiveUpdateContent.CHIP_LENGTH)
        }
    }

    @Test
    fun pointsKeepTheStopsAroundTheTrain() {
        // Few stops: all of them, the ends left out.
        assertEquals(listOf(200, 400), LiveUpdateContent.points(listOf(0.0, 0.2, 0.4, 1.0), progress = 300))
        // Many: the ones either side of the train first, then the nearest.
        val many = (1..9).map { it / 10.0 }
        val picked = LiveUpdateContent.points(many, progress = 550)
        assertEquals(LiveUpdateContent.MAX_POINTS, picked.size)
        assertTrue(picked.contains(500))
        assertTrue(picked.contains(600))
        assertEquals(picked.sorted(), picked)
    }
}
