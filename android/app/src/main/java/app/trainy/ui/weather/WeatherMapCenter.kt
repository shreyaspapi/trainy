package app.trainy.ui.weather

import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trainy.TrainyApplication
import app.trainy.core.JourneyWeather
import app.trainy.core.RoutePoint
import app.trainy.core.RouteWeather
import app.trainy.core.Trip
import app.trainy.core.WeatherSpot
import app.trainy.store.Prefs
import app.trainy.ui.map.MapWeatherSpot
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.time.Instant
import kotlin.math.abs

/**
 * Weather on the Map's layers. The enum lives in core (`RouteWeather.kt`)
 * with the Swift titles; this is its name in the UI package.
 */
typealias WeatherLayer = app.trainy.core.WeatherLayer

/**
 * Weather on the Map: readings at up to ten stations along one train's
 * route, either now or for the time the train gets there. Port of the iOS
 * `WeatherMapCenter`, with the data from the backend ([WeatherSource], which
 * keeps each station's answer for 20 minutes, so moving the map doesn't ask again).
 *
 * The chosen [layer] is the iOS `@AppStorage("weatherLayer")`, kept under the
 * same key in the "trainy" preferences. The root screen calls [load] with it
 * (or `none` for non-members) and draws [spots] on the map.
 */
object WeatherMapCenter {
    private val prefs: SharedPreferences by lazy { Prefs.defaults(TrainyApplication.instance) }

    private var chosen by mutableStateOf(readLayer())

    /** Keeps [layer] right if anything else writes the key. Held here so it isn't garbage collected. */
    private val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == KEY) chosen = readLayer()
    }

    init {
        prefs.registerOnSharedPreferenceChangeListener(listener)
    }

    /** The layer the user picked, remembered across launches. Pro only; the caller checks membership. */
    var layer: WeatherLayer
        get() = chosen
        set(value) {
            chosen = value
            prefs.edit().putString(KEY, value.rawValue).apply()
        }

    /** What the map shows now: the readings in route order. */
    var readings by mutableStateOf<List<WeatherSpot>>(emptyList())
        private set

    /** [readings] as map marks, with the icon and rain colour of each. */
    var spots by mutableStateOf<List<MapWeatherSpot>>(emptyList())
        private set

    /** Which trip and layer [readings] are for ("tripID|layer"), or null when nothing is shown. */
    var shownKey by mutableStateOf<String?>(null)
        private set

    var loading by mutableStateOf(false)
        private set

    /**
     * Loads [layer] along [trip]'s route; `none`, no trip, a sample or an
     * arrived train clears the map. Stations the train has passed are left
     * out of a forecast. Never throws; a station that can't be read is skipped.
     */
    suspend fun load(trip: Trip?, layer: WeatherLayer) {
        if (layer == WeatherLayer.none || trip == null || trip.isSample || trip.hasArrived) {
            show(emptyList())
            shownKey = null
            return
        }
        val now = Instant.now()
        var points = RouteWeather.points(stops = trip.stops, fromCode = trip.fromCode, toCode = trip.toCode, departure = trip.depTime, arrival = trip.arrTime)
        if (layer == WeatherLayer.forecast) points = points.filter { it.time > now.minusSeconds(1800) }
        loading = true
        try {
            val found = coroutineScope { points.map { async { spot(it, layer, now) } }.awaitAll() }
            // awaitAll keeps the route order.
            show(found.filterNotNull())
            shownKey = "${trip.id}|${layer.rawValue}"
        } finally {
            loading = false
        }
    }

    private suspend fun spot(point: RoutePoint, layer: WeatherLayer, now: Instant): WeatherSpot? {
        if (layer == WeatherLayer.now) {
            val current = WeatherSource.weather(point.code, point.coordinate, hours = false, now = now)?.current ?: return null
            val intensity = current.precipitationIntensity
            return WeatherSpot(
                point = point.copy(time = now),
                symbol = current.conditionCode,
                celsius = current.celsius,
                precipitationChance = if (intensity > 0.1) 1.0 else 0.0,
                intensity = intensity,
                stormy = RouteWeather.isStormy(condition = current.condition, intensity = intensity),
            )
        }
        val time = point.time
        if (!JourneyWeather.canForecast(time, now)) return null
        val hours = WeatherSource.weather(point.code, point.coordinate, hours = true, now = now)?.hours ?: return null
        val hour = hours
            .filter { abs(it.date.epochSecond - time.epochSecond) <= 3600 }
            .minByOrNull { abs(it.date.epochSecond - time.epochSecond) } ?: return null
        // The backend's hours carry a chance of rain but no amount, so a forecast
        // shows rain from the chance (level 1) and storms from the conditions.
        return WeatherSpot(
            point = point,
            symbol = hour.conditionCode,
            celsius = hour.celsius,
            precipitationChance = hour.precipitationChance,
            intensity = 0.0,
            stormy = RouteWeather.isStormy(condition = hour.condition, intensity = 0.0),
        )
    }

    private fun show(found: List<WeatherSpot>) {
        readings = found
        spots = found.map { spot ->
            MapWeatherSpot(
                id = spot.id,
                name = spot.name,
                coordinate = spot.coordinate,
                label = JourneyWeather.degrees(spot.celsius),
                level = spot.level,
                color = WeatherIcons.fill(spot),
                icon = WeatherIcons.icon(spot),
                stormy = spot.stormy,
            )
        }
    }

    private const val KEY = "weatherLayer"

    private fun readLayer(): WeatherLayer =
        runCatching { prefs.getString(KEY, null) }.getOrNull()?.let { WeatherLayer.fromRawValue(it) } ?: WeatherLayer.none
}
