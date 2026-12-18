import Foundation

public struct RailStation: Identifiable, Hashable, Sendable {
    public let code: String
    public let name: String
    public let coordinate: Coordinate?
    public var id: String { code }

    public init(code: String, name: String, coordinate: Coordinate?) {
        self.code = code
        self.name = name
        self.coordinate = coordinate
    }
}

public struct RailDirectory: Sendable {
    public let stations: [RailStation]
    public let byCode: [String: RailStation]

    /// The active rows exported by backend/scripts/build-stations.mjs.
    public init(_ text: String) {
        var entries = [String: RailStation]()
        for line in text.split(whereSeparator: \.isNewline) {
            let fields = line.split(separator: "|", omittingEmptySubsequences: false)
            guard fields.count == 4, !fields[0].isEmpty, !fields[1].isEmpty else { continue }
            let code = String(fields[0])
            var point: Coordinate?
            if let lat = Double(fields[2]), let lon = Double(fields[3]),
               (6...37.5).contains(lat), (68...98).contains(lon) {
                point = Coordinate(latitude: lat, longitude: lon)
            }
            entries[code] = RailStation(code: code, name: String(fields[1]), coordinate: point)
        }
        byCode = entries
        stations = entries.values.sorted { ($0.name, $0.code) < ($1.name, $1.code) }
    }

    public func matching(_ query: String) -> [RailStation] {
        let key = query.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !key.isEmpty else { return stations }
        var prefixes = [RailStation]()
        var matches = [RailStation]()
        for station in stations where station.code != key {
            let name = station.name.uppercased()
            if station.code.hasPrefix(key) || name.hasPrefix(key) {
                prefixes.append(station)
            } else if name.contains(key) || station.code.contains(key) {
                matches.append(station)
            }
        }
        return (byCode[key].map { [$0] } ?? []) + prefixes + matches
    }
}

public struct StationCluster: Identifiable, Sendable {
    public let stations: [RailStation]
    public let center: Coordinate
    public var id: String { stations[0].code }

    /// Only build annotations inside the current viewport. Recompute after a
    /// gesture ends, keeping MapKit's view count bounded at country scale.
    ///
    /// The grid is fixed to the map, not the screen: cell sizes are powers of
    /// two in degrees and cells start at multiples of that size. Panning at the
    /// same zoom therefore keeps every group (and its dot) where it was, instead
    /// of regrouping the stations on each gesture. Each cell is within a factor
    /// of 1.4 of span / columns by span / rows.
    public static func visible(_ stations: [RailStation], center: Coordinate, latitudeSpan: Double,
                               longitudeSpan: Double, columns: Int, rows: Int) -> [StationCluster] {
        guard latitudeSpan > 0, longitudeSpan > 0, columns > 0, rows > 0 else { return [] }
        let cellLat = pow(2, (log2(latitudeSpan / Double(rows))).rounded())
        let cellLon = pow(2, (log2(longitudeSpan / Double(columns))).rounded())
        var cells = [String: [RailStation]]()
        for station in stations {
            guard let p = station.coordinate,
                  abs(p.latitude - center.latitude) <= latitudeSpan / 2,
                  abs(p.longitude - center.longitude) <= longitudeSpan / 2 else { continue }
            let row = Int((p.latitude / cellLat).rounded(.down))
            let column = Int((p.longitude / cellLon).rounded(.down))
            cells["\(row):\(column)", default: []].append(station)
        }
        return cells.values.map { group in
            let points = group.compactMap(\.coordinate)
            let lat = points.reduce(0) { $0 + $1.latitude } / Double(points.count)
            let lon = points.reduce(0) { $0 + $1.longitude } / Double(points.count)
            return StationCluster(stations: group, center: Coordinate(latitude: lat, longitude: lon))
        }.sorted { $0.id < $1.id }
    }
}

public struct RunningTrain: Decodable, Identifiable, Sendable {
    public let number: String
    public let name: String
    public let date: String
    public let live: LiveDTO
    public var id: String { "\(number):\(date)" }

    public init?(_ train: TrainDTO) {
        guard let reading = train.live, reading.status == "running" else { return nil }
        number = train.number
        name = train.name
        date = train.date
        live = reading
    }

    public var position: Coordinate? {
        guard let lat = live.lat, let lon = live.lon,
              (6...37.5).contains(lat), (68...98).contains(lon) else { return nil }
        return Coordinate(latitude: lat, longitude: lon)
    }

    /// A run can be on the public map, in My Trains and in a lookup simultaneously.
    public static func current(_ readings: [RunningTrain], now: Date) -> [RunningTrain] {
        var runs = [String: RunningTrain]()
        for train in readings {
            guard train.live.status == "running", train.position != nil,
                  let time = train.live.updatedAt, (-60..<1200).contains(now.timeIntervalSince(time)),
                  time >= (runs[train.id]?.live.updatedAt ?? .distantPast) else { continue }
            runs[train.id] = train
        }
        return runs.values.sorted { ($0.number, $0.date) < ($1.number, $1.date) }
    }
}

extension Coordinate {
    /// Initial heading clockwise from north, for the 3D train and chase camera.
    public func bearing(to other: Coordinate) -> Double? {
        guard self != other else { return nil }
        let a = latitude * .pi / 180, b = other.latitude * .pi / 180
        let delta = (other.longitude - longitude) * .pi / 180
        let y = sin(delta) * cos(b)
        let x = cos(a) * sin(b) - sin(a) * cos(b) * cos(delta)
        return (atan2(y, x) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
    }
}

extension Trip {
    public var routeHeading: Double? {
        guard let index = liveIndex, route.indices.contains(index) else { return nil }
        let point = route[index]
        if let next = route.dropFirst(index + 1).first(where: { $0 != point }) {
            return point.bearing(to: next)
        }
        return route.prefix(index).last(where: { $0 != point })?.bearing(to: point)
    }
}
