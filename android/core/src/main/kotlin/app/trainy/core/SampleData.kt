package app.trainy.core

/**
 * Built-in sample data. The app shows this when no Trainy server is set up or
 * reachable, so every screen can be tried without a network. It is the same
 * set the backend's sample provider serves.
 */
object SampleData {
    fun line(points: List<List<Double>>): List<Coordinate> =
        points.map { Coordinate(latitude = it[1], longitude = it[0]) }

    fun at(lon: Double, lat: Double): Coordinate = Coordinate(latitude = lat, longitude = lon)

    // MARK: Routes

    val mumbaiDelhi = line(listOf(
        listOf(72.82, 18.97), listOf(72.86, 19.23), listOf(72.84, 21.21), listOf(73.18, 22.31), listOf(73.61, 22.78), listOf(74.25, 22.84),
        listOf(75.04, 23.33), listOf(75.42, 23.46), listOf(75.85, 25.18), listOf(76.35, 26.02), listOf(77.49, 27.22), listOf(77.67, 27.49), listOf(77.22, 28.64),
    ))
    val delhiHowrah = line(listOf(
        listOf(77.22, 28.64), listOf(78.05, 27.9), listOf(80.35, 26.45), listOf(81.83, 25.44), listOf(83.12, 25.28), listOf(85.0, 24.8),
        listOf(86.43, 23.8), listOf(86.98, 23.68), listOf(88.34, 22.58),
    ))
    val delhiBengaluru = line(listOf(
        listOf(77.22, 28.64), listOf(78.0, 27.18), listOf(78.57, 25.45), listOf(77.41, 23.27), listOf(77.77, 22.6), listOf(76.35, 21.82), listOf(75.79, 21.05),
        listOf(74.44, 20.25), listOf(74.58, 18.46), listOf(75.9, 17.66), listOf(76.99, 17.05), listOf(77.37, 15.17), listOf(77.72, 14.41), listOf(77.57, 12.98),
    ))
    val delhiMumbai = mumbaiDelhi.reversed()
    val chennaiKolkata = line(listOf(
        listOf(80.27, 13.08), listOf(80.62, 16.52), listOf(81.78, 17.0), listOf(83.3, 17.72), listOf(84.41, 18.77), listOf(84.79, 19.31),
        listOf(85.82, 20.27), listOf(85.88, 20.46), listOf(86.93, 21.49), listOf(87.32, 22.34), listOf(88.32, 22.56),
    ))
    val delhiBhopal = line(listOf(listOf(77.22, 28.64), listOf(78.0, 27.18), listOf(78.18, 26.22), listOf(78.57, 25.45), listOf(77.41, 23.27)))

    /** Lines drawn on the Passport map when there is no saved history yet. */
    val passportRoutes: List<List<Coordinate>> = listOf(mumbaiDelhi, delhiHowrah, delhiBengaluru, chennaiKolkata)

    // MARK: Trips

    internal val rajdhaniFormation = "ENG LPR A5 A4 A3 A2 A1 AE1 H1 PC B11 B10 B9 B8 B7 B6 B5 B4 B3 B2 B1 LPR VP"
        .split(" ").filter { it.isNotEmpty() }
    internal val howrahFormation = "ENG EOG H1 A1 A2 A3 A4 A5 PC B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 B11 EOG"
        .split(" ").filter { it.isNotEmpty() }
    internal val karnatakaFormation = "ENG SLR GS GS S1 S2 S3 S4 S5 S6 S7 S8 PC B1 B2 B3 B4 B5 A1 A2 H1 GS SLR"
        .split(" ").filter { it.isNotEmpty() }

    val trips: List<Trip> = listOf(
        Trip(
            id = "12951", number = "12951", name = "Mumbai Rajdhani", shortName = "Rajdhani",
            fromCity = "Mumbai", toCity = "New Delhi", fromStation = "Mumbai Central", toStation = "New Delhi",
            fromCode = "MMCT", toCode = "NDLS", dep = "17:00", arr = "08:32", depDay = "Wed", arrDay = "Thu",
            depPlatform = "5", arrPlatform = "3",
            countdownBig = "10h", countdownSmall = "22 MINUTES",
            statusLabel = "Arrives", statusValue = "On Time", statusKind = StatusKind.good,
            headline = "Arrives in 10h 22m",
            isLive = true, progress = 0.34, liveText = "Near Godhra", nextText = "Next Ratlam Jn 00:25",
            speed = "118 km/h", toGo = "910 km",
            route = mumbaiDelhi, liveIndex = 4,
            stops = listOf(
                Stop(code = "MMCT", name = "Mumbai Central", time = "17:00", delay = "On time", delayKind = StatusKind.good, platform = "5", km = 0, state = StopState.departed, eta = "Departed", coordinate = at(72.82, 18.97)),
                Stop(code = "BVI", name = "Borivali", time = "17:22", delay = "+2 min", delayKind = StatusKind.warn, platform = "6", km = 30, state = StopState.departed, eta = "Departed", coordinate = at(72.86, 19.23)),
                Stop(code = "ST", name = "Surat", time = "19:43", delay = "+3 min", delayKind = StatusKind.warn, platform = "1", km = 263, state = StopState.departed, eta = "Departed", coordinate = at(72.84, 21.21)),
                Stop(code = "BRC", name = "Vadodara Jn", time = "21:06", delay = "+4 min", delayKind = StatusKind.warn, platform = "1", km = 392, state = StopState.departed, eta = "Departed", coordinate = at(73.18, 22.31), passing = listOf(
                    PassingStation(code = "GDA", name = "Godhra Jn", time = "22:04", km = 466, state = PassingState.passed),
                    PassingStation(code = "DHD", name = "Dahod", time = "23:01", km = 540, state = PassingState.next),
                    PassingStation(code = "MGN", name = "Meghnagar", time = "23:21", km = 567, state = PassingState.upcoming),
                )),
                Stop(code = "RTM", name = "Ratlam Jn", time = "00:25", delay = "ETA 00:27", delayKind = StatusKind.good, platform = "4", km = 653, state = StopState.next, eta = "in 2h 15m", coordinate = at(75.04, 23.33)),
                Stop(code = "KOTA", name = "Kota Jn", time = "03:15", delay = "On time", delayKind = StatusKind.good, platform = "1", km = 919, state = StopState.upcoming, eta = "in 5h 05m", coordinate = at(75.85, 25.18)),
                Stop(code = "NDLS", name = "New Delhi", time = "08:32", delay = "On time", delayKind = StatusKind.good, platform = "3", km = 1386, state = StopState.upcoming, eta = "in 10h 22m", coordinate = at(77.22, 28.64)),
            ),
            seat = Seat(coach = "B4", berth = 23, berthType = "Side Lower", className = "AC 3 Tier", classCode = "3A"),
            formation = rajdhaniFormation,
            pnr = "852 463 1907", date = "Wed, 9 Dec 2026", duration = "15h 32m", distance = "1,386 km",
            chart = "Prepared", chartPrepared = true, confirmChance = null, fare = "₹3,085",
            passengers = listOf(
                Passenger(name = "Passenger 1", booked = "Booked CNF", current = "B4 · 23", kind = StatusKind.good),
            ),
            journeyDate = "2026-12-09", isSample = true
        ),
        Trip(
            id = "12302", number = "12302", name = "Howrah Rajdhani", shortName = "Rajdhani",
            fromCity = "New Delhi", toCity = "Howrah", fromStation = "New Delhi", toStation = "Howrah Jn",
            fromCode = "NDLS", toCode = "HWH", dep = "16:50", arr = "09:55", depDay = "Fri", arrDay = "Sat",
            depPlatform = "9", arrPlatform = "9",
            countdownBig = "1d", countdownSmall = "18 HOURS",
            statusLabel = tr("Seat"), statusValue = tr("Confirmed"), statusKind = StatusKind.good,
            headline = "Departs in 1d 18h",
            isLive = false, progress = 0.0, liveText = "", nextText = "",
            speed = "–", toGo = "1,451 km",
            route = delhiHowrah, liveIndex = null,
            stops = listOf(
                Stop(code = "NDLS", name = "New Delhi", time = "16:50", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "9", km = 0, state = StopState.next, eta = "in 1d 18h", coordinate = at(77.22, 28.64)),
                Stop(code = "CNB", name = "Kanpur Central", time = "21:35", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "1", km = 440, state = StopState.upcoming, eta = "", coordinate = at(80.35, 26.45)),
                Stop(code = "PRYJ", name = "Prayagraj Jn", time = "23:43", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "6", km = 634, state = StopState.upcoming, eta = "", coordinate = at(81.83, 25.44)),
                Stop(code = "DDU", name = "Pt. DD Upadhyaya Jn", time = "01:50", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "2", km = 787, state = StopState.upcoming, eta = "", coordinate = at(83.12, 25.28)),
                Stop(code = "GAYA", name = "Gaya Jn", time = "04:02", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "1", km = 992, state = StopState.upcoming, eta = "", coordinate = at(85.0, 24.8)),
                Stop(code = "DHN", name = "Dhanbad Jn", time = "06:08", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "3", km = 1191, state = StopState.upcoming, eta = "", coordinate = at(86.43, 23.8)),
                Stop(code = "HWH", name = "Howrah Jn", time = "09:55", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "9", km = 1451, state = StopState.upcoming, eta = "", coordinate = at(88.34, 22.58)),
            ),
            seat = Seat(coach = "A2", berth = 15, berthType = "Lower", className = "AC 2 Tier", classCode = "2A"),
            formation = howrahFormation,
            pnr = "631 208 4475", date = "Fri, 11 Dec 2026", duration = "17h 05m", distance = "1,451 km",
            chart = "Not prepared", chartPrepared = false, confirmChance = null, fare = "₹4,190",
            passengers = listOf(
                Passenger(name = "Passenger 1", booked = "Booked CNF", current = "A2 · 15", kind = StatusKind.good),
                Passenger(name = "Passenger 2", booked = "Booked CNF", current = "A2 · 16", kind = StatusKind.good),
            ),
            journeyDate = "2026-12-11", isSample = true
        ),
        Trip(
            id = "12628", number = "12628", name = "Karnataka Express", shortName = "Karnataka",
            fromCity = "New Delhi", toCity = "Bengaluru", fromStation = "New Delhi", toStation = "KSR Bengaluru",
            fromCode = "NDLS", toCode = "SBC", dep = "20:20", arr = "13:40", depDay = "Fri", arrDay = "Sun",
            depPlatform = "5", arrPlatform = "8",
            countdownBig = "9d", countdownSmall = "22 HOURS",
            statusLabel = tr("Waitlist"), statusValue = "WL 12", statusKind = StatusKind.warn,
            headline = "Departs in 9d 22h",
            isLive = false, progress = 0.0, liveText = "", nextText = "",
            speed = "–", toGo = "2,392 km",
            route = delhiBengaluru, liveIndex = null,
            stops = listOf(
                Stop(code = "NDLS", name = "New Delhi", time = "20:20", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "5", km = 0, state = StopState.next, eta = "in 9d 22h", coordinate = at(77.22, 28.64)),
                Stop(code = "AGC", name = "Agra Cantt", time = "23:13", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "2", km = 195, state = StopState.upcoming, eta = "", coordinate = at(78.0, 27.18)),
                Stop(code = "VGLJ", name = "Jhansi", time = "02:25", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "4", km = 410, state = StopState.upcoming, eta = "", coordinate = at(78.57, 25.45)),
                Stop(code = "BPL", name = "Bhopal Jn", time = "06:40", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "1", km = 701, state = StopState.upcoming, eta = "", coordinate = at(77.41, 23.27)),
                Stop(code = "BSL", name = "Bhusaval Jn", time = "12:35", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "6", km = 1100, state = StopState.upcoming, eta = "", coordinate = at(75.79, 21.05)),
                Stop(code = "SUR", name = "Solapur", time = "23:15", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "1", km = 1667, state = StopState.upcoming, eta = "", coordinate = at(75.9, 17.66)),
                Stop(code = "SBC", name = "KSR Bengaluru", time = "13:40", delay = "Scheduled", delayKind = StatusKind.neutral, platform = "8", km = 2392, state = StopState.upcoming, eta = "", coordinate = at(77.57, 12.98)),
            ),
            seat = null,
            formation = karnatakaFormation,
            pnr = "245 771 9036", date = "Fri, 18 Dec 2026", duration = "41h 20m", distance = "2,392 km",
            chart = "Not prepared", chartPrepared = false, confirmChance = 0.82, fare = "₹2,385",
            passengers = listOf(
                Passenger(name = "Passenger 1", booked = "Booked WL 14", current = "WL 12", kind = StatusKind.warn),
                Passenger(name = "Passenger 2", booked = "Booked WL 15", current = "WL 13", kind = StatusKind.warn),
            ),
            journeyDate = "2026-12-18", isSample = true
        ),
    )


    /** The sample PNRs, so "add by PNR" works without a server. (Swift `trip(forPNR:)`.) */
    fun tripForPNR(pnr: String): Trip? {
        val digits = pnr.filter { it.isNumber }
        return trips.firstOrNull { it.pnr.filter { c -> c.isNumber } == digits }
    }

    /** Swift `trip(forNumber:)`; renamed since Kotlin can't overload on the label alone. */
    fun tripForNumber(number: String): Trip? = trips.firstOrNull { it.number == number }

    // MARK: Friends

    val friends: List<FriendTrip> = listOf(
        FriendTrip(id = "am", name = "Aarav Mehta", initials = "AM", colorHex = 0xFF7A59,
                   train = "12952 Mumbai Rajdhani · Near Kota", fromCode = "NDLS", dep = "16:55", toCode = "MMCT", arr = "08:35",
                   status = "On Time", kind = StatusKind.good, travelling = true, route = delhiMumbai, position = delhiMumbai[4]),
        FriendTrip(id = "pn", name = "Priya Nair", initials = "PN", colorHex = 0xB06CFF,
                   train = "12842 Coromandel Exp · Near Palasa", fromCode = "MAS", dep = "07:00", toCode = "SHM", arr = "11:05",
                   status = "25m Late", kind = StatusKind.warn, travelling = true, route = chennaiKolkata, position = chennaiKolkata[4]),
        FriendTrip(id = "rg", name = "Rohan Gupta", initials = "RG", colorHex = 0x34C3A0,
                   train = "12002 Bhopal Shatabdi · Tomorrow", fromCode = "NDLS", dep = "06:00", toCode = "RKMP", arr = "14:25",
                   status = "in 7h 50m", kind = StatusKind.neutral, travelling = false, route = delhiBhopal, position = null),
    )

    // MARK: Station boards

    fun board(code: String, arrivals: Boolean): List<BoardRow> {
        if (arrivals) {
            return listOf(
                BoardRow(time = "16:20", name = "Shatabdi Express", number = "12002", place = "from Rani Kamlapati", status = "Arrived 16:18", kind = StatusKind.good, platform = "1"),
                BoardRow(time = "16:45", name = "Sampark Kranti", number = "12649", place = "from Yesvantpur", status = "Expected 17:20 · 35m late", kind = StatusKind.warn, platform = "7"),
                BoardRow(time = "17:05", name = "Duronto Express", number = "12273", place = "from Howrah Jn", status = "On Time", kind = StatusKind.good, platform = "11"),
                BoardRow(time = "17:30", name = "Vande Bharat", number = "22435", place = "from Varanasi", status = "On Time", kind = StatusKind.good, platform = "16"),
            )
        }
        if (code == "MMCT") {
            return listOf(
                BoardRow(time = "17:00", name = "Mumbai Rajdhani", number = "12951", place = "to New Delhi", status = "Boarding now", kind = StatusKind.hot, platform = "5", hot = true),
                BoardRow(time = "17:10", name = "August Kranti Rajdhani", number = "12953", place = "to H. Nizamuddin", status = "On Time", kind = StatusKind.good, platform = "3"),
                BoardRow(time = "17:45", name = "Saurashtra Mail", number = "22945", place = "to Okha", status = "Expected 18:05 · 20m late", kind = StatusKind.warn, platform = "2"),
                BoardRow(time = "18:20", name = "Karnavati Express", number = "12933", place = "to Ahmedabad", status = "On Time", kind = StatusKind.good, platform = "4"),
            )
        }
        return listOf(
            BoardRow(time = "16:25", name = "Sealdah Rajdhani", number = "12314", place = "to Sealdah", status = "Boarding now", kind = StatusKind.hot, platform = "12", hot = true),
            BoardRow(time = "16:50", name = "Howrah Rajdhani", number = "12302", place = "to Howrah Jn", status = "On Time", kind = StatusKind.good, platform = "9"),
            BoardRow(time = "16:55", name = "Mumbai Rajdhani", number = "12952", place = "to Mumbai Central", status = "On Time", kind = StatusKind.good, platform = "3"),
            BoardRow(time = "17:15", name = "Kalka Shatabdi", number = "12005", place = "to Kalka", status = "Expected 17:40 · 25m late", kind = StatusKind.warn, platform = "2"),
            BoardRow(time = "17:40", name = "Poorva Express", number = "12382", place = "to Howrah Jn", status = "On Time", kind = StatusKind.good, platform = "14"),
            BoardRow(time = "17:55", name = "Taj Express", number = "12280", place = "to Jhansi", status = "Cancelled", kind = StatusKind.bad, platform = "–", cancelled = true),
        )
    }


    // MARK: Stations and trains to pick from

    val stations: List<StationRef> = listOf(
        "NDLS" to "New Delhi", "MMCT" to "Mumbai Central", "HWH" to "Howrah Jn", "SBC" to "KSR Bengaluru",
        "MAS" to "Chennai Central", "CSMT" to "Mumbai CSMT", "NZM" to "Hazrat Nizamuddin", "SC" to "Secunderabad Jn",
        "ADI" to "Ahmedabad Jn", "PUNE" to "Pune Jn", "JP" to "Jaipur Jn", "LKO" to "Lucknow",
        "CNB" to "Kanpur Central", "PNBE" to "Patna Jn", "BPL" to "Bhopal Jn", "NGP" to "Nagpur Jn",
        "BSB" to "Varanasi Jn", "PRYJ" to "Prayagraj Jn", "KOTA" to "Kota Jn", "BRC" to "Vadodara Jn",
        "ST" to "Surat", "RTM" to "Ratlam Jn", "AGC" to "Agra Cantt", "GWL" to "Gwalior",
        "BBS" to "Bhubaneswar", "VSKP" to "Visakhapatnam", "BZA" to "Vijayawada Jn", "TVC" to "Thiruvananthapuram Central",
        "ERS" to "Ernakulam Jn", "CBE" to "Coimbatore Jn", "MDU" to "Madurai Jn", "GHY" to "Guwahati",
        "ASR" to "Amritsar Jn", "CDG" to "Chandigarh", "JAT" to "Jammu Tawi", "DDN" to "Dehradun",
        "RNC" to "Ranchi", "GAYA" to "Gaya Jn", "DHN" to "Dhanbad Jn", "MAO" to "Madgaon",
    ).map { StationRef(code = it.first, name = it.second) }

    val trains: List<TrainRef> = listOf(
        "12951" to "Mumbai Rajdhani", "12952" to "Mumbai Rajdhani", "12301" to "Howrah Rajdhani", "12302" to "Howrah Rajdhani",
        "12627" to "Karnataka Express", "12628" to "Karnataka Express", "12001" to "Bhopal Shatabdi", "12002" to "Bhopal Shatabdi",
        "12841" to "Coromandel Express", "12842" to "Coromandel Express", "22435" to "Vande Bharat Express",
        "22436" to "Vande Bharat Express", "12903" to "Golden Temple Mail", "12904" to "Golden Temple Mail",
        "22209" to "Mumbai Duronto", "22210" to "Mumbai Duronto", "12953" to "August Kranti Rajdhani",
        "12313" to "Sealdah Rajdhani", "12314" to "Sealdah Rajdhani", "12259" to "Sealdah Duronto",
        "12621" to "Tamil Nadu Express", "12622" to "Tamil Nadu Express", "12723" to "Telangana Express",
        "12431" to "Trivandrum Rajdhani", "12423" to "Dibrugarh Rajdhani",
    ).map { TrainRef(number = it.first, name = it.second) }

    fun stationName(code: String): String = stations.firstOrNull { it.code == code }?.name ?: code

    fun searchStations(text: String): List<StationRef> {
        val query = text.trimmingWhitespaces().lowercase()
        if (query.isEmpty()) return stations
        return stations.filter { it.code.lowercase().startsWith(query) || it.name.lowercase().contains(query) }
    }

    fun searchTrains(text: String): List<TrainRef> {
        val query = text.trimmingWhitespaces().lowercase()
        if (query.isEmpty()) return trains
        return trains.filter { it.number.startsWith(query) || it.name.lowercase().contains(query) }
    }

    // MARK: Search results

    val results: List<TrainResult> = listOf(
        TrainResult(number = "12904", name = "Golden Temple Mail", times = "07:20 → 05:05", duration = "21h 45m", title = "12904 · Golden Temple Mail", punctuality = "Avg 35m late", punctualityKind = StatusKind.warn, classes = listOf(
            ClassAvailability(code = "SL", status = "AVL 112", fare = "₹645", kind = StatusKind.good),
            ClassAvailability(code = "3A", status = "RAC 14", fare = "₹1,700", kind = StatusKind.warn),
        )),
        TrainResult(number = "12952", name = "Mumbai Rajdhani", times = "16:55 → 08:35", duration = "15h 40m", title = "12952 · Mumbai Rajdhani", punctuality = "Usually on time", punctualityKind = StatusKind.good, classes = listOf(
            ClassAvailability(code = "3A", status = "AVL 42", fare = "₹3,085", kind = StatusKind.good),
            ClassAvailability(code = "2A", status = "WL 6", fare = "₹4,245", kind = StatusKind.warn),
        )),
        TrainResult(number = "22210", name = "Mumbai Duronto", times = "23:10 → 15:55", duration = "16h 45m", title = "22210 · Mumbai Duronto", punctuality = "Avg 10m late", punctualityKind = StatusKind.good, classes = listOf(
            ClassAvailability(code = "3A", status = "AVL 18", fare = "₹2,560", kind = StatusKind.good),
            ClassAvailability(code = "2A", status = "AVL 4", fare = "₹3,590", kind = StatusKind.good),
        )),
    )

    // MARK: Punctuality

    val punctuality = Punctuality(
        averageDelay = 12,
        onTimePercent = 71,
        stations = listOf(
            Punctuality.Station("Borivali", 1), Punctuality.Station("Surat", 3), Punctuality.Station("Vadodara Jn", 4),
            Punctuality.Station("Ratlam Jn", 9), Punctuality.Station("Kota Jn", 14), Punctuality.Station("New Delhi", 12),
        ),
        lastRuns = listOf(
            Punctuality.Run("Thu", "+4"), Punctuality.Run("Fri", "0"), Punctuality.Run("Sat", "+22"), Punctuality.Run("Sun", "+9"),
            Punctuality.Run("Mon", "0"), Punctuality.Run("Tue", "+31"), Punctuality.Run("Wed", "+12"),
        ),
        disruptions = listOf(
            Punctuality.Disruption("No disruptions", "No cancellations or diversions are reported for this train this week."),
        ),
        runDelays = listOf(4, 0, 22, 9, 0, 31, 12),
    )

    // MARK: Alerts

    val alerts: List<AlertItem> = listOf(
        AlertItem(title = "Platform changed", time = "now", body = "Mumbai Rajdhani now arrives at New Delhi on Platform 3, not Platform 6."),
        AlertItem(title = "Arriving soon", time = "6m ago", body = "New Delhi is your stop. Coach B4 is 18th from the engine."),
        AlertItem(title = "Chart prepared", time = "Yesterday", body = "12951: Coach B4, Berth 23 (Side Lower). Confirmed."),
        AlertItem(title = "Waitlist moved", time = "2d ago", body = "12628 Karnataka Express: WL 14 → WL 12."),
    )

    // MARK: Passport

    val pastTrips: List<PastTrip> = listOf(
        PastTrip(number = "12951", name = "Rajdhani Express", fromCode = "MMCT", toCode = "NDLS", fromCity = "Mumbai", toCity = "New Delhi", date = "2026-11-23", distanceKm = 1386, durationMinutes = 932, delayMinutes = 12, classCode = "3A"),
        PastTrip(number = "12302", name = "Rajdhani Express", fromCode = "NDLS", toCode = "HWH", fromCity = "New Delhi", toCity = "Howrah", date = "2026-10-30", distanceKm = 1451, durationMinutes = 1025, delayMinutes = 0, classCode = "2A"),
        PastTrip(number = "12627", name = "Karnataka Express", fromCode = "SBC", toCode = "NDLS", fromCity = "Bengaluru", toCity = "New Delhi", date = "2026-09-14", distanceKm = 2392, durationMinutes = 2480, delayMinutes = 95, classCode = "3A"),
        PastTrip(number = "12002", name = "Bhopal Shatabdi", fromCode = "NDLS", toCode = "RKMP", fromCity = "New Delhi", toCity = "Bhopal", date = "2026-07-08", distanceKm = 707, durationMinutes = 505, delayMinutes = 0, classCode = "CC"),
        PastTrip(number = "22436", name = "Vande Bharat Express", fromCode = "NDLS", toCode = "BSB", fromCity = "New Delhi", toCity = "Varanasi", date = "2026-04-23", distanceKm = 759, durationMinutes = 480, delayMinutes = 18, classCode = "CC"),
        PastTrip(number = "12842", name = "Coromandel Express", fromCode = "MAS", toCode = "HWH", fromCity = "Chennai", toCity = "Kolkata", date = "2026-02-02", distanceKm = 1661, durationMinutes = 1625, delayMinutes = 48, classCode = "SL"),
        PastTrip(number = "12952", name = "Rajdhani Express", fromCode = "NDLS", toCode = "MMCT", fromCity = "New Delhi", toCity = "Mumbai", date = "2025-12-19", distanceKm = 1386, durationMinutes = 940, delayMinutes = 0, classCode = "3A"),
        PastTrip(number = "12431", name = "Rajdhani Express", fromCode = "TVC", toCode = "NZM", fromCity = "Thiruvananthapuram", toCity = "Delhi", date = "2025-10-04", distanceKm = 2845, durationMinutes = 2490, delayMinutes = 140, classCode = "2A"),
        PastTrip(number = "12621", name = "Tamil Nadu Express", fromCode = "MAS", toCode = "NDLS", fromCity = "Chennai", toCity = "New Delhi", date = "2025-08-11", distanceKm = 2182, durationMinutes = 1990, delayMinutes = 62, classCode = "3A"),
        PastTrip(number = "12723", name = "Telangana Express", fromCode = "SC", toCode = "NDLS", fromCity = "Secunderabad", toCity = "New Delhi", date = "2025-05-27", distanceKm = 1677, durationMinutes = 1560, delayMinutes = 35, classCode = "SL"),
        PastTrip(number = "12903", name = "Golden Temple Mail", fromCode = "MMCT", toCode = "ASR", fromCity = "Mumbai", toCity = "Amritsar", date = "2025-03-02", distanceKm = 1891, durationMinutes = 1875, delayMinutes = 210, classCode = "SL"),
        PastTrip(number = "12423", name = "Rajdhani Express", fromCode = "GHY", toCode = "NDLS", fromCity = "Guwahati", toCity = "New Delhi", date = "2024-12-21", distanceKm = 1904, durationMinutes = 1650, delayMinutes = 0, classCode = "2A"),
    )

}
