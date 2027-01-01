import MapKit
import SwiftUI
import TrainyCore

extension Coordinate {
    var cl: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: latitude, longitude: longitude) }
}

enum MapRegions {
    static let india = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: 21.5, longitude: 80),
        span: MKCoordinateSpan(latitudeDelta: 30, longitudeDelta: 30)
    )

    /// A region that shows all the points with some room around them.
    static func fitting(_ points: [Coordinate], scale: Double = 1.6) -> MKCoordinateRegion {
        guard !points.isEmpty else { return india }
        let lats = points.map(\.latitude)
        let lons = points.map(\.longitude)
        let minLat = lats.min() ?? 8, maxLat = lats.max() ?? 37
        let minLon = lons.min() ?? 68, maxLon = lons.max() ?? 97
        return MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2),
            span: MKCoordinateSpan(
                latitudeDelta: max(2, (maxLat - minLat) * scale),
                longitudeDelta: max(2, (maxLon - minLon) * scale)
            )
        )
    }
}

struct RouteLine: Identifiable {
    let id: String
    let points: [Coordinate]
    var highlighted = true
    var dashed = false
    /// Pushed into the background while another route is selected.
    var dimmed = false

    var color: Color {
        if dimmed { return Color.white.opacity(0.22) }
        return highlighted ? Color(hex: 0xDCE9FF) : Color.white.opacity(0.55)
    }
}

struct MapPin: Identifiable {
    enum Kind {
        case stop
        case train
        case friend(String, Color)
        /// A station on the Stations map, coloured by how it's running.
        case station(String, Color)
    }

    let id: String
    let title: String
    let coordinate: Coordinate
    let kind: Kind
    var heading: Double?
    var paint: Color = .trainYellow
    var action: (() -> Void)?

    var isMoving: Bool {
        switch kind {
        case .train, .friend: return true
        case .stop, .station: return false
        }
    }
}

struct PinView: View {
    let kind: MapPin.Kind

    var body: some View {
        switch kind {
        case .stop:
            Circle()
                .fill(Color(hex: 0x4C8DFF))
                .frame(width: 10, height: 10)
                .overlay(Circle().stroke(Color.white, lineWidth: 2))
        case .train:
            Image(systemName: "tram.fill")
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(Color.onYellow)
                .frame(width: 30, height: 30)
                .background(Color.trainYellow, in: Circle())
                .overlay(Circle().stroke(Color.white, lineWidth: 2))
                .shadow(color: .black.opacity(0.5), radius: 3, y: 1)
        case .friend(let initials, let color):
            Avatar(initials: initials, color: color, size: 32, ring: true)
                .shadow(color: .black.opacity(0.5), radius: 3, y: 1)
        case .station(let name, let color):
            ZStack {
                Circle()
                    .fill(color)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().stroke(Color.white, lineWidth: 2))
                if !name.isEmpty {
                    Text(name)
                        .font(.caption2.bold())
                        .foregroundStyle(Color.white)
                        .padding(.horizontal, 6).padding(.vertical, 3)
                        .background(.black.opacity(0.72), in: Capsule())
                        .offset(y: -20)
                }
            }
        }
    }
}

/// The look of the map, chosen from the layers button and remembered.
/// Satellite always carries place and road labels.
enum MapLook: String, CaseIterable, Identifiable {
    case satellite, standard

    var id: String { rawValue }

    var title: String {
        switch self {
        case .satellite: return String(localized: "Satellite")
        case .standard: return String(localized: "Standard")
        }
    }

    var symbol: String {
        switch self {
        case .satellite: return "globe.asia.australia.fill"
        case .standard: return "map"
        }
    }

    var style: MapStyle {
        switch self {
        case .satellite: return .hybrid(elevation: .realistic)
        case .standard: return .standard(elevation: .realistic)
        }
    }
}

/// Map with train routes drawn on top, in the spirit of a flight tracker.
///
/// The map fills the screen under the status bar; the floating controls stay
/// inside the safe area at the top right. When `focusID` changes the camera
/// glides to the new `region` (used when a train or friend is selected).
struct TrainMap: View {
    let routes: [RouteLine]
    let pins: [MapPin]
    let directory: [RailStation]
    let onStation: (RailStation) -> Void
    let region: MKCoordinateRegion
    let focusID: String
    let followOnOpen: Bool
    let bottomInset: CGFloat
    let leadingInset: CGFloat
    let showsControls: Bool
    /// Shows the phone's location as the blue dot.
    let showsUser: Bool
    /// Weather on the Map: readings along the route, empty when the layer is off.
    var weather: [WeatherSpot] = []
    /// Opens the weather layer sheet; nil hides the button.
    var onWeather: (() -> Void)? = nil
    /// Opens Stations; nil hides the button.
    var onStations: (() -> Void)? = nil

    @State private var position: MapCameraPosition
    @State private var camera: MapCamera?
    @State private var modelCamera = RailCamera()
    @State private var clusters: [StationCluster] = []
    /// Degrees of latitude on screen when the clusters were last built.
    @State private var clusterSpan: Double = 0
    @State private var directoryTarget: RailStation?
    @State private var overlapping: [RailStation] = []
    @State private var tilted = false
    @State private var followingTrain = false
    @State private var taps = 0
    @AppStorage("mapLook") private var look = MapLook.satellite
    /// The camera jumps instead of flying when Reduce Motion is on.
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(
        routes: [RouteLine],
        pins: [MapPin],
        directory: [RailStation],
        onStation: @escaping (RailStation) -> Void,
        region: MKCoordinateRegion,
        focusID: String = "default",
        followOnOpen: Bool = false,
        bottomInset: CGFloat = 0,
        leadingInset: CGFloat = 0,
        showsControls: Bool = true,
        showsUser: Bool = false,
        weather: [WeatherSpot] = [],
        onWeather: (() -> Void)? = nil,
        onStations: (() -> Void)? = nil
    ) {
        self.onStations = onStations
        self.weather = weather
        self.onWeather = onWeather
        self.routes = routes
        self.pins = pins
        self.directory = directory
        self.onStation = onStation
        self.region = region
        self.focusID = focusID
        self.followOnOpen = followOnOpen
        self.bottomInset = bottomInset
        self.leadingInset = leadingInset
        self.showsControls = showsControls
        self.showsUser = showsUser
        _position = State(initialValue: .region(region))
    }

    var body: some View {
        Map(position: $position) {
            ForEach(routes) { route in
                MapPolyline(coordinates: route.points.map(\.cl))
                    .stroke(
                        route.color,
                        style: StrokeStyle(
                            lineWidth: route.highlighted && !route.dimmed ? 3.5 : 2,
                            lineCap: .round,
                            lineJoin: .round,
                            dash: route.dashed ? [2, 7] : []
                        )
                    )
            }
            ForEach(weather) { spot in
                if spot.level > 0 {
                    MapCircle(center: spot.coordinate.cl, radius: 22_000 + Double(spot.level) * 8_000)
                        .foregroundStyle(WeatherSpotLabel.fill(spot).opacity(0.35))
                }
                Annotation(spot.name, coordinate: spot.coordinate.cl, anchor: .bottom) {
                    WeatherSpotLabel(spot: spot)
                }
                .annotationTitles(.hidden)
            }
            ForEach(clusters.filter { $0.id != directoryTarget?.code || $0.stations.count > 1 }) { cluster in
                Annotation("", coordinate: cluster.center.cl) {
                    clusterButton(cluster)
                }
                .annotationTitles(.hidden)
            }
            ForEach(displayPins) { pin in
                Annotation(pin.title, coordinate: pin.coordinate.cl, anchor: .center) {
                    marker(pin)
                }
                .annotationTitles(pin.action == nil && !(tilted && pin.id == target?.id) ? .automatic : .hidden)
            }
            if showsUser {
                UserAnnotation()
            }
        }
        .mapStyle(look.style)
        .onMapCameraChange(frequency: .continuous) { context in
            modelCamera.heading = context.camera.heading
            modelCamera.pitch = context.camera.pitch
        }
        .onMapCameraChange(frequency: .onEnd) { context in
            camera = context.camera
            updateClusters(context.region)
            // Tilting with two fingers counts as 3D too. The flag is never
            // cleared from here: zoomed far out the map flattens by itself,
            // and the button must still offer the way back.
            if context.camera.pitch > 10 { tilted = true }
            // Once the map is moved by hand it no longer follows the train.
            if position.positionedByUser { followingTrain = false }
        }
        .safeAreaPadding(EdgeInsets(top: 0, leading: leadingInset, bottom: bottomInset, trailing: 0))
        .ignoresSafeArea()
        .overlay(alignment: .topTrailing) {
            if showsControls {
                controls
                    .padding(.trailing, 14)
                    .padding(.top, 6)
            }
        }
        .sensoryFeedback(.selection, trigger: taps)
        .confirmationDialog("Choose a station", isPresented: Binding(
            get: { !overlapping.isEmpty }, set: { if !$0 { overlapping = [] } }
        ), titleVisibility: .visible) {
            ForEach(overlapping) { station in
                Button("\(station.name) · \(station.code)") { onStation(station) }
            }
        }
        .onChange(of: target?.coordinate) { _, _ in
            if followingTrain, let target { focus(target) }
        }
        .onAppear { updateClusters(region) }
        .onChange(of: focusID) { _, _ in
            tilted = false
            directoryTarget = nil
            updateClusters(region)
            followingTrain = followOnOpen && target?.isMoving == true
            if followingTrain { focus(target) }
            else { move(to: region) }
        }
    }

    private func updateClusters(_ viewport: MKCoordinateRegion) {
        guard !directory.isEmpty else {
            if !clusters.isEmpty { clusters = [] }
            return
        }
        let center = Coordinate(latitude: viewport.center.latitude, longitude: viewport.center.longitude)
        clusterSpan = viewport.span.latitudeDelta
        clusters = StationCluster.visible(directory, center: center, latitudeSpan: viewport.span.latitudeDelta,
                                          longitudeSpan: viewport.span.longitudeDelta,
                                          columns: clusterSpan > 2.5 ? 10 : 7, rows: clusterSpan > 2.5 ? 14 : 8)
    }

    private func clusterButton(_ cluster: StationCluster) -> some View {
        let count = cluster.stations.count
        let station = cluster.stations[0]
        return Button {
            if count == 1 {
                onStation(station)
            } else {
                tilted = false
                followingTrain = false
                directoryTarget = nil
                let meters = cluster.stations.compactMap(\.coordinate)
                    .map { OnBoard.distance($0, cluster.center) }.max() ?? 0
                if meters < 50 {
                    overlapping = cluster.stations
                    return
                }
                move(to: MKCoordinateRegion(center: cluster.center.cl, latitudinalMeters: max(500, meters * 3),
                                             longitudinalMeters: max(500, meters * 3)))
            }
        } label: {
            Group {
                if clusterSpan > 2.5 {
                    // Country or state scale: quiet dots sized by how many stations
                    // they hold, so the network reads as a pattern, not 50 badges.
                    let size = min(24, 6 + 3.5 * log2(Double(count)))
                    Circle()
                        .fill(Color.trainBlue.opacity(0.32))
                        .overlay(Circle().stroke(Color.trainBlue.opacity(0.6), lineWidth: 1))
                        .frame(width: size, height: size)
                } else if count == 1 {
                    PinView(kind: .station(station.code, .trainBlue))
                } else {
                    Text("\(count)").font(.caption.bold().monospacedDigit())
                        .foregroundStyle(.white)
                        .frame(width: count > 99 ? 40 : 34, height: count > 99 ? 40 : 34)
                        .background(Color(hex: 0x124B89), in: Circle())
                        .overlay(Circle().stroke(Color.trainBlue.opacity(0.7), lineWidth: 1.5))
                        .shadow(color: .black.opacity(0.35), radius: 2, y: 1)
                }
            }
            .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(count == 1 ? station.name : String(localized: "Zoom to \(count) stations"))
    }

    private var displayPins: [MapPin] {
        if let directoryTarget, let point = directoryTarget.coordinate, !directory.isEmpty {
            return [MapPin(id: directoryTarget.code, title: directoryTarget.name, coordinate: point,
                           kind: .station(directoryTarget.code, .trainBlue), action: { onStation(directoryTarget) })]
        }
        return pins
    }

    @ViewBuilder private func marker(_ pin: MapPin) -> some View {
        if let action = pin.action {
            Button(action: action) {
                pinContent(pin).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityLabel(pin.title)
        } else {
            pinContent(pin)
        }
    }

    @ViewBuilder private func pinContent(_ pin: MapPin) -> some View {
        if tilted && pin.id == target?.id {
            switch pin.kind {
            case .friend:
                PinView(kind: pin.kind)
            case .station(_, let color):
                model(pin, tint: color)
            case .train, .stop:
                model(pin, tint: .trainBlue)
            }
        } else if case .train = pin.kind, let heading = pin.heading {
            DirectionalTrain(camera: modelCamera, bearing: heading, color: pin.paint)
        } else {
            PinView(kind: pin.kind)
        }
    }

    private func model(_ pin: MapPin, tint: Color) -> some View {
        Color.clear.frame(width: 54, height: 54)
            .overlay {
                RailModel(camera: modelCamera, bearing: pin.heading ?? 90, train: pin.isMoving, tint: tint)
            }
            .overlay {
                if !pin.title.isEmpty {
                    Text(pin.title).font(.caption.bold()).lineLimit(1).fixedSize()
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(.black.opacity(0.8), in: Capsule()).offset(y: 62)
                }
            }
    }

    /// What the locate and 3D buttons aim at: the moving train if there is
    /// one, otherwise the first station on the map.
    private var target: MapPin? {
        displayPins.first(where: { $0.isMoving }) ?? displayPins.first
    }

    private func move(to target: MKCoordinateRegion) {
        withAnimation(reduceMotion ? nil : .smooth(duration: 1.2)) {
            position = .region(target)
        }
    }

    // MARK: Floating controls (top right, as in the Figma home screen)

    private var controls: some View {
        // One container, so the buttons' glass is drawn together. Its spacing
        // is below the stack's, so the buttons never melt into each other.
        GlassEffectContainer(spacing: 4) {
            VStack(spacing: 10) {
                // 0. Stations: how India's big stations are running.
                if let onStations {
                    Button {
                        taps += 1
                        onStations()
                    } label: {
                        controlIcon("building.columns")
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.interactive(), in: .circle)
                    .accessibilityLabel("Stations and running trains")
                }

                VStack(spacing: 0) {
                    // 1. Which map: opens a menu so the choice is explicit.
                    Menu {
                        Picker("Map", selection: $look) {
                            ForEach(MapLook.allCases) { option in
                                Label(option.title, systemImage: option.symbol).tag(option)
                            }
                        }
                    } label: {
                        controlIcon("square.3.layers.3d")
                    }
                    .accessibilityLabel("Choose map style")

                    Divider().frame(width: 26).opacity(0.5)

                    // 2. Flat or tilted view; the label says what a tap switches to.
                    Button {
                        taps += 1
                        toggleTilt()
                    } label: {
                        Text(tilted ? "2D" : "3D")
                            .font(.system(size: 15, weight: .bold, design: .rounded))
                            .foregroundStyle(Color.white)
                            .frame(width: 46, height: 46)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(tilted ? "Switch to flat map" : "Switch to tilted map" as LocalizedStringKey)
                }
                .glassEffect(.regular.interactive(), in: .capsule)

                // 3. Jump to the moving train, and back out to the whole route.
                Button {
                    taps += 1
                    if !followingTrain, let target = chooseTarget() {
                        followingTrain = true
                        focus(target)
                    } else {
                        followingTrain = false
                        tilted = false
                        directoryTarget = nil
                        move(to: region)
                    }
                } label: {
                    controlIcon(followingTrain ? "location.fill" : "location", tint: followingTrain ? Color.accentBlue : Color.white)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel(followingTrain ? "Show the whole route" : (target?.isMoving == true ? "Zoom to the train" : "Zoom to the station" as LocalizedStringKey))

                // 4. Weather on the Map.
                if let onWeather {
                    Button {
                        taps += 1
                        onWeather()
                    } label: {
                        controlIcon(weather.isEmpty ? "cloud.sun.rain" : "cloud.sun.rain.fill", tint: weather.isEmpty ? Color.white : Color.accentBlue)
                    }
                    .buttonStyle(.plain)
                    .glassEffect(.regular.interactive(), in: .circle)
                    .accessibilityLabel("Weather on the map")
                }
            }
        }
    }

    /// 3D flies down to a tilted close-up of the train (or of whatever is in
    /// the middle of the map); 2D goes back to the flat overview. A tilt alone
    /// would do nothing when zoomed out to the whole country, because the map
    /// cannot tilt from that height.
    private func toggleTilt() {
        if tilted {
            tilted = false
            followingTrain = false
            directoryTarget = nil
            move(to: region)
            return
        }
        let aim = chooseTarget()
        tilted = true
        followingTrain = aim != nil
        focus(aim)
    }

    private func chooseTarget() -> MapPin? {
        if !directory.isEmpty, directoryTarget == nil {
            let middle = camera?.centerCoordinate ?? region.center
            let center = Coordinate(latitude: middle.latitude, longitude: middle.longitude)
            directoryTarget = directory.compactMap { station -> (RailStation, Double)? in
                station.coordinate.map { (station, OnBoard.distance(center, $0)) }
            }.min { $0.1 < $1.1 }?.0
        }
        return target
    }

    private func focus(_ aim: MapPin?) {
        let heading = ((aim?.heading ?? 90) + (aim?.isMoving == true ? 245 : 305)).truncatingRemainder(dividingBy: 360)
        let close = MapCamera(
            centerCoordinate: aim?.coordinate.cl ?? camera?.centerCoordinate ?? region.center,
            distance: tilted ? (aim?.isMoving == true ? 2400 : 1250) : 12_000,
            heading: tilted ? heading : 0,
            pitch: tilted ? 62 : 0
        )
        withAnimation(reduceMotion ? nil : .smooth(duration: 1.2)) {
            position = .camera(close)
        }
    }

    private func controlIcon(_ systemImage: String, tint: Color = Color.white) -> some View {
        Image(systemName: systemImage)
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(tint)
            .frame(width: 46, height: 46)
            .contentShape(Rectangle())
    }
}
