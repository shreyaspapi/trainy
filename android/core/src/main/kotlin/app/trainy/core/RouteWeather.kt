package app.trainy.core

import java.time.Instant
import kotlin.math.max
import kotlin.math.min

/**
 * Weather on the map: rain and storms at stations along the user's route,
 * from WeatherKit, either right now or when the train gets there.
 */
enum class WeatherLayer(val rawValue: String) {
    now("now"),
    forecast("forecast"),
    none("none");

    val id: String get() = rawValue

    val title: String
        get() = when (this) {
            now -> tr("Rain Now")
            forecast -> tr("When You Pass")
            none -> tr("None")
        }

    val detail: String
        get() = when (this) {
            now -> tr("Rain and storms right now at stations on your route")
            forecast -> tr("The weather at each station for the time your train gets there")
            none -> ""
        }

    companion object {
        /** Swift `WeatherLayer(rawValue:)`. */
        fun fromRawValue(rawValue: String): WeatherLayer? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

/** A station on the route to ask the weather for, and when the train is there. */
data class RoutePoint(
    val code: String,
    val name: String,
    val coordinate: Coordinate,
    val time: Instant,
)

/** The weather at one point, as the map shows it. */
data class WeatherSpot(
    val code: String,
    val name: String,
    val coordinate: Coordinate,
    val time: Instant,
    val symbol: String,
    val celsius: Double,
    val precipitationChance: Double,
    /** Rain in millimetres an hour. */
    val intensity: Double,
    val stormy: Boolean,
) {
    constructor(point: RoutePoint, symbol: String, celsius: Double, precipitationChance: Double, intensity: Double, stormy: Boolean) :
        this(point.code, point.name, point.coordinate, point.time, symbol, celsius, precipitationChance, intensity, stormy)

    val id: String get() = code

    /** 0 dry, 1 light, 2 moderate, 3 heavy or a storm. */
    val level: Int
        get() {
            if (stormy || intensity >= 7.6) return 3
            if (intensity >= 2.5) return 2
            if (intensity > 0.1 || precipitationChance >= JourneyWeather.rainLikely) return 1
            return 0
        }
}

object RouteWeather {
    /** At most this many stations get a reading, so a long route stays cheap. */
    const val maxPoints = 10

    /**
     * The traveller's stations from `fromCode` to `toCode`, spread evenly
     * along the way, each with the time the train is expected there:
     * worked out from the distance travelled between departure and arrival.
     */
    fun points(stops: List<Stop>, fromCode: String, toCode: String, departure: Instant?, arrival: Instant?): List<RoutePoint> {
        if (departure == null || arrival == null || arrival <= departure) return emptyList()
        val start = stops.indexOfFirst { it.code == fromCode }
        val end = stops.indexOfLast { it.code == toCode }
        if (start < 0 || end < 0 || end <= start) return emptyList()
        val segment = stops.subList(start, end + 1).toList()
        val firstKm = segment.first().km
        val span = max(1, segment.last().km - firstKm)
        val picked = spread(segment, count = maxPoints)
        return picked.map { stop ->
            val fraction = min(1.0, max(0.0, (stop.km - firstKm).toDouble() / span.toDouble()))
            RoutePoint(
                code = stop.code,
                name = stop.name,
                coordinate = stop.coordinate,
                time = departure.addingTimeInterval(arrival.timeIntervalSince(departure) * fraction),
            )
        }
    }

    /** `count` items spread evenly, always keeping the first and the last. */
    internal fun <T> spread(items: List<T>, count: Int): List<T> {
        if (!(items.size > count && count >= 2)) return items
        return (0 until count).map { items[(it.toDouble() * (items.size - 1).toDouble() / (count - 1).toDouble()).rounded().toInt()] }
    }

    /** True for conditions that can slow a train: thunder, a cyclone or very heavy rain. */
    fun isStormy(condition: String, intensity: Double): Boolean {
        val name = condition.lowercase()
        return name.contains("thunder") || name.contains("hurricane") || name.contains("tropical storm") || intensity >= 15
    }

    /**
     * "Storm likely near Ratlam around 02:10. It may slow your train." for
     * the first stormy station the train has yet to reach, or null.
     */
    fun warning(spots: List<WeatherSpot>, now: Instant): String? {
        val spot = spots.firstOrNull { it.stormy && it.time > now.addingTimeInterval(-1800.0) } ?: return null
        return tr("Storm likely near %@ around %@. It may slow your train.", spot.name, IST.time(spot.time))
    }
}
