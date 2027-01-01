package app.trainy.services

import app.trainy.core.Format
import app.trainy.core.IST
import app.trainy.core.TrainActivityAttributes
import app.trainy.core.TrainDTO
import app.trainy.core.TrainLiveState
import app.trainy.core.TrainyPalette
import app.trainy.core.WidgetLines
import app.trainy.core.instantSince1970
import app.trainy.core.tr
import java.time.Instant
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * What the Live Update notification says for one train at one moment, worked
 * out from the same `WidgetLines` the iOS Lock Screen card uses. No Android
 * types, so it is unit-tested. Figma 11 / 64:
 *
 *     [chip]   10h 22m
 *     header   12951 Rajdhani
 *     title    Arrives New Delhi 08:32
 *     text     On time · Near Godhra · Next Ratlam Jn 00:25
 *     badge    PF 3
 *     track    stops as points, the train as the tracker
 */
data class LiveUpdateFields(
    val title: String,
    val text: String,
    /** The header's sub text: `12951 Rajdhani`. */
    val subText: String,
    /**
     * The status bar chip, at most [LiveUpdateContent.CHIP_LENGTH] characters
     * (Android cuts longer ones): `10h 22m`, `+25m` when there is nothing to
     * count to, `Arrived`; none for a cancelled train.
     */
    val shortCriticalText: String?,
    /** Your platform: boarding before departure, arrival after. */
    val platform: String?,
    /** 0…[LiveUpdateContent.MAX] along your part of the route. */
    val progress: Int,
    /** Stops on the track, 0…[LiveUpdateContent.MAX], at most [LiveUpdateContent.MAX_POINTS]. */
    val points: List<Int>,
    /** Status colour (ARGB): on time, late, an hour late or cancelled. */
    val color: Long,
    /** Nothing left to follow: arrived or cancelled. */
    val finished: Boolean,
)

object LiveUpdateContent {
    /** The track's length in ProgressStyle units. */
    const val MAX = 1000

    /** Android draws at most this many progress points. */
    const val MAX_POINTS = 4

    /** The longest status bar chip Android shows whole. */
    const val CHIP_LENGTH = 7

    /**
     * The fields for `info` / `state` at `now`. `stops` are the halts on your
     * part of the route as fractions 0…1 (see [stopFractions]); `near` is the
     * app's own "Near Godhra" line, when it has one. `stale`: no news for a
     * while (past the server's `staleDate`), so the text says how old it is,
     * as the iOS Lock Screen card does.
     */
    fun make(
        info: TrainActivityAttributes,
        state: TrainLiveState,
        now: Instant,
        stops: List<Double> = emptyList(),
        near: String? = null,
        stale: Boolean = false,
    ): LiveUpdateFields {
        val lines = WidgetLines(info = info, state = state, departure = info.departure, now = now)
        val phase = lines.phase
        val departure = info.departure?.let { IST.time(instantSince1970(it)) }
        val arrival = IST.time(state.destinationDate)

        val title = when (phase) {
            WidgetLines.Phase.upcoming -> {
                val time = state.nextStopDate?.let { IST.time(it) } ?: departure
                if (time != null) tr("Leaves %@ %@", info.fromName, time) else tr("Leaves %@", info.fromName)
            }
            WidgetLines.Phase.running -> tr("Arrives %@ %@", info.toName, arrival)
            WidgetLines.Phase.arrived -> tr("Arrived %@ %@", info.toName, arrival)
            WidgetLines.Phase.cancelled -> tr("%@ is not running", info.trainNumber)
        }

        val parts = mutableListOf(lines.status)
        when (phase) {
            WidgetLines.Phase.upcoming -> {
                // WidgetLines says "Now" (in the app's language) once the time has come.
                if (lines.countdownTarget != null) parts.add(if (lines.countdown == WidgetLines.span(now, now)) tr("Leaving now") else tr("Leaves in %@", lines.countdown))
            }
            WidgetLines.Phase.running -> {
                near?.trim()?.takeIf { it.isNotEmpty() }?.let { parts.add(it) }
                parts.add(lines.nextLine)
            }
            WidgetLines.Phase.arrived -> {}
            WidgetLines.Phase.cancelled -> {
                parts.clear()
                parts.add(tr("This train is not running"))
            }
        }
        if (stale && !state.isFinished) parts.add(tr("Updated %@", IST.time(state.updatedDate)))
        val text = parts.joinToString(" · ")

        val chip = when (phase) {
            WidgetLines.Phase.upcoming, WidgetLines.Phase.running -> when {
                lines.countdownTarget != null -> lines.countdown
                state.delayMinutes > 0 -> "+" + Format.span(minutes = state.delayMinutes)
                else -> tr("On time")
            }
            WidgetLines.Phase.arrived -> tr("Arrived")
            // "Cancelled" doesn't fit; the title and the red say it.
            WidgetLines.Phase.cancelled -> null
        }?.let { fit(it) }

        val progress = (min(1.0, max(0.0, lines.progress)) * MAX).roundToInt()

        return LiveUpdateFields(
            title = title,
            text = text,
            subText = "${info.trainNumber} ${Format.shortTrainName(info.trainName)}".trim(),
            shortCriticalText = chip,
            platform = lines.platform,
            progress = progress,
            points = points(stops, progress),
            color = TrainyPalette.color(state),
            finished = state.isFinished,
        )
    }

    /** `text` if it fits the chip, else without its spaces (`10h22m`), else nothing. */
    private fun fit(text: String): String? =
        text.takeIf { it.length <= CHIP_LENGTH } ?: text.replace(" ", "").takeIf { it.length <= CHIP_LENGTH }

    /**
     * The stops to mark on the track:the last one passed and the next one
     * either side of the train, then the ones nearest to it, at most
     * [MAX_POINTS], sorted. The two ends are the track's own ends.
     */
    fun points(stops: List<Double>, progress: Int): List<Int> {
        val inner = stops.map { (min(1.0, max(0.0, it)) * MAX).roundToInt() }
            .filter { it in 1 until MAX }
            .distinct()
        if (inner.size <= MAX_POINTS) return inner.sorted()
        val behind = inner.filter { it <= progress }.maxOrNull()
        val ahead = inner.filter { it > progress }.minOrNull()
        val picked = linkedSetOf<Int>()
        behind?.let { picked.add(it) }
        ahead?.let { picked.add(it) }
        for (point in inner.sortedBy { kotlin.math.abs(it - progress) }) {
            if (picked.size >= MAX_POINTS) break
            picked.add(point)
        }
        return picked.sorted()
    }

    /**
     * The halts strictly between your boarding stop and your stop, as fractions
     * 0…1 of the distance between them. Your stops are matched the same way as
     * core's `RouteSegment` (the whole route when they aren't on it).
     */
    fun stopFractions(train: TrainDTO, fromCode: String?, toCode: String?): List<Double> {
        val stops = train.stops
        if (stops.size < 3) return emptyList()
        val last = stops.size - 1
        val a = fromCode?.let { code -> stops.indexOfFirst { it.code.uppercase() == code.uppercase() }.takeIf { it >= 0 } } ?: 0
        val b = toCode?.let { code -> stops.indexOfLast { it.code.uppercase() == code.uppercase() }.takeIf { it >= 0 } } ?: last
        val (origin, dest) = if (a < b) a to b else 0 to last
        val startKm = stops[origin].distanceKm ?: return emptyList()
        val endKm = stops[dest].distanceKm ?: return emptyList()
        val span = endKm - startKm
        if (span <= 0) return emptyList()
        return (origin + 1 until dest).mapNotNull { i -> stops[i].distanceKm?.let { (it - startKm) / span } }
    }
}
