package app.trainy.core

import kotlinx.serialization.Serializable
import java.time.Instant
import java.util.UUID

// The shapes the screens draw. Everything here is already formatted for
// display; `TripBuilder` produces these from backend data and `SampleData`
// holds a built-in set for when no server is reachable.

/** Colour meaning of a status. The UI maps this to an actual colour. */
enum class StatusKind {
    good, warn, bad, hot, neutral
}

enum class StopState {
    departed, next, upcoming
}

@Serializable
data class Coordinate(
    val latitude: Double,
    val longitude: Double,
)

data class Stop(
    val code: String,
    val name: String,
    val time: String,
    val delay: String,
    val delayKind: StatusKind,
    val platform: String,
    val km: Int,
    val state: StopState,
    val eta: String,
    val coordinate: Coordinate,
    /** Stations up to the next stop that the train runs through without stopping. */
    var passing: List<PassingStation> = emptyList(),
    val id: UUID = UUID.randomUUID(),
)

enum class PassingState {
    passed, next, upcoming
}

/** A station the train runs through without stopping, between two stops. */
data class PassingStation(
    val code: String,
    val name: String,
    /** Estimated time it passes, `HH:mm` IST, or "–" when unknown. */
    val time: String,
    val km: Int,
    val state: PassingState,
    /** Where the station is, when the server knows; helps tell if you are on the line. */
    val coordinate: Coordinate? = null,
) {
    val id: String get() = code
}

data class Seat(
    val coach: String,
    val berth: Int,
    val berthType: String,
    val className: String,
    val classCode: String,
)

data class Passenger(
    val name: String,
    val booked: String,
    val current: String,
    val kind: StatusKind,
    val id: UUID = UUID.randomUUID(),
)

data class Trip(
    val id: String,
    val number: String,
    val name: String,
    val shortName: String,
    val fromCity: String,
    val toCity: String,
    val fromStation: String,
    val toStation: String,
    val fromCode: String,
    val toCode: String,
    val dep: String,
    val arr: String,
    val depDay: String,
    val arrDay: String,
    val depPlatform: String,
    val arrPlatform: String,
    val countdownBig: String,
    val countdownSmall: String,
    val statusLabel: String,
    val statusValue: String,
    val statusKind: StatusKind,
    val headline: String,
    val isLive: Boolean,
    val progress: Double,
    val liveText: String,
    val nextText: String,
    val speed: String,
    val toGo: String,
    val route: List<Coordinate>,
    /** Index in `route` up to which the train has already travelled. */
    var liveIndex: Int? = null,
    /** Exact reported position when the backend gives one. */
    var livePosition: Coordinate? = null,
    val stops: List<Stop>,
    val seat: Seat?,
    val formation: List<String>,
    val pnr: String,
    val date: String,
    val duration: String,
    val distance: String,
    val chart: String,
    val chartPrepared: Boolean,
    val confirmChance: Double?,
    val fare: String,
    val passengers: List<Passenger>,
    /** Journey start date as `yyyy-MM-dd`, used to ask the backend again. */
    var journeyDate: String = "",
    /** True once the train has reached the destination. */
    var hasArrived: Boolean = false,
    /** True when this trip comes from the built-in sample set, not the server. */
    var isSample: Boolean = false,
    /**
     * When the train is expected to leave the traveller's station and reach
     * theirs, and where those two stations are. Used for the weather.
     */
    var depTime: Instant? = null,
    var arrTime: Instant? = null,
    var fromCoordinate: Coordinate? = null,
    var toCoordinate: Coordinate? = null,
) {
    val nextStop: Stop? get() = stops.firstOrNull { it.state == StopState.next }

    /**
     * The station the train runs through next, while it is between two stops
     * and that station comes before the next stop. `null` otherwise.
     */
    val nextPassingStation: PassingStation?
        get() {
            if (!isLive) return null
            return stops.asSequence().flatMap { it.passing.asSequence() }.firstOrNull { it.state == PassingState.next }
        }

    /** "Next station: Dahod · 23:01" while the next station is one without a stop; empty otherwise. */
    val nextStationText: String
        get() {
            val station = nextPassingStation ?: return ""
            return if (station.time == "–") tr("Next station: %@", station.name) else tr("Next station: %@ · %@", station.name, station.time)
        }

    /** Where to draw the train on the map. */
    val position: Coordinate?
        get() {
            livePosition?.let { return it }
            val liveIndex = liveIndex ?: return null
            if (liveIndex !in route.indices) return null
            return route[liveIndex]
        }

    /** The part of the route already covered, ending at the train. */
    val coveredRoute: List<Coordinate>
        get() {
            val liveIndex = liveIndex ?: return emptyList()
            if (liveIndex !in route.indices) return emptyList()
            val covered = route.subList(0, liveIndex + 1).toMutableList()
            val livePosition = livePosition
            if (livePosition != null && livePosition != covered.lastOrNull()) covered.add(livePosition)
            return covered
        }

    val hasTicket: Boolean get() = pnr.isNotEmpty()
}

data class FriendTrip(
    val id: String,
    val name: String,
    val initials: String,
    /** `0xRRGGBB` (Swift `UInt32`). */
    val colorHex: Long,
    val train: String,
    val fromCode: String,
    val dep: String,
    val toCode: String,
    val arr: String,
    val status: String,
    val kind: StatusKind,
    val travelling: Boolean,
    val route: List<Coordinate>,
    val position: Coordinate?,
    /**
     * Where the friend boards and gets off, when the server knows the stops'
     * coordinates. `route` is the whole train's line, which can run further.
     */
    var fromCoordinate: Coordinate? = null,
    var toCoordinate: Coordinate? = null,
    /** Share code this friend's trip was added with; null for sample friends. */
    var shareCode: String? = null,
    /** Other trains this friend has coming up besides the one shown. */
    var moreTrips: Int = 0,
    /** True for a train you added yourself on a friend's behalf. */
    var addedByMe: Boolean = false,
)

data class BoardRow(
    val time: String,
    val name: String,
    val number: String,
    val place: String,
    val status: String,
    val kind: StatusKind,
    val platform: String,
    var hot: Boolean = false,
    var cancelled: Boolean = false,
    /**
     * When the train is due, so boards that cross midnight sort in order
     * (`time` alone would put 00:15 before 22:45). Missing on sample rows.
     */
    var scheduledTime: Instant? = null,
    val id: UUID = UUID.randomUUID(),
)

data class ClassAvailability(
    val code: String,
    val status: String,
    val fare: String,
    val kind: StatusKind,
    val id: UUID = UUID.randomUUID(),
)

data class TrainResult(
    val number: String,
    val name: String,
    val times: String,
    val duration: String,
    val title: String,
    val punctuality: String,
    val punctualityKind: StatusKind,
    val classes: List<ClassAvailability>,
    /** `yyyy-MM-dd` the run left its origin: the date to follow it by. */
    var startDate: String? = null,
    val id: UUID = UUID.randomUUID(),
)

data class AlertItem(
    val title: String,
    val time: String,
    val body: String,
    val id: UUID = UUID.randomUUID(),
)

/** Serializable so a screen can keep the station it shows through rotation. */
data class StationRef(
    val code: String,
    val name: String,
) : java.io.Serializable {
    val id: String get() = code
}

data class TrainRef(
    val number: String,
    val name: String,
) {
    val id: String get() = number
}

/** Delay history of one train, as the Punctuality screen shows it. */
data class Punctuality(
    val averageDelay: Int,
    val onTimePercent: Int?,
    val stations: List<Station>,
    val lastRuns: List<Run>,
    val disruptions: List<Disruption>,
    /** Delay of every recent run, in minutes (0 or less is on time). */
    var runDelays: List<Int> = emptyList(),
) {
    /** Swift tuple `(name: String, minutes: Int)`. */
    data class Station(val name: String, val minutes: Int)

    /** Swift tuple `(day: String, delay: String)`. */
    data class Run(val day: String, val delay: String)

    /** Swift tuple `(title: String, detail: String)`. */
    data class Disruption(val title: String, val detail: String)

    /** How recent runs arrived, for the Arrival Forecast. */
    val forecast: ArrivalForecast get() = ArrivalForecast(delays = runDelays)
}

/** Share of recent runs in each delay band. */
class ArrivalForecast(delays: List<Int>) {
    data class Band(
        val label: String,
        val share: Double,
        val kind: StatusKind,
    ) {
        val id: String get() = label
    }

    val observed: Int = delays.size

    /** Share of runs more than 5 minutes late. */
    val lateShare: Double

    /** Average delay of the late runs, in minutes. */
    val averageLate: Int
    val bands: List<Band>

    init {
        val late = delays.filter { it > 5 }
        lateShare = if (delays.isEmpty()) 0.0 else late.size.toDouble() / delays.size.toDouble()
        averageLate = if (late.isEmpty()) 0 else (late.sum().toDouble() / late.size.toDouble()).rounded().toInt()
        fun share(test: (Int) -> Boolean): Double =
            if (delays.isEmpty()) 0.0 else delays.count(test).toDouble() / delays.size.toDouble()
        bands = listOf(
            Band(label = tr("On time"), share = share { it <= 5 }, kind = StatusKind.good),
            Band(label = tr("Up to 15m late"), share = share { it in 6..15 }, kind = StatusKind.warn),
            Band(label = tr("15–30m late"), share = share { it in 16..30 }, kind = StatusKind.warn),
            Band(label = tr("30–60m late"), share = share { it in 31..60 }, kind = StatusKind.bad),
            Band(label = tr("Over 1h late"), share = share { it > 60 }, kind = StatusKind.bad),
        )
    }
}

/** One finished journey, kept on the phone for the Passport. */
@Serializable
data class PastTrip(
    val number: String,
    val name: String,
    val fromCode: String,
    val toCode: String,
    val fromCity: String,
    val toCity: String,
    /** `yyyy-MM-dd` */
    val date: String,
    val distanceKm: Int,
    val durationMinutes: Int,
    val delayMinutes: Int,
    val classCode: String,
    /** The line travelled, for the Passport map. Missing on trips saved by older versions. */
    var route: List<Coordinate>? = null,
    /** "Lower", "Middle", "Upper", "Side Lower", "Side Upper", "Window"… when the PNR said. */
    var berthType: String? = null,
    /** True when the train was cancelled instead of running. */
    var cancelled: Boolean? = null,
    /**
     * True when no live reading of the run was ever seen (for example a booking
     * added after the journey), so `delayMinutes` is not a real figure. Delay
     * stats leave these trips out instead of counting them as on time.
     */
    var delayUnknown: Boolean? = null,
) {
    val id: String get() = "$number-$date"

    companion object {
        /**
         * Route lines can run to thousands of points; 64 draw the same line at
         * passport scale and keep a big passport well inside the sync limit.
         * (Declared in an extension in Accounts.swift.)
         */
        const val syncRoutePoints = 64
    }
}
