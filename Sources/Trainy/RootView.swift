import Combine
import SwiftUI
import TrainyCore

enum AppTab: Hashable {
    case trains, friends, passport, search
}

/// One map for the whole app, with the tabs' sheets on top of it.
///
/// Changing tabs never swaps the page: the map stays where it is and glides to
/// what the new tab shows, while the sheets cross-fade. This is why the tab bar
/// is drawn here instead of using `TabView`, which gives each tab its own page.
struct RootView: View {
    @State private var store = AppStore()
    @State private var tab: AppTab = .trains
    /// The tab whose map is shown; Search keeps the map of the tab it was opened from.
    @State private var mapTab: AppTab = .trains
    @State private var selectedTripID: String?
    @State private var focusedFriendID: String?
    @State private var showWeather = false
    @State private var stationsOpen = false
    /// A tapped friend alert whose friend hasn't loaded yet (a cold launch).
    @State private var pendingFriendID: String?
    @AppStorage("weatherLayer") private var weatherLayerRaw = WeatherLayer.none.rawValue
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.horizontalSizeClass) private var sizeClass

    private let ticker = Timer.publish(every: 30, on: .main, in: .common).autoconnect()

    var body: some View {
        // Only the width is read here: it decides between the bottom sheet
        // (iPhone) and the side column (iPad, an open foldable, an iPhone on
        // its side), and every panel and bar follows the same choice.
        GeometryReader { root in
            let layout = PanelLayout.choose(width: root.size.width, sizeClass: sizeClass)
            ZStack {
                GeometryReader { geo in
                    let insets = MapInsets.of(geo.size, layout: layout)
                    let scene = scene
                    TrainMap(
                        routes: scene.routes,
                        pins: scene.pins,
                        region: scene.region,
                        focusID: scene.focusID,
                        bottomInset: insets.bottom,
                        leadingInset: insets.leading,
                        showsControls: scene.showsControls,
                        showsUser: LocationCenter.shared.isFollowing,
                        weather: !stationsOpen && (mapTab == .trains || mapTab == .search) ? WeatherMapCenter.shared.spots : [],
                        onWeather: !stationsOpen && (mapTab == .trains || mapTab == .search) ? { showWeather = true } : nil,
                        onStations: stationsOpen || trainOpen || tab != .trains ? nil : { withAnimation(.snappy(duration: 0.35)) { stationsOpen = true } }
                    )
                }
                .ignoresSafeArea(edges: .bottom)

                if stationsOpen {
                    StationsPanel { withAnimation(.snappy(duration: 0.35)) { stationsOpen = false } }
                        .zIndex(2)
                        .transition(.opacity.combined(with: .offset(y: 36)))
                }
                page(.trains) { HomeView(selectedID: $selectedTripID) }
                page(.friends) { FriendsView(focusedID: $focusedFriendID) }
                page(.passport) { PassportView() }
                page(.search) { SearchSheet(isActive: tab == .search) { select(mapTab) } }
            }
            .overlay(alignment: .bottom) {
                // An open train shows its own action buttons here instead.
                if !trainOpen && !stationsOpen {
                    TrainyTabBar(selection: tab, onSelect: select)
                        .ignoresSafeArea(.keyboard)
                        .panelFooter(layout)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .environment(\.panelLayout, layout)
        }
        .animation(.snappy(duration: 0.35), value: trainOpen)
        .sensoryFeedback(.selection, trigger: tab)
        .tint(Color.accentBlue)
        .preferredColorScheme(.dark)
        .fullScreenCover(isPresented: Binding(get: { !store.hasOnboarded }, set: { if !$0 { store.hasOnboarded = true } })) {
            WelcomeView().environment(store)
        }
        .environment(store)
        .task { await store.refresh() }
        .trainyServices(store) { id in
            // A tapped notification, Live Activity or widget: open that train.
            withAnimation(.snappy(duration: 0.35)) {
                tab = .trains
                mapTab = .trains
                selectedTripID = id
            }
        } openFriend: { id in
            // A tapped alert about a friend's train: show that friend.
            withAnimation(.snappy(duration: 0.35)) {
                tab = .friends
                mapTab = .friends
                if store.friends.contains(where: { $0.id == id }) {
                    focusedFriendID = id
                } else {
                    focusedFriendID = nil
                    pendingFriendID = id
                }
            }
        }
        .onChange(of: store.friends.map(\.id)) { _, ids in
            guard let id = pendingFriendID, ids.contains(id) else { return }
            pendingFriendID = nil
            withAnimation(.snappy(duration: 0.35)) { focusedFriendID = id }
        }
        .sheet(isPresented: $showWeather) { WeatherLayerSheet(trip: weatherTrip).environment(store) }
        // Reloads when the train, the layer or Pro changes, and every 20 minutes.
        .task(id: "\(weatherTrip?.id ?? "-")|\(weatherLayer.rawValue)|\(Int(Date().timeIntervalSince1970 / 1200))") {
            await WeatherMapCenter.shared.load(trip: weatherTrip, layer: weatherLayer)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, store.hasLoaded {
                Task { await store.refresh() }
            }
        }
        .onReceive(ticker) { _ in
            Task { await store.tick() }
        }
        .onChange(of: locationDemand, initial: true) { _, demand in
            LocationCenter.shared.setDemand(demand)
        }
    }

    /// Weather on the Map is part of Pro; without it the layer is off.
    private var weatherLayer: WeatherLayer {
        store.isProMember ? WeatherLayer(rawValue: weatherLayerRaw) ?? .none : .none
    }

    /// The train whose route gets the weather: the open one, else the next
    /// one that hasn't arrived.
    private var weatherTrip: Trip? {
        let real = store.trips.filter { !$0.isSample && !$0.hasArrived }
        return real.first { $0.id == selectedTripID } ?? real.first
    }

    private var trainOpen: Bool {
        tab == .trains && store.trips.contains { $0.id == selectedTripID }
    }

    /// The phone's location is only wanted while a running train is on the
    /// map and the app is open, and only asked for once one is opened.
    private var locationDemand: LocationCenter.Demand {
        guard scenePhase != .background, mapTab == .trains else { return .off }
        let running = { (trip: Trip) in trip.isLive && !trip.isSample }
        if let selected = store.trips.first(where: { $0.id == selectedTripID }) {
            guard running(selected) else { return .off }
            return tab == .trains ? .ask : .follow
        }
        return store.trips.contains(where: running) ? .follow : .off
    }

    private var scene: MapScene {
        if stationsOpen {
            let center = StationsCenter.shared
            let pins = center.stations.compactMap { station -> MapPin? in
                guard let coordinate = station.coordinate else { return nil }
                // Names only on the busiest, so the map stays readable.
                let named = station.severity != .good || station.trains >= 8
                return MapPin(id: "station-\(station.code)", title: station.name, coordinate: coordinate, kind: .station(named ? station.name : "", station.severity.color))
            }
            return MapScene(routes: [], pins: pins, region: MapRegions.india, focusID: "stations-\(center.region.rawValue)")
        }
        switch mapTab {
        case .friends:
            return MapScenes.friends(store.friends, focused: store.friends.first { $0.id == focusedFriendID })
        case .passport:
            return MapScenes.passport(pastTrips: store.pastTrips)
        case .trains, .search:
            // A train you are riding is drawn where your phone is.
            let location = LocationCenter.shared
            let trips = store.trips.map { location.placed($0) }
            return MapScenes.trains(trips, selected: trips.first { $0.id == selectedTripID })
        }
    }

    private func select(_ value: AppTab) {
        withAnimation(.snappy(duration: 0.35)) {
            if value == tab {
                // Tapping the open tab again steps back to its overview.
                if value == .trains { selectedTripID = nil }
                if value == .friends { focusedFriendID = nil }
            }
            tab = value
            if value != .search { mapTab = value }
        }
    }

    /// Every tab stays alive (so its scroll position and selection survive);
    /// only the open one is visible and touchable.
    private func page<Content: View>(_ value: AppTab, @ViewBuilder content: () -> Content) -> some View {
        let active = tab == value && !stationsOpen
        return content()
            .opacity(active ? 1 : 0)
            .offset(y: active ? 0 : 36)
            .allowsHitTesting(active)
            .accessibilityHidden(!active)
            .zIndex(active ? 1 : 0)
    }
}

/// Floating glass tab bar with a separate search button, as in Flighty.
struct TrainyTabBar: View {
    let selection: AppTab
    let onSelect: (AppTab) -> Void
    @Namespace private var highlight

    private let items: [(tab: AppTab, title: String, symbol: String)] = [
        (.trains, "My Trains", "tram.fill"),
        (.friends, "Friends", "person.2.fill"),
        (.passport, "Passport", "book.closed.fill"),
    ]

    var body: some View {
        GlassEffectContainer(spacing: 14) {
            HStack(spacing: 12) {
                HStack(spacing: 0) {
                    ForEach(items, id: \.tab) { item in
                        let selected = selection == item.tab
                        Button { onSelect(item.tab) } label: {
                            VStack(spacing: 3) {
                                Image(systemName: item.symbol).font(.system(size: 19, weight: .semibold))
                                Text(item.title).font(.caption2.weight(.semibold)).lineLimit(1)
                            }
                            .foregroundStyle(selected ? Color.accentBlue : Color.primary)
                            .frame(maxWidth: .infinity)
                            .frame(height: 54)
                            .background {
                                if selected {
                                    Capsule()
                                        .fill(Color.white.opacity(0.13))
                                        .matchedGeometryEffect(id: "selected", in: highlight)
                                }
                            }
                            .contentShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(item.title)
                        .accessibilityAddTraits(selected ? .isSelected : [])
                    }
                }
                .padding(4)
                .glassEffect(.regular.interactive(), in: .capsule)

                Button { onSelect(.search) } label: {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 21, weight: .semibold))
                        .foregroundStyle(selection == .search ? Color.accentBlue : Color.primary)
                        .frame(width: 62, height: 62)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel("Search and add a train")
                .accessibilityAddTraits(selection == .search ? .isSelected : [])
            }
        }
        .frame(maxWidth: 500)
        .padding(.horizontal, 18)
        .padding(.bottom, 2)
    }
}
