import Foundation

/// Stations a train runs through without stopping: which one is next, and how
/// a group of them is laid out in the journey timeline. Pure functions.
public enum Passing {
    // MARK: Which one is next

    /// The states of the stations on one leg (from a stop to the next).
    ///
    /// Every station is passed once the train is past the leg and upcoming
    /// while the leg is still ahead. On the leg the train is running, a station
    /// follows the server's position when it gave one. Without one, a station
    /// is passed when the server said so or its estimated time has come, and
    /// the first one after those is next.
    ///
    /// - Parameters:
    ///   - from: Status of the stop the leg starts at (`departed`, `next`, `upcoming`).
    ///   - to: Status of the stop the leg ends at.
    public static func states(_ stations: [PassingDTO], from: String, to: String, now: Date) -> [PassingState] {
        if to == "departed" { return stations.map { _ in .passed } }
        guard from == "departed", to == "next" else { return stations.map { _ in .upcoming } }
        // The server placed the train: trust it, even when the train is running
        // late and the estimated times have gone by.
        if let serverNext = stations.firstIndex(where: { $0.status == "next" }) {
            return stations.indices.map { $0 < serverNext ? .passed : $0 == serverNext ? .next : .upcoming }
        }
        var nextSeen = false
        return stations.map { station in
            if nextSeen { return .upcoming }
            let due = station.expectedPass ?? station.scheduledPass
            if station.status == "passed" || due.map({ $0 <= now }) == true { return .passed }
            nextSeen = true
            return .next
        }
    }

    /// The stations of one leg, ready to show.
    public static func stations(_ stations: [PassingDTO], from: String, to: String, now: Date) -> [PassingStation] {
        let states = states(stations, from: from, to: to, now: now)
        return zip(stations, states).map { station, state in
            PassingStation(
                code: station.code,
                name: station.name,
                time: (station.expectedPass ?? station.scheduledPass).map(IST.time) ?? "–",
                km: Int((station.distanceKm ?? 0).rounded()),
                state: state,
                coordinate: station.lat.flatMap { lat in station.lon.map { Coordinate(latitude: lat, longitude: $0) } }
            )
        }
    }

    // MARK: Timeline layout

    /// One row of a group of stations between two stops.
    public enum Row: Hashable, Sendable {
        /// "12 stations without a stop"; tapping it opens or closes the group.
        case toggle(count: Int, expanded: Bool)
        /// The station at this index of the group; `highlighted` for the next one.
        case station(index: Int, highlighted: Bool)
        /// Where the train is now.
        case livePosition
    }

    /// The rows for the stations between two stops.
    ///
    /// Closed, the group is one toggle row, followed by the train's position and
    /// the next station when the train is on this leg, so the next station is
    /// always in view. Open, every station is listed, with the train placed
    /// before the next one.
    ///
    /// - Parameter showsLive: True when the train is running this leg.
    public static func rows(for stations: [PassingStation], expanded: Bool, showsLive: Bool) -> [Row] {
        guard !stations.isEmpty else { return showsLive ? [.livePosition] : [] }
        let next = stations.firstIndex { $0.state == .next }
        var rows: [Row] = [.toggle(count: stations.count, expanded: expanded)]
        if !expanded {
            if showsLive { rows.append(.livePosition) }
            if let next { rows.append(.station(index: next, highlighted: true)) }
            return rows
        }
        // The train is just before the next station, or after the last one once all are passed.
        let trainAt = next ?? stations.lastIndex { $0.state == .passed }.map { $0 + 1 } ?? 0
        for index in stations.indices {
            if showsLive, index == trainAt { rows.append(.livePosition) }
            rows.append(.station(index: index, highlighted: index == next))
        }
        if showsLive, trainAt >= stations.count { rows.append(.livePosition) }
        return rows
    }

    /// "1 station without a stop", "12 stations without a stop".
    public static func summary(count: Int) -> String {
        count == 1 ? tr("1 station without a stop") : tr("%lld stations without a stop", count)
    }
}
