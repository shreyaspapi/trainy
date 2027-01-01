package app.trainy.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.time.format.DateTimeParseException
import java.time.format.ResolverStyle
import java.time.temporal.ChronoField
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max

/**
 * Indian Standard Time helpers. Every time the app shows is station time, so
 * nothing here depends on the phone's own time zone or language.
 */
object IST {
    val zone: ZoneId = ZoneId.of("Asia/Kolkata")

    // Swift's `IST.calendar` has no counterpart: java.time has no calendar
    // object. Use `date.atZone(IST.zone)` for components, start of day and
    // day arithmetic in Indian time (see PORTING.md).

    // en_US_POSIX in Swift: fixed English names whatever the phone's language.
    private fun formatter(format: String): DateTimeFormatter =
        DateTimeFormatter.ofPattern(format, Locale.US).withZone(zone)

    private val timeFormatter = formatter("HH:mm")
    private val time12Formatter: DateTimeFormatter = DateTimeFormatterBuilder()
        .appendPattern("h:mm ")
        .appendText(ChronoField.AMPM_OF_DAY, mapOf(0L to "am", 1L to "pm"))
        .toFormatter(Locale.US)
        .withZone(zone)
    /**
     * The app's language, for day and month names. English (the default)
     * keeps the fixed US names; other languages get their own names. Digits
     * stay Western either way (java.time's standard decimal style).
     */
    @Volatile var nameLocale: () -> Locale = { Locale.US }
    private val namedFormatters = java.util.concurrent.ConcurrentHashMap<String, DateTimeFormatter>()

    private fun named(format: String): DateTimeFormatter {
        val base = nameLocale()
        val locale = if (base.language.isEmpty() || base.language == "en") Locale.US else base
        return namedFormatters.getOrPut("${locale.toLanguageTag()}|$format") {
            DateTimeFormatter.ofPattern(format, locale).withZone(zone)
        }
    }
    private val isoDayFormatter = formatter("yyyy-MM-dd")
    private val isoDayParser: DateTimeFormatter =
        DateTimeFormatter.ofPattern("uuuu-MM-dd", Locale.US).withResolverStyle(ResolverStyle.STRICT)

    /**
     * `17:00`, or `5:00 pm` when the user picked 12-hour times
     * (`DisplayUnits.current`).
     */
    fun time(date: Instant, clock: ClockStyle = DisplayUnits.current.clock): String =
        when (clock) {
            ClockStyle.twentyFour -> timeFormatter.format(date)
            ClockStyle.twelve -> time12Formatter.format(date)
        }

    /** `Wed` */
    fun weekday(date: Instant): String = named("EEE").format(date)

    /** `Wed, 9 Dec 2026` */
    fun longDate(date: Instant): String = named("EEE, d MMM yyyy").format(date)

    /** `Wed 9 Dec` */
    fun shortDate(date: Instant): String = named("EEE d MMM").format(date)

    /** `Dec 9, 2026` */
    fun monthDayYear(date: Instant): String = named("MMM d, yyyy").format(date)

    /** `2026-12-09` */
    fun isoDay(date: Instant): String = isoDayFormatter.format(date)

    /** Midnight IST of a `yyyy-MM-dd` day. */
    fun date(isoDay: String): Instant? =
        try {
            LocalDate.parse(isoDay, isoDayParser).atStartOfDay(zone).toInstant()
        } catch (_: DateTimeParseException) {
            null
        }

    fun year(date: Instant): Int = date.atZone(zone).year
}

object Format {
    /** Swift tuple `(big: String, small: String)`. */
    data class Countdown(val big: String, val small: String)

    /** Swift tuple `(number: String, unit: String)`. */
    data class KmParts(val number: String, val unit: String)

    /** `1d 18h`, `10h 22m`, `14m`. Never negative. */
    fun span(minutes: Int): String {
        val total = max(0, minutes)
        val days = total / 1440
        val hours = (total % 1440) / 60
        val mins = total % 60
        if (days > 0) return if (hours > 0) tr("%lldd %lldh", days, hours) else tr("%lldd", days)
        if (hours > 0) return if (mins > 0) tr("%lldh %lldm", hours, mins) else tr("%lldh", hours)
        return tr("%lldm", mins)
    }

    /** The two-line countdown in a trip row: (`10h`, `22 MINUTES`). */
    fun countdown(minutes: Int): Countdown {
        val total = max(0, minutes)
        val days = total / 1440
        val hours = (total % 1440) / 60
        val mins = total % 60
        if (days > 0) return Countdown(tr("%lldd", days), if (hours == 1) tr("1 HOUR") else tr("%lld HOURS", hours))
        if (hours > 0) return Countdown(tr("%lldh", hours), if (mins == 1) tr("1 MINUTE") else tr("%lld MINUTES", mins))
        return Countdown(tr("%lldm", mins), tr("TO GO"))
    }

    /**
     * `1,386` with Indian-style grouping not used on purpose: railway
     * distances and fares are short, plain thousands grouping reads fine.
     */
    fun grouped(value: Int): String {
        val digits = abs(value.toLong()).toString()
        val out = StringBuilder()
        for ((index, character) in digits.reversed().withIndex()) {
            if (index > 0 && index % 3 == 0) out.append(",")
            out.append(character)
        }
        return (if (value < 0) "-" else "") + out.reverse().toString()
    }

    /**
     * A distance measured in kilometres, shown in the unit the user picked
     * (`DisplayUnits.current`): `1,386 km` or `861 mi`.
     */
    fun km(value: Int): String = distance(km = value, unit = DisplayUnits.current.distance)

    /**
     * The number and the unit apart, for big figures with a smaller unit:
     * `("1,386", "km")` or `("861", "mi")`.
     */
    fun kmParts(value: Int): KmParts =
        when (DisplayUnits.current.distance) {
            DistanceUnit.km -> KmParts(grouped(value), tr("km"))
            DistanceUnit.miles -> KmParts(grouped((value.toDouble() * DistanceUnit.milesPerKm).rounded().toInt()), tr("mi"))
        }

    /** `1,386 km` or `861 mi`. */
    fun distance(km: Int, unit: DistanceUnit): String =
        when (unit) {
            DistanceUnit.km -> tr("%@ km", grouped(km))
            DistanceUnit.miles -> tr("%@ mi", grouped((km.toDouble() * DistanceUnit.milesPerKm).rounded().toInt()))
        }

    /** A speed measured in km/h, in the unit the user picked: `118 km/h` or `73 mph`. */
    fun speed(kmh: Double, unit: DistanceUnit = DisplayUnits.current.distance): String =
        when (unit) {
            DistanceUnit.km -> tr("%lld km/h", kmh.rounded().toInt())
            DistanceUnit.miles -> tr("%lld mph", (kmh * DistanceUnit.milesPerKm).rounded().toInt())
        }

    fun rupees(value: Int): String = "₹${grouped(value)}"

    /** `8524631907` → `852 463 1907` */
    fun pnr(raw: String): String {
        val digits = raw.filter { it.isNumber }
        if (digits.length != 10) return raw
        return "${digits.substring(0, 3)} ${digits.substring(3, 6)} ${digits.substring(6)}"
    }

    /** `Mumbai Central` → `Mumbai`, `Howrah Jn` → `Howrah`, `KSR Bengaluru` → `Bengaluru`. */
    fun city(fromStation: String): String {
        var city = fromStation.trimmingWhitespaces()
        for (prefix in listOf("KSR ", "MGR ", "CSMT ")) {
            if (city.startsWith(prefix)) city = city.drop(prefix.length)
        }
        for (suffix in listOf(" Junction", " Jn.", " Jn", " Central", " Cantt", " Cantonment", " Terminus", " Terminal", " City")) {
            if (city.endsWith(suffix) && city.length > suffix.length) city = city.dropLast(suffix.length)
        }
        return city
    }

    /** `Karnataka Express` → `Karnataka`, `Konark SF Express` → `Konark`; other names are kept. */
    fun shortTrainName(name: String): String {
        // Longest suffix first, so " SF Express" is not left as " SF".
        for (suffix in listOf(" SF Express", " Express", " Exp.", " Exp")) {
            if (name.endsWith(suffix) && name.length > suffix.length) return name.dropLast(suffix.length)
        }
        return name
    }

    /** `Aarav Mehta` → `AM` */
    fun initials(name: String): String {
        val words = name.split(" ").filter { it.isNotEmpty() }.take(2)
        val letters = words.mapNotNull { it.characters().firstOrNull() }.map { it.uppercase() }
        return if (letters.isEmpty()) "?" else letters.joinToString("")
    }
}
