import MapKit
import Observation
import SwiftUI
import TrainyCore

/// One selection drives both the map and the panel. Keep it local to the
/// explorer so looking up a train never changes the user's saved journeys.
@MainActor @Observable
final class RailExplorer {
    enum Mode: String, CaseIterable {
        case stations = "All stations", delays = "Delays", trains = "Running"

        /// The name on the picker.
        var title: String {
            switch self {
            case .stations: String(localized: "All stations")
            case .delays: String(localized: "Delays")
            case .trains: String(localized: "Running")
            }
        }
    }

    var mode: Mode = .stations {
        didSet {
            query = ""
            clearSelection()
        }
    }
    var query = "" {
        didSet {
            if mode == .stations { matches = directory?.matching(query) ?? [] }
        }
    }
    private(set) var directory: RailDirectory?
    private(set) var matches: [RailStation] = []
    var station: RailStation?
    var selectedID: String?
    private(set) var network: [RunningTrain] = []
    private(set) var networkError = false
    private(set) var loading = false
    private(set) var now = Date()
    private(set) var lookup: TrainDTO?
    private(set) var lookupError: String?
    private(set) var finding = false
    private let api = TrainyAPI(baseURL: AppConfig.server)

    func clearSelection() {
        station = nil
        selectedID = nil
        lookupError = nil
    }

    func prepare() async {
        guard directory == nil else { return }
        let url = Bundle.module.url(forResource: "Stations", withExtension: "txt")
        let result = await Task.detached(priority: .userInitiated) {
            RailDirectory(url.flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? "")
        }.value
        directory = result
        matches = result.matching(query)
    }

    func refresh() async {
        now = Date()
        loading = true
        defer { loading = false }
        do {
            let result = try await api.runningTrains()
            guard !Task.isCancelled else { return }
            network = result
            networkError = false
        } catch {
            if !Task.isCancelled { networkError = true }
        }
    }

    func runs(_ store: AppStore) -> [RunningTrain] {
        let saved = store.trips.filter { !$0.isSample }.compactMap { store.train(for: $0.id) }
        let local = (saved + [lookup].compactMap { $0 }).compactMap(RunningTrain.init)
        let all = RunningTrain.current(network + local, now: now)
        let key = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty, selectedID == nil else { return all }
        return all.filter { $0.number.contains(key) || $0.name.localizedCaseInsensitiveContains(key) }
    }

    /// Read a full route only for an explicit lookup or an opened train.
    func find(_ number: String, date: String? = nil) async {
        finding = true
        lookupError = nil
        defer { finding = false }
        do {
            let train = try await api.train(number: number, date: date)
            guard !Task.isCancelled else { return }
            now = Date()
            lookup = train
            let id = "\(train.number):\(train.date)"
            network.removeAll { $0.id == id }
            guard let run = RunningTrain(train), !RunningTrain.current([run], now: now).isEmpty else {
                lookupError = String(localized: "\(train.name) has no recent running position.")
                return
            }
            selectedID = id
        } catch {
            if !Task.isCancelled { lookupError = AppStore.describe(error) }
        }
    }

    func named(_ code: String?) -> String {
        guard let code else { return String(localized: "Unknown station") }
        return directory?.byCode[code]?.name ?? code
    }

    func scene(store: AppStore) -> MapScene {
        if let station {
            let pins = station.coordinate.map { [stationPin(station, at: $0, color: .trainBlue)] } ?? []
            return MapScene(routes: [], pins: pins, region: closeUp(station.coordinate), focusID: "station-\(station.code)")
        }
        switch mode {
        case .stations:
            let points = matches.compactMap(\.coordinate)
            let region = points.count == 1 ? closeUp(points.first) : MapRegions.fitting(points, scale: 1.2)
            return MapScene(routes: [], pins: [], region: region,
                            focusID: "directory-\(query)-\(matches.count)", directory: matches)
        case .delays:
            let center = StationsCenter.shared
            let pins = center.stations.compactMap { item -> MapPin? in
                guard let point = item.coordinate ?? directory?.byCode[item.code]?.coordinate else { return nil }
                return stationPin(RailStation(code: item.code, name: item.name, coordinate: point),
                                  at: point, color: item.severity.color)
            }
            return MapScene(routes: [], pins: pins, region: MapRegions.fitting(pins.map(\.coordinate), scale: 1.3),
                            focusID: "delays-\(center.region.rawValue)-\(center.window.rawValue)-\(pins.isEmpty)")
        case .trains:
            return trainScene(store)
        }
    }

    private func closeUp(_ point: Coordinate?) -> MKCoordinateRegion {
        guard let point else { return MapRegions.india }
        return MKCoordinateRegion(center: point.cl, latitudinalMeters: 5000, longitudinalMeters: 5000)
    }

    private func stationPin(_ item: RailStation, at point: Coordinate, color: Color) -> MapPin {
        MapPin(id: item.code, title: item.name, coordinate: point, kind: .station(item.code, color),
               action: { self.station = item })
    }

    private func trainScene(_ store: AppStore) -> MapScene {
        let visible = runs(store).filter { selectedID == nil || $0.id == selectedID }
        var routes = [RouteLine]()
        var stops = [MapPin]()
        let pins = visible.compactMap { run -> MapPin? in
            guard let position = run.position else { return nil }
            let next = run.live.nextStationCode.flatMap { directory?.byCode[$0]?.coordinate }
            var heading = next.flatMap { position.bearing(to: $0) }
            if run.id == selectedID, let lookup, lookup.number == run.number, lookup.date == run.date {
                let trip = TripBuilder.trip(train: lookup, pnr: nil, now: now)
                heading = trip.routeHeading ?? heading
                if trip.route.count > 1 { routes.append(RouteLine(id: run.id, points: trip.route)) }
                stops = trip.stopPins
            }
            return MapPin(id: run.id, title: run.number, coordinate: position, kind: .train,
                          heading: heading, paint: run.mapColor, action: { self.selectedID = run.id })
        }
        let points = routes.flatMap(\.points) + pins.map(\.coordinate)
        let region = points.count == 1 ? closeUp(points.first) : MapRegions.fitting(points)
        let focus = selectedID.map { "run-detail-\($0)" } ?? "running-\(query)"
        return MapScene(routes: routes, pins: stops + pins, region: region, focusID: "\(focus)-\(pins.isEmpty)",
                        followOnOpen: selectedID != nil)
    }
}

extension RunningTrain {
    var mapColor: Color {
        guard let delay = live.delayMinutes else { return .trainBlue }
        return delay > 45 ? .pink : delay > 15 ? .trainYellow : .mint
    }
}
