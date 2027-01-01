import MapKit
import SwiftUI
import TrainyCore

struct HomeView: View {
    @Environment(AppStore.self) private var store
    @State private var showAlerts = false
    @State private var showAdd = false
    @State private var showProfile = false
    /// The train whose detail sheet is open. Selecting one keeps the shared
    /// map, glides it to that route and slides a second sheet over the list.
    /// Owned by `RootView`, which also draws the map.
    @Binding var selectedID: String?
    // Kept here, not in the detail panel: the panel is rebuilt when the
    // screen changes shape (rotation, unfolding) and would close its sheet.
    @State private var detailSheet: DetailSheet?
    @State private var removing: Trip?
    @Environment(\.panelLayout) private var layout

    private var trips: [Trip] { store.trips }
    /// Saved trains with nothing to show yet; listed once the first load is done, so they can be removed.
    private var unloaded: [UnloadedTrip] { store.hasLoaded ? store.unloadedTrips : [] }
    private var selected: Trip? { trips.first { $0.id == selectedID } }
    /// Changes only when a train is added or removed, not when the list is re-sorted.
    private var tripSet: String { trips.map(\.id).sorted().joined(separator: ",") }

    var body: some View {
        ZStack {
            PanelScaffold(panelHidden: selected != nil) {
                VStack(alignment: .leading, spacing: 6) {
                    header
                    if !trips.isEmpty || store.refreshFailed { StaleBanner() } else if store.isOffline { OfflineBanner { Task { await store.refresh() } } }
                    list
                }
            }

            if let trip = selected {
                PanelScaffold(collapsed: 0.56) {
                    TrainDetailHeader(trip: trip, onClose: close)
                } panel: {
                    TrainDetailPanel(trip: trip, onOpen: { detailSheet = $0 })
                }
                .id(trip.id)
                // The side column cross-fades in place; the iPhone sheet rises.
                .transition(layout.isSide ? .opacity : .move(edge: .bottom))
                .zIndex(1)
            }
        }
        .overlay(alignment: .bottom) {
            if let trip = selected {
                TrainActionBar(
                    trip: trip,
                    onOpen: { detailSheet = $0 },
                    onRemove: { removing = trip }
                )
                .panelFooter(layout)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .sensoryFeedback(.selection, trigger: selectedID)
        .onChange(of: tripSet) { _, _ in
            // The open train was removed, or it arrived and moved to the Passport.
            if selectedID != nil, selected == nil {
                detailSheet = nil
                selectedID = nil
            }
        }
        .sheet(isPresented: $showAlerts) { AlertsView() }
        .sheet(isPresented: $showAdd) { AddTrainView() }
        .sheet(isPresented: $showProfile) { ProfileView() }
        .sheet(item: $detailSheet) { item in
            if let trip = selected {
                switch item {
                case .timeline: JourneyTimelineView(trip: trip)
                case .boarding: BoardingView(trip: trip)
                case .ticket: TicketView(trip: trip)
                case .punctuality: PunctualityView(trip: trip)
                case .board(let code, let name): StationBoardView(code: code, name: name)
                case .share: ShareTripView(trip: trip)
                case .addPNR: AddTrainView()
                case .pastePNR(let pnr): AddTrainView(pnr: pnr)
                }
            }
        }
        .alert(
            "Remove from My Trains?",
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            presenting: removing
        ) { trip in
            Button("Remove", role: .destructive) {
                close()
                store.remove(tripID: trip.id)
            }
            Button("Keep", role: .cancel) {}
        } message: { trip in
            Text("\(trip.number) \(trip.name) will no longer be tracked.")
        }
    }

    private func close() {
        withAnimation(.snappy(duration: 0.4)) { selectedID = nil }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Text("My Trains").font(.largeTitle.bold()).lineLimit(1).minimumScaleFactor(0.7)
            Spacer()
            GlassIconButton(systemImage: "bell.fill", label: String(localized: "Alerts")) { showAlerts = true }
            GlassIconButton(systemImage: "plus", label: String(localized: "Add train")) { showAdd = true }
            Button { showProfile = true } label: {
                Avatar(initials: store.initials, color: Color(hex: 0xE2B340), size: 40)
                    // 44pt to touch, like the round buttons beside it.
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Profile and settings")
        }
        .padding(.bottom, 4)
    }

    @ViewBuilder private var list: some View {
        // Cached readings show straight away; the spinner is only for a first launch with nothing to show.
        if !store.hasLoaded && trips.isEmpty {
            HStack(spacing: 10) {
                ProgressView()
                Text("Loading your trains…").foregroundStyle(Color.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.vertical, 40)
        } else if trips.isEmpty && unloaded.isEmpty {
            EmptyState(
                systemImage: "tram.fill",
                title: String(localized: "No trains yet"),
                message: String(localized: "Add a train with your PNR or its number and it shows up here with live status, platform and coach position."),
                actionTitle: String(localized: "Add a train")
            ) { showAdd = true }
        } else {
            ForEach(trips) { trip in
                Button {
                    withAnimation(.snappy(duration: 0.4)) { selectedID = trip.id }
                } label: {
                    TripRow(trip: trip)
                }
                .buttonStyle(.plain)
                .contextMenu {
                    Button(role: .destructive) {
                        withAnimation(.snappy) { store.remove(tripID: trip.id) }
                    } label: {
                        Label("Remove from My Trains", systemImage: "trash")
                    }
                }
                .swipeToDelete(label: String(localized: "Remove from My Trains")) {
                    withAnimation(.snappy) { store.remove(tripID: trip.id) }
                }
                if trip.id != trips.last?.id || !unloaded.isEmpty {
                    Divider().padding(.leading, 76)
                }
            }
            ForEach(unloaded) { item in
                UnloadedTripRow(item: item) {
                    withAnimation(.snappy) { store.remove(tripID: item.id) }
                }
                .contextMenu {
                    Button(role: .destructive) {
                        withAnimation(.snappy) { store.remove(tripID: item.id) }
                    } label: {
                        Label("Remove from My Trains", systemImage: "trash")
                    }
                }
                .swipeToDelete(label: String(localized: "Remove from My Trains")) {
                    withAnimation(.snappy) { store.remove(tripID: item.id) }
                }
                if item.id != unloaded.last?.id {
                    Divider().padding(.leading, 76)
                }
            }
        }
    }
}

/// A saved train with no reading to show: the server can't find the run, or
/// it hasn't loaded yet. It can't open, but it can be removed.
struct UnloadedTripRow: View {
    let item: UnloadedTrip
    let onRemove: () -> Void

    private var day: String { IST.date(isoDay: item.date).map(IST.shortDate) ?? item.date }

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            Image(systemName: item.unavailable ? "calendar.badge.exclamationmark" : "exclamationmark.arrow.trianglehead.2.clockwise.rotate.90")
                .font(.title2)
                .foregroundStyle(Color.orange)
                .frame(width: 62)
            VStack(alignment: .leading, spacing: 3) {
                Text("Train \(item.trainNumber) · \(day)")
                    .font(.title3)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text(item.unavailable ? String(localized: "Trainy has no running details for this date.") : String(localized: "Couldn't load this train. Trainy keeps trying."))
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 6)
            Button(action: onRemove) {
                Image(systemName: "trash")
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.red)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Remove train \(item.trainNumber) from My Trains")
        }
        .padding(.vertical, 12)
        .contentShape(Rectangle())
    }
}

struct TripRow: View {
    let trip: Trip

    private var accent: Color { trip.statusKind == .warn || trip.statusKind == .bad ? Color.orange : Color.green }

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            VStack(spacing: 0) {
                Text(trip.countdownBig).font(.title.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.6)
                Text(trip.countdownSmall)
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Color.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .frame(width: 62)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Image(systemName: "tram.fill").font(.caption).foregroundStyle(Color.secondary)
                    Text("\(trip.number) · \(trip.shortName)")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    Text(trip.statusLabel).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                    Text(trip.statusValue).font(.subheadline.weight(.semibold)).foregroundStyle(trip.statusKind.color).lineLimit(1)
                }
                Text("\(Text(trip.fromCity).bold()) to \(Text(trip.toCity).bold())")
                    .font(.title3)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                HStack(spacing: 14) {
                    EndpointLabel(departing: true, code: trip.fromCode, time: trip.dep, color: accent)
                    EndpointLabel(departing: false, code: trip.toCode, time: trip.arr, color: accent)
                }
                if trip.isLive {
                    ProgressBar(value: trip.progress).padding(.top, 4)
                    HStack {
                        Text(trip.liveText.isEmpty ? String(localized: "LIVE") : String(localized: "LIVE · \(trip.liveText)"))
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.green)
                            .lineLimit(1)
                        Spacer()
                        Text(trip.nextText).font(.caption).foregroundStyle(Color.secondary).lineLimit(1)
                    }
                }
            }
        }
        .padding(.vertical, 12)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// Shown when the trains on screen are old or missing: offline, or the server
/// is up but some trains could not be loaded. Says how old the oldest reading is.
struct StaleBanner: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        if store.isOffline || store.refreshFailed || store.staleSince != nil {
            Button { Task { await store.refresh() } } label: {
                HStack(spacing: 8) {
                    Image(systemName: store.isOffline ? "wifi.exclamationmark" : "exclamationmark.arrow.trianglehead.2.clockwise.rotate.90")
                        .foregroundStyle(Color.orange)
                    Text(message).font(.footnote.weight(.semibold))
                    Spacer()
                    Text("Retry").font(.footnote).foregroundStyle(Color.accentBlue)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Tries to refresh the trains again")
        }
    }

    private var message: String {
        let offline = store.isOffline
        guard let since = store.staleSince else {
            return offline ? String(localized: "Offline · showing the last update") : String(localized: "Couldn't load your trains")
        }
        // AlertsView.age says "now" under a minute.
        if Date().timeIntervalSince(since) < 60 {
            return offline ? String(localized: "Offline · updated just now") : String(localized: "Couldn't refresh · updated just now")
        }
        let age = AlertsView.age(of: since)
        return offline ? String(localized: "Offline · last update \(age)") : String(localized: "Couldn't refresh · last update \(age)")
    }
}

struct OfflineBanner: View {
    let retry: () -> Void

    var body: some View {
        Button(action: retry) {
            HStack(spacing: 8) {
                Image(systemName: "wifi.exclamationmark").foregroundStyle(Color.orange)
                // Only shown over an empty list, so there is no last update to show.
                Text("Offline · can't reach Trainy right now").font(.footnote.weight(.semibold))
                Spacer()
                Text("Retry").font(.footnote).foregroundStyle(Color.accentBlue)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Tries to reach Trainy again")
    }
}

/// Shown where a list would be when there is nothing in it yet.
struct EmptyState: View {
    let systemImage: String
    let title: String
    let message: String
    var actionTitle: String?
    var action: (() -> Void)?

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: systemImage).font(.system(size: 30)).foregroundStyle(Color.secondary)
            Text(title).font(.headline)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
                .multilineTextAlignment(.center)
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .buttonStyle(.glassProminent)
                    .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28)
        .padding(.horizontal, 12)
    }
}
