import Foundation

/// Works out whether the person holding the phone is riding a trip's train,
/// from the phone's own location. Everything here runs on the phone; the
/// location is never sent anywhere.
///
/// The rule is simple on purpose. You are on board when all of these hold:
/// - the trip is live: the train has left your boarding station and has not
///   reached your destination yet;
/// - you are within `routeTolerance` of the train's line on the map;
/// - when Trainy knows where the train is (reported or estimated), you are
///   within `trainTolerance` of it. The estimate can be well off on a late
///   train, so this only rules out someone on the same line far away, such as
///   a person waiting at a station hours down the route.
public enum OnBoard {
    /// How far from the line, in metres, still counts as on it. Routes are
    /// sometimes only straight lines between stations, so this is generous.
    public static let routeTolerance: Double = 1_500
    /// How far from where Trainy thinks the train is, in metres, still counts.
    public static let trainTolerance: Double = 25_000

    /// True when someone at `location` is riding this trip's train now.
    /// Sample trips never count, since there is no real train to ride.
    public static func isOnBoard(_ trip: Trip, at location: Coordinate) -> Bool {
        guard !trip.isSample else { return false }
        return isOnBoard(at: location, isLive: trip.isLive, lines: [trip.route, stationLine(trip)], trainPosition: trip.position)
    }

    /// Every station in order, stops and the ones passed without stopping.
    /// With stations a few km apart this follows the track closely, even when
    /// the route is missing or only joins the stops.
    public static func stationLine(_ trip: Trip) -> [Coordinate] {
        trip.stops.flatMap { stop in [stop.coordinate] + stop.passing.compactMap(\.coordinate) }.filter(isKnown)
    }

    /// The rule above, on plain values. `lines` are alternative drawings of
    /// the same track; the closest one counts.
    public static func isOnBoard(at location: Coordinate, isLive: Bool, lines: [[Coordinate]], trainPosition: Coordinate?) -> Bool {
        guard isLive else { return false }
        let fromLine = lines.compactMap { distance(from: location, toLine: $0) }.min()
        guard let fromLine, fromLine <= routeTolerance else { return false }
        if let trainPosition, distance(location, trainPosition) > trainTolerance { return false }
        return true
    }

    /// The trip with its train moved to `location`, so the map draws it where
    /// the phone is. The covered part of the line then ends there too.
    public static func placing(_ trip: Trip, at location: Coordinate) -> Trip {
        var placed = trip
        placed.livePosition = location
        placed.liveIndex = TripBuilder.nearestIndex(in: trip.route, to: location)
        return placed
    }

    // MARK: Geometry

    private static let earthRadius = 6_371_000.0

    /// Great-circle distance in metres.
    public static func distance(_ a: Coordinate, _ b: Coordinate) -> Double {
        let lat1 = a.latitude * .pi / 180, lat2 = b.latitude * .pi / 180
        let dLat = lat2 - lat1
        let dLon = (b.longitude - a.longitude) * .pi / 180
        let h = sin(dLat / 2) * sin(dLat / 2) + cos(lat1) * cos(lat2) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * earthRadius * asin(min(1, sqrt(h)))
    }

    /// Shortest distance in metres from `point` to the line through `route`,
    /// or nil when there is no line. Each piece of the line is measured on a
    /// flat map centred on the point, which is close enough over a few km.
    public static func distance(from point: Coordinate, toLine route: [Coordinate]) -> Double? {
        guard let first = route.first else { return nil }
        guard route.count > 1 else { return distance(point, first) }
        let metresPerDegree = earthRadius * .pi / 180
        let lonScale = cos(point.latitude * .pi / 180)
        func flat(_ c: Coordinate) -> (x: Double, y: Double) {
            ((c.longitude - point.longitude) * lonScale * metresPerDegree, (c.latitude - point.latitude) * metresPerDegree)
        }
        var best = Double.greatestFiniteMagnitude
        for i in 1..<route.count {
            let a = flat(route[i - 1]), b = flat(route[i])
            let dx = b.x - a.x, dy = b.y - a.y
            let lengthSquared = dx * dx + dy * dy
            // How far along the piece the point's closest spot is, kept to the piece.
            let t = lengthSquared == 0 ? 0 : max(0, min(1, -(a.x * dx + a.y * dy) / lengthSquared))
            let x = a.x + t * dx, y = a.y + t * dy
            best = min(best, (x * x + y * y).squareRoot())
        }
        return best
    }

    /// Stops the server has no coordinates for come as 0, 0.
    private static func isKnown(_ c: Coordinate) -> Bool {
        c.latitude != 0 || c.longitude != 0
    }
}
