package app.trainy.core

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import java.time.Instant
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

// What the Lock Screen Live Activity, the Dynamic Island and the home-screen
// widget show. On Android the Live Activity is the ongoing "Live Update"
// notification the app draws. The backend sends the same `TrainLiveState`
// JSON in Live Activity pushes (and, for Android, in the FCM data message),
// so its keys are part of the contract with the server
// (`ContentStateSchema` in backend/src/push/model.ts):
//
//     { "status": "upcoming" | "running" | "arrived" | "cancelled",
//       "delayMinutes": Int, "nextStopName": String?, "nextStopArrival": Double?,
//       "destinationArrival": Double, "platform": String?, "progress": Double,
//       "updatedAt": Double }
//
// Times are Unix seconds kept as `Double`, not `Instant`. Decode them with
// `TrainyJson` (or `TrainyAPI.decoder`).

/**
 * The changing part of a Live Activity: where the train is and when it gets in.
 * (Swift's `TrainActivityAttributes.ContentState`.)
 */
@Serializable
data class TrainLiveState(
    var status: Status,
    /** Minutes late (0 or less is on time). */
    var delayMinutes: Int,
    /** While running: the next stop. Before departure: the station you board at. */
    var nextStopName: String?,
    /**
     * While running: expected arrival at the next stop. Before departure:
     * expected departure from your station. Unix seconds.
     */
    var nextStopArrival: Double?,
    /** Expected arrival at your destination, Unix seconds. */
    var destinationArrival: Double,
    /** Before departure: your boarding platform. After: your arrival platform. */
    var platform: String?,
    /** Share of your part of the route already covered, 0...1. */
    var progress: Double,
    /** When this was worked out, Unix seconds. */
    var updatedAt: Double,
) {
    @Serializable(with = Status.Serializer::class)
    enum class Status {
        upcoming, running, arrived, cancelled;

        val rawValue: String get() = name

        companion object {
            fun fromRawValue(rawValue: String): Status? = entries.firstOrNull { it.name == rawValue }
        }

        /** A status a newer server adds must not drop the whole update: it reads as `running`. */
        internal object Serializer : KSerializer<Status> {
            override val descriptor: SerialDescriptor =
                PrimitiveSerialDescriptor("app.trainy.core.TrainLiveState.Status", PrimitiveKind.STRING)

            override fun serialize(encoder: Encoder, value: Status) = encoder.encodeString(value.name)

            override fun deserialize(decoder: Decoder): Status = fromRawValue(decoder.decodeString()) ?: running
        }
    }

    val nextStopDate: Instant? get() = nextStopArrival?.let { instantSince1970(it) }
    val destinationDate: Instant get() = instantSince1970(destinationArrival)
    val updatedDate: Instant get() = instantSince1970(updatedAt)

    /** `On time`, `25m late`, `1h 5m late`, `Cancelled`. */
    val delayText: String
        get() {
            if (status == Status.cancelled) return tr("Cancelled")
            return if (delayMinutes <= 0) tr("On time") else tr("%@ late", Format.span(minutes = delayMinutes))
        }

    /** True once there is nothing left to follow. */
    val isFinished: Boolean get() = status == Status.arrived || status == Status.cancelled

    /**
     * The same reading without the parts that change every minute, to tell
     * whether anything worth sending has changed.
     */
    val essentials: TrainLiveState
        get() = copy(updatedAt = 0.0, progress = (progress * 50).rounded() / 50)

    companion object {
        /**
         * Works out the live reading for your part of `train` at `now`. Follows
         * the same rules as `TripBuilder.trip`, so the Lock Screen and the app agree.
         */
        fun make(train: TrainDTO, fromCode: String?, toCode: String?, now: Instant): TrainLiveState {
            val stops = train.stops
            val updatedAt = now.timeIntervalSince1970
            if (stops.isEmpty()) {
                val status = when (train.live?.status) {
                    "cancelled" -> Status.cancelled
                    "arrived" -> Status.arrived
                    "running" -> Status.running
                    else -> Status.upcoming
                }
                return TrainLiveState(
                    status = status, delayMinutes = (train.live?.delayMinutes ?: 0.0).rounded().toInt(), nextStopName = null,
                    nextStopArrival = null, destinationArrival = updatedAt, platform = null,
                    progress = if (status == Status.arrived) 1.0 else 0.0, updatedAt = updatedAt,
                )
            }
            val segment = RouteSegment(stops = stops, fromCode = fromCode, toCode = toCode)
            val origin = stops[segment.origin]
            val dest = stops[segment.dest]
            val liveStatus = train.live?.status

            val depExpected = origin.expectedDeparture ?: origin.expectedArrival ?: origin.scheduledDeparture ?: origin.scheduledArrival
            val arrExpected = dest.expectedArrival ?: dest.expectedDeparture ?: dest.scheduledArrival ?: dest.scheduledDeparture

            val lastDeparted = stops.indexOfLast { it.status == "departed" }.takeIf { it >= 0 }
            val nextIndex = stops.indexOfFirst { it.status == "next" }.takeIf { it >= 0 }
            val cancelled = liveStatus == "cancelled"
            val running = liveStatus == "running"
            val afterArrival = arrExpected?.let { now >= it } ?: false
            val afterDeparture = depExpected?.let { now >= it } ?: false
            val left = lastDeparted ?: -1
            val pastDestination = if (running && segment.dest < stops.size - 1) {
                left >= segment.dest || (afterArrival && nextIndex == segment.dest)
            } else {
                liveStatus == "arrived" || (afterArrival && !running && TripBuilder.canHaveArrived(liveStatus, arrival = arrExpected, now = now))
            }
            val boarded = if (running) {
                segment.origin == 0 || left >= segment.origin || afterDeparture
            } else {
                train.live == null && afterDeparture
            }

            val status = when {
                cancelled -> Status.cancelled
                pastDestination -> Status.arrived
                boarded -> Status.running
                else -> Status.upcoming
            }

            // Progress along your part of the line, by distance.
            var fraction = 0.0
            if (lastDeparted != null && nextIndex != null) {
                val t0 = stops[lastDeparted].expectedDeparture ?: stops[lastDeparted].scheduledDeparture
                val t1 = stops[nextIndex].expectedArrival ?: stops[nextIndex].scheduledArrival
                if (t0 != null && t1 != null && t1 > t0) {
                    fraction = min(1.0, max(0.0, now.timeIntervalSince(t0) / t1.timeIntervalSince(t0)))
                }
            }
            var progress = 0.0
            when (status) {
                Status.arrived -> progress = 1.0
                Status.running -> {
                    val totalKm = stops.lastOrNull()?.distanceKm ?: train.distanceKm ?: 0.0
                    val originKm = origin.distanceKm ?: 0.0
                    val destKm = dest.distanceKm ?: totalKm
                    var coveredKm = originKm
                    if (lastDeparted != null) {
                        val from = stops[lastDeparted].distanceKm ?: 0.0
                        val to = nextIndex?.let { stops[it].distanceKm } ?: from
                        coveredKm = from + (to - from) * fraction
                    }
                    val span = destKm - originKm
                    progress = if (span > 0) min(1.0, max(0.0, (coveredKm - originKm) / span)) else 0.0
                }
                Status.upcoming, Status.cancelled -> progress = 0.0
            }

            // The stop to show next, and the platform that matters now.
            var nextName: String? = null
            var nextTime: Instant? = null
            var platform: String? = null
            val delay: Double
            when (status) {
                Status.running -> {
                    if (nextIndex != null && nextIndex <= segment.dest) {
                        val next = stops[nextIndex]
                        nextName = next.name
                        nextTime = next.expectedArrival ?: next.scheduledArrival ?: next.expectedDeparture ?: next.scheduledDeparture
                    }
                    platform = dest.platform
                    delay = train.live?.delayMinutes ?: nextIndex?.let { stops[it].delayMinutes } ?: dest.delayMinutes ?: 0.0
                }
                Status.upcoming -> {
                    nextName = origin.name
                    nextTime = depExpected
                    platform = origin.platform
                    delay = origin.delayMinutes ?: train.live?.delayMinutes ?: 0.0
                }
                Status.arrived -> {
                    platform = dest.platform
                    delay = dest.delayMinutes ?: train.live?.delayMinutes ?: 0.0
                }
                Status.cancelled -> delay = 0.0
            }

            return TrainLiveState(
                status = status,
                delayMinutes = delay.rounded().toInt(),
                nextStopName = nextName,
                nextStopArrival = nextTime?.timeIntervalSince1970,
                destinationArrival = (arrExpected ?: now).timeIntervalSince1970,
                platform = platform?.let { if (it.isEmpty() || it == "–") null else it },
                progress = progress,
                updatedAt = updatedAt,
            )
        }
    }
}

/**
 * The part of a Live Activity that never changes: which train, which day,
 * from where to where.
 *
 * Part of the contract with the server: push-to-start payloads name this
 * type (`"attributes-type": "TrainActivityAttributes"`) and send these
 * properties under their synthesized `Codable` keys. Don't rename either
 * without changing `backend/src/push/model.ts`.
 */
@Serializable
data class TrainActivityAttributes(
    var trainNumber: String,
    var trainName: String,
    /** Journey start date, `yyyy-MM-dd`. */
    var date: String,
    var fromCode: String,
    var toCode: String,
    var fromName: String,
    var toName: String,
    /**
     * Scheduled departure from your station, Unix seconds, for "Left 17:00".
     * Set when the app starts the Live Activity; null when the server starts
     * it with a push (it doesn't send this), and then the line is left out.
     */
    var departure: Double? = null,
) {
    /** Same id as the app's `Trip.id`. */
    val tripID: String get() = "$trainNumber-$date"

    companion object {
        /**
         * The fixed part for `train`, between `fromCode` and `toCode` (the whole
         * route when they are missing or not on it).
         */
        fun make(train: TrainDTO, fromCode: String?, toCode: String?): TrainActivityAttributes {
            val segment = RouteSegment(stops = train.stops, fromCode = fromCode, toCode = toCode)
            val origin = train.stops.getOrNull(segment.origin)
            val dest = train.stops.getOrNull(segment.dest)
            return TrainActivityAttributes(
                trainNumber = train.number,
                trainName = train.name,
                date = train.date,
                fromCode = origin?.code ?: train.from.code,
                toCode = dest?.code ?: train.to.code,
                fromName = origin?.name ?: train.from.name,
                toName = dest?.name ?: train.to.name,
            )
        }
    }
}

// MARK: Building from backend data

/** Your part of a train's route: the stop you board at and the one you leave at. */
internal class RouteSegment(stops: List<StopDTO>, fromCode: String?, toCode: String?) {
    val origin: Int
    val dest: Int

    init {
        val last = max(0, stops.size - 1)
        val a = fromCode?.let { code -> stops.indexOfFirst { it.code.uppercase() == code.uppercase() }.takeIf { it >= 0 } } ?: 0
        val b = toCode?.let { code -> stops.indexOfLast { it.code.uppercase() == code.uppercase() }.takeIf { it >= 0 } } ?: last
        if (a < b) {
            origin = a
            dest = b
        } else {
            origin = 0
            dest = last
        }
    }
}

// MARK: Home-screen widget

/** One saved train as the home-screen widget sees it. */
@Serializable
data class WidgetTrain(
    var info: TrainActivityAttributes,
    /** Expected departure from your station, Unix seconds. */
    var departure: Double,
    var state: TrainLiveState,
    /** The booking before departure, `Confirmed` or `WL 12`; null without a PNR. */
    var booking: String? = null,
    /** True when every passenger on the booking is confirmed. */
    var bookingConfirmed: Boolean? = null,
) {
    val id: String get() = info.tripID
    val departureDate: Instant get() = instantSince1970(departure)

    /** The lines to show for this train at `now`. */
    fun lines(at: Instant): WidgetLines = WidgetLines(info = info, state = state, departure = departure, now = at)

    companion object {
        fun make(train: TrainDTO, fromCode: String?, toCode: String?, now: Instant): WidgetTrain {
            val info = TrainActivityAttributes.make(train = train, fromCode = fromCode, toCode = toCode)
            val segment = RouteSegment(stops = train.stops, fromCode = fromCode, toCode = toCode)
            val origin = train.stops.getOrNull(segment.origin)
            val departure = origin?.expectedDeparture ?: origin?.scheduledDeparture ?: origin?.scheduledArrival ?: now
            return WidgetTrain(
                info = info,
                departure = departure.timeIntervalSince1970,
                state = TrainLiveState.make(train = train, fromCode = fromCode, toCode = toCode, now = now),
            )
        }
    }
}

/** Swift tuple `(text: String, confirmed: Bool)` of `Trip.widgetBooking`. */
data class WidgetBooking(val text: String, val confirmed: Boolean)

/**
 * The booking as the widgets show it before departure: (`Confirmed`,
 * true) or (`WL 12`, false). Null without a PNR, or once the row shows
 * the running status instead.
 */
val Trip.widgetBooking: WidgetBooking?
    get() {
        if (!(statusLabel == tr("Seat") || statusLabel == tr("Waitlist"))) return null
        return WidgetBooking(text = statusValue, confirmed = statusKind == StatusKind.good)
    }

/** What the app leaves for the widget to read (an App Group file on iOS). */
@Serializable
data class WidgetSnapshot(
    var trains: List<WidgetTrain>,
    var writtenAt: Double,
) {
    /**
     * The train to show at `now`: one on its way, else the next to leave.
     * The snapshot can be hours old, so a train that should have left by now
     * counts as on its way.
     */
    fun current(at: Instant): WidgetTrain? {
        val t = at.timeIntervalSince1970
        val moving = trains
            .filter { train ->
                if (!(train.state.destinationArrival > t - 1800)) return@filter false
                train.state.status == TrainLiveState.Status.running ||
                    (train.state.status == TrainLiveState.Status.upcoming && train.departure <= t)
            }
            .minWithOrNull(compareBy { it.departure })
        if (moving != null) return moving
        return trains
            .filter { (it.state.status == TrainLiveState.Status.upcoming || it.state.status == TrainLiveState.Status.cancelled) && it.departure > t }
            .minWithOrNull(compareBy { it.departure })
    }

    /**
     * Trains still to come or on their way at `now`, the one `current`
     * shows included: the count in the large widget's header.
     */
    fun remaining(at: Instant): List<WidgetTrain> {
        val t = at.timeIntervalSince1970
        return trains
            .filter { train ->
                when (train.state.status) {
                    TrainLiveState.Status.upcoming, TrainLiveState.Status.running -> train.state.destinationArrival > t - 1800
                    TrainLiveState.Status.cancelled -> train.departure > t
                    TrainLiveState.Status.arrived -> false
                }
            }
            .sortedWith { a, b -> a.departure.compareTo(b.departure) }
    }

    /**
     * The trains after the one `current` shows, soonest first: the rows
     * under the big card in the large widget.
     */
    fun later(at: Instant, limit: Int): List<WidgetTrain> {
        val shown = current(at)?.id
        val t = at.timeIntervalSince1970
        return remaining(at).filter { it.id != shown && it.departure > t }.take(limit)
    }

    companion object {
        const val fileName = "widget-snapshot.json"

        /**
         * When the widgets should redraw so their countdowns stay right: every
         * minute for the next hour, every five minutes up to six hours, and at
         * each moment in `events` (Unix seconds) within twelve hours.
         */
        fun timelineDates(from: Instant, events: List<Double>): List<Instant> {
            val nowSeconds = from.timeIntervalSince1970
            val start = floor(nowSeconds / 60) * 60
            val moments = HashSet<Double>()
            moments.add(nowSeconds)
            for (minute in 1..60) moments.add(start + minute.toDouble() * 60)
            for (step in 65..360 step 5) moments.add(start + step.toDouble() * 60)
            val horizon = nowSeconds + 12 * 3600
            for (event in events) if (event > nowSeconds && event < horizon) moments.add(event)
            return moments.sorted().map { instantSince1970(it) }
        }
    }
}

// MARK: What the widgets say

/**
 * The words the Lock Screen, the Dynamic Island and the widgets show for
 * one train at one moment: the departure-board cells and the lines around
 * the track.
 */
class WidgetLines(
    val info: TrainActivityAttributes,
    val state: TrainLiveState,
    /** Departure from your station, Unix seconds, when known. */
    val departure: Double?,
    val now: Instant,
) {
    enum class Phase { upcoming, running, arrived, cancelled }

    /**
     * Read before departure, but the departure time has passed since: the
     * train is taken to be on its way.
     */
    val guessed: Boolean
        get() {
            if (state.status != TrainLiveState.Status.upcoming || departure == null) return false
            return departure <= now.timeIntervalSince1970
        }

    val phase: Phase
        get() = when (state.status) {
            TrainLiveState.Status.cancelled -> Phase.cancelled
            TrainLiveState.Status.arrived -> Phase.arrived
            TrainLiveState.Status.running -> Phase.running
            TrainLiveState.Status.upcoming -> if (guessed) Phase.running else Phase.upcoming
        }

    /** `On time`, `25m late`, `Cancelled`, `Arrived`. */
    val status: String
        get() = if (phase == Phase.arrived && state.delayMinutes <= 0) tr("Arrived") else state.delayText

    /** What the countdown counts to: leaving before departure, arriving after. */
    val countdownTarget: Instant?
        get() = when (phase) {
            Phase.upcoming -> state.nextStopDate ?: departure?.let { instantSince1970(it) }
            Phase.running -> state.destinationDate
            Phase.arrived, Phase.cancelled -> null
        }

    /** `Leaves in`, `Arrives in`. */
    val countdownLabel: String
        get() = when (phase) {
            Phase.upcoming -> tr("Leaves in")
            Phase.running -> tr("Arrives in")
            Phase.arrived -> tr("Arrived")
            Phase.cancelled -> tr("Cancelled")
        }

    /** `10h 22m`, `1d 18h`, `14m`, `Now`; `–` when there is nothing to count to. */
    val countdown: String
        get() {
            val target = countdownTarget ?: return "–"
            return span(from = now, to = target)
        }

    /** `Left 17:00` or `Leaves 17:00`; empty when the departure isn't known. */
    val departureLine: String
        get() {
            val departure = departure ?: return ""
            val time = IST.time(instantSince1970(departure))
            return if (phase == Phase.upcoming) tr("Leaves %@", time) else tr("Left %@", time)
        }

    /** `Arrives 08:32`, `Arrived 08:32`, `Not running`. */
    val arrivalLine: String
        get() = when (phase) {
            Phase.cancelled -> tr("Not running")
            Phase.arrived -> tr("Arrived %@", IST.time(state.destinationDate))
            Phase.upcoming, Phase.running -> tr("Arrives %@", IST.time(state.destinationDate))
        }

    /** The first departure-board cell's heading. */
    val stopLabel: String
        get() = when (phase) {
            Phase.upcoming -> tr("Boarding")
            Phase.running -> tr("Next stop")
            Phase.arrived -> tr("Arrived at")
            Phase.cancelled -> tr("Status")
        }

    /** `Ratlam Jn 00:25`, or just `New Delhi` when the next stop is yours. */
    val stop: String
        get() = when (phase) {
            Phase.upcoming -> info.fromName
            Phase.running -> {
                val name = state.nextStopName
                if (guessed || name == null) {
                    info.toName
                } else {
                    val date = state.nextStopDate
                    if (name == info.toName || date == null) name else "$name ${IST.time(date)}"
                }
            }
            Phase.arrived -> info.toName
            Phase.cancelled -> tr("Not running")
        }

    /** The small line under a small widget's track: `Next Ratlam Jn 00:25`. */
    val nextLine: String
        get() = when (phase) {
            Phase.upcoming -> departureLine
            Phase.running -> if (stop == info.toName) tr("Next %@", info.toName) else tr("Next %@", stop)
            Phase.arrived -> arrivalLine
            Phase.cancelled -> tr("This train is not running")
        }

    /** Before departure your boarding platform; after, your arrival platform. */
    val platform: String? get() = state.platform

    /** How far along the track to draw the train, 0...1. */
    val progress: Double
        get() = when (phase) {
            Phase.arrived -> 1.0
            Phase.upcoming, Phase.cancelled -> 0.0
            Phase.running -> if (guessed) 0.0 else min(1.0, max(0.0, state.progress))
        }

    /** The Lock Screen's small rectangular widget: `Platform 3 · in 14m`. */
    val platformLine: String
        get() {
            val moving = phase == Phase.upcoming || phase == Phase.running
            val due = countdown == tr("Now")
            val platform = platform
            val whenText = if (!moving) {
                status
            } else if (platform == null) {
                if (due) {
                    if (phase == Phase.upcoming) tr("Leaving now") else tr("Arriving now")
                } else {
                    if (phase == Phase.upcoming) tr("Leaves in %@", countdown) else tr("Arrives in %@", countdown)
                }
            } else {
                if (due) tr("now") else tr("in %@", countdown)
            }
            if (platform == null) return whenText
            return tr("Platform %@ · %@", platform, whenText)
        }

    companion object {
        /** `10h 22m` from `now` to `date`, `Now` once it has come. `Now` stays English: the apps compare `countdown` with it. */
        fun span(from: Instant, to: Instant): String {
            val minutes = (to.timeIntervalSince(from) / 60).rounded().toInt()
            return if (minutes <= 0) tr("Now") else Format.span(minutes = minutes)
        }
    }
}

// MARK: App Group

object AppGroup {
    /**
     * The App Group shared by the iOS app and its widget extension, worked out
     * from the running bundle's ID: `group.in.co.trainy.app` in the App Store
     * build. Development installs signed by xtool get a prefixed bundle ID
     * (`XTL-1234ABCD.in.co.trainy.app`) and a group to match
     * (`group.XTL-1234ABCD.in.co.trainy.app`), which this follows too.
     * Android needs no group (the widget runs in the app); kept for parity.
     */
    fun identifier(bundleID: String): String {
        var id = bundleID
        val suffix = ".widgets"
        if (id.endsWith(suffix)) id = id.dropLast(suffix.length)
        return "group.$id"
    }
}
