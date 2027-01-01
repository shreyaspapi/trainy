package app.trainy.core

import java.time.Instant

/**
 * When the wake-up alarm before the user's stop should ring.
 *
 * Only overnight journeys get one: at least four hours long and reaching the
 * stop between 10 pm and 9 am (Indian time), when the traveller is likely
 * asleep. It rings `lead` before the expected arrival.
 */
object WakeAlarm {
    const val lead: TimeInterval = 45.0 * 60

    /** A planned alarm that moves by less than this is left as it is. */
    const val tolerance: TimeInterval = 5.0 * 60

    fun fireDate(departure: Instant?, arrival: Instant?, now: Instant): Instant? {
        if (departure == null || arrival == null || arrival.timeIntervalSince(departure) < 4 * 3600) return null
        val hour = arrival.atZone(IST.zone).hour
        if (!(hour >= 22 || hour < 9)) return null
        val fire = arrival.addingTimeInterval(-lead)
        return if (fire > now.addingTimeInterval(60.0)) fire else null
    }

    /** What the alarm says. */
    fun title(station: String): String = tr("Wake up: %@ in 45 min", station)
}
