import Foundation

/// Turns backend data into what the screens show. Pure functions: the same
/// input and the same `now` always give the same output, which is what the
/// tests rely on.
public enum TripBuilder {
    // MARK: Trip

    /// The trip as the ticket describes it: between the booking's boarding
    /// and alighting stations when there is one, else the whole train.
    public static func trip(train: TrainDTO, pnr: PNRDTO?, now: Date) -> Trip {
        trip(train: train, fromCode: pnr.map { ($0.boarding ?? $0.from).code }, toCode: pnr?.to.code, pnr: pnr, now: now)
    }

    /// True when this run of `train` leaves `boarding` on `day` (`yyyy-MM-dd`,
    /// Indian time). A run found without a date may stand in for a booking
    /// only when it is the booked one.
    public static func run(_ train: TrainDTO, leaves boarding: String, on day: String) -> Bool {
        guard let stop = train.stops.first(where: { $0.code == boarding }),
              let time = stop.scheduledDeparture ?? stop.scheduledArrival else { return false }
        return IST.isoDay(time) == day
    }

    /// The stops of `train` you board at and leave from: the whole train when
    /// the codes are missing or not on the route in that order.
    public static func ends(of train: TrainDTO, fromCode: String?, toCode: String?) -> (origin: StopDTO?, dest: StopDTO?) {
        let segment = RouteSegment(stops: train.stops, fromCode: fromCode, toCode: toCode)
        let origin = train.stops.indices.contains(segment.origin) ? train.stops[segment.origin] : nil
        let dest = train.stops.indices.contains(segment.dest) ? train.stops[segment.dest] : nil
        return (origin, dest)
    }

    /// The trip between `fromCode` and `toCode` (a ticket, or a friend's
    /// share, can start or end mid-route): live only between those two stops.
    public static func trip(train: TrainDTO, fromCode: String?, toCode: String?, pnr: PNRDTO?, now: Date) -> Trip {
        let stops = train.stops
        let liveStatus = train.live?.status

        // The traveller's own part of the route.
        let segment = RouteSegment(stops: stops, fromCode: fromCode, toCode: toCode)
        let originIndex = segment.origin
        let destIndex = segment.dest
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
            : liveStatus == "arrived" || (afterArrival && !running && Self.canHaveArrived(liveStatus, arrival: arrExpected, now: now))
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
            countdown = ("–", tr("CANCELLED"))
            headline = tr("Cancelled")
        } else if hasArrived {
            countdown = ("✓", tr("ARRIVED"))
            headline = arrExpected.map { tr("Arrived at %@", IST.time($0)) } ?? tr("Arrived")
        } else {
            countdown = Format.countdown(minutes: minutesLeft)
            headline = isLive ? tr("Arrives in %@", Format.span(minutes: minutesLeft)) : tr("Departs in %@", Format.span(minutes: minutesLeft))
        }

        // Status shown on the right of a row.
        let allConfirmed = pnr.map { !$0.passengers.isEmpty && $0.passengers.allSatisfy(\.confirmed) } ?? false
        let status: (label: String, value: String, kind: StatusKind)
        if cancelled {
            // The apps compare these three words with tr("…"), never with English.
            status = (tr("Status"), tr("Cancelled"), .bad)
        } else if hasArrived || isLive {
            let label = hasArrived ? tr("Arrived") : tr("Arrives")
            if delay <= 0 {
                status = (label, tr("On Time"), .good)
            } else {
                status = (label, tr("%@ Late", Format.span(minutes: delay)), delay >= 60 ? .bad : .warn)
            }
        } else if let pnr, !pnr.passengers.isEmpty {
            if allConfirmed {
                status = (tr("Seat"), tr("Confirmed"), .good)
            } else {
                let current = pnr.passengers.first { !$0.confirmed }?.currentStatus.uppercased() ?? "WL"
                status = (current.hasPrefix("WL") ? tr("Waitlist") : tr("Seat"), current, .warn)
            }
        } else if let originDelay = origin?.delayMinutes, originDelay >= 1 {
            status = (tr("Departs"), tr("%@ Late", Format.span(minutes: Int(originDelay.rounded()))), .warn)
        } else {
            status = (tr("Departs"), depScheduled.map(IST.time) ?? "–", .neutral)
        }

        // Live strip under the progress bar.
        var liveText = ""
        var nextText = ""
        if isLive {
            if let description = train.live?.description, !description.isEmpty {
                liveText = description
            } else if let lastDeparted, let nextIndex {
                liveText = tr("Between %@ and %@", stops[lastDeparted].name, stops[nextIndex].name)
            }
            if let nextIndex {
                let next = stops[nextIndex]
                let time = (next.expectedArrival ?? next.scheduledArrival ?? next.scheduledDeparture).map(IST.time) ?? ""
                nextText = time.isEmpty ? tr("Next %@", next.name) : tr("Next %@ %@", next.name, time)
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
                name: tr("Passenger %lld", passenger.index),
                booked: tr("Booked %@", passenger.bookingStatus),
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
            speed: (isLive ? train.live?.speedKmh : nil).map { Format.speed(kmh: $0) } ?? "–",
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
            chart: pnr == nil ? "–" : (pnr?.chartPrepared == true ? tr("Prepared") : tr("Not prepared")),
            chartPrepared: pnr?.chartPrepared ?? false,
            confirmChance: allConfirmed ? nil : pnr?.confirmationChance,
            fare: pnr?.fare.map { Format.rupees(Int($0.rounded())) } ?? "–",
            passengers: passengers,
            journeyDate: train.date,
            hasArrived: hasArrived,
            isCancelled: cancelled,
            isSample: false,
            depTime: depExpected,
            arrTime: arrExpected,
            fromCoordinate: origin.flatMap(coordinate(of:)),
            toCoordinate: dest.flatMap(coordinate(of:)),
            depScheduledTime: depScheduled,
            arrScheduledTime: arrScheduled,
            delayMinutes: delay
        )
    }

    /// Whether a train the server does not call running or arrived can be
    /// taken as arrived once its expected arrival has passed. One it says has
    /// not started is only badly late, unless that was a whole day ago, when
    /// the live feed has lost it and the trip would otherwise never finish.
    static func canHaveArrived(_ liveStatus: String?, arrival: Date?, now: Date) -> Bool {
        guard liveStatus == "not_started" else { return true }
        return arrival.map { now.timeIntervalSince($0) > 24 * 3600 } ?? false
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
            delay = (tr("Cancelled"), .bad)
        } else if notStarted {
            delay = (tr("Scheduled"), .neutral)
        } else if state == .next, let expected {
            delay = (tr("ETA %@", IST.time(expected)), delayMinutes > 5 ? .warn : .good)
        } else if delayMinutes > 0 {
            delay = (tr("+%lld min", delayMinutes), .warn)
        } else {
            delay = (tr("On time"), .good)
        }

        var eta = ""
        if state == .departed {
            eta = tr("Departed")
        } else if !cancelled, let target = dto.expectedArrival ?? dto.scheduledArrival ?? dto.expectedDeparture ?? dto.scheduledDeparture {
            let minutes = Int((target.timeIntervalSince(now) / 60).rounded())
            eta = minutes > 0 ? tr("in %@", Format.span(minutes: minutes)) : tr("Due")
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
                ? tr("from %@", row.origin?.name ?? "–")
                : tr("to %@", row.destination?.name ?? "–")
            var status = tr("On Time")
            var kind = StatusKind.good
            var hot = false
            var cancelled = false
            switch row.status {
            case "cancelled":
                status = tr("Cancelled"); kind = .bad; cancelled = true
            case "boarding":
                status = tr("Boarding now"); kind = .hot; hot = true
            case "arrived":
                status = tr("Arrived %@", IST.time(shown)); kind = .good
            case "departed":
                status = tr("Departed %@", IST.time(shown)); kind = .neutral
            case "late":
                status = tr("Expected %@ · %@ late", IST.time(shown), Format.span(minutes: delay)); kind = .warn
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
                cancelled: cancelled,
                scheduledTime: row.scheduledTime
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
                    punctuality = (tr("Usually on time"), .good)
                } else {
                    punctuality = (tr("Avg %@ late", Format.span(minutes: average)), average <= 20 ? .good : .warn)
                }
            } else {
                punctuality = (tr("No delay data"), .neutral)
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
            train: tr("No trains shared right now"),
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

    /// A friend's name as a key, so trains added for "Maa" and "maa " make one friend.
    public static func friendKey(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// Of the trains added for one friend, the one their row shows: one on
    /// its way, else the next to leave, else the one that arrived last.
    public static func shownFriendTrip(_ trips: [Trip]) -> Int? {
        if let live = trips.firstIndex(where: \.isLive) { return live }
        let upcoming = trips.indices.filter { !trips[$0].hasArrived }
        if let next = upcoming.min(by: { (trips[$0].depTime ?? .distantFuture) < (trips[$1].depTime ?? .distantFuture) }) {
            return next
        }
        return trips.indices.max { (trips[$0].arrTime ?? .distantPast) < (trips[$1].arrTime ?? .distantPast) }
    }

    private static func color(for id: String) -> UInt32 {
        friendColors[id.unicodeScalars.reduce(0) { ($0 + Int($1.value)) % friendColors.count }]
    }

    /// A friend's row: their name and how their train is doing between the
    /// two stations. Their part of the route is what counts: they are
    /// travelling only between those stops, and have arrived once past them.
    public static func friend(id: String, name: String, fromCode: String, toCode: String, train: TrainDTO, now: Date) -> FriendTrip {
        let trip = trip(train: train, fromCode: fromCode, toCode: toCode, pnr: nil, now: now)
        let ends = ends(of: train, fromCode: fromCode, toCode: toCode)
        let from = ends.origin
        let to = ends.dest
        let cancelled = train.live?.status == "cancelled"

        let detail: String
        let status: String
        if cancelled {
            detail = tr("Cancelled")
            status = tr("Cancelled")
        } else if trip.isLive {
            detail = trip.liveText
            status = trip.statusValue
        } else if trip.hasArrived {
            detail = tr("Arrived")
            status = tr("Arrived")
        } else {
            detail = trip.date
            // The headline without "Departs ": "in 5h 20m".
            status = tr("in %@", Format.span(minutes: trip.depTime.map { Int(($0.timeIntervalSince(now) / 60).rounded()) } ?? 0))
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
            arr: (to?.expectedArrival ?? to?.scheduledArrival ?? to?.expectedDeparture ?? to?.scheduledDeparture).map(IST.time) ?? "–",
            status: status,
            kind: cancelled ? .bad : (trip.isLive ? trip.statusKind : .neutral),
            travelling: trip.isLive,
            route: trip.route,
            position: trip.position,
            fromCoordinate: from.flatMap(coordinate(of:)),
            toCoordinate: to.flatMap(coordinate(of:))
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

    /// A trip that ended more than three hours ago leaves My Trains for the
    /// Passport: one that arrived, or one whose train was cancelled (the
    /// Passport keeps those apart from journeys made).
    public static func belongsInPassport(_ trip: Trip, train: TrainDTO, now: Date) -> Bool {
        // The traveller's own two stops, not the train's: a ticket for part
        // of the route is over at its own destination.
        let dest = ends(of: train, fromCode: trip.fromCode, toCode: trip.toCode).dest
        let end = dest?.expectedArrival ?? dest?.scheduledArrival ?? dest?.expectedDeparture ?? dest?.scheduledDeparture
        guard trip.hasArrived || trip.isCancelled, let end else { return false }
        return now.timeIntervalSince(end) > 3 * 3600
    }

    /// The finished journey for the Passport. `seenDelay` is the last delay a
    /// live reading showed, used when this reading has none.
    public static func pastTrip(train: TrainDTO, pnr: PNRDTO?, now: Date, seenDelay: Int? = nil) -> PastTrip {
        let trip = trip(train: train, pnr: pnr, now: now)
        let ends = ends(of: train, fromCode: trip.fromCode, toCode: trip.toCode)
        let first = ends.origin
        let last = ends.dest
        let km = max(0, (last?.distanceKm ?? train.distanceKm ?? 0) - (first?.distanceKm ?? 0))
        var minutes = train.durationMinutes ?? 0
        if let start = first?.scheduledDeparture ?? first?.scheduledArrival,
           let end = last?.scheduledArrival ?? last?.scheduledDeparture, end > start {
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
