package app.trainy.core

import kotlin.math.max

// Friends' Passports. The owner's phone works out a summary of its finished
// journeys and sends it with its share; friends read it with their own share
// code and key, and the owner can hide it (and their trains) from one friend.
//
//     GET    /v1/shares/:code          X-Viewer-Code, X-Viewer-Key  -> share with `passport`
//     PUT    /v1/shares/:code/hidden/:friend   X-Share-Key          -> 204
//     DELETE /v1/shares/:code/hidden/:friend   X-Share-Key          -> 204
//     GET    /v1/shares/:code/hidden           X-Share-Key          -> { hidden }
//
// The wire types (`PassportPeriodDTO`, `PassportRecentDTO`, `SharePassportDTO`,
// `ShareHiddenDTO`, `FriendAlertLevel`, `DeviceFriendTrip`) are in
// FriendPassportDTO.kt; `String.prefix(utf16:)` is in Foundation.kt.

// MARK: - Working it out

/**
 * The summary sent with this phone's share. It changes only when the
 * journeys change, so an unchanged Passport isn't sent again.
 */
fun Passport.summary(trips: List<PastTrip>): SharePassportDTO {
    val sorted = trips.sortedBy { it.date }
    // The figures count journeys made, as the owner's own card does; a
    // cancelled one still shows in `recent`, marked cancelled.
    val made = travelled(sorted)
    val periods = mutableListOf(period(made, key = "all"))
    for (year in years(made).take(SharePassportDTO.maxPeriods - 1)) {
        periods.add(period(made.filter { it.date.startsWith("$year-") }, key = year.toString()))
    }
    val codes = ArrayList<String>()
    for (trip in made) {
        for (code in listOf(trip.fromCode, trip.toCode)) {
            if (codes.lastOrNull() != code && isStationCode(code)) codes.add(code)
        }
    }
    val recent = sorted.reversed()
        .filter { isTrainNumber(it.number) && isStationCode(it.fromCode) && isStationCode(it.toCode) }
        .take(SharePassportDTO.maxRecent)
        .map { trip ->
            PassportRecentDTO(
                month = trip.date.characters().take(7).joinToString(""),
                trainNumber = trip.number,
                trainName = (if (trip.name.isEmpty()) trip.number else trip.name).prefix(utf16 = 60),
                fromCode = trip.fromCode,
                toCode = trip.toCode,
                delayMinutes = if (trip.delayUnknown == true) null else max(0, trip.delayMinutes),
                cancelled = trip.cancelled == true,
            )
        }
    // Tied to the journeys, not the clock: the latest journey's day.
    val last = sorted.lastOrNull()?.date ?: "2026-01-01"
    return SharePassportDTO(
        updatedAt = "${last}T00:00:00+05:30",
        firstTrip = made.firstOrNull()?.date,
        periods = periods.toList(),
        stationCodes = codes.takeLast(SharePassportDTO.maxStations),
        recent = recent,
    )
}

fun Passport.period(trips: List<PastTrip>, key: String): PassportPeriodDTO {
    val ran = travelled(trips)
    val codes = ran.flatMap { listOf(it.fromCode, it.toCode) }.toSet()
    val known = ran.filter { it.delayUnknown != true }
    val delayed = known.filter { it.delayMinutes > 0 }
    return PassportPeriodDTO(
        key = key,
        trips = ran.size,
        distanceKm = ran.sumOf { it.distanceKm }.toDouble(),
        minutes = ran.sumOf { it.durationMinutes },
        stations = codes.size,
        states = codes.mapNotNull { Passport.stateByStation[it] }.toSet().size,
        overnight = ran.count { it.durationMinutes in 8 * 60..24 * 60 },
        delayedTrips = delayed.size,
        delayMinutes = delayed.sumOf { it.delayMinutes },
        knownDelays = known.size,
    )
}

private fun isStationCode(code: String): Boolean =
    code.length in 1..10 && code.all { it.isASCII && (it.isUpperCase() || it.isNumber) }

private fun isTrainNumber(number: String): Boolean =
    number.length == 5 && number.all { it.isASCII && it.isNumber }

// MARK: Showing a friend's Passport

/** The card's figures for one period of a friend's Passport. */
fun Passport.stats(period: PassportPeriodDTO, recent: List<PassportRecentDTO>): PassportStats {
    val distance = period.distanceKm.rounded().toInt()
    val around = period.distanceKm / earthCircumferenceKm
    val counts = LinkedHashMap<String, Int>()
    val year = period.year
    for (trip in recent) {
        if (year == null || trip.month.startsWith("$year-")) counts[trip.trainName] = (counts[trip.trainName] ?: 0) + 1
    }
    val top = topCount(counts)
    return PassportStats(
        title = if (year != null) tr("%lld TRAINY PASSPORT", year) else tr("ALL-TIME TRAINY PASSPORT"),
        trips = "${period.trips}",
        tripsNote = if (period.trips == 0) tr("No trips yet") else (if (period.overnight == 1) tr("1 overnight") else tr("%lld overnight", period.overnight)),
        distance = Format.km(distance),
        distanceNote = if (period.trips == 0) tr("No trips yet")
        else (if (around >= 0.995) tr("%.1f× around the Earth", fixed(around, 1)) else tr("%.2f× around the Earth", fixed(around, 2))),
        time = Format.span(minutes = period.minutes),
        stations = "${period.stations}",
        states = "${period.states}",
        delayHours = if (period.delayMinutes >= 60) "${period.delayMinutes / 60}" else tr("%lldm", period.delayMinutes),
        delayNote = if (period.delayedTrips == 0) tr("No delayed trains so far")
        else tr("Delayed trains averaged %@ late", Format.span(minutes = period.delayMinutes / period.delayedTrips)),
        topTrain = top?.key ?: "–",
        topTrainTrips = top?.let { if (it.value == 1) tr("1 recent trip") else tr("%lld recent trips", it.value) } ?: tr("No trips yet"),
    )
}

/** What the passport card needs besides `stats`, from a friend's summary. */
fun Passport.insights(period: PassportPeriodDTO, stationCodes: List<String>): PassportInsights {
    val hours = period.minutes.toDouble() / 60
    val distance = period.distanceKm.rounded().toInt()
    return PassportInsights(
        trips = period.trips,
        dayTrips = 0,
        overnight = period.overnight,
        multiDay = 0,
        perWeekday = List(7) { 0 },
        perMonth = List(12) { 0 },
        distanceKm = distance,
        averageKm = if (period.trips == 0) 0 else distance / period.trips,
        aroundEarth = period.distanceKm / earthCircumferenceKm,
        toMoon = period.distanceKm / moonDistanceKm,
        aroundSun = period.distanceKm / sunOrbitKm,
        shortest = null,
        longest = null,
        minutes = period.minutes,
        days = hours / 24,
        weeks = hours / (24 * 7),
        months = hours / (24 * 30.44),
        years = hours / (24 * 365.25),
        stationTrail = stationCodes,
    )
}

/** One row of "You vs Aarav". */
data class PassportComparison(
    val label: String,
    val mine: String,
    val theirs: String,
    /** This phone's share of the two, 0...1, for the split bar. */
    val myShare: Double,
) {
    companion object {
        fun rows(mine: PassportPeriodDTO, theirs: PassportPeriodDTO): List<PassportComparison> {
            fun row(label: String, a: Double, b: Double, text: (Double) -> String): PassportComparison =
                PassportComparison(label = label, mine = text(a), theirs = text(b), myShare = if (a + b == 0.0) 0.5 else a / (a + b))
            return listOf(
                row(tr("Distance"), mine.distanceKm, theirs.distanceKm) { Format.km(it.rounded().toInt()) },
                row(tr("Trips"), mine.trips.toDouble(), theirs.trips.toDouble()) { "${it.toInt()}" },
                row(tr("Time on trains"), mine.minutes.toDouble(), theirs.minutes.toDouble()) { Format.span(minutes = it.toInt()) },
                row(tr("Stations"), mine.stations.toDouble(), theirs.stations.toDouble()) { "${it.toInt()}" },
                row(tr("Lost to delays"), mine.delayMinutes.toDouble(), theirs.delayMinutes.toDouble()) { Format.span(minutes = it.toInt()) },
            )
        }

        /** "Aarav is 2,880 km ahead of you", or null when level. */
        fun headline(mine: PassportPeriodDTO, theirs: PassportPeriodDTO, name: String): String? {
            val gap = (theirs.distanceKm - mine.distanceKm).rounded().toInt()
            if (gap == 0) return null
            return if (gap > 0) tr("%@ is %@ ahead of you", name, Format.km(gap)) else tr("You're %@ ahead of %@", Format.km(-gap), name)
        }
    }
}

// MARK: - The share calls

internal val TrainyAPI.Companion.viewerCodeHeader: String get() = "X-Viewer-Code"
internal val TrainyAPI.Companion.viewerKeyHeader: String get() = "X-Viewer-Key"

/**
 * A friend's share, read as the owner of `viewerCode` so the server can
 * include their Passport (and leave out what they hid from this phone).
 */
suspend fun TrainyAPI.share(code: String, viewerCode: String?, viewerKey: String?): ShareDTO {
    if (viewerCode == null || viewerKey == null) return share(code = code)
    val (data, status) = rawRequest(
        "GET", "v1/shares/${code.uppercase()}",
        headers = mapOf(TrainyAPI.viewerCodeHeader to viewerCode.uppercase(), TrainyAPI.viewerKeyHeader to viewerKey),
    )
    if (status !in 200 until 300) throw TrainyAPI.error(data, status)
    return TrainyAPI.unwrap(ShareDTO.serializer(), data)
}

/** Hides this share's trains and Passport from `friend`. */
suspend fun TrainyAPI.hide(code: String, key: String, friend: String) {
    val (data, status) = rawRequest("PUT", "v1/shares/${code.uppercase()}/hidden/${friend.uppercase()}", headers = mapOf(TrainyAPI.shareKeyHeader to key))
    if (status !in 200 until 300) throw TrainyAPI.error(data, status)
}

/** Shows this share to `friend` again. */
suspend fun TrainyAPI.unhide(code: String, key: String, friend: String) {
    val (data, status) = rawRequest("DELETE", "v1/shares/${code.uppercase()}/hidden/${friend.uppercase()}", headers = mapOf(TrainyAPI.shareKeyHeader to key))
    if (status !in 200 until 300) throw TrainyAPI.error(data, status)
}

/** The friends this share is hidden from. */
suspend fun TrainyAPI.hidden(code: String, key: String): List<String> {
    val (data, status) = rawRequest("GET", "v1/shares/${code.uppercase()}/hidden", headers = mapOf(TrainyAPI.shareKeyHeader to key))
    if (status !in 200 until 300) throw TrainyAPI.error(data, status)
    return TrainyAPI.unwrap(ShareHiddenDTO.serializer(), data).hidden
}
