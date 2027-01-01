package app.trainy.core

import java.net.URI
import java.time.Instant

/** One calendar event for a followed train, ready for the calendar provider. */
data class CalendarEventDraft(
    /** The saved trip's id (`12951-2026-12-09`), remembered once the event is added. */
    val tripID: String,
    val title: String,
    val start: Instant,
    val end: Instant,
    /** The boarding station's name. */
    val location: String,
    val notes: String,
    /** `trainy://train/12951/2026-12-09`, which opens the train in Trainy. */
    val url: URI,
)

/**
 * What Calendar Sync adds: one event per upcoming saved train, at the
 * timetable times known when it is added, and never the same train twice.
 */
object CalendarPlan {
    /** `12951 Mumbai Rajdhani · MMCT to NDLS` */
    fun title(number: String, name: String, fromCode: String, toCode: String): String =
        tr("%@ %@ · %@ to %@", number, name, fromCode, toCode)

    /**
     * The event's notes: the stations, the booking when there is one, and a
     * line saying the times are the timetable's.
     */
    fun notes(fromStation: String, toStation: String, pnr: String, coach: String?, berth: Int?, berthType: String?): String {
        val lines = mutableListOf(tr("%@ to %@", fromStation, toStation))
        if (pnr.isNotEmpty()) lines.add(tr("PNR %@", pnr))
        if (coach != null && coach.isNotEmpty()) {
            var seat = if (berth != null) tr("Coach %@, Berth %lld", coach, berth) else tr("Coach %@", coach)
            if (berthType != null && berthType.isNotEmpty()) seat += " ($berthType)"
            lines.add(seat)
        }
        lines.add(tr("Timetable times when this was added. Open Trainy for live running."))
        return lines.joinToString("\n")
    }

    /**
     * The event for a saved train, from the traveller's boarding station to
     * their stop, at the timetable times. Null when the timetable doesn't say
     * both times.
     */
    fun draft(trip: Trip, train: TrainDTO): CalendarEventDraft? {
        val from = train.stops.firstOrNull { it.code.uppercase() == trip.fromCode.uppercase() }
        val to = train.stops.lastOrNull { it.code.uppercase() == trip.toCode.uppercase() }
        val start = from?.scheduledDeparture ?: from?.scheduledArrival ?: return null
        val end = to?.scheduledArrival ?: to?.scheduledDeparture ?: return null
        if (end <= start) return null
        return CalendarEventDraft(
            tripID = trip.id,
            title = title(number = trip.number, name = trip.name, fromCode = trip.fromCode, toCode = trip.toCode),
            start = start,
            end = end,
            location = trip.fromStation,
            notes = notes(
                fromStation = trip.fromStation, toStation = trip.toStation, pnr = trip.pnr,
                coach = trip.seat?.coach, berth = trip.seat?.berth, berthType = trip.seat?.berthType,
            ),
            url = PushTripRef(trainNumber = train.number, date = train.date).url,
        )
    }

    /** The drafts still to add: trains that haven't left yet and weren't added before. */
    fun pending(drafts: List<CalendarEventDraft>, added: Set<String>, now: Instant): List<CalendarEventDraft> {
        val seen = added.toMutableSet()
        return drafts.filter { it.start > now && seen.add(it.tripID) }
    }

    /**
     * Forgets trips whose journey started more than `days` ago, so the list
     * of added trips doesn't grow for ever. Ids end in the `yyyy-MM-dd` date.
     */
    fun prune(added: Set<String>, today: String, days: Int = 60): Set<String> {
        val todayDate = IST.date(isoDay = today) ?: return added
        val cutoff = todayDate.addingTimeInterval(-days.toDouble() * 86_400)
        return added.filter { id ->
            if (id.length <= 10) return@filter true
            val date = IST.date(isoDay = id.takeLast(10)) ?: return@filter true
            date >= cutoff
        }.toSet()
    }
}
