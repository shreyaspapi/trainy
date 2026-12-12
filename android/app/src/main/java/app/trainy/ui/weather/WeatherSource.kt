package app.trainy.ui.weather

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.trainy.core.Coordinate
import app.trainy.core.TrainyAPI
import app.trainy.core.WeatherDTO
import app.trainy.core.weather
import app.trainy.store.AppConfig
import java.net.URI
import java.time.Instant

/**
 * Where the Android app gets its weather: the backend's WeatherKit proxy
 * (`GET /v1/weather`), standing in for the on-device WeatherKit of iOS.
 *
 * One answer carries the current conditions and ten days of hours, so it is
 * kept per station for 20 minutes (the backend caches as long) and shared by
 * [WeatherCenter] and [WeatherMapCenter]: opening a train after the map has
 * asked about its stations costs nothing. Used from the main thread only.
 */
internal object WeatherSource {
    /** How long an answer is reused. */
    private const val maxAge = 20L * 60

    private val api by lazy { TrainyAPI(URI(AppConfig.server)) }
    private val cache = mutableMapOf<String, Pair<Instant, WeatherDTO>>()

    /**
     * Who the data comes from and its legal page, as the last answer gave
     * them; WeatherKit's terms ask for both wherever its data is shown.
     * Starts with the values the backend always sends, so it can be shown
     * before the first answer. The link shown is always Apple's attribution
     * page (`TrainyLinks.weatherAttribution`), as on iOS.
     */
    var attribution by mutableStateOf(
        WeatherDTO.Attribution(serviceName = "Apple Weather", legalPageURL = "https://developer.apple.com/weatherkit/data-source-attribution/")
    )
        private set

    /**
     * The weather at a station, with its hourly forecast when [hours] is true.
     * A cached answer with hours also serves a request without. Null when the
     * server can't be reached or has no weather.
     */
    suspend fun weather(code: String, coordinate: Coordinate, hours: Boolean, now: Instant = Instant.now()): WeatherDTO? {
        val keys = if (hours) listOf("$code|h") else listOf("$code|c", "$code|h")
        for (key in keys) {
            val cached = cache[key] ?: continue
            if (now.epochSecond - cached.first.epochSecond < maxAge) return cached.second
        }
        val answer = try {
            api.weather(coordinate, hours = hours)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            return null
        }
        cache[keys.first()] = now to answer
        attribution = answer.attribution
        return answer
    }
}
