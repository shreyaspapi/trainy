import Foundation

// What the Lock Screen Live Activity, the Dynamic Island and the home-screen
// widget show. The backend sends the same `TrainLiveState` JSON in Live
// Activity pushes, so its keys are part of the contract with the server:
//
//     { "status": "upcoming" | "running" | "arrived" | "cancelled",
//       "delayMinutes": Int, "nextStopName": String?, "nextStopArrival": Double?,
//       "destinationArrival": Double, "platform": String?, "progress": Double,
//       "updatedAt": Double,
//       "originDeparture": Double?, "originDelayMinutes": Int?,
//       "destinationDelayMinutes": Int? }
//
// The last three are newer and optional: a push without them still decodes,
// and the Lock Screen then works them out from the others.
//
// Times are Unix seconds kept as `Double`, not `Date`: ActivityKit decodes
// pushes with a plain `JSONDecoder`, which would read a `Date` as seconds
// since 2001.

/// The changing part of a Live Activity: where the train is and when it gets in.
public struct TrainLiveState: Codable, Hashable, Sendable {
    public enum Status: String, Codable, Hashable, Sendable {
        case upcoming, running, arrived, cancelled

        public init(from decoder: Decoder) throws {
            let text = try decoder.singleValueContainer().decode(String.self)
            // A status a newer server adds must not drop the whole update.
            self = Status(rawValue: text) ?? .running
        }
    }

    public var status: Status
    /// Minutes late (0 or less is on time).
    public var delayMinutes: Int
    /// While running: the next stop. Before departure: the station you board at.
    public var nextStopName: String?
    /// While running: expected arrival at the next stop. Before departure:
    /// expected departure from your station. Unix seconds.
    public var nextStopArrival: Double?
    /// Expected arrival at your destination, Unix seconds.
    public var destinationArrival: Double
    /// Before departure: your boarding platform. After: your arrival platform.
    public var platform: String?
    /// Share of your part of the route already covered, 0...1.
    public var progress: Double
    /// When this was worked out, Unix seconds.
    public var updatedAt: Double
    /// Expected (or actual) departure from your station, Unix seconds. Nil
    /// in pushes from servers that don't send it.
    public var originDeparture: Double?
    /// Minutes late leaving your station (0 or less is on time); nil when not known.
    public var originDelayMinutes: Int?
    /// Minutes late expected at your destination; nil when not known.
    public var destinationDelayMinutes: Int?

    public init(
        status: Status, delayMinutes: Int, nextStopName: String?, nextStopArrival: Double?,
        destinationArrival: Double, platform: String?, progress: Double, updatedAt: Double,
        originDeparture: Double? = nil, originDelayMinutes: Int? = nil, destinationDelayMinutes: Int? = nil
    ) {
        self.status = status
        self.delayMinutes = delayMinutes
        self.nextStopName = nextStopName
        self.nextStopArrival = nextStopArrival
        self.destinationArrival = destinationArrival
        self.platform = platform
        self.progress = progress
        self.updatedAt = updatedAt
        self.originDeparture = originDeparture
        self.originDelayMinutes = originDelayMinutes
        self.destinationDelayMinutes = destinationDelayMinutes
    }

    // Optional keys are read with `decodeIfPresent`, so older pushes without
    // them still decode.
    private enum CodingKeys: String, CodingKey {
        case status, delayMinutes, nextStopName, nextStopArrival, destinationArrival, platform, progress, updatedAt
        case originDeparture, originDelayMinutes, destinationDelayMinutes
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        status = try c.decode(Status.self, forKey: .status)
        delayMinutes = try c.decode(Int.self, forKey: .delayMinutes)
        nextStopName = try c.decodeIfPresent(String.self, forKey: .nextStopName)
        nextStopArrival = try c.decodeIfPresent(Double.self, forKey: .nextStopArrival)
        destinationArrival = try c.decode(Double.self, forKey: .destinationArrival)
        platform = try c.decodeIfPresent(String.self, forKey: .platform)
        progress = try c.decode(Double.self, forKey: .progress)
        updatedAt = try c.decode(Double.self, forKey: .updatedAt)
        originDeparture = try c.decodeIfPresent(Double.self, forKey: .originDeparture)
        originDelayMinutes = try c.decodeIfPresent(Int.self, forKey: .originDelayMinutes)
        destinationDelayMinutes = try c.decodeIfPresent(Int.self, forKey: .destinationDelayMinutes)
    }

    public var nextStopDate: Date? { nextStopArrival.map(Date.init(timeIntervalSince1970:)) }
    public var destinationDate: Date { Date(timeIntervalSince1970: destinationArrival) }
    public var updatedDate: Date { Date(timeIntervalSince1970: updatedAt) }

    /// `On time`, `25m late`, `1h 5m late`, `Cancelled`.
    public var delayText: String {
        if status == .cancelled { return tr("Cancelled") }
        return Self.lateness(delayMinutes)
    }

    /// `On time`, `4m late`, `1h 5m late`.
    public static func lateness(_ minutes: Int) -> String {
        minutes <= 0 ? tr("On time") : tr("%@ late", Format.span(minutes: minutes))
    }

    /// True once there is nothing left to follow.
    public var isFinished: Bool { status == .arrived || status == .cancelled }

    /// The same reading without the parts that change every minute, to tell
    /// whether anything worth sending has changed.
    public var essentials: TrainLiveState {
        var copy = self
        copy.updatedAt = 0
        copy.progress = (progress * 50).rounded() / 50
        return copy
    }
}

/// The part of a Live Activity that never changes: which train, which day,
/// from where to where. `TrainyShared` makes this an `ActivityAttributes`.
///
/// Part of the contract with the server: push-to-start payloads name this
/// type (`"attributes-type": "TrainActivityAttributes"`) and send these
/// properties under their synthesized `Codable` keys. Don't rename either
/// without changing `backend/src/push/model.ts`.
public struct TrainActivityAttributes: Codable, Hashable, Sendable {
    public typealias ContentState = TrainLiveState

    public var trainNumber: String
    public var trainName: String
    /// Journey start date, `yyyy-MM-dd`.
    public var date: String
    public var fromCode: String
    public var toCode: String
    public var fromName: String
    public var toName: String
    /// Scheduled departure from your station, Unix seconds, for "Left 17:00".
    /// Set when the app starts the Live Activity; nil when the server starts
    /// it with a push (it doesn't send this), and then the line is left out.
    public var departure: Double?
    /// Coach and berth from the booking, `B4 · 23`. Set by the app when it
    /// starts the Live Activity; nil without a seat or when the server starts it.
    public var seat: String?
    /// A line about boarding for before departure, such as `Chart prepared ·
    /// Coach B4 in the middle`. Set by the app, like `seat`.
    public var boardingNote: String?

    public init(
        trainNumber: String, trainName: String, date: String, fromCode: String, toCode: String, fromName: String, toName: String,
        departure: Double? = nil, seat: String? = nil, boardingNote: String? = nil
    ) {
        self.trainNumber = trainNumber
        self.trainName = trainName
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
        self.fromName = fromName
        self.toName = toName
        self.departure = departure
        self.seat = seat
        self.boardingNote = boardingNote
    }

    /// Same id as the app's `Trip.id`.
    public var tripID: String { "\(trainNumber)-\(date)" }
}

// MARK: Building from backend data

/// Your part of a train's route: the stop you board at and the one you leave at.
struct RouteSegment {
    let origin: Int
    let dest: Int

    init(stops: [StopDTO], fromCode: String?, toCode: String?) {
        let last = max(0, stops.count - 1)
        let a = fromCode.flatMap { code in stops.firstIndex { $0.code.uppercased() == code.uppercased() } } ?? 0
        let b = toCode.flatMap { code in stops.lastIndex { $0.code.uppercased() == code.uppercased() } } ?? last
        if a < b {
            origin = a
            dest = b
        } else {
            origin = 0
            dest = last
        }
    }
}

extension TrainActivityAttributes {
    /// The fixed part for `train`, between `fromCode` and `toCode` (the whole
    /// route when they are missing or not on it).
    public static func make(train: TrainDTO, fromCode: String?, toCode: String?) -> TrainActivityAttributes {
        let segment = RouteSegment(stops: train.stops, fromCode: fromCode, toCode: toCode)
        let origin = train.stops.indices.contains(segment.origin) ? train.stops[segment.origin] : nil
        let dest = train.stops.indices.contains(segment.dest) ? train.stops[segment.dest] : nil
        return TrainActivityAttributes(
            trainNumber: train.number,
            trainName: train.name,
            date: train.date,
            fromCode: origin?.code ?? train.from.code,
            toCode: dest?.code ?? train.to.code,
            fromName: origin?.name ?? train.from.name,
            toName: dest?.name ?? train.to.name
        )
    }
}

extension TrainLiveState {
    /// Works out the live reading for your part of `train` at `now`. Follows
    /// the same rules as `TripBuilder.trip`, so the Lock Screen and the app agree.
    public static func make(train: TrainDTO, fromCode: String?, toCode: String?, now: Date) -> TrainLiveState {
        let stops = train.stops
        let updatedAt = now.timeIntervalSince1970
        guard !stops.isEmpty else {
            let status: Status
            switch train.live?.status {
            case "cancelled": status = .cancelled
            case "arrived": status = .arrived
            case "running": status = .running
            default: status = .upcoming
            }
            return TrainLiveState(
                status: status, delayMinutes: Int((train.live?.delayMinutes ?? 0).rounded()), nextStopName: nil,
                nextStopArrival: nil, destinationArrival: updatedAt, platform: nil, progress: status == .arrived ? 1 : 0,
                updatedAt: updatedAt
            )
        }
        let segment = RouteSegment(stops: stops, fromCode: fromCode, toCode: toCode)
        let origin = stops[segment.origin]
        let dest = stops[segment.dest]
        let liveStatus = train.live?.status

        let depExpected = origin.expectedDeparture ?? origin.expectedArrival ?? origin.scheduledDeparture ?? origin.scheduledArrival
        let arrExpected = dest.expectedArrival ?? dest.expectedDeparture ?? dest.scheduledArrival ?? dest.scheduledDeparture

        let lastDeparted = stops.lastIndex { $0.status == "departed" }
        let nextIndex = stops.firstIndex { $0.status == "next" }
        let cancelled = liveStatus == "cancelled"
        let running = liveStatus == "running"
        let afterArrival = arrExpected.map { now >= $0 } ?? false
        let afterDeparture = depExpected.map { now >= $0 } ?? false
        let left = lastDeparted ?? -1
        let pastDestination = running && segment.dest < stops.count - 1
            ? left >= segment.dest || (afterArrival && nextIndex == segment.dest)
            : liveStatus == "arrived" || (afterArrival && !running && TripBuilder.canHaveArrived(liveStatus, arrival: arrExpected, now: now))
        let boarded = running
            ? segment.origin == 0 || left >= segment.origin || afterDeparture
            : train.live == nil && afterDeparture

        let status: Status
        if cancelled {
            status = .cancelled
        } else if pastDestination {
            status = .arrived
        } else if boarded {
            status = .running
        } else {
            status = .upcoming
        }

        // Progress along your part of the line, by distance.
        var fraction = 0.0
        if let lastDeparted, let nextIndex,
           let t0 = stops[lastDeparted].expectedDeparture ?? stops[lastDeparted].scheduledDeparture,
           let t1 = stops[nextIndex].expectedArrival ?? stops[nextIndex].scheduledArrival, t1 > t0 {
            fraction = min(1, max(0, now.timeIntervalSince(t0) / t1.timeIntervalSince(t0)))
        }
        var progress = 0.0
        switch status {
        case .arrived:
            progress = 1
        case .running:
            let totalKm = stops.last?.distanceKm ?? train.distanceKm ?? 0
            let originKm = origin.distanceKm ?? 0
            let destKm = dest.distanceKm ?? totalKm
            var coveredKm = originKm
            if let lastDeparted {
                let from = stops[lastDeparted].distanceKm ?? 0
                let to = nextIndex.flatMap { stops[$0].distanceKm } ?? from
                coveredKm = from + (to - from) * fraction
            }
            let span = destKm - originKm
            progress = span > 0 ? min(1, max(0, (coveredKm - originKm) / span)) : 0
        case .upcoming, .cancelled:
            progress = 0
        }

        // The stop to show next, and the platform that matters now.
        var nextName: String?
        var nextTime: Date?
        var platform: String?
        let delay: Double
        switch status {
        case .running:
            if let nextIndex, nextIndex <= segment.dest {
                let next = stops[nextIndex]
                nextName = next.name
                nextTime = next.expectedArrival ?? next.scheduledArrival ?? next.expectedDeparture ?? next.scheduledDeparture
            }
            platform = dest.platform
            delay = train.live?.delayMinutes ?? nextIndex.flatMap { stops[$0].delayMinutes } ?? dest.delayMinutes ?? 0
        case .upcoming:
            nextName = origin.name
            nextTime = depExpected
            platform = origin.platform
            delay = origin.delayMinutes ?? train.live?.delayMinutes ?? 0
        case .arrived:
            platform = dest.platform
            delay = dest.delayMinutes ?? train.live?.delayMinutes ?? 0
        case .cancelled:
            delay = 0
        }

        // Each end on its own, for the Lock Screen's two columns.
        let originDelay = status == .cancelled ? nil : (origin.delayMinutes ?? (status == .upcoming ? delay : nil))
        let destinationDelay = status == .cancelled ? nil : (dest.delayMinutes ?? delay)

        return TrainLiveState(
            status: status,
            delayMinutes: Int(delay.rounded()),
            nextStopName: nextName,
            nextStopArrival: nextTime?.timeIntervalSince1970,
            destinationArrival: (arrExpected ?? now).timeIntervalSince1970,
            platform: platform.flatMap { $0.isEmpty || $0 == "–" ? nil : $0 },
            progress: progress,
            updatedAt: updatedAt,
            originDeparture: depExpected?.timeIntervalSince1970,
            originDelayMinutes: originDelay.map { Int($0.rounded()) },
            destinationDelayMinutes: destinationDelay.map { Int($0.rounded()) }
        )
    }
}

// MARK: Home-screen widget

/// One saved train as the home-screen widget sees it.
public struct WidgetTrain: Codable, Hashable, Sendable {
    public var info: TrainActivityAttributes
    /// Expected departure from your station, Unix seconds.
    public var departure: Double
    public var state: TrainLiveState
    /// The booking before departure, `Confirmed` or `WL 12`; nil without a PNR.
    public var booking: String?
    /// True when every passenger on the booking is confirmed.
    public var bookingConfirmed: Bool?

    public init(info: TrainActivityAttributes, departure: Double, state: TrainLiveState, booking: String? = nil, bookingConfirmed: Bool? = nil) {
        self.info = info
        self.departure = departure
        self.state = state
        self.booking = booking
        self.bookingConfirmed = bookingConfirmed
    }

    public var id: String { info.tripID }
    public var departureDate: Date { Date(timeIntervalSince1970: departure) }

    /// The lines to show for this train at `now`.
    public func lines(at now: Date) -> WidgetLines {
        WidgetLines(info: info, state: state, departure: departure, now: now)
    }

    public static func make(train: TrainDTO, fromCode: String?, toCode: String?, now: Date) -> WidgetTrain {
        let info = TrainActivityAttributes.make(train: train, fromCode: fromCode, toCode: toCode)
        let segment = RouteSegment(stops: train.stops, fromCode: fromCode, toCode: toCode)
        let origin = train.stops.indices.contains(segment.origin) ? train.stops[segment.origin] : nil
        let departure = origin?.expectedDeparture ?? origin?.scheduledDeparture ?? origin?.scheduledArrival ?? now
        return WidgetTrain(
            info: info,
            departure: departure.timeIntervalSince1970,
            state: TrainLiveState.make(train: train, fromCode: fromCode, toCode: toCode, now: now)
        )
    }
}

extension Trip {
    /// The booking as the widgets show it before departure: (`Confirmed`,
    /// true) or (`WL 12`, false). Nil without a PNR, or once the row shows
    /// the running status instead.
    public var widgetBooking: (text: String, confirmed: Bool)? {
        guard statusLabel == tr("Seat") || statusLabel == tr("Waitlist") else { return nil }
        return (statusValue, statusKind == .good)
    }
}

/// What the app leaves in the App Group container for the widget to read.
public struct WidgetSnapshot: Codable, Hashable, Sendable {
    public var trains: [WidgetTrain]
    public var writtenAt: Double

    public init(trains: [WidgetTrain], writtenAt: Double) {
        self.trains = trains
        self.writtenAt = writtenAt
    }

    public static let fileName = "widget-snapshot.json"

    /// The train to show at `now`: one on its way, else the next to leave.
    /// The snapshot can be hours old, so a train that should have left by now
    /// counts as on its way.
    public func current(at now: Date) -> WidgetTrain? {
        let t = now.timeIntervalSince1970
        let moving = trains
            .filter { train in
                guard train.state.destinationArrival > t - 1800 else { return false }
                return train.state.status == .running || (train.state.status == .upcoming && train.departure <= t)
            }
            .min { $0.departure < $1.departure }
        if let moving { return moving }
        return trains
            .filter { ($0.state.status == .upcoming || $0.state.status == .cancelled) && $0.departure > t }
            .min { $0.departure < $1.departure }
    }

    /// Trains still to come or on their way at `now`, the one `current`
    /// shows included: the count in the large widget's header.
    public func remaining(at now: Date) -> [WidgetTrain] {
        let t = now.timeIntervalSince1970
        return trains
            .filter { train in
                switch train.state.status {
                case .upcoming, .running: return train.state.destinationArrival > t - 1800
                case .cancelled: return train.departure > t
                case .arrived: return false
                }
            }
            .sorted { $0.departure < $1.departure }
    }

    /// The trains after the one `current` shows, soonest first: the rows
    /// under the big card in the large widget.
    public func later(at now: Date, limit: Int) -> [WidgetTrain] {
        let shown = current(at: now)?.id
        let t = now.timeIntervalSince1970
        return Array(remaining(at: now).filter { $0.id != shown && $0.departure > t }.prefix(limit))
    }

    /// When the widgets should redraw so their countdowns stay right: every
    /// minute for the next hour, every five minutes up to six hours, and at
    /// each moment in `events` (Unix seconds) within twelve hours.
    public static func timelineDates(from now: Date, events: [Double]) -> [Date] {
        let start = (now.timeIntervalSince1970 / 60).rounded(.down) * 60
        var moments: Set<Double> = [now.timeIntervalSince1970]
        for minute in 1...60 { moments.insert(start + Double(minute) * 60) }
        for step in stride(from: 65, through: 360, by: 5) { moments.insert(start + Double(step) * 60) }
        let horizon = now.timeIntervalSince1970 + 12 * 3600
        for event in events where event > now.timeIntervalSince1970 && event < horizon { moments.insert(event) }
        return moments.sorted().map(Date.init(timeIntervalSince1970:))
    }
}

// MARK: What the widgets say

/// The words the Lock Screen, the Dynamic Island and the widgets show for
/// one train at one moment: the departure-board cells and the lines around
/// the track.
public struct WidgetLines: Sendable {
    public enum Phase: Sendable, Equatable { case upcoming, running, arrived, cancelled }

    public let info: TrainActivityAttributes
    public let state: TrainLiveState
    /// Departure from your station, Unix seconds, when known.
    public let departure: Double?
    public let now: Date

    public init(info: TrainActivityAttributes, state: TrainLiveState, departure: Double?, now: Date) {
        self.info = info
        self.state = state
        self.departure = departure
        self.now = now
    }

    /// Read before departure, but the departure time has passed since: the
    /// train is taken to be on its way.
    public var guessed: Bool {
        guard state.status == .upcoming, let departure else { return false }
        return departure <= now.timeIntervalSince1970
    }

    public var phase: Phase {
        switch state.status {
        case .cancelled: return .cancelled
        case .arrived: return .arrived
        case .running: return .running
        case .upcoming: return guessed ? .running : .upcoming
        }
    }

    /// `On time`, `25m late`, `Cancelled`, `Arrived`.
    public var status: String {
        phase == .arrived && state.delayMinutes <= 0 ? tr("Arrived") : state.delayText
    }

    /// What the countdown counts to: leaving before departure, arriving after.
    public var countdownTarget: Date? {
        switch phase {
        case .upcoming: return state.nextStopDate ?? departure.map(Date.init(timeIntervalSince1970:))
        case .running: return state.destinationDate
        case .arrived, .cancelled: return nil
        }
    }

    /// `Leaves in`, `Arrives in`.
    public var countdownLabel: String {
        switch phase {
        case .upcoming: return tr("Leaves in")
        case .running: return tr("Arrives in")
        case .arrived: return tr("Arrived")
        case .cancelled: return tr("Cancelled")
        }
    }

    /// `10h 22m`, `1d 18h`, `14m`, `Now`; `–` when there is nothing to count to.
    public var countdown: String {
        guard let target = countdownTarget else { return "–" }
        return Self.span(from: now, to: target)
    }

    /// `Left 17:00` or `Leaves 17:00`; empty when the departure isn't known.
    public var departureLine: String {
        guard let departure else { return "" }
        let time = IST.time(Date(timeIntervalSince1970: departure))
        return phase == .upcoming ? tr("Leaves %@", time) : tr("Left %@", time)
    }

    /// `Arrives 08:32`, `Arrived 08:32`, `Not running`.
    public var arrivalLine: String {
        switch phase {
        case .cancelled: return tr("Not running")
        case .arrived: return tr("Arrived %@", IST.time(state.destinationDate))
        case .upcoming, .running: return tr("Arrives %@", IST.time(state.destinationDate))
        }
    }

    /// The first departure-board cell's heading.
    public var stopLabel: String {
        switch phase {
        case .upcoming: return tr("Boarding")
        case .running: return tr("Next stop")
        case .arrived: return tr("Arrived at")
        case .cancelled: return tr("Status")
        }
    }

    /// `Ratlam Jn 00:25`, or just `New Delhi` when the next stop is yours.
    public var stop: String {
        switch phase {
        case .upcoming:
            return info.fromName
        case .running:
            guard !guessed, let name = state.nextStopName else { return info.toName }
            guard name != info.toName, let date = state.nextStopDate else { return name }
            return "\(name) \(IST.time(date))"
        case .arrived:
            return info.toName
        case .cancelled:
            return tr("Not running")
        }
    }

    /// The small line under a small widget's track: `Next Ratlam Jn 00:25`.
    public var nextLine: String {
        switch phase {
        case .upcoming: return departureLine
        case .running: return stop == info.toName ? tr("Next %@", info.toName) : tr("Next %@", stop)
        case .arrived: return arrivalLine
        case .cancelled: return tr("This train is not running")
        }
    }

    /// Before departure your boarding platform; after, your arrival platform.
    public var platform: String? { state.platform }

    /// How far along the track to draw the train, 0...1.
    public var progress: Double {
        switch phase {
        case .arrived: return 1
        case .upcoming, .cancelled: return 0
        case .running: return guessed ? 0 : min(1, max(0, state.progress))
        }
    }

    // MARK: The Lock Screen card

    /// When the train leaves (or left) your station: the reading's own time,
    /// else its expected departure while not yet gone, else the time the app
    /// put on the card when it started it. Nil when none of those is known.
    public var departureTime: Date? {
        let seconds = state.originDeparture ?? (state.status == .upcoming ? state.nextStopArrival : nil) ?? departure
        return seconds.map(Date.init(timeIntervalSince1970:))
    }

    /// Minutes late leaving your station; nil when not known or not running.
    /// An older push doesn't say once the train has left.
    public var departureDelay: Int? {
        guard phase != .cancelled else { return nil }
        return state.originDelayMinutes ?? (state.status == .upcoming ? state.delayMinutes : nil)
    }

    /// Minutes late expected at your destination; nil when it is not running.
    /// An older push gives only the delay now, which stands in for it.
    public var arrivalDelay: Int? {
        guard phase != .cancelled else { return nil }
        return state.destinationDelayMinutes ?? state.delayMinutes
    }

    /// `On time`, `4m late` under the departure time.
    public var departureStatus: String? { departureDelay.map(TrainLiveState.lateness) }

    /// `On time`, `24m late` under the arrival time.
    public var arrivalStatus: String? { arrivalDelay.map(TrainLiveState.lateness) }

    /// Under the countdown while moving: `To New Delhi · Platform 3`.
    public var destinationLine: String {
        // Taken to be on its way, the platform is still the one you board at.
        guard !guessed, let platform else { return tr("To %@", info.toName) }
        return tr("To %@ · Platform %@", info.toName, platform)
    }

    /// The bottom band's heading once it is over: `Arrived on time`,
    /// `Arrived 24m late`, `Cancelled`. Nil before then (the card counts down instead).
    public var endedTitle: String? {
        switch phase {
        case .arrived:
            let late = arrivalDelay ?? state.delayMinutes
            return late <= 0 ? tr("Arrived on time") : tr("Arrived %@ late", Format.span(minutes: late))
        case .cancelled:
            return tr("Cancelled")
        case .upcoming, .running:
            return nil
        }
    }

    /// The bottom band's second line: the boarding note (or where you board)
    /// before departure, where it got in after.
    public var bandLine: String {
        switch phase {
        case .upcoming: return info.boardingNote ?? tr("From %@", info.fromName)
        case .running: return destinationLine
        case .arrived: return tr("At %@", info.toName)
        case .cancelled: return tr("This train is not running")
        }
    }

    /// The Lock Screen's small rectangular widget: `Platform 3 · in 14m`.
    public var platformLine: String {
        let moving = phase == .upcoming || phase == .running
        let due = countdown == tr("Now")
        let when: String
        if !moving {
            when = status
        } else if platform == nil {
            when = due
                ? (phase == .upcoming ? tr("Leaving now") : tr("Arriving now"))
                : (phase == .upcoming ? tr("Leaves in %@", countdown) : tr("Arrives in %@", countdown))
        } else {
            when = due ? tr("now") : tr("in %@", countdown)
        }
        guard let platform else { return when }
        return tr("Platform %@ · %@", platform, when)
    }

    /// `10h 22m` from `now` to `date`, `Now` once it has come. `Now` stays
    /// English: the apps compare `countdown` with it.
    public static func span(from now: Date, to date: Date) -> String {
        let minutes = Int((date.timeIntervalSince(now) / 60).rounded())
        return minutes <= 0 ? tr("Now") : Format.span(minutes: minutes)
    }
}

// MARK: App Group

public enum AppGroup {
    /// The App Group shared by the app and its widget extension, worked out
    /// from the running bundle's ID: `group.in.co.trainy.app` in the App Store
    /// build. Development installs signed by xtool get a prefixed bundle ID
    /// (`XTL-1234ABCD.in.co.trainy.app`) and a group to match
    /// (`group.XTL-1234ABCD.in.co.trainy.app`), which this follows too.
    public static func identifier(bundleID: String) -> String {
        var id = bundleID
        let suffix = ".widgets"
        if id.hasSuffix(suffix) { id.removeLast(suffix.count) }
        return "group.\(id)"
    }
}
