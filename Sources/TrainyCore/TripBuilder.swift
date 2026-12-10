import Foundation

/// Turns backend data into what the screens show. Pure functions: the same
/// input and the same `now` always give the same output, which is what the
/// tests rely on.
public enum TripBuilder {
    // MARK: Trip

    public static func trip(train: TrainDTO, pnr: PNRDTO?, now: Date) -> Trip {
        let stops = train.stops
        let liveStatus = train.live?.status

        // The traveller's own part of the route (a ticket can start or end mid-route).
        var originIndex = 0
        var destIndex = max(0, stops.count - 1)
        if let pnr {
            let boardCode = (pnr.boarding ?? pnr.from).code.uppercased()
            let offCode = pnr.to.code.uppercased()
            if let a = stops.firstIndex(where: { $0.code.uppercased() == boardCode }),
               let b = stops.firstIndex(where: { $0.code.uppercased() == offCode }), a < b {
                originIndex = a
                destIndex = b
            }
        }
        let origin = stops.indices.contains(originIndex) ? stops[originIndex] : nil
        let dest = stops.indices.contains(destIndex) ? stops[destIndex] : nil

        let depScheduled = origin?.scheduledDeparture ?? origin?.scheduledArrival
        let arrScheduled = dest?.scheduledArrival ?? dest?.scheduledDeparture
        let depExpected = origin?.expectedDeparture ?? origin?.expectedArrival ?? depScheduled
        let arrExpected = dest?.expectedArrival ?? dest?.expectedDeparture ?? arrScheduled

        // Where the train is along the line.
        let lastDeparted = stops.lastIndex { $0.status == "departed" }
        let nextIndex = stops.firstIndex { $0.status == "next" }

        // A ticket for part of the route is live only between its own two
        // stops, even while the train runs before and after them.
        let cancelled = liveStatus == "cancelled"
        let running = liveStatus == "running"
        let afterArrival = arrExpected.map { now >= $0 } ?? false
        let afterDeparture = depExpected.map { now >= $0 } ?? false
        let left = lastDeparted ?? -1
        let pastDestination = running && destIndex < stops.count - 1
            ? left >= destIndex || (afterArrival && nextIndex == destIndex)
            : liveStatus == "arrived" || (afterArrival && !running)
        let boarded = running
            ? originIndex == 0 || left >= originIndex || afterDeparture
            : train.live == nil && afterDeparture
        let hasArrived = !cancelled && pastDestination
        let isLive = !cancelled && !hasArrived && boarded
        var fraction = 0.0
        if let lastDeparted, let nextIndex,
           let t0 = stops[lastDeparted].expectedDeparture ?? stops[lastDeparted].scheduledDeparture,
           let t1 = stops[nextIndex].expectedArrival ?? stops[nextIndex].scheduledArrival, t1 > t0 {
            fraction = min(1, max(0, now.timeIntervalSince(t0) / t1.timeIntervalSince(t0)))
        }
        let totalKm = stops.last?.distanceKm ?? train.distanceKm ?? 0
        var coveredKm = 0.0
        if hasArrived {
            coveredKm = totalKm
        } else if let lastDeparted {
            let from = stops[lastDeparted].distanceKm ?? 0
            let to = nextIndex.flatMap { stops[$0].distanceKm } ?? from
            coveredKm = from + (to - from) * fraction
        }
        let originKm = origin?.distanceKm ?? 0
        let destKm = dest?.distanceKm ?? totalKm
        let segmentKm = max(0, destKm - originKm)
        let progress = segmentKm > 0 ? min(1, max(0, (coveredKm - originKm) / segmentKm)) : 0

        // Position on the map: reported coordinates first, otherwise estimated between two stops.
        var livePosition: Coordinate?
        if isLive {
            if let lat = train.live?.lat, let lon = train.live?.lon {
                livePosition = Coordinate(latitude: lat, longitude: lon)
            } else if let lastDeparted, let nextIndex,
                      let a = coordinate(of: stops[lastDeparted]), let b = coordinate(of: stops[nextIndex]) {
                livePosition = Coordinate(
                    latitude: a.latitude + (b.latitude - a.latitude) * fraction,
                    longitude: a.longitude + (b.longitude - a.longitude) * fraction
                )
            }
        }
        var route = train.route.compactMap { pair -> Coordinate? in
            pair.count >= 2 ? Coordinate(latitude: pair[1], longitude: pair[0]) : nil
        }
        if route.count < 2 { route = stops.compactMap(coordinate(of:)) }
        let liveIndex = livePosition.flatMap { nearestIndex(in: route, to: $0) }

        // Delay and countdown.
        let delay = Int((train.live?.delayMinutes ?? nextIndex.flatMap { stops[$0].delayMinutes } ?? dest?.delayMinutes ?? 0).rounded())
        let target = isLive ? arrExpected : depExpected
        let minutesLeft = target.map { Int(($0.timeIntervalSince(now) / 60).rounded()) } ?? 0

        let countdown: (big: String, small: String)
        let headline: String
        if cancelled {
            countdown = ("–", "CANCELLED")
            headline = "Cancelled"
        } else if hasArrived {
            countdown = ("✓", "ARRIVED")
            headline = arrExpected.map { "Arrived at \(IST.time($0))" } ?? "Arrived"
        } else {
            countdown = Format.countdown(minutes: minutesLeft)
            headline = "\(isLive ? "Arrives" : "Departs") in \(Format.span(minutes: minutesLeft))"
        }

        // Status shown on the right of a row.
        let allConfirmed = pnr.map { !$0.passengers.isEmpty && $0.passengers.allSatisfy(\.confirmed) } ?? false
        let status: (label: String, value: String, kind: StatusKind)
        if cancelled {
            status = ("Status", "Cancelled", .bad)
        } else if hasArrived || isLive {
            let label = hasArrived ? "Arrived" : "Arrives"
            if delay <= 0 {
                status = (label, "On Time", .good)
            } else {
                status = (label, "\(Format.span(minutes: delay)) Late", delay >= 60 ? .bad : .warn)
            }
        } else if let pnr, !pnr.passengers.isEmpty {
            if allConfirmed {
                status = ("Seat", "Confirmed", .good)
            } else {
                let current = pnr.passengers.first { !$0.confirmed }?.currentStatus.uppercased() ?? "WL"
                status = (current.hasPrefix("WL") ? "Waitlist" : "Seat", current, .warn)
            }
        } else if let originDelay = origin?.delayMinutes, originDelay >= 1 {
            status = ("Departs", "\(Format.span(minutes: Int(originDelay.rounded()))) Late", .warn)
        } else {
            status = ("Departs", depScheduled.map(IST.time) ?? "–", .neutral)
        }

        // Live strip under the progress bar.
        var liveText = ""
        var nextText = ""
        if isLive {
            if let description = train.live?.description, !description.isEmpty {
                liveText = description
            } else if let lastDeparted, let nextIndex {
                liveText = "Between \(stops[lastDeparted].name) and \(stops[nextIndex].name)"
            }
            if let nextIndex {
                let next = stops[nextIndex]
                let time = (next.expectedArrival ?? next.scheduledArrival ?? next.scheduledDeparture).map(IST.time) ?? ""
                nextText = "Next \(next.name) \(time)".trimmingCharacters(in: .whitespaces)
            }
        }

        let notStarted = !isLive && !hasArrived
        var shownStops = stops.map { stop(from: $0, notStarted: notStarted, cancelled: cancelled, now: now) }
        // Stations without a stop hang off the stop before them.
        for index in shownStops.indices.dropLast() {
            guard let passing = stops[index].passing, !passing.isEmpty else { continue }
            shownStops[index].passing = Passing.stations(passing, from: stops[index].status, to: stops[index + 1].status, now: now)
        }

        // Ticket.
        let seated = pnr?.passengers.first { $0.coach != nil && $0.berth != nil }
        let seat = seated.flatMap { passenger -> Seat? in
            guard let coach = passenger.coach, let berth = passenger.berth else { return nil }
            return Seat(
                coach: coach,
                berth: berth,
                berthType: passenger.berthType ?? "",
                className: pnr?.className ?? pnr?.classCode ?? "",
                classCode: pnr?.classCode ?? ""
            )
        }
        let passengers = (pnr?.passengers ?? []).map { passenger in
            Passenger(
                name: "Passenger \(passenger.index)",
                booked: "Booked \(passenger.bookingStatus)",
                current: {
                    if let coach = passenger.coach, let berth = passenger.berth { return "\(coach) · \(berth)" }
                    return passenger.currentStatus
                }(),
                kind: passenger.confirmed ? .good : .warn
            )
        }
        let durationMinutes: Int = {
            if let depScheduled, let arrScheduled, arrScheduled > depScheduled {
                return Int((arrScheduled.timeIntervalSince(depScheduled) / 60).rounded())
            }
            return Int((train.durationMinutes ?? 0).rounded())
        }()

        let fromName = origin?.name ?? train.from.name
        let toName = dest?.name ?? train.to.name
        let fromCode = origin?.code ?? train.from.code
        let toCode = dest?.code ?? train.to.code

        return Trip(
            id: "\(train.number)-\(train.date)",
            number: train.number,
            name: train.name,
            shortName: Format.shortTrainName(train.name),
            fromCity: Format.city(fromStation: fromName),
            toCity: Format.city(fromStation: toName),
            fromStation: fromName,
            toStation: toName,
            fromCode: fromCode,
            toCode: toCode,
            dep: depScheduled.map(IST.time) ?? "–",
            arr: (isLive || hasArrived ? arrExpected : arrScheduled).map(IST.time) ?? "–",
            depDay: depScheduled.map(IST.weekday) ?? "",
            arrDay: arrScheduled.map(IST.weekday) ?? "",
            depPlatform: origin?.platform ?? "–",
            arrPlatform: dest?.platform ?? "–",
            countdownBig: countdown.big,
            countdownSmall: countdown.small,
            statusLabel: status.label,
            statusValue: status.value,
            statusKind: status.kind,
            headline: headline,
            isLive: isLive,
            progress: hasArrived ? 1 : progress,
            liveText: liveText,
            nextText: nextText,
            speed: (isLive ? train.live?.speedKmh : nil).map { "\(Int($0.rounded())) km/h" } ?? "–",
            toGo: Format.km(Int(max(0, destKm - max(coveredKm, originKm)).rounded())),
            route: route,
            liveIndex: liveIndex,
            livePosition: livePosition,
            stops: shownStops,
            seat: seat,
            formation: train.formation,
            pnr: pnr.map { Format.pnr($0.pnr) } ?? "",
            date: depScheduled.map(IST.longDate) ?? train.date,
            duration: Format.span(minutes: durationMinutes),
            distance: Format.km(Int(segmentKm.rounded())),
            chart: pnr == nil ? "–" : (pnr?.chartPrepared == true ? "Prepared" : "Not prepared"),
            chartPrepared: pnr?.chartPrepared ?? false,
            confirmChance: allConfirmed ? nil : pnr?.confirmationChance,
            fare: pnr?.fare.map { Format.rupees(Int($0.rounded())) } ?? "–",
            passengers: passengers,
            journeyDate: train.date,
            hasArrived: hasArrived,
            isSample: false,
            depTime: depExpected,
            arrTime: arrExpected,
            fromCoordinate: origin.flatMap(coordinate(of:)),
            toCoordinate: dest.flatMap(coordinate(of:))
        )
    }

    static func stop(from dto: StopDTO, notStarted: Bool, cancelled: Bool, now: Date) -> Stop {
        let state: StopState
        switch dto.status {
        case "departed": state = .departed
        case "next": state = .next
        default: state = .upcoming
        }
        let delayMinutes = Int((dto.delayMinutes ?? 0).rounded())
        let expected = dto.expectedArrival ?? dto.expectedDeparture
        let delay: (text: String, kind: StatusKind)
        if cancelled {
            delay = ("Cancelled", .bad)
        } else if notStarted {
            delay = ("Scheduled", .neutral)
        } else if state == .next, let expected {
            delay = ("ETA \(IST.time(expected))", delayMinutes > 5 ? .warn : .good)
        } else if delayMinutes > 0 {
            delay = ("+\(delayMinutes) min", .warn)
        } else {
            delay = ("On time", .good)
        }

        var eta = ""
        if state == .departed {
            eta = "Departed"
        } else if !cancelled, let target = dto.expectedArrival ?? dto.scheduledArrival ?? dto.expectedDeparture ?? dto.scheduledDeparture {
            let minutes = Int((target.timeIntervalSince(now) / 60).rounded())
            eta = minutes > 0 ? "in \(Format.span(minutes: minutes))" : "Due"
        }

        return Stop(
            code: dto.code,
            name: dto.name,
            time: (dto.scheduledDeparture ?? dto.scheduledArrival).map(IST.time) ?? "–",
            delay: delay.text,
            delayKind: delay.kind,
            platform: dto.platform ?? "–",
            km: Int((dto.distanceKm ?? 0).rounded()),
            state: state,
            eta: eta,
            coordinate: coordinate(of: dto) ?? Coordinate(latitude: 0, longitude: 0)
        )
    }

    static func coordinate(of stop: StopDTO) -> Coordinate? {
        guard let lat = stop.lat, let lon = stop.lon, !(lat == 0 && lon == 0) else { return nil }
        return Coordinate(latitude: lat, longitude: lon)
    }

    static func nearestIndex(in route: [Coordinate], to point: Coordinate) -> Int? {
        guard !route.isEmpty else { return nil }
        var best = 0
        var bestDistance = Double.greatestFiniteMagnitude
        for (index, vertex) in route.enumerated() {
            let dLat = vertex.latitude - point.latitude
            let dLon = vertex.longitude - point.longitude
            let distance = dLat * dLat + dLon * dLon
            if distance < bestDistance {
                bestDistance = distance
                best = index
            }
        }
        // Do not count a vertex that is still ahead of the train as covered.
        if best > 0, best < route.count {
            let previous = route[best - 1], vertex = route[best]
            let along = (point.latitude - previous.latitude) * (vertex.latitude - previous.latitude)
                + (point.longitude - previous.longitude) * (vertex.longitude - previous.longitude)
            let length = pow(vertex.latitude - previous.latitude, 2) + pow(vertex.longitude - previous.longitude, 2)
            if length > 0, along / length < 1, along / length >= 0 { return best - 1 }
        }
        return best
    }

    // MARK: Station board

    public static func board(_ dto: BoardDTO, arrivals: Bool) -> [BoardRow] {
        dto.rows.map { row in
            let shown = row.expectedTime ?? row.scheduledTime
            let delay = Int((row.delayMinutes ?? 0).rounded())
            let place = arrivals
                ? "from \(row.origin?.name ?? "–")"
                : "to \(row.destination?.name ?? "–")"
            var status = "On Time"
            var kind = StatusKind.good
            var hot = false
            var cancelled = false
            switch row.status {
            case "cancelled":
                status = "Cancelled"; kind = .bad; cancelled = true
            case "boarding":
                status = "Boarding now"; kind = .hot; hot = true
            case "arrived":
                status = "Arrived \(IST.time(shown))"; kind = .good
            case "departed":
                status = "Departed \(IST.time(shown))"; kind = .neutral
            case "late":
                status = "Expected \(IST.time(shown)) · \(Format.span(minutes: delay)) late"; kind = .warn
            default:
                break
            }
            return BoardRow(
                time: IST.time(row.scheduledTime),
                name: row.trainName,
                number: row.trainNumber,
                place: place,
                status: status,
                kind: kind,
                platform: cancelled ? "–" : (row.platform ?? "–"),
                hot: hot,
                cancelled: cancelled
            )
        }
    }

    // MARK: Trains between two stations

    public static func results(_ list: [BetweenDTO]) -> [TrainResult] {
        list.sorted { $0.departure < $1.departure }.map { item in
            let minutes = Int((item.durationMinutes ?? item.arrival.timeIntervalSince(item.departure) / 60).rounded())
            let punctuality: (String, StatusKind)
            if let average = item.averageDelayMinutes.map({ Int($0.rounded()) }) {
                if average <= 5 {
                    punctuality = ("Usually on time", .good)
                } else {
                    punctuality = ("Avg \(Format.span(minutes: average)) late", average <= 20 ? .good : .warn)
                }
            } else {
                punctuality = ("No delay data", .neutral)
            }
            return TrainResult(
                number: item.number,
                name: item.name,
                times: "\(IST.time(item.departure)) → \(IST.time(item.arrival))",
                duration: Format.span(minutes: minutes),
                title: "\(item.number) · \(item.name)",
                punctuality: punctuality.0,
                punctualityKind: punctuality.1,
                classes: item.classes.map { seat in
                    let status = seat.status ?? "–"
                    let upper = status.uppercased()
                    let kind: StatusKind
                    if upper.hasPrefix("AVL") || upper.hasPrefix("AVAILABLE") || upper.hasPrefix("CURR") {
                        kind = .good
                    } else if upper.hasPrefix("RAC") || upper.contains("WL") {
                        kind = .warn
                    } else if upper.hasPrefix("REGRET") || upper.hasPrefix("NOT") {
                        kind = .bad
                    } else {
                        kind = .neutral
                    }
                    return ClassAvailability(
                        code: seat.code,
                        status: status,
                        fare: seat.fare.map { Format.rupees(Int($0.rounded())) } ?? "",
                        kind: kind
                    )
                },
                startDate: item.startDate
            )
        }
    }

    // MARK: Punctuality

    public static func punctuality(_ dto: PunctualityDTO) -> Punctuality {
        Punctuality(
            averageDelay: Int((dto.averageDelayMinutes ?? 0).rounded()),
            onTimePercent: dto.onTimePercent.map { Int($0.rounded()) },
            stations: dto.stations.map { (name: $0.name, minutes: max(0, Int($0.averageDelayMinutes.rounded()))) },
            lastRuns: dto.recentRuns.suffix(7).map { run in
                let minutes = Int(run.delayMinutes.rounded())
                let day = IST.date(isoDay: run.date).map(IST.weekday) ?? run.date
                return (day: day, delay: minutes > 0 ? "+\(minutes)" : "0")
            },
            disruptions: dto.disruptions.map { (title: $0.title, detail: $0.detail) },
            runDelays: dto.recentRuns.map { Int($0.delayMinutes.rounded()) }
        )
    }

    // MARK: Friends

    static let friendColors: [UInt32] = [0xFF7A59, 0xB06CFF, 0x34C3A0, 0x3B9BFF, 0xE2B340, 0xE0569B]

    /// A friend's row for one of the trains in their share.
    public static func friend(share: ShareDTO, trip shared: SharedTripDTO, train: TrainDTO, now: Date, moreTrips: Int = 0) -> FriendTrip {
        var friend = friend(id: share.code, name: share.name, fromCode: shared.fromCode, toCode: shared.toCode, train: train, now: now)
        friend.shareCode = share.code
        friend.moreTrips = moreTrips
        return friend
    }

    /// A friend whose share has no trains right now.
    public static func idleFriend(share: ShareDTO) -> FriendTrip {
        FriendTrip(
            id: share.code,
            name: share.name,
            initials: Format.initials(share.name),
            colorHex: color(for: share.code),
            train: "No trains shared right now",
            fromCode: "–", dep: "–", toCode: "–", arr: "–",
            status: "",
            kind: .neutral,
            travelling: false,
            route: [],
            position: nil,
            shareCode: share.code
        )
    }

    /// Which of a friend's trains to show, in the order to try them: the two
    /// most recent that started on or before `today` (a long journey can run
    /// for days), then the next one after today. The caller fetches them in
    /// turn and shows the first that hasn't arrived, else the most recent.
    public static func tripsToTry(_ trips: [SharedTripDTO], today: String) -> (recent: [SharedTripDTO], next: SharedTripDTO?) {
        let sorted = trips.sorted { $0.date < $1.date }
        return (Array(sorted.filter { $0.date <= today }.suffix(2).reversed()), sorted.first { $0.date > today })
    }

    private static func color(for id: String) -> UInt32 {
        friendColors[id.unicodeScalars.reduce(0) { ($0 + Int($1.value)) % friendColors.count }]
    }

    /// A friend's row: their name and how their train is doing between the two stations.
    public static func friend(id: String, name: String, fromCode: String, toCode: String, train: TrainDTO, now: Date) -> FriendTrip {
        let trip = trip(train: train, pnr: nil, now: now)
        let from = train.stops.first { $0.code.uppercased() == fromCode.uppercased() } ?? train.stops.first
        let to = train.stops.last { $0.code.uppercased() == toCode.uppercased() } ?? train.stops.last

        let detail: String
        let status: String
        if trip.isLive {
            detail = trip.liveText
            status = trip.statusValue
        } else if trip.hasArrived {
            detail = "Arrived"
            status = "Arrived"
        } else {
            detail = trip.date
            status = trip.headline.replacingOccurrences(of: "Departs ", with: "")
        }
        return FriendTrip(
            id: id,
            name: name,
            initials: Format.initials(name),
            colorHex: color(for: id),
            train: detail.isEmpty ? "\(train.number) \(train.name)" : "\(train.number) \(train.name) · \(detail)",
            fromCode: from?.code ?? fromCode,
            dep: (from?.scheduledDeparture ?? from?.scheduledArrival).map(IST.time) ?? "–",
            toCode: to?.code ?? toCode,
            arr: (to?.expectedArrival ?? to?.scheduledArrival).map(IST.time) ?? "–",
            status: status,
            kind: trip.isLive ? trip.statusKind : .neutral,
            travelling: trip.isLive,
            route: trip.route,
            position: trip.position
        )
    }

    // MARK: Passport

    /// The record kept once a journey is over.
    /// How late this reading says the train reaches `toCode`, in minutes;
    /// nil when the reading has no live part (then the delays are only the
    /// timetable's zeros).
    public static func arrivalDelay(train: TrainDTO, toCode: String) -> Int? {
        guard train.live != nil else { return nil }
        let stop = train.stops.last { $0.code == toCode }
        return max(0, Int((stop?.delayMinutes ?? train.live?.delayMinutes ?? 0).rounded()))
    }

    /// The finished journey for the Passport. `seenDelay` is the last delay a
    /// live reading showed, used when this reading has none.
    public static func pastTrip(train: TrainDTO, pnr: PNRDTO?, now: Date, seenDelay: Int? = nil) -> PastTrip {
        let trip = trip(train: train, pnr: pnr, now: now)
        let first = train.stops.first { $0.code == trip.fromCode }
        let last = train.stops.last { $0.code == trip.toCode }
        let km = max(0, (last?.distanceKm ?? train.distanceKm ?? 0) - (first?.distanceKm ?? 0))
        var minutes = train.durationMinutes ?? 0
        if let start = first?.scheduledDeparture, let end = last?.scheduledArrival, end > start {
            minutes = end.timeIntervalSince(start) / 60
        }
        // Without a live reading the provider sends the bare timetable, every
        // delay 0: that says nothing about how late the train really was.
        let delay = arrivalDelay(train: train, toCode: trip.toCode) ?? seenDelay
        return PastTrip(
            number: train.number,
            name: train.name,
            fromCode: trip.fromCode,
            toCode: trip.toCode,
            fromCity: trip.fromCity,
            toCity: trip.toCity,
            date: train.date,
            distanceKm: Int(km.rounded()),
            durationMinutes: Int(minutes.rounded()),
            delayMinutes: delay ?? 0,
            classCode: pnr?.classCode ?? "",
            route: trip.route.isEmpty ? nil : trip.route,
            berthType: pnr?.passengers.first?.berthType,
            cancelled: train.live?.status == "cancelled" ? true : nil,
            delayUnknown: delay == nil ? true : nil
        )
    }
}
