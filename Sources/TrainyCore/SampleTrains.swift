import Foundation

/// Simple daily timetables for every other train the sample screens name (on
/// a board, in the search results or in the train list), so each of them can
/// be followed without a server. The backend's sample provider does the same.
extension SampleData {
    private struct Service {
        let number: String
        let name: String
        /// Departure from the first station, `HH:mm` Indian time, every day.
        let departs: String
        let minutes: Int
        /// Station codes in calling order.
        let stops: [String]

        init(_ number: String, _ name: String, _ departs: String, _ minutes: Int, _ stops: String) {
            self.number = number
            self.name = name
            self.departs = departs
            self.minutes = minutes
            self.stops = stops.split(separator: " ").map(String.init)
        }
    }

    /// Name, longitude and latitude of the stations these trains call at.
    private static let places: [String: (name: String, lon: Double, lat: Double)] = [
        "NDLS": ("New Delhi", 77.22, 28.64), "NZM": ("Hazrat Nizamuddin", 77.25, 28.59),
        "MMCT": ("Mumbai Central", 72.82, 18.97), "HWH": ("Howrah Jn", 88.34, 22.58),
        "SDAH": ("Sealdah", 88.37, 22.57), "SHM": ("Shalimar", 88.32, 22.55),
        "SBC": ("KSR Bengaluru", 77.57, 12.98), "YPR": ("Yesvantpur Jn", 77.55, 13.02),
        "MAS": ("Chennai Central", 80.27, 13.08), "HYB": ("Hyderabad Deccan", 78.47, 17.39),
        "SC": ("Secunderabad Jn", 78.5, 17.43), "BSB": ("Varanasi Jn", 82.99, 25.33),
        "ADI": ("Ahmedabad Jn", 72.6, 23.03), "RJT": ("Rajkot Jn", 70.8, 22.3), "OKHA": ("Okha", 69.07, 22.47),
        "ASR": ("Amritsar Jn", 74.87, 31.63), "UMB": ("Ambala Cantt", 76.84, 30.38),
        "CDG": ("Chandigarh", 76.82, 30.7), "KLK": ("Kalka", 76.94, 30.84),
        "RKMP": ("Rani Kamlapati", 77.44, 23.22), "BPL": ("Bhopal Jn", 77.41, 23.27),
        "TVC": ("Thiruvananthapuram Central", 76.95, 8.49), "ERS": ("Ernakulam Jn", 76.28, 9.97),
        "MAO": ("Madgaon", 73.97, 15.27), "DBRG": ("Dibrugarh", 94.91, 27.48), "GHY": ("Guwahati", 91.75, 26.18),
        "ST": ("Surat", 72.84, 21.21), "BRC": ("Vadodara Jn", 73.18, 22.31), "RTM": ("Ratlam Jn", 75.04, 23.33),
        "KOTA": ("Kota Jn", 75.85, 25.18), "CNB": ("Kanpur Central", 80.35, 26.45),
        "PRYJ": ("Prayagraj Jn", 81.83, 25.44), "DDU": ("Pt. DD Upadhyaya Jn", 83.12, 25.28),
        "PNBE": ("Patna Jn", 85.14, 25.6), "GAYA": ("Gaya Jn", 85.0, 24.8), "DHN": ("Dhanbad Jn", 86.43, 23.8),
        "AGC": ("Agra Cantt", 78.0, 27.18), "VGLJ": ("Jhansi", 78.57, 25.45), "NGP": ("Nagpur Jn", 79.08, 21.15),
        "BZA": ("Vijayawada Jn", 80.62, 16.52), "VSKP": ("Visakhapatnam", 83.3, 17.72),
        "BBS": ("Bhubaneswar", 85.82, 20.27), "BSL": ("Bhusaval Jn", 75.79, 21.05), "SUR": ("Solapur", 75.9, 17.66),
    ]

    private static let services: [Service] = [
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
    ]

    /// Numbers of the trains that have a generated timetable.
    public static var generatedTrainNumbers: [String] { services.map(\.number) }

    /// The timetable of one of the generated trains, in the shape the server sends.
    ///
    /// With a `date` (journey start, `yyyy-MM-dd`) that day's run is returned.
    /// Without one it is the run that is on the way right now, or else the
    /// next one to leave.
    public static func train(number: String, date: String? = nil, now: Date = Date()) -> TrainDTO? {
        guard let service = services.first(where: { $0.number == number }) else { return nil }
        let points = service.stops.compactMap { code in places[code].map { (code: code, place: $0) } }
        guard points.count == service.stops.count, points.count >= 2 else { return nil }

        // When this run leaves.
        let clock = service.departs.split(separator: ":").compactMap { Int($0) }
        let minuteOfDay = clock.count == 2 ? clock[0] * 60 + clock[1] : 0
        let duration = TimeInterval(service.minutes * 60)
        let today = IST.calendar.startOfDay(for: now)
        func departure(daysFromToday: Int) -> Date {
            (IST.calendar.date(byAdding: .day, value: daysFromToday, to: today) ?? today)
                .addingTimeInterval(TimeInterval(minuteOfDay * 60))
        }
        let start: Date
        if let date, let day = IST.date(isoDay: date) {
            start = day.addingTimeInterval(TimeInterval(minuteOfDay * 60))
        } else if let running = [0, -1, -2].map(departure).first(where: { $0 <= now && now < $0.addingTimeInterval(duration) }) {
            start = running
        } else {
            start = departure(daysFromToday: 0) > now ? departure(daysFromToday: 0) : departure(daysFromToday: 1)
        }

        // Track distance is taken as 20% more than the straight line, and
        // time is spread over the stops in proportion to distance.
        var along: [Double] = [0]
        for index in 1..<points.count {
            along.append(along[index - 1] + kilometres(points[index - 1].place, points[index].place) * 1.2)
        }
        let total = max(1, along[along.count - 1])
        let times = along.indices.map { index -> Date in
            index == along.count - 1
                ? start.addingTimeInterval(duration)
                : start.addingTimeInterval((along[index] / total * duration / 60).rounded() * 60)
        }

        let end = start.addingTimeInterval(duration)
        let running = start <= now && now < end
        let arrived = now >= end
        // The first stop not reached yet; before departure that is the origin.
        let nextIndex = now < start ? 0 : (times.firstIndex { $0 > now } ?? points.count - 1)

        let stops = points.indices.map { index -> StopDTO in
            let status = arrived || index < nextIndex ? "departed" : (index == nextIndex ? "next" : "upcoming")
            let arrival = index == 0 ? nil : times[index]
            let leaving = index == points.count - 1 ? nil : times[index]
            return StopDTO(
                code: points[index].code,
                name: points[index].place.name,
                lat: points[index].place.lat,
                lon: points[index].place.lon,
                distanceKm: along[index].rounded(),
                day: (IST.calendar.dateComponents([.day], from: IST.calendar.startOfDay(for: start), to: IST.calendar.startOfDay(for: times[index])).day ?? 0) + 1,
                scheduledArrival: arrival,
                scheduledDeparture: leaving,
                expectedArrival: arrival,
                expectedDeparture: leaving,
                delayMinutes: 0,
                platform: String(1 + seed(service.number + points[index].code) % 8),
                status: status
            )
        }

        var live: LiveDTO?
        if running, nextIndex > 0 {
            let previous = points[nextIndex - 1], next = points[nextIndex]
            let legHours = max(1 / 60, times[nextIndex].timeIntervalSince(times[nextIndex - 1]) / 3600)
            live = LiveDTO(
                status: "running",
                lat: nil, // the app places the train between the two stops by time
                lon: nil,
                speedKmh: ((along[nextIndex] - along[nextIndex - 1]) / legHours).rounded(),
                delayMinutes: 0,
                lastStationCode: previous.code,
                nextStationCode: next.code,
                description: "Between \(previous.place.name) and \(next.place.name)",
                updatedAt: now
            )
        }

        let first = points[0], last = points[points.count - 1]
        return TrainDTO(
            number: service.number,
            name: service.name,
            date: IST.isoDay(start),
            from: StationDTO(code: first.code, name: first.place.name),
            to: StationDTO(code: last.code, name: last.place.name),
            distanceKm: total.rounded(),
            durationMinutes: Double(service.minutes),
            stops: stops,
            route: points.map { [$0.place.lon, $0.place.lat] },
            live: live,
            formation: formation(for: service.name)
        )
    }

    /// One of the generated trains as a trip for My Trains.
    public static func generatedTrip(number: String, date: String? = nil, now: Date = Date()) -> Trip? {
        guard let train = train(number: number, date: date, now: now) else { return nil }
        var trip = TripBuilder.trip(train: train, pnr: nil, now: now)
        trip.isSample = true
        return trip
    }

    private static func formation(for name: String) -> [String] {
        let lower = name.lowercased()
        let coaches: String
        if lower.contains("vande bharat") {
            coaches = "DTC C1 C2 C3 C4 C5 C6 E1 E2 C7 C8 C9 C10 C11 C12 DTC"
        } else if lower.contains("shatabdi") {
            coaches = "ENG EOG E1 E2 C1 C2 C3 C4 C5 C6 C7 C8 C9 C10 C11 EOG"
        } else if lower.contains("rajdhani") || lower.contains("duronto") {
            coaches = "ENG EOG H1 A1 A2 A3 A4 A5 PC B1 B2 B3 B4 B5 B6 B7 B8 B9 B10 B11 EOG"
        } else {
            coaches = "ENG SLR GS GS S1 S2 S3 S4 S5 S6 S7 S8 PC B1 B2 B3 B4 A1 A2 H1 GS SLR"
        }
        return coaches.split(separator: " ").map(String.init)
    }

    /// A small stable number from a text, so generated details never change.
    private static func seed(_ text: String) -> Int {
        text.unicodeScalars.reduce(7) { ($0 * 31 + Int($1.value)) % 100_003 }
    }

    /// Great-circle distance in kilometres.
    private static func kilometres(_ a: (name: String, lon: Double, lat: Double), _ b: (name: String, lon: Double, lat: Double)) -> Double {
        let rad = Double.pi / 180
        let dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad
        let h = sin(dLat / 2) * sin(dLat / 2) + cos(a.lat * rad) * cos(b.lat * rad) * sin(dLon / 2) * sin(dLon / 2)
        return 6371 * 2 * asin(sqrt(h))
    }
}
