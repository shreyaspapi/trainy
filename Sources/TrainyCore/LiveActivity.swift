import Foundation

// What the Lock Screen Live Activity, the Dynamic Island and the home-screen
// widget show. The backend sends the same `TrainLiveState` JSON in Live
// Activity pushes, so its keys are part of the contract with the server:
//
//     { "status": "upcoming" | "running" | "arrived" | "cancelled",
//       "delayMinutes": Int, "nextStopName": String?, "nextStopArrival": Double?,
//       "destinationArrival": Double, "platform": String?, "progress": Double,
//       "updatedAt": Double }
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

    public init(
        status: Status, delayMinutes: Int, nextStopName: String?, nextStopArrival: Double?,
        destinationArrival: Double, platform: String?, progress: Double, updatedAt: Double
    ) {
        self.status = status
        self.delayMinutes = delayMinutes
        self.nextStopName = nextStopName
        self.nextStopArrival = nextStopArrival
        self.destinationArrival = destinationArrival
        self.platform = platform
        self.progress = progress
        self.updatedAt = updatedAt
    }

    public var nextStopDate: Date? { nextStopArrival.map(Date.init(timeIntervalSince1970:)) }
    public var destinationDate: Date { Date(timeIntervalSince1970: destinationArrival) }
    public var updatedDate: Date { Date(timeIntervalSince1970: updatedAt) }

    /// `On time`, `25m late`, `1h 5m late`, `Cancelled`.
    public var delayText: String {
        if status == .cancelled { return "Cancelled" }
        return delayMinutes <= 0 ? "On time" : "\(Format.span(minutes: delayMinutes)) late"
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

    public init(trainNumber: String, trainName: String, date: String, fromCode: String, toCode: String, fromName: String, toName: String) {
        self.trainNumber = trainNumber
        self.trainName = trainName
        self.date = date
        self.fromCode = fromCode
        self.toCode = toCode
        self.fromName = fromName
        self.toName = toName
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

        return TrainLiveState(
            status: status,
            delayMinutes: Int(delay.rounded()),
            nextStopName: nextName,
            nextStopArrival: nextTime?.timeIntervalSince1970,
            destinationArrival: (arrExpected ?? now).timeIntervalSince1970,
            platform: platform.flatMap { $0.isEmpty || $0 == "–" ? nil : $0 },
            progress: progress,
            updatedAt: updatedAt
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

    public init(info: TrainActivityAttributes, departure: Double, state: TrainLiveState) {
        self.info = info
        self.departure = departure
        self.state = state
    }

    public var departureDate: Date { Date(timeIntervalSince1970: departure) }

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
