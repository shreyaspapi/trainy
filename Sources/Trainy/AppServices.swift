import Observation
import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

/// Wires push registration, Live Activities and the home-screen widget to the
/// store: each runs again whenever the trains or the alert switches change.
@MainActor
enum AppServices {
    private static var started = false

    static func start(_ store: AppStore) async {
        guard !started else { return }
        started = true
        await PushCenter.shared.attach(store)
        LiveActivityCenter.shared.resume()
        observe(store)
    }

    private static func observe(_ store: AppStore) {
        // Only reads here, so the work below can't set off its own re-run.
        withObservationTracking {
            _ = (store.hasLoaded, store.refreshFailed)
            _ = (store.notifyPlatform, store.notifyDelays, store.notifyChart, store.notifyArrival, store.notifyJourney)
            _ = (store.friendAlertDefault, store.friendAlertLevels, store.friends.count, store.wakeAlarm)
            // Pro turns friends set to Everything from the basics to everything,
            // even for someone with no trains of their own.
            _ = store.isProMember
            for trip in store.trips { _ = store.hasPro(tripID: trip.id) }
        } onChange: {
            Task { @MainActor in observe(store) }
        }
        PushCenter.shared.storeChanged()
        LiveActivityCenter.shared.storeChanged(store)
        WidgetBridge.storeChanged(store)
        WakeAlarmCenter.shared.storeChanged(store)
        CalendarSync.shared.storeChanged(store)
    }
}

/// Leaves the saved trains in the App Group container for the widget.
@MainActor
enum WidgetBridge {
    private static var lastWritten: [WidgetTrain]?
    private static var lastWrite = Date.distantPast

    static func storeChanged(_ store: AppStore) {
        // A train without a reading yet would be missing from the snapshot,
        // and the widget would say "No trains coming up". Keep the last one.
        guard !store.tripsIncomplete else { return }
        let now = Date()
        let trains = store.trips.compactMap { trip -> WidgetTrain? in
            guard let train = store.train(for: trip.id) else { return nil }
            var item = WidgetTrain.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: now)
            // Confirmed or WL 12, for the Next Trip and My Trains widgets.
            item.booking = trip.widgetBooking?.text
            item.bookingConfirmed = trip.widgetBooking?.confirmed
            return item
        }
        // The store refreshes every half minute; only write when something
        // shown changed, or every ten minutes for the progress bar.
        let key = trains.map { train -> WidgetTrain in
            var copy = train
            copy.state = train.state.essentials
            return copy
        }
        guard key != lastWritten || now.timeIntervalSince(lastWrite) > 600 else { return }
        lastWritten = key
        lastWrite = now
        SharedContainer.writeSnapshot(WidgetSnapshot(trains: trains, writtenAt: now.timeIntervalSince1970))
        for kind in [WidgetKinds.nextTrain, WidgetKinds.myTrains, WidgetKinds.arrival, WidgetKinds.platform] {
            WidgetCenter.shared.reloadTimelines(ofKind: kind)
        }
    }
}

extension View {
    /// Starts the push, Live Activity and widget services, and opens a train
    /// when a notification, Live Activity or widget asks for it.
    func trainyServices(_ store: AppStore, open: @escaping (String) -> Void, openFriend: @escaping (String) -> Void) -> some View {
        modifier(TrainyServices(store: store, open: open, openFriend: openFriend))
    }
}

private struct TrainyServices: ViewModifier {
    let store: AppStore
    let open: (String) -> Void
    /// An alert about a friend's train was tapped: show that friend.
    let openFriend: (String) -> Void
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .task { await AppServices.start(store) }
            .onOpenURL { PushCenter.shared.open($0) }
            .onChange(of: PushCenter.shared.openTripID, initial: true) { _, _ in openPending() }
            // On a cold launch the tap arrives before the trains have loaded; try again as they do.
            .onChange(of: store.trips.map(\.id)) { _, _ in openPending() }
            .onChange(of: store.hasLoaded) { _, _ in openPending() }
            .onChange(of: PushCenter.shared.openFriendID, initial: true) { _, id in
                guard let id else { return }
                PushCenter.shared.openFriendID = nil
                openFriend(id)
            }
            .onChange(of: scenePhase) { _, phase in
                // Notifications may have been turned on or off in Settings.
                if phase == .active { Task { await PushCenter.shared.refreshAuthorization() } }
            }
    }

    /// Opens the asked-for train once it is there. The request is kept while
    /// its train is still loading, and dropped once it is clear the train is
    /// not in My Trains.
    private func openPending() {
        guard let id = PushCenter.shared.openTripID else { return }
        if store.trips.contains(where: { $0.id == id }) {
            PushCenter.shared.openTripID = nil
            open(id)
        } else if store.hasLoaded, !store.savedTripIDs.contains(id) {
            PushCenter.shared.openTripID = nil
        }
    }
}
