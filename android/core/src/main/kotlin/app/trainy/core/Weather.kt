package app.trainy.core

import java.time.Instant
import kotlin.math.abs

/**
 * One hour of a forecast, reduced to what Trainy shows. The app fills it
 * from the backend's WeatherKit proxy; this module stays free of it so it can
 * be tested anywhere.
 */
data class ForecastHour(
    val date: Instant,
    val celsius: Double,
    /**
     * The conditions as an icon name. On iOS an SF Symbol; on Android the
     * WeatherKit `conditionCode` the backend sends (`PartlyCloudy`).
     */
    val symbol: String,
    /** For example "Partly Cloudy". */
    val condition: String,
    /** Chance of rain or snow in that hour, 0...1. */
    val precipitationChance: Double,
)

/** The weather at one end of a journey, at the time the train is there. */
data class EndWeather(
    val code: String,
    val city: String,
    val time: Instant,
    val hour: ForecastHour,
)

/** A Good to Know line about the weather. */
data class WeatherAdvice(
    val kind: Kind,
    val title: String,
    val detail: String,
) {
    enum class Kind { rain, heat, cold }
}

object JourneyWeather {
    /** WeatherKit's hourly forecast reaches about ten days ahead. */
    const val horizon: TimeInterval = 10.0 * 24 * 3600

    /** An hour's forecast stands for a time at most this far from it. */
    const val tolerance: TimeInterval = 90.0 * 60

    /** A chance of rain from which Trainy says rain is likely. */
    const val rainLikely = 0.5

    /**
     * True when a forecast is worth asking for: the time is at most an hour
     * past and within the ten days a forecast covers.
     */
    fun canForecast(time: Instant, now: Instant): Boolean =
        time > now.addingTimeInterval(-3600.0) && time < now.addingTimeInterval(horizon)

    /** The forecast hour closest to `time`, or null when none is close enough. */
    fun hour(nearest: Instant, hours: List<ForecastHour>): ForecastHour? {
        val gap = { hour: ForecastHour -> abs(hour.date.timeIntervalSince(nearest)) }
        val best = hours.minByOrNull(gap) ?: return null
        if (gap(best) > tolerance) return null
        return best
    }

    /** "28°" */
    fun degrees(celsius: Double): String = "${celsius.rounded().toInt()}°"

    /** "60% rain", or null when rain is unlikely enough not to mention. */
    fun rain(chance: Double): String? =
        if (chance >= 0.2) tr("%lld%% rain", percent(chance)) else null

    /**
     * One line for Good to Know when the weather calls for something, else null.
     * Rain matters most, then heat, then a big drop in temperature, then cold.
     */
    fun advice(departure: EndWeather?, arrival: EndWeather?): WeatherAdvice? {
        val a = arrival
        val d = departure
        if (a != null && a.hour.precipitationChance >= rainLikely) {
            return WeatherAdvice(
                kind = WeatherAdvice.Kind.rain,
                title = tr("Rain likely in %@", a.city),
                detail = tr("%lld%% chance around %@, when you arrive. Keep an umbrella handy.", percent(a.hour.precipitationChance), IST.time(a.time)),
            )
        }
        if (d != null && d.hour.precipitationChance >= rainLikely) {
            return WeatherAdvice(
                kind = WeatherAdvice.Kind.rain,
                title = tr("Rain likely in %@", d.city),
                detail = tr("%lld%% chance around %@, when you leave. Give yourself extra time to reach the station.", percent(d.hour.precipitationChance), IST.time(d.time)),
            )
        }
        if (a != null && a.hour.celsius >= 40) {
            return WeatherAdvice(kind = WeatherAdvice.Kind.heat, title = tr("Very hot in %@", a.city), detail = tr("%@ when you arrive. Carry water.", degrees(a.hour.celsius)))
        }
        if (d != null && a != null && d.hour.celsius - a.hour.celsius >= 10) {
            val drop = (d.hour.celsius - a.hour.celsius).rounded().toInt()
            return WeatherAdvice(
                kind = WeatherAdvice.Kind.cold,
                title = tr("Colder in %@", a.city),
                detail = tr("%@ when you arrive, %lld° colder than %@. Keep a warm layer handy.", degrees(a.hour.celsius), drop, d.city),
            )
        }
        if (a != null && a.hour.celsius <= 8) {
            return WeatherAdvice(kind = WeatherAdvice.Kind.cold, title = tr("Cold in %@", a.city), detail = tr("%@ when you arrive. Keep a warm layer handy.", degrees(a.hour.celsius)))
        }
        return null
    }

    private fun percent(chance: Double): Int = (chance * 100).rounded().toInt()
}
