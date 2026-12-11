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
            _ = store.hasLoaded
            _ = (store.notifyPlatform, store.notifyDelays, store.notifyChart, store.notifyArrival, store.notifyJourney)
            _ = (store.friendAlertDefault, store.friendAlertLevels, store.friends.count, store.wakeAlarm)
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
        let now = Date()
        let trains = store.trips.compactMap { trip in
            store.train(for: trip.id).map { WidgetTrain.make(train: $0, fromCode: trip.fromCode, toCode: trip.toCode, now: now) }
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
        WidgetCenter.shared.reloadTimelines(ofKind: WidgetKinds.nextTrain)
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
            .onChange(of: PushCenter.shared.openTripID, initial: true) { _, id in
                guard let id else { return }
                PushCenter.shared.openTripID = nil
                if store.trips.contains(where: { $0.id == id }) { open(id) }
            }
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
}
