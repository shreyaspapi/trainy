package app.trainy.ui.weather

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trainy.core.Coordinate
import app.trainy.core.EndWeather
import app.trainy.core.JourneyWeather
import app.trainy.core.Trip
import java.time.Instant

/**
 * The forecast at both ends of a journey, for the times the train is there:
 * the weather card and the Good to Know advice of the train sheet. Port of
 * the iOS `WeatherCenter`; the data comes from the backend's WeatherKit proxy
 * through [WeatherSource], which keeps each station's answer for 20 minutes,
 * so reopening a train doesn't ask again.
 *
 * Compose state: reading [ends] in a composable redraws it when a load lands.
 * Show [WeatherAttribution] next to anything drawn from it.
 */
object WeatherCenter {
    data class Ends(
        val departure: EndWeather? = null,
        val arrival: EndWeather? = null,
    ) {
        val isEmpty: Boolean get() = departure == null && arrival == null
    }

    /** By trip ID. */
    var ends by mutableStateOf<Map<String, Ends>>(emptyMap())
        private set

    /** The service named in the attribution ("Apple Weather"). */
    val serviceName: String get() = WeatherSource.attribution.serviceName

    /** WeatherKit's legal page; its terms ask for a link to it next to the forecast. */
    val legalURL: String get() = app.trainy.ui.settings.TrainyLinks.weatherAttribution

    /**
     * Loads the weather where [trip] leaves and arrives. Call it when the
     * train's sheet opens (from a `LaunchedEffect`); it never throws, and an
     * end the backend can't forecast is left out.
     */
    suspend fun load(trip: Trip) {
        if (trip.isSample || trip.hasArrived) {
            // Nothing to forecast once the train is in; drop what was shown.
            ends = ends - trip.id
            return
        }
        val now = Instant.now()
        // Once on board, the departure end is behind you.
        val departure = if (trip.isLive) null else end(trip.fromCode, trip.fromCity, trip.depTime, trip.fromCoordinate, now)
        val arrival = end(trip.toCode, trip.toCity, trip.arrTime, trip.toCoordinate, now)
        ends = ends + (trip.id to Ends(departure, arrival))
    }

    private suspend fun end(code: String, city: String, time: Instant?, coordinate: Coordinate?, now: Instant): EndWeather? {
        if (time == null || coordinate == null || !JourneyWeather.canForecast(time, now)) return null
        val weather = WeatherSource.weather(code, coordinate, hours = true, now = now) ?: return null
        val hour = JourneyWeather.hour(nearest = time, hours = weather.forecastHours) ?: return null
        return EndWeather(code = code, city = city, time = time, hour = hour)
    }
}
