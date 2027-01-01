package app.trainy.core

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.util.Locale
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max

/** The numbers on the Passport tab, worked out from finished journeys. */
data class PassportStats(
    val title: String,
    val trips: String,
    val tripsNote: String,
    val distance: String,
    val distanceNote: String,
    val time: String,
    val stations: String,
    val states: String,
    val delayHours: String,
    val delayNote: String,
    val topTrain: String,
    val topTrainTrips: String,
)

enum class PastTripSort(val rawValue: String) {
    date("Date"), from("From"), to("To"), train("Train"), distance("Distance");

    companion object {
        fun fromRawValue(rawValue: String): PastTripSort? = entries.firstOrNull { it.rawValue == rawValue }
    }
}

object Passport {
    const val earthCircumferenceKm = 40_075.0

    /**
     * Stats for every trip, or only the trips of one year. A cancelled train
     * was never travelled, so it counts towards nothing here.
     */
    fun stats(all: List<PastTrip>, year: Int?): PassportStats {
        val trips = travelled(if (year != null) all.filter { it.date.startsWith("$year-") } else all)
        val distance = trips.sumOf { it.distanceKm }
        val minutes = trips.sumOf { it.durationMinutes }
        val stationCodes = trips.flatMap { listOf(it.fromCode, it.toCode) }.toSet()
        val states = stationCodes.mapNotNull { stateByStation[it] }.toSet()
        val delayed = trips.filter { it.delayMinutes > 0 && it.delayUnknown != true }
        val delayMinutes = delayed.sumOf { it.delayMinutes }
        val longest = trips.maxOfOrNull { it.distanceKm } ?: 0

        val counts = LinkedHashMap<String, Int>()
        for (trip in trips) counts[trip.name] = (counts[trip.name] ?: 0) + 1
        val top = topCount(counts)

        val around = distance.toDouble() / earthCircumferenceKm
        // The figure goes in already rounded (as Swift's printf does), so `tr` leaves it as it is.
        val aroundText = if (around >= 0.995) tr("%.1f× around the Earth", fixed(around, 1)) else tr("%.2f× around the Earth", fixed(around, 2))

        return PassportStats(
            title = if (year != null) tr("%lld TRAINY PASSPORT", year) else tr("ALL-TIME TRAINY PASSPORT"),
            trips = "${trips.size}",
            tripsNote = if (trips.isEmpty()) tr("No trips yet") else tr("Longest %@", Format.km(longest)),
            distance = Format.km(distance),
            distanceNote = if (trips.isEmpty()) tr("Add a train to start") else aroundText,
            time = Format.span(minutes = minutes),
            stations = "${stationCodes.size}",
            states = "${states.size}",
            delayHours = if (delayMinutes >= 60) "${delayMinutes / 60}" else tr("%lldm", delayMinutes),
            delayNote = if (delayed.isEmpty()) tr("No delayed trains so far")
            else tr("Delayed trains averaged %@ late", Format.span(minutes = delayMinutes / delayed.size)),
            topTrain = top?.key ?: "–",
            topTrainTrips = top?.let { if (it.value == 1) tr("1 trip") else tr("%lld trips", it.value) } ?: tr("No trips yet"),
        )
    }

    /** The most counted name; ties go to the name that sorts first. */
    internal fun topCount(counts: Map<String, Int>): Map.Entry<String, Int>? =
        counts.entries.sortedWith { a, b -> if (a.value != b.value) b.value.compareTo(a.value) else a.key.compareTo(b.key) }.firstOrNull()

    /** True when the delay figure is in whole hours (the card says "hours lost"), false for minutes. */
    fun delayIsInHours(stats: PassportStats): Boolean = stats.delayHours.isNotEmpty() && stats.delayHours.all { it.isDigit() }

    /** The trips that actually ran. */
    fun travelled(trips: List<PastTrip>): List<PastTrip> = trips.filter { it.cancelled != true }

    fun sorted(trips: List<PastTrip>, by: PastTripSort): List<PastTrip> =
        when (by) {
            PastTripSort.date -> trips.sortedWith { a, b -> b.date.compareTo(a.date) }
            PastTripSort.from -> trips.sortedWith { a, b -> if (a.fromCity != b.fromCity) a.fromCity.compareTo(b.fromCity) else b.date.compareTo(a.date) }
            PastTripSort.to -> trips.sortedWith { a, b -> if (a.toCity != b.toCity) a.toCity.compareTo(b.toCity) else b.date.compareTo(a.date) }
            PastTripSort.train -> trips.sortedWith { a, b -> if (a.number != b.number) a.number.compareTo(b.number) else b.date.compareTo(a.date) }
            PastTripSort.distance -> trips.sortedWith { a, b -> b.distanceKm.compareTo(a.distanceKm) }
        }

    /** The years that have at least one trip, newest first. */
    fun years(trips: List<PastTrip>): List<Int> =
        trips.mapNotNull { it.date.take(4).toIntOrNull() }.toSet().sortedDescending()

    /**
     * State (or union territory) of the larger stations. Stations not listed
     * here simply do not count towards "States".
     */
    val stateByStation: Map<String, String> = mapOf(
        "NDLS" to "Delhi", "DLI" to "Delhi", "NZM" to "Delhi", "ANVT" to "Delhi", "DEE" to "Delhi",
        "MMCT" to "Maharashtra", "CSMT" to "Maharashtra", "BDTS" to "Maharashtra", "LTT" to "Maharashtra", "DR" to "Maharashtra",
        "BVI" to "Maharashtra", "PUNE" to "Maharashtra", "NGP" to "Maharashtra", "BSL" to "Maharashtra", "SUR" to "Maharashtra",
        "HWH" to "West Bengal", "SDAH" to "West Bengal", "KOAA" to "West Bengal", "SHM" to "West Bengal", "NJP" to "West Bengal",
        "MAS" to "Tamil Nadu", "MS" to "Tamil Nadu", "CBE" to "Tamil Nadu", "MDU" to "Tamil Nadu", "TPJ" to "Tamil Nadu",
        "SBC" to "Karnataka", "YPR" to "Karnataka", "MYS" to "Karnataka", "UBL" to "Karnataka", "MAJN" to "Karnataka",
        "SC" to "Telangana", "HYB" to "Telangana", "KCG" to "Telangana",
        "BZA" to "Andhra Pradesh", "VSKP" to "Andhra Pradesh", "TPTY" to "Andhra Pradesh", "GTL" to "Andhra Pradesh",
        "ADI" to "Gujarat", "ST" to "Gujarat", "BRC" to "Gujarat", "RJT" to "Gujarat", "OKHA" to "Gujarat",
        "JP" to "Rajasthan", "KOTA" to "Rajasthan", "JU" to "Rajasthan", "AII" to "Rajasthan", "UDZ" to "Rajasthan",
        "BPL" to "Madhya Pradesh", "RKMP" to "Madhya Pradesh", "RTM" to "Madhya Pradesh", "JBP" to "Madhya Pradesh",
        "GWL" to "Madhya Pradesh", "INDB" to "Madhya Pradesh", "ET" to "Madhya Pradesh",
        "LKO" to "Uttar Pradesh", "CNB" to "Uttar Pradesh", "PRYJ" to "Uttar Pradesh", "BSB" to "Uttar Pradesh",
        "AGC" to "Uttar Pradesh", "VGLJ" to "Uttar Pradesh", "DDU" to "Uttar Pradesh", "GKP" to "Uttar Pradesh", "MTJ" to "Uttar Pradesh",
        "PNBE" to "Bihar", "GAYA" to "Bihar", "DNR" to "Bihar", "MFP" to "Bihar",
        "DHN" to "Jharkhand", "RNC" to "Jharkhand", "TATA" to "Jharkhand",
        "BBS" to "Odisha", "CTC" to "Odisha", "PURI" to "Odisha", "BAM" to "Odisha",
        "TVC" to "Kerala", "ERS" to "Kerala", "CLT" to "Kerala", "SRR" to "Kerala",
        "GHY" to "Assam", "DBRG" to "Assam",
        "ASR" to "Punjab", "LDH" to "Punjab", "JUC" to "Punjab",
        "CDG" to "Chandigarh", "UMB" to "Haryana", "KLK" to "Haryana", "GGN" to "Haryana",
        "JAT" to "Jammu and Kashmir", "SVDK" to "Jammu and Kashmir",
        "DDN" to "Uttarakhand", "HW" to "Uttarakhand",
        "MAO" to "Goa", "VSG" to "Goa",
        "R" to "Chhattisgarh", "BSP" to "Chhattisgarh",
        "SML" to "Himachal Pradesh",
    )

    const val moonDistanceKm = 384_400.0

    /** Length of the Earth's orbit around the Sun. */
    const val sunOrbitKm = 940_000_000.0

    /** Cancelled trips are left out, as in `stats`. */
    fun insights(all: List<PastTrip>): PassportInsights {
        val trips = travelled(all)
        val perWeekday = MutableList(7) { 0 }
        val perMonth = MutableList(12) { 0 }
        for (trip in trips) {
            val day = IST.date(isoDay = trip.date)?.atZone(IST.zone) ?: continue
            // Sunday first, as Swift's `Calendar` counts weekdays.
            perWeekday[day.dayOfWeek.value % 7] += 1
            perMonth[day.monthValue - 1] += 1
        }
        val distance = trips.sumOf { it.distanceKm }
        val minutes = trips.sumOf { it.durationMinutes }
        val hours = minutes.toDouble() / 60
        val trail = ArrayList<String>()
        for (trip in trips.sortedBy { it.date }) {
            if (trail.lastOrNull() != trip.fromCode) trail.add(trip.fromCode)
            trail.add(trip.toCode)
        }
        // Shortest distance first; on a tie the later trip counts as shorter (Swift's tuple order).
        val order = Comparator<PastTrip> { a, b -> if (a.distanceKm != b.distanceKm) a.distanceKm.compareTo(b.distanceKm) else b.date.compareTo(a.date) }
        return PassportInsights(
            trips = trips.size,
            dayTrips = trips.count { it.durationMinutes < 8 * 60 },
            overnight = trips.count { it.durationMinutes in 8 * 60..24 * 60 },
            multiDay = trips.count { it.durationMinutes > 24 * 60 },
            perWeekday = perWeekday,
            perMonth = perMonth,
            distanceKm = distance,
            averageKm = if (trips.isEmpty()) 0 else (distance.toDouble() / trips.size.toDouble()).rounded().toInt(),
            aroundEarth = distance.toDouble() / earthCircumferenceKm,
            toMoon = distance.toDouble() / moonDistanceKm,
            aroundSun = distance.toDouble() / sunOrbitKm,
            shortest = trips.minWithOrNull(order),
            longest = trips.maxWithOrNull(order),
            minutes = minutes,
            days = hours / 24,
            weeks = hours / (24 * 7),
            months = hours / (24 * 30.44),
            years = hours / (24 * 365.25),
            stationTrail = trail,
        )
    }

    /** A ratio written with two significant digits: 0.21, 0.0021, 3.4, 12. */
    fun ratio(value: Double): String {
        if (!(value > 0)) return "0"
        if (value >= 10) return value.rounded().toInt().toString()
        val digits = max(1, (-floor(log10(value))).toInt() + 1)
        var text = fixed(value, digits)
        while (text.contains(".") && text.endsWith("0")) text = text.dropLast(1)
        if (text.endsWith(".")) text = text.dropLast(1)
        return text
    }

    /**
     * The two machine-readable lines at the bottom of the passport card,
     * 44 characters each, like the strip in a real passport.
     */
    fun machineLines(name: String, period: String, firstTrip: String?, home: String?, issued: Instant): List<String> {
        // Worked on in characters (grapheme clusters), as Swift counts them.
        fun clean(text: String): List<String> =
            text.uppercase().characters().map { character ->
                val first = character.codePointAt(0)
                val ascii = character.length == 1 && character[0].code < 128
                if ((Character.isAlphabetic(first) && ascii) || isNumberScalar(first)) character else "<"
            }

        fun stamp(date: Instant): String {
            val parts = date.atZone(IST.zone)
            val months = listOf("JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")
            return String.format(Locale.ROOT, "%02d%s%02d", parts.dayOfMonth, months[parts.monthValue - 1], parts.year % 100)
        }

        fun pad(text: List<String>, ending: String = ""): String {
            val room = 44 - ending.characters().size
            val body = if (text.size > room) text.take(room) else text + List(room - text.size) { "<" }
            return body.joinToString("") + ending
        }

        val member = firstTrip?.let { IST.date(isoDay = it) }?.let { "<<MEMBER${stamp(it)}".characters() } ?: emptyList()
        val ending = "<<@TRAINY"
        // As in a real passport, a long name is shortened rather than the dates.
        val lead = clean(period) + listOf("<", "<")
        val room = max(0, 44 - ending.length - lead.size - member.size)
        val first = pad(lead + clean(name).take(room) + member, ending = ending)
        val second = pad("ISSUED${stamp(issued)}".characters() + clean(home ?: ""), ending = "TRAINY.APP")
        return listOf(first, second)
    }

    /** Swift `Unicode.Scalar.Properties.numericType != nil`, approximated by the Nd, Nl and No categories. */
    private fun isNumberScalar(codePoint: Int): Boolean =
        when (Character.getType(codePoint).toByte()) {
            Character.DECIMAL_DIGIT_NUMBER, Character.LETTER_NUMBER, Character.OTHER_NUMBER -> true
            else -> false
        }

    /**
     * Swift `String(format: "%.<digits>f", value)`: the exact binary value,
     * rounded half to even. `String.format` would round the shortest decimal
     * form half up instead, so 0.125 would give 0.13, not 0.12.
     */
    internal fun fixed(value: Double, digits: Int): String =
        BigDecimal(value).setScale(digits, RoundingMode.HALF_EVEN).toPlainString()
}

/** The figures behind the Passport's Trips, Distance and Time sections. */
data class PassportInsights(
    val trips: Int,
    /** Trips shorter than 8 hours. */
    val dayTrips: Int,
    /** Trips of 8 to 24 hours. */
    val overnight: Int,
    /** Trips longer than a day. */
    val multiDay: Int,
    /** Trips per weekday, Sunday first. */
    val perWeekday: List<Int>,
    /** Trips per month, January first. */
    val perMonth: List<Int>,

    val distanceKm: Int,
    val averageKm: Int,
    /** How many times around the Earth, to the Moon and around the Sun the distance is. */
    val aroundEarth: Double,
    val toMoon: Double,
    val aroundSun: Double,
    val shortest: PastTrip?,
    val longest: PastTrip?,

    val minutes: Int,
    val days: Double,
    val weeks: Double,
    val months: Double,
    val years: Double,

    /** Station codes in the order they were travelled, oldest first. */
    val stationTrail: List<String>,
)
