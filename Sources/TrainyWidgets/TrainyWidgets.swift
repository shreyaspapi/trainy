import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

// The TrainyWidgets app extension (in.co.trainy.app.widgets): the Live
// Activity on the Lock Screen and in the Dynamic Island, the Home Screen
// widgets and the Lock Screen widgets. xtool builds this library product
// into PlugIns/TrainyWidgets.appex; see the `extensions:` entry in xtool.yml.
// The views they draw live in TrainyShared (WidgetViews.swift), so the app's
// Settings previews look exactly the same.

@main
struct TrainyWidgetBundle: WidgetBundle {
    init() {
        // 24 or 12-hour times, as picked in the app's Settings > Units and Time.
        SharedContainer.loadDisplayUnits()
        AppLocalization.install()
    }

    var body: some Widget {
        NextTrainWidget()
        MyTrainsWidget()
        ArrivalAccessoryWidget()
        PlatformAccessoryWidget()
        TrainLiveActivityWidget()
    }
}

// MARK: Timeline shared by every widget

struct TrainsEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?

    var current: WidgetTrain? { snapshot?.current(at: date) }
}

/// Reads what the app last wrote to the App Group container, and redraws
/// often enough for the countdowns to stay right.
struct TrainsProvider: TimelineProvider {
    func placeholder(in context: Context) -> TrainsEntry {
        TrainsEntry(date: Date(), snapshot: Self.example(Date()))
    }

    func getSnapshot(in context: Context, completion: @escaping (TrainsEntry) -> Void) {
        let now = Date()
        let saved = SharedContainer.readSnapshot()
        let useExample = context.isPreview && (saved?.current(at: now) == nil)
        completion(TrainsEntry(date: now, snapshot: useExample ? Self.example(now) : saved))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TrainsEntry>) -> Void) {
        // The app reloads timelines when Units and Time changes; pick it up.
        SharedContainer.loadDisplayUnits()
        AppLocalization.install()
        let now = Date()
        let snapshot = SharedContainer.readSnapshot()
        // Redraw every minute at first, and when a train should leave and arrive.
        var events: [Double] = []
        for train in snapshot?.trains ?? [] {
            events += [train.departure, train.state.destinationArrival, train.state.destinationArrival + 1801]
            if let next = train.state.nextStopArrival { events.append(next) }
        }
        let entries = WidgetSnapshot.timelineDates(from: now, events: events).map { TrainsEntry(date: $0, snapshot: snapshot) }
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60))))
    }

    /// Shown in the widget gallery before the app has written anything.
    static func example(_ now: Date) -> WidgetSnapshot {
        WidgetSnapshot(trains: [WidgetSample.running(now: now), WidgetSample.upcoming(now: now)], writtenAt: now.timeIntervalSince1970)
    }
}

/// The widgets' night navy, darker at the bottom.
struct WidgetBackground: View {
    var body: some View {
        LinearGradient(colors: [TrainyPalette.navy, TrainyPalette.deepNavy], startPoint: .top, endPoint: .bottom)
    }
}

extension WidgetTrain {
    var url: URL? { PushTripRef(trainNumber: info.trainNumber, date: info.date).url }
}
