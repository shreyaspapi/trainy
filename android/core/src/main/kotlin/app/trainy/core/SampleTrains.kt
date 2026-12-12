package app.trainy.core

import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

// Simple daily timetables for every other train the sample screens name (on
// a board, in the search results or in the train list), so each of them can
// be followed without a server. The backend's sample provider does the same.
// (Swift: an extension of `SampleData`; here extension members on the object.)

/** Numbers of the trains that have a generated timetable. */
val SampleData.generatedTrainNumbers: List<String> get() = SampleTrains.services.map { it.number }

/**
 * The timetable of one of the generated trains, in the shape the server sends.
 *
 * With a `date` (journey start, `yyyy-MM-dd`) that day's run is returned.
 * Without one it is the run that is on the way right now, or else the
 * next one to leave.
 */
fun SampleData.train(number: String, date: String? = null, now: Instant = Instant.now()): TrainDTO? {
    val service = SampleTrains.services.firstOrNull { it.number == number } ?: return null
    val points = service.stops.mapNotNull { code -> SampleTrains.places[code]?.let { SampleTrains.Point(code = code, place = it) } }
    if (points.size != service.stops.size || points.size < 2) return null

    // When this run leaves.
    val clock = service.departs.split(":").filter { it.isNotEmpty() }.mapNotNull { it.toIntOrNull() }
    val minuteOfDay = if (clock.size == 2) clock[0] * 60 + clock[1] else 0
    val duration: TimeInterval = (service.minutes * 60).toDouble()
    val today = now.atZone(IST.zone).toLocalDate()
    fun departure(daysFromToday: Int): Instant =
        today.plusDays(daysFromToday.toLong()).atStartOfDay(IST.zone).toInstant()
            .addingTimeInterval((minuteOfDay * 60).toDouble())
    val day = date?.let { IST.date(isoDay = it) }
    val start: Instant = if (date != null && day != null) {
        day.addingTimeInterval((minuteOfDay * 60).toDouble())
    } else {
        val running = listOf(0, -1, -2).map { departure(it) }.firstOrNull { it <= now && now < it.addingTimeInterval(duration) }
        running ?: if (departure(daysFromToday = 0) > now) departure(daysFromToday = 0) else departure(daysFromToday = 1)
    }

    // Track distance is taken as 20% more than the straight line, and
    // time is spread over the stops in proportion to distance.
    val along = mutableListOf(0.0)
    for (index in 1 until points.size) {
        along.add(along[index - 1] + SampleTrains.kilometres(points[index - 1].place, points[index].place) * 1.2)
    }
    val total = max(1.0, along[along.size - 1])
    val times = along.indices.map { index ->
        if (index == along.size - 1) {
            start.addingTimeInterval(duration)
        } else {
            start.addingTimeInterval((along[index] / total * duration / 60).rounded() * 60)
        }
    }

    val end = start.addingTimeInterval(duration)
    val running = start <= now && now < end
    val arrived = now >= end
    // The first stop not reached yet; before departure that is the origin.
    val nextIndex = if (now < start) 0 else (times.indexOfFirst { it > now }.takeIf { it >= 0 } ?: (points.size - 1))

    val startDay = start.atZone(IST.zone).toLocalDate()
    val stops = points.indices.map { index ->
        val status = if (arrived || index < nextIndex) "departed" else (if (index == nextIndex) "next" else "upcoming")
        val arrival = if (index == 0) null else times[index]
        val leaving = if (index == points.size - 1) null else times[index]
        StopDTO(
            code = points[index].code,
            name = points[index].place.name,
            lat = points[index].place.lat,
            lon = points[index].place.lon,
            distanceKm = along[index].rounded(),
            day = ChronoUnit.DAYS.between(startDay, times[index].atZone(IST.zone).toLocalDate()).toInt() + 1,
            scheduledArrival = arrival,
            scheduledDeparture = leaving,
            expectedArrival = arrival,
            expectedDeparture = leaving,
            delayMinutes = 0.0,
            platform = (1 + SampleTrains.seed(service.number + points[index].code) % 8).toString(),
            status = status,
        )
    }

    var live: LiveDTO? = null
    if (running && nextIndex > 0) {
        val previous = points[nextIndex - 1]
        val next = points[nextIndex]
        val legHours = max(1.0 / 60, times[nextIndex].timeIntervalSince(times[nextIndex - 1]) / 3600)
        live = LiveDTO(
            status = "running",
            lat = null, // the app places the train between the two stops by time
            lon = null,
            speedKmh = ((along[nextIndex] - along[nextIndex - 1]) / legHours).rounded(),
            delayMinutes = 0.0,
            lastStationCode = previous.code,
            nextStationCode = next.code,
            description = "Between ${previous.place.name} and ${next.place.name}",
            updatedAt = now,
        )
    }

    val first = points[0]
    val last = points[points.size - 1]
    return TrainDTO(
        number = service.number,
        name = service.name,
        date = IST.isoDay(start),
        from = StationDTO(code = first.code, name = first.place.name),
        to = StationDTO(code = last.code, name = last.place.name),
        distanceKm = total.rounded(),
        durationMinutes = service.minutes.toDouble(),
        stops = stops,
        route = points.map { listOf(it.place.lon, it.place.lat) },
        live = live,
        formation = SampleTrains.formation(service.name),
    )
}

/** One of the generated trains as a trip for My Trains. */
fun SampleData.generatedTrip(number: String, date: String? = null, now: Instant = Instant.now()): Trip? {
    val train = train(number = number, date = date, now = now) ?: return null
    return TripBuilder.trip(train = train, pnr = null, now = now).copy(isSample = true)
}

/** The private parts of SampleTrains.swift's `SampleData` extension. */
private object SampleTrains {
    class Service(
        val number: String,
        val name: String,
        /** Departure from the first station, `HH:mm` Indian time, every day. */
        val departs: String,
        val minutes: Int,
        stops: String,
    ) {
        /** Station codes in calling order. */
        val stops: List<String> = stops.split(" ").filter { it.isNotEmpty() }
    }

    /** Swift tuple `(name: String, lon: Double, lat: Double)`. */
    data class Place(val name: String, val lon: Double, val lat: Double)

    /** Swift tuple `(code: String, place: Place)`. */
    data class Point(val code: String, val place: Place)

    /** Name, longitude and latitude of the stations these trains call at. */
    val places: Map<String, Place> = mapOf(
        "NDLS" to Place("New Delhi", 77.22, 28.64), "NZM" to Place("Hazrat Nizamuddin", 77.25, 28.59),
        "MMCT" to Place("Mumbai Central", 72.82, 18.97), "HWH" to Place("Howrah Jn", 88.34, 22.58),
        "SDAH" to Place("Sealdah", 88.37, 22.57), "SHM" to Place("Shalimar", 88.32, 22.55),
        "SBC" to Place("KSR Bengaluru", 77.57, 12.98), "YPR" to Place("Yesvantpur Jn", 77.55, 13.02),
        "MAS" to Place("Chennai Central", 80.27, 13.08), "HYB" to Place("Hyderabad Deccan", 78.47, 17.39),
        "SC" to Place("Secunderabad Jn", 78.5, 17.43), "BSB" to Place("Varanasi Jn", 82.99, 25.33),
        "ADI" to Place("Ahmedabad Jn", 72.6, 23.03), "RJT" to Place("Rajkot Jn", 70.8, 22.3), "OKHA" to Place("Okha", 69.07, 22.47),
        "ASR" to Place("Amritsar Jn", 74.87, 31.63), "UMB" to Place("Ambala Cantt", 76.84, 30.38),
        "CDG" to Place("Chandigarh", 76.82, 30.7), "KLK" to Place("Kalka", 76.94, 30.84),
        "RKMP" to Place("Rani Kamlapati", 77.44, 23.22), "BPL" to Place("Bhopal Jn", 77.41, 23.27),
        "TVC" to Place("Thiruvananthapuram Central", 76.95, 8.49), "ERS" to Place("Ernakulam Jn", 76.28, 9.97),
        "MAO" to Place("Madgaon", 73.97, 15.27), "DBRG" to Place("Dibrugarh", 94.91, 27.48), "GHY" to Place("Guwahati", 91.75, 26.18),
        "ST" to Place("Surat", 72.84, 21.21), "BRC" to Place("Vadodara Jn", 73.18, 22.31), "RTM" to Place("Ratlam Jn", 75.04, 23.33),
        "KOTA" to Place("Kota Jn", 75.85, 25.18), "CNB" to Place("Kanpur Central", 80.35, 26.45),
        "PRYJ" to Place("Prayagraj Jn", 81.83, 25.44), "DDU" to Place("Pt. DD Upadhyaya Jn", 83.12, 25.28),
        "PNBE" to Place("Patna Jn", 85.14, 25.6), "GAYA" to Place("Gaya Jn", 85.0, 24.8), "DHN" to Place("Dhanbad Jn", 86.43, 23.8),
        "AGC" to Place("Agra Cantt", 78.0, 27.18), "VGLJ" to Place("Jhansi", 78.57, 25.45), "NGP" to Place("Nagpur Jn", 79.08, 21.15),
        "BZA" to Place("Vijayawada Jn", 80.62, 16.52), "VSKP" to Place("Visakhapatnam", 83.3, 17.72),
        "BBS" to Place("Bhubaneswar", 85.82, 20.27), "BSL" to Place("Bhusaval Jn", 75.79, 21.05), "SUR" to Place("Solapur", 75.9, 17.66),
    )

    val services: List<Service> = listOf(
        Service("12952", "Mumbai Rajdhani", "16:55", 940, "NDLS KOTA RTM BRC ST MMCT"),
        Service("12953", "August Kranti Rajdhani", "17:10", 1000, "MMCT ST BRC RTM KOTA NZM"),
        Service("12903", "Golden Temple Mail", "18:45", 1900, "MMCT BRC KOTA NDLS UMB ASR"),
        Service("12904", "Golden Temple Mail", "21:30", 1915, "ASR UMB NDLS KOTA BRC MMCT"),
        Service("22209", "Mumbai Duronto", "23:10", 1005, "MMCT BRC KOTA NDLS"),
        Service("22210", "Mumbai Duronto", "23:10", 1005, "NDLS KOTA BRC MMCT"),
        Service("12933", "Karnavati Express", "18:20", 450, "MMCT ST BRC ADI"),
        Service("22945", "Saurashtra Mail", "17:45", 950, "MMCT ST BRC ADI RJT OKHA"),
        Service("12301", "Howrah Rajdhani", "16:50", 1030, "HWH DHN GAYA DDU PRYJ CNB NDLS"),
        Service("12273", "Howrah Duronto", "08:35", 1045, "HWH DHN DDU CNB NDLS"),
        Service("12382", "Poorva Express", "17:40", 1440, "NDLS CNB PRYJ DDU GAYA DHN HWH"),
        Service("12313", "Sealdah Rajdhani", "16:50", 1070, "SDAH DHN GAYA DDU CNB NDLS"),
        Service("12314", "Sealdah Rajdhani", "16:25", 1075, "NDLS CNB DDU GAYA DHN SDAH"),
        Service("12259", "Sealdah Duronto", "18:30", 1075, "SDAH DHN DDU CNB NDLS"),
        Service("12627", "Karnataka Express", "19:20", 2400, "SBC SUR BSL BPL VGLJ AGC NDLS"),
        Service("12649", "Karnataka Sampark Kranti", "13:20", 2490, "YPR SC NGP BPL VGLJ NZM"),
        Service("12621", "Tamil Nadu Express", "22:00", 1990, "MAS BZA NGP BPL VGLJ AGC NDLS"),
        Service("12622", "Tamil Nadu Express", "21:05", 1985, "NDLS AGC VGLJ BPL NGP BZA MAS"),
        Service("12723", "Telangana Express", "06:00", 1560, "HYB NGP BPL VGLJ AGC NDLS"),
        Service("12001", "Bhopal Shatabdi", "15:15", 515, "RKMP VGLJ AGC NDLS"),
        Service("12002", "Bhopal Shatabdi", "06:00", 505, "NDLS AGC VGLJ RKMP"),
        Service("12005", "Kalka Shatabdi", "17:15", 245, "NDLS UMB CDG KLK"),
        Service("12280", "Taj Express", "17:55", 300, "NDLS AGC VGLJ"),
        Service("22435", "Vande Bharat Express", "15:00", 480, "BSB PRYJ CNB NDLS"),
        Service("22436", "Vande Bharat Express", "06:00", 480, "NDLS CNB PRYJ BSB"),
        Service("12841", "Coromandel Express", "15:20", 1545, "SHM BBS VSKP BZA MAS"),
        Service("12842", "Coromandel Express", "07:00", 1565, "MAS BZA VSKP BBS SHM"),
        Service("12431", "Trivandrum Rajdhani", "19:15", 2520, "TVC ERS MAO BRC KOTA NZM"),
        Service("12423", "Dibrugarh Rajdhani", "20:55", 2260, "DBRG GHY PNBE DDU CNB NDLS"),
    )

    fun formation(name: String): List<String> {
        val lower = name.lowercase()
        val coaches = if (lower.contains("vande bharat")) {
            "DTC C1 C2 C3 C4 C5 C6 E1 E2 C7 C8 C9 C10 C11 C12 DTC"
        } else if (lower.contains("shatabdi")) {
            "ENG EOG E1 E2 C1 C2 C3 C4 C5 C6 C7 C8 C9 C10 C11 EOG"
        } else if (lower.contains("rajdhani") || lower.contains("duronto")) {
            "ENG EOG H1 A1 A2 A3 A4 A5 PC B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 B11 EOG"
        } else {
            "ENG SLR GS GS S1 S2 S3 S4 S5 S6 S7 S8 PC B1 B2 B3 B4 A1 A2 H1 GS SLR"
        }
        return coaches.split(" ").filter { it.isNotEmpty() }
    }

    /** A small stable number from a text, so generated details never change. */
    fun seed(text: String): Int =
        text.codePoints().toArray().fold(7) { acc, value -> (acc * 31 + value) % 100_003 }

    /** Great-circle distance in kilometres. */
    fun kilometres(a: Place, b: Place): Double {
        val rad = Math.PI / 180
        val dLat = (b.lat - a.lat) * rad
        val dLon = (b.lon - a.lon) * rad
        val h = sin(dLat / 2) * sin(dLat / 2) + cos(a.lat * rad) * cos(b.lat * rad) * sin(dLon / 2) * sin(dLon / 2)
        return 6371 * 2 * asin(sqrt(h))
    }
}
