@file:UseSerializers(InstantSerializer::class)

package app.trainy.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.UseSerializers
import java.time.Instant
import java.util.Locale

/**
 * The answer of `GET /v1/weather`: the backend's WeatherKit proxy, which the
 * Android app uses in place of the on-device WeatherKit the iOS app calls.
 * Not wrapped in the `{ data }` envelope (the decoder accepts both).
 */
@Serializable
data class WeatherDTO(
    val current: Current,
    /** Hourly forecast for up to ten days, from the current hour; empty when asked with `hours=false`. */
    val hours: List<Hour> = emptyList(),
    val attribution: Attribution,
) {
    @Serializable
    data class Current(
        val celsius: Double,
        /** WeatherKit's condition code, for example `PartlyCloudy`. */
        val conditionCode: String,
        /** For example "Partly Cloudy". */
        val condition: String,
        /** Rain or snow falling now, in millimetres an hour. */
        val precipitationIntensity: Double = 0.0,
    )

    @Serializable
    data class Hour(
        val date: Instant,
        val celsius: Double,
        val conditionCode: String,
        val condition: String,
        /** 0...1 */
        val precipitationChance: Double = 0.0,
    )

    /** WeatherKit's terms ask for the service name and a link to its legal page next to the data. */
    @Serializable
    data class Attribution(
        val serviceName: String,
        val legalPageURL: String,
    )

    /** The forecast hours as core's [ForecastHour], with the condition code as the `symbol`. */
    val forecastHours: List<ForecastHour>
        get() = hours.map {
            ForecastHour(
                date = it.date,
                celsius = it.celsius,
                symbol = it.conditionCode,
                condition = it.condition,
                precipitationChance = it.precipitationChance,
            )
        }
}

/**
 * Current conditions at a place and, with [hours], its hourly forecast.
 * Coordinates are sent with four decimals (about 10 m), which is plenty for
 * weather and keeps the URL, and so the server's cache key, stable.
 */
suspend fun TrainyAPI.weather(coordinate: Coordinate, hours: Boolean = true): WeatherDTO =
    get(
        "v1/weather",
        mapOf(
            "lat" to String.format(Locale.US, "%.4f", coordinate.latitude),
            "lon" to String.format(Locale.US, "%.4f", coordinate.longitude),
            "hours" to hours.toString(),
        ),
    )
