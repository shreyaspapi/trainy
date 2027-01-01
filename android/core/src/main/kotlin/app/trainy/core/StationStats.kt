package app.trainy.core

import kotlinx.serialization.Serializable

// Stations: how India's big stations are doing right now, from the trains the
// Trainy server already follows (no extra calls to the rail data providers).
//
//     GET /v1/stations/stats?window=3h|today&region=all|north|...

enum class StatsWindow(val rawValue: String) {
    threeHours("3h"), today("today");

    val id: String get() = rawValue
    val title: String get() = if (this == threeHours) tr("Now") else tr("Today")
    val detail: String get() = if (this == threeHours) tr("The last 3 hours") else tr("Since midnight")

    companion object {
        fun fromRawValue(rawValue: String): StatsWindow? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

enum class StatsRegion {
    all, north, west, south, east, central, northeast;

    val rawValue: String get() = name
    val id: String get() = rawValue

    val title: String
        get() = when (this) {
            all -> tr("All")
            north -> tr("North")
            west -> tr("West")
            south -> tr("South")
            east -> tr("East")
            central -> tr("Central")
            northeast -> tr("Northeast")
        }

    companion object {
        fun fromRawValue(rawValue: String): StatsRegion? = entries.firstOrNull { it.name == rawValue }
    }
}

@Serializable
enum class StationSeverity {
    good, minor, major;

    val rawValue: String get() = name
}

@Serializable
data class DelaySummaryDTO(
    val count: Int,
    val onTimePercent: Int,
    val averageDelayMinutes: Int,
    val cancelledPercent: Int,
)

@Serializable
data class StationDelayDTO(
    val code: String,
    val name: String,
    val region: String?,
    val lat: Double?,
    val lon: Double?,
    val departures: DelaySummaryDTO?,
    val arrivals: DelaySummaryDTO?,
    val severity: StationSeverity,
) {
    val id: String get() = code

    val coordinate: Coordinate?
        get() {
            val lat = lat ?: return null
            val lon = lon ?: return null
            return Coordinate(latitude = lat, longitude = lon)
        }

    /** On-time share over departures and arrivals together, or null with no trains. */
    val onTimePercent: Int?
        get() {
            val parts = listOfNotNull(departures, arrivals)
            val total = parts.sumOf { it.count }
            if (total <= 0) return null
            val weighted = parts.sumOf { it.onTimePercent * it.count }
            return (weighted.toDouble() / total.toDouble()).rounded().toInt()
        }

    /** Departures and arrivals counted together. */
    val trains: Int get() = (departures?.count ?: 0) + (arrivals?.count ?: 0)
}

@Serializable
data class StationStatsDTO(
    val window: String,
    val region: String,
    val generatedAt: String,
    val stations: List<StationDelayDTO>,
)

object StationBoardSummary {
    /** Swift tuple `(title: String, severity: StationSeverity, stations: [StationDelayDTO])`. */
    data class Group(val title: String, val severity: StationSeverity, val stations: List<StationDelayDTO>)

    /**
     * "Major Issues", "Minor Delays" and "Running Well", worst first, each
     * sorted by how many trains it saw. `mine` (stations on the user's
     * trains) is shown apart as For You and left out of the groups.
     */
    fun groups(stations: List<StationDelayDTO>, mine: Set<String>): List<Group> {
        val rest = stations.filter { it.code !in mine }
        val order = listOf(tr("Major Issues") to StationSeverity.major, tr("Minor Delays") to StationSeverity.minor, tr("Running Well") to StationSeverity.good)
        return order.mapNotNull { (title, severity) ->
            val list = rest.filter { it.severity == severity }
                .sortedWith { a, b -> if (a.trains != b.trains) b.trains.compareTo(a.trains) else a.name.compareTo(b.name) }
            if (list.isEmpty()) null else Group(title, severity, list)
        }
    }

    /** "1h 12m", "52m" or "On time". */
    fun delay(minutes: Int): String = if (minutes <= 0) tr("On time") else Format.span(minutes = minutes)
}

/**
 * How stations are doing: on-time share, delays and cancellations, from
 * trains the server already follows. (A method of `TrainyAPI` in Swift.)
 */
suspend fun TrainyAPI.stationStats(window: StatsWindow, region: StatsRegion): StationStatsDTO =
    get("v1/stations/stats", mapOf("window" to window.rawValue, "region" to region.rawValue), StationStatsDTO.serializer())
