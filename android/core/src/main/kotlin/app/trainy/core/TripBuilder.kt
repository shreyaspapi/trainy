package app.trainy.core

import java.time.Instant
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * Turns backend data into what the screens show. Pure functions: the same
 * input and the same `now` always give the same output, which is what the
 * tests rely on.
 */
object TripBuilder {
    /** Swift tuple `(origin: StopDTO?, dest: StopDTO?)`. */
    data class Ends(val origin: StopDTO?, val dest: StopDTO?)

    /** Swift tuple `(recent: [SharedTripDTO], next: SharedTripDTO?)`. */
    data class TripsToTry(val recent: List<SharedTripDTO>, val next: SharedTripDTO?)

    // MARK: Trip

    /**
     * The trip as the ticket describes it: between the booking's boarding
     * and alighting stations when there is one, else the whole train.
     */
    fun trip(train: TrainDTO, pnr: PNRDTO?, now: Instant): Trip =
        trip(train = train, fromCode = pnr?.let { (it.boarding ?: it.from).code }, toCode = pnr?.to?.code, pnr = pnr, now = now)

    /**
     * The stops of `train` you board at and leave from: the whole train when
     * the codes are missing or not on the route in that order.
     */
    fun ends(of: TrainDTO, fromCode: String?, toCode: String?): Ends {
        val segment = RouteSegment(stops = of.stops, fromCode = fromCode, toCode = toCode)
        val origin = of.stops.getOrNull(segment.origin)
        val dest = of.stops.getOrNull(segment.dest)
        return Ends(origin, dest)
    }

    /**
     * The trip between `fromCode` and `toCode` (a ticket, or a friend's
     * share, can start or end mid-route): live only between those two stops.
     */
    fun trip(train: TrainDTO, fromCode: String?, toCode: String?, pnr: PNRDTO?, now: Instant): Trip {
        val stops = train.stops
        val liveStatus = train.live?.status

        // The traveller's own part of the route.
        val segment = RouteSegment(stops = stops, fromCode = fromCode, toCode = toCode)
        val originIndex = segment.origin
        val destIndex = segment.dest
        val origin = stops.getOrNull(originIndex)
        val dest = stops.getOrNull(destIndex)

        val depScheduled = origin?.scheduledDeparture ?: origin?.scheduledArrival
        val arrScheduled = dest?.scheduledArrival ?: dest?.scheduledDeparture
        val depExpected = origin?.expectedDeparture ?: origin?.expectedArrival ?: depScheduled
        val arrExpected = dest?.expectedArrival ?: dest?.expectedDeparture ?: arrScheduled

        // Where the train is along the line.
        val lastDeparted = stops.indexOfLast { it.status == "departed" }.takeIf { it >= 0 }
        val nextIndex = stops.indexOfFirst { it.status == "next" }.takeIf { it >= 0 }

        // A ticket for part of the route is live only between its own two
        // stops, even while the train runs before and after them.
        val cancelled = liveStatus == "cancelled"
        val running = liveStatus == "running"
        val afterArrival = arrExpected?.let { now >= it } ?: false
        val afterDeparture = depExpected?.let { now >= it } ?: false
        val left = lastDeparted ?: -1
        val pastDestination = if (running && destIndex < stops.size - 1) {
            left >= destIndex || (afterArrival && nextIndex == destIndex)
        } else {
            liveStatus == "arrived" || (afterArrival && !running && canHaveArrived(liveStatus, arrival = arrExpected, now = now))
        }
        val boarded = if (running) {
            originIndex == 0 || left >= originIndex || afterDeparture
        } else {
            train.live == null && afterDeparture
        }
        val hasArrived = !cancelled && pastDestination
        val isLive = !cancelled && !hasArrived && boarded
        var fraction = 0.0
        if (lastDeparted != null && nextIndex != null) {
            val t0 = stops[lastDeparted].expectedDeparture ?: stops[lastDeparted].scheduledDeparture
            val t1 = stops[nextIndex].expectedArrival ?: stops[nextIndex].scheduledArrival
            if (t0 != null && t1 != null && t1 > t0) {
                fraction = min(1.0, max(0.0, now.timeIntervalSince(t0) / t1.timeIntervalSince(t0)))
            }
        }
        val totalKm = stops.lastOrNull()?.distanceKm ?: train.distanceKm ?: 0.0
        var coveredKm = 0.0
        if (hasArrived) {
            coveredKm = totalKm
        } else if (lastDeparted != null) {
            val from = stops[lastDeparted].distanceKm ?: 0.0
            val to = nextIndex?.let { stops[it].distanceKm } ?: from
            coveredKm = from + (to - from) * fraction
        }
        val originKm = origin?.distanceKm ?: 0.0
        val destKm = dest?.distanceKm ?: totalKm
        val segmentKm = max(0.0, destKm - originKm)
        val progress = if (segmentKm > 0) min(1.0, max(0.0, (coveredKm - originKm) / segmentKm)) else 0.0

        // Position on the map: reported coordinates first, otherwise estimated between two stops.
        var livePosition: Coordinate? = null
        if (isLive) {
            val lat = train.live?.lat
            val lon = train.live?.lon
            if (lat != null && lon != null) {
                livePosition = Coordinate(latitude = lat, longitude = lon)
            } else if (lastDeparted != null && nextIndex != null) {
                val a = coordinate(of = stops[lastDeparted])
                val b = coordinate(of = stops[nextIndex])
                if (a != null && b != null) {
                    livePosition = Coordinate(
                        latitude = a.latitude + (b.latitude - a.latitude) * fraction,
                        longitude = a.longitude + (b.longitude - a.longitude) * fraction,
                    )
                }
            }
        }
        var route = train.route.mapNotNull { pair ->
            if (pair.size >= 2) Coordinate(latitude = pair[1], longitude = pair[0]) else null
        }
        if (route.size < 2) route = stops.mapNotNull { coordinate(of = it) }
        val liveIndex = livePosition?.let { nearestIndex(route, to = it) }

        // Delay and countdown.
        val delay = (train.live?.delayMinutes ?: nextIndex?.let { stops[it].delayMinutes } ?: dest?.delayMinutes ?: 0.0).rounded().toInt()
        val target = if (isLive) arrExpected else depExpected
        val minutesLeft = target?.let { (it.timeIntervalSince(now) / 60).rounded().toInt() } ?: 0

        val countdown: Format.Countdown
        val headline: String
        if (cancelled) {
            countdown = Format.Countdown("–", tr("CANCELLED"))
            headline = tr("Cancelled")
        } else if (hasArrived) {
            countdown = Format.Countdown("✓", tr("ARRIVED"))
            headline = arrExpected?.let { tr("Arrived at %@", IST.time(it)) } ?: tr("Arrived")
        } else {
            countdown = Format.countdown(minutes = minutesLeft)
            headline = if (isLive) tr("Arrives in %@", Format.span(minutes = minutesLeft)) else tr("Departs in %@", Format.span(minutes = minutesLeft))
        }

        // Status shown on the right of a row.
        val allConfirmed = pnr?.let { it.passengers.isNotEmpty() && it.passengers.all { p -> p.confirmed } } ?: false
        val statusLabel: String
        val statusValue: String
        val statusKind: StatusKind
        if (cancelled) {
            // The apps compare these three words with tr("…"), never with English.
            statusLabel = tr("Status"); statusValue = tr("Cancelled"); statusKind = StatusKind.bad
        } else if (hasArrived || isLive) {
            val label = if (hasArrived) tr("Arrived") else tr("Arrives")
            if (delay <= 0) {
                statusLabel = label; statusValue = tr("On Time"); statusKind = StatusKind.good
            } else {
                statusLabel = label
                statusValue = tr("%@ Late", Format.span(minutes = delay))
                statusKind = if (delay >= 60) StatusKind.bad else StatusKind.warn
            }
        } else if (pnr != null && pnr.passengers.isNotEmpty()) {
            if (allConfirmed) {
                statusLabel = tr("Seat"); statusValue = tr("Confirmed"); statusKind = StatusKind.good
            } else {
                val current = pnr.passengers.firstOrNull { !it.confirmed }?.currentStatus?.uppercase() ?: "WL"
                statusLabel = if (current.startsWith("WL")) tr("Waitlist") else tr("Seat")
                statusValue = current
                statusKind = StatusKind.warn
            }
        } else if (origin?.delayMinutes != null && origin.delayMinutes >= 1) {
            statusLabel = tr("Departs")
            statusValue = tr("%@ Late", Format.span(minutes = origin.delayMinutes.rounded().toInt()))
            statusKind = StatusKind.warn
        } else {
            statusLabel = tr("Departs")
            statusValue = depScheduled?.let { IST.time(it) } ?: "–"
            statusKind = StatusKind.neutral
        }

        // Live strip under the progress bar.
        var liveText = ""
        var nextText = ""
        if (isLive) {
            val description = train.live?.description
            if (description != null && description.isNotEmpty()) {
                liveText = description
            } else if (lastDeparted != null && nextIndex != null) {
                liveText = tr("Between %@ and %@", stops[lastDeparted].name, stops[nextIndex].name)
            }
            if (nextIndex != null) {
                val next = stops[nextIndex]
                val time = (next.expectedArrival ?: next.scheduledArrival ?: next.scheduledDeparture)?.let { IST.time(it) } ?: ""
                nextText = if (time.isEmpty()) tr("Next %@", next.name) else tr("Next %@ %@", next.name, time)
            }
        }

        val notStarted = !isLive && !hasArrived
        val shownStops = stops.map { stop(from = it, notStarted = notStarted, cancelled = cancelled, now = now) }.toMutableList()
        // Stations without a stop hang off the stop before them.
        for (index in 0 until shownStops.size - 1) {
            val passing = stops[index].passing
            if (passing == null || passing.isEmpty()) continue
            shownStops[index] = shownStops[index].copy(
                passing = Passing.stations(passing, from = stops[index].status, to = stops[index + 1].status, now = now),
            )
        }

        // Ticket.
        val seated = pnr?.passengers?.firstOrNull { it.coach != null && it.berth != null }
        val seat = seated?.let { passenger ->
            val coach = passenger.coach
            val berth = passenger.berth
            if (coach == null || berth == null) {
                null
            } else {
                Seat(
                    coach = coach,
                    berth = berth,
                    berthType = passenger.berthType ?: "",
                    className = pnr?.className ?: pnr?.classCode ?: "",
                    classCode = pnr?.classCode ?: "",
                )
            }
        }
        val passengers = (pnr?.passengers ?: emptyList()).map { passenger ->
            Passenger(
                name = tr("Passenger %lld", passenger.index),
                booked = tr("Booked %@", passenger.bookingStatus),
                current = run {
                    val coach = passenger.coach
                    val berth = passenger.berth
                    if (coach != null && berth != null) "$coach · $berth" else passenger.currentStatus
                },
                kind = if (passenger.confirmed) StatusKind.good else StatusKind.warn,
            )
        }
        val durationMinutes: Int = run {
            if (depScheduled != null && arrScheduled != null && arrScheduled > depScheduled) {
                return@run (arrScheduled.timeIntervalSince(depScheduled) / 60).rounded().toInt()
            }
            (train.durationMinutes ?: 0.0).rounded().toInt()
        }

        val fromName = origin?.name ?: train.from.name
        val toName = dest?.name ?: train.to.name
        val fromCodeShown = origin?.code ?: train.from.code
        val toCodeShown = dest?.code ?: train.to.code

        return Trip(
            id = "${train.number}-${train.date}",
            number = train.number,
            name = train.name,
            shortName = Format.shortTrainName(train.name),
            fromCity = Format.city(fromStation = fromName),
            toCity = Format.city(fromStation = toName),
            fromStation = fromName,
            toStation = toName,
            fromCode = fromCodeShown,
            toCode = toCodeShown,
            dep = depScheduled?.let { IST.time(it) } ?: "–",
            arr = (if (isLive || hasArrived) arrExpected else arrScheduled)?.let { IST.time(it) } ?: "–",
            depDay = depScheduled?.let { IST.weekday(it) } ?: "",
            arrDay = arrScheduled?.let { IST.weekday(it) } ?: "",
            depPlatform = origin?.platform ?: "–",
            arrPlatform = dest?.platform ?: "–",
            countdownBig = countdown.big,
            countdownSmall = countdown.small,
            statusLabel = statusLabel,
            statusValue = statusValue,
            statusKind = statusKind,
            headline = headline,
            isLive = isLive,
            progress = if (hasArrived) 1.0 else progress,
            liveText = liveText,
            nextText = nextText,
            speed = (if (isLive) train.live?.speedKmh else null)?.let { Format.speed(kmh = it) } ?: "–",
            toGo = Format.km(max(0.0, destKm - max(coveredKm, originKm)).rounded().toInt()),
            route = route,
            liveIndex = liveIndex,
            livePosition = livePosition,
            stops = shownStops,
            seat = seat,
            formation = train.formation,
            pnr = pnr?.let { Format.pnr(it.pnr) } ?: "",
            date = depScheduled?.let { IST.longDate(it) } ?: train.date,
            duration = Format.span(minutes = durationMinutes),
            distance = Format.km(segmentKm.rounded().toInt()),
            chart = if (pnr == null) "–" else (if (pnr.chartPrepared) tr("Prepared") else tr("Not prepared")),
            chartPrepared = pnr?.chartPrepared ?: false,
            confirmChance = if (allConfirmed) null else pnr?.confirmationChance,
            fare = pnr?.fare?.let { Format.rupees(it.rounded().toInt()) } ?: "–",
            passengers = passengers,
            journeyDate = train.date,
            hasArrived = hasArrived,
            isSample = false,
            depTime = depExpected,
            arrTime = arrExpected,
            fromCoordinate = origin?.let { coordinate(of = it) },
            toCoordinate = dest?.let { coordinate(of = it) },
        )
    }

    /**
     * Whether a train the server does not call running or arrived can be
     * taken as arrived once its expected arrival has passed. One it says has
     * not started is only badly late, unless that was a whole day ago, when
     * the live feed has lost it and the trip would otherwise never finish.
     */
    internal fun canHaveArrived(liveStatus: String?, arrival: Instant?, now: Instant): Boolean {
        if (liveStatus != "not_started") return true
        return arrival?.let { now.timeIntervalSince(it) > 24 * 3600 } ?: false
    }

    internal fun stop(from: StopDTO, notStarted: Boolean, cancelled: Boolean, now: Instant): Stop {
        val dto = from
        val state = when (dto.status) {
            "departed" -> StopState.departed
            "next" -> StopState.next
            else -> StopState.upcoming
        }
        val delayMinutes = (dto.delayMinutes ?: 0.0).rounded().toInt()
        val expected = dto.expectedArrival ?: dto.expectedDeparture
        val delayText: String
        val delayKind: StatusKind
        if (cancelled) {
            delayText = tr("Cancelled"); delayKind = StatusKind.bad
        } else if (notStarted) {
            delayText = tr("Scheduled"); delayKind = StatusKind.neutral
        } else if (state == StopState.next && expected != null) {
            delayText = tr("ETA %@", IST.time(expected))
            delayKind = if (delayMinutes > 5) StatusKind.warn else StatusKind.good
        } else if (delayMinutes > 0) {
            delayText = tr("+%lld min", delayMinutes); delayKind = StatusKind.warn
        } else {
            delayText = tr("On time"); delayKind = StatusKind.good
        }

        var eta = ""
        if (state == StopState.departed) {
            eta = tr("Departed")
        } else if (!cancelled) {
            val target = dto.expectedArrival ?: dto.scheduledArrival ?: dto.expectedDeparture ?: dto.scheduledDeparture
            if (target != null) {
                val minutes = (target.timeIntervalSince(now) / 60).rounded().toInt()
                eta = if (minutes > 0) tr("in %@", Format.span(minutes = minutes)) else tr("Due")
            }
        }

        return Stop(
            code = dto.code,
            name = dto.name,
            time = (dto.scheduledDeparture ?: dto.scheduledArrival)?.let { IST.time(it) } ?: "–",
            delay = delayText,
            delayKind = delayKind,
            platform = dto.platform ?: "–",
            km = (dto.distanceKm ?: 0.0).rounded().toInt(),
            state = state,
            eta = eta,
            coordinate = coordinate(of = dto) ?: Coordinate(latitude = 0.0, longitude = 0.0),
        )
    }

    internal fun coordinate(of: StopDTO): Coordinate? {
        val lat = of.lat
        val lon = of.lon
        if (lat == null || lon == null || (lat == 0.0 && lon == 0.0)) return null
        return Coordinate(latitude = lat, longitude = lon)
    }

    /** Swift `nearestIndex(in:to:)`. */
    fun nearestIndex(route: List<Coordinate>, to: Coordinate): Int? {
        val point = to
        if (route.isEmpty()) return null
        var best = 0
        var bestDistance = Double.MAX_VALUE
        for ((index, vertex) in route.withIndex()) {
            val dLat = vertex.latitude - point.latitude
            val dLon = vertex.longitude - point.longitude
            val distance = dLat * dLat + dLon * dLon
            if (distance < bestDistance) {
                bestDistance = distance
                best = index
            }
        }
        // Do not count a vertex that is still ahead of the train as covered.
        if (best > 0 && best < route.size) {
            val previous = route[best - 1]
            val vertex = route[best]
            val along = (point.latitude - previous.latitude) * (vertex.latitude - previous.latitude) +
                (point.longitude - previous.longitude) * (vertex.longitude - previous.longitude)
            val length = (vertex.latitude - previous.latitude).pow(2) + (vertex.longitude - previous.longitude).pow(2)
            if (length > 0 && along / length < 1 && along / length >= 0) return best - 1
        }
        return best
    }

    // MARK: Station board

    fun board(dto: BoardDTO, arrivals: Boolean): List<BoardRow> =
        dto.rows.map { row ->
            val shown = row.expectedTime ?: row.scheduledTime
            val delay = (row.delayMinutes ?: 0.0).rounded().toInt()
            val place = if (arrivals) tr("from %@", row.origin?.name ?: "–") else tr("to %@", row.destination?.name ?: "–")
            var status = tr("On Time")
            var kind = StatusKind.good
            var hot = false
            var cancelled = false
            when (row.status) {
                "cancelled" -> { status = tr("Cancelled"); kind = StatusKind.bad; cancelled = true }
                "boarding" -> { status = tr("Boarding now"); kind = StatusKind.hot; hot = true }
                "arrived" -> { status = tr("Arrived %@", IST.time(shown)); kind = StatusKind.good }
                "departed" -> { status = tr("Departed %@", IST.time(shown)); kind = StatusKind.neutral }
                "late" -> { status = tr("Expected %@ · %@ late", IST.time(shown), Format.span(minutes = delay)); kind = StatusKind.warn }
                else -> {}
            }
            BoardRow(
                time = IST.time(row.scheduledTime),
                name = row.trainName,
                number = row.trainNumber,
                place = place,
                status = status,
                kind = kind,
                platform = if (cancelled) "–" else (row.platform ?: "–"),
                hot = hot,
                cancelled = cancelled,
                scheduledTime = row.scheduledTime,
            )
        }

    // MARK: Trains between two stations

    fun results(list: List<BetweenDTO>): List<TrainResult> =
        list.sortedWith { a, b -> a.departure.compareTo(b.departure) }.map { item ->
            val minutes = (item.durationMinutes ?: (item.arrival.timeIntervalSince(item.departure) / 60)).rounded().toInt()
            val punctuality: Pair<String, StatusKind>
            val average = item.averageDelayMinutes?.rounded()?.toInt()
            punctuality = if (average != null) {
                if (average <= 5) {
                    tr("Usually on time") to StatusKind.good
                } else {
                    tr("Avg %@ late", Format.span(minutes = average)) to (if (average <= 20) StatusKind.good else StatusKind.warn)
                }
            } else {
                tr("No delay data") to StatusKind.neutral
            }
            TrainResult(
                number = item.number,
                name = item.name,
                times = "${IST.time(item.departure)} → ${IST.time(item.arrival)}",
                duration = Format.span(minutes = minutes),
                title = "${item.number} · ${item.name}",
                punctuality = punctuality.first,
                punctualityKind = punctuality.second,
                classes = item.classes.map { seat ->
                    val status = seat.status ?: "–"
                    val upper = status.uppercase()
                    val kind = if (upper.startsWith("AVL") || upper.startsWith("AVAILABLE") || upper.startsWith("CURR")) {
                        StatusKind.good
                    } else if (upper.startsWith("RAC") || upper.contains("WL")) {
                        StatusKind.warn
                    } else if (upper.startsWith("REGRET") || upper.startsWith("NOT")) {
                        StatusKind.bad
                    } else {
                        StatusKind.neutral
                    }
                    ClassAvailability(
                        code = seat.code,
                        status = status,
                        fare = seat.fare?.let { Format.rupees(it.rounded().toInt()) } ?: "",
                        kind = kind,
                    )
                },
                startDate = item.startDate,
            )
        }

    // MARK: Punctuality

    fun punctuality(dto: PunctualityDTO): Punctuality =
        Punctuality(
            averageDelay = (dto.averageDelayMinutes ?: 0.0).rounded().toInt(),
            onTimePercent = dto.onTimePercent?.rounded()?.toInt(),
            stations = dto.stations.map { Punctuality.Station(name = it.name, minutes = max(0, it.averageDelayMinutes.rounded().toInt())) },
            lastRuns = dto.recentRuns.takeLast(7).map { run ->
                val minutes = run.delayMinutes.rounded().toInt()
                val day = IST.date(isoDay = run.date)?.let { IST.weekday(it) } ?: run.date
                Punctuality.Run(day = day, delay = if (minutes > 0) "+$minutes" else "0")
            },
            disruptions = dto.disruptions.map { Punctuality.Disruption(title = it.title, detail = it.detail) },
            runDelays = dto.recentRuns.map { it.delayMinutes.rounded().toInt() },
        )

    // MARK: Friends

    internal val friendColors: List<Long> = listOf(0xFF7A59, 0xB06CFF, 0x34C3A0, 0x3B9BFF, 0xE2B340, 0xE0569B)

    /** A friend's row for one of the trains in their share. */
    fun friend(share: ShareDTO, trip: SharedTripDTO, train: TrainDTO, now: Instant, moreTrips: Int = 0): FriendTrip {
        val shared = trip
        val friend = friend(id = share.code, name = share.name, fromCode = shared.fromCode, toCode = shared.toCode, train = train, now = now)
        return friend.copy(shareCode = share.code, moreTrips = moreTrips)
    }

    /** A friend whose share has no trains right now. */
    fun idleFriend(share: ShareDTO): FriendTrip =
        FriendTrip(
            id = share.code,
            name = share.name,
            initials = Format.initials(share.name),
            colorHex = color(share.code),
            train = tr("No trains shared right now"),
            fromCode = "–", dep = "–", toCode = "–", arr = "–",
            status = "",
            kind = StatusKind.neutral,
            travelling = false,
            route = emptyList(),
            position = null,
            shareCode = share.code,
        )

    /**
     * Which of a friend's trains to show, in the order to try them: the two
     * most recent that started on or before `today` (a long journey can run
     * for days), then the next one after today. The caller fetches them in
     * turn and shows the first that hasn't arrived, else the most recent.
     */
    fun tripsToTry(trips: List<SharedTripDTO>, today: String): TripsToTry {
        val sorted = trips.sortedWith { a, b -> a.date.compareTo(b.date) }
        return TripsToTry(sorted.filter { it.date <= today }.takeLast(2).reversed(), sorted.firstOrNull { it.date > today })
    }

    private fun color(id: String): Long =
        friendColors[id.codePoints().toArray().fold(0) { acc, value -> (acc + value) % friendColors.size }]

    /**
     * A friend's row: their name and how their train is doing between the
     * two stations. Their part of the route is what counts: they are
     * travelling only between those stops, and have arrived once past them.
     */
    fun friend(id: String, name: String, fromCode: String, toCode: String, train: TrainDTO, now: Instant): FriendTrip {
        val trip = trip(train = train, fromCode = fromCode, toCode = toCode, pnr = null, now = now)
        val ends = ends(of = train, fromCode = fromCode, toCode = toCode)
        val from = ends.origin
        val to = ends.dest
        val cancelled = train.live?.status == "cancelled"

        val detail: String
        val status: String
        if (cancelled) {
            detail = tr("Cancelled")
            status = tr("Cancelled")
        } else if (trip.isLive) {
            detail = trip.liveText
            status = trip.statusValue
        } else if (trip.hasArrived) {
            detail = tr("Arrived")
            status = tr("Arrived")
        } else {
            detail = trip.date
            // The headline without "Departs ": "in 5h 20m".
            status = tr("in %@", Format.span(minutes = trip.depTime?.let { (it.timeIntervalSince(now) / 60).rounded().toInt() } ?: 0))
        }
        return FriendTrip(
            id = id,
            name = name,
            initials = Format.initials(name),
            colorHex = color(id),
            train = if (detail.isEmpty()) "${train.number} ${train.name}" else "${train.number} ${train.name} · $detail",
            fromCode = from?.code ?: fromCode,
            dep = (from?.scheduledDeparture ?: from?.scheduledArrival)?.let { IST.time(it) } ?: "–",
            toCode = to?.code ?: toCode,
            arr = (to?.expectedArrival ?: to?.scheduledArrival ?: to?.expectedDeparture ?: to?.scheduledDeparture)?.let { IST.time(it) } ?: "–",
            status = status,
            kind = if (cancelled) StatusKind.bad else (if (trip.isLive) trip.statusKind else StatusKind.neutral),
            travelling = trip.isLive,
            route = trip.route,
            position = trip.position,
            fromCoordinate = from?.let { coordinate(of = it) },
            toCoordinate = to?.let { coordinate(of = it) },
        )
    }

    // MARK: Passport

    /**
     * How late this reading says the train reaches `toCode`, in minutes;
     * null when the reading has no live part (then the delays are only the
     * timetable's zeros).
     */
    fun arrivalDelay(train: TrainDTO, toCode: String): Int? {
        if (train.live == null) return null
        val stop = train.stops.lastOrNull { it.code == toCode }
        return max(0, (stop?.delayMinutes ?: train.live.delayMinutes ?: 0.0).rounded().toInt())
    }

    /**
     * The finished journey for the Passport. `seenDelay` is the last delay a
     * live reading showed, used when this reading has none.
     */
    fun pastTrip(train: TrainDTO, pnr: PNRDTO?, now: Instant, seenDelay: Int? = null): PastTrip {
        val trip = trip(train = train, pnr = pnr, now = now)
        val ends = ends(of = train, fromCode = trip.fromCode, toCode = trip.toCode)
        val first = ends.origin
        val last = ends.dest
        val km = max(0.0, (last?.distanceKm ?: train.distanceKm ?: 0.0) - (first?.distanceKm ?: 0.0))
        var minutes = train.durationMinutes ?: 0.0
        val start = first?.scheduledDeparture ?: first?.scheduledArrival
        val end = last?.scheduledArrival ?: last?.scheduledDeparture
        if (start != null && end != null && end > start) {
            minutes = end.timeIntervalSince(start) / 60
        }
        // Without a live reading the provider sends the bare timetable, every
        // delay 0: that says nothing about how late the train really was.
        val delay = arrivalDelay(train = train, toCode = trip.toCode) ?: seenDelay
        return PastTrip(
            number = train.number,
            name = train.name,
            fromCode = trip.fromCode,
            toCode = trip.toCode,
            fromCity = trip.fromCity,
            toCity = trip.toCity,
            date = train.date,
            distanceKm = km.rounded().toInt(),
            durationMinutes = minutes.rounded().toInt(),
            delayMinutes = delay ?: 0,
            classCode = pnr?.classCode ?: "",
            route = if (trip.route.isEmpty()) null else trip.route,
            berthType = pnr?.passengers?.firstOrNull()?.berthType,
            cancelled = if (train.live?.status == "cancelled") true else null,
            delayUnknown = if (delay == null) true else null,
        )
    }
}
