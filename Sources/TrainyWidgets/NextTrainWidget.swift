import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

/// Home-screen widget: the saved train on its way now, or the next one to leave.
/// Reads what the app last wrote to the App Group container.
struct NextTrainWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.nextTrain, provider: NextTrainProvider()) { entry in
            NextTrainView(entry: entry)
                .containerBackground(for: .widget) {
                    LinearGradient(colors: [TrainyPalette.navy, TrainyPalette.deepNavy], startPoint: .top, endPoint: .bottom)
                }
        }
        .configurationDisplayName("Next train")
        .description("Your train on its way, or the next one you take.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct NextTrainEntry: TimelineEntry {
    let date: Date
    let train: WidgetTrain?
}

struct NextTrainProvider: TimelineProvider {
    func placeholder(in context: Context) -> NextTrainEntry {
        NextTrainEntry(date: Date(), train: Self.example)
    }

    func getSnapshot(in context: Context, completion: @escaping (NextTrainEntry) -> Void) {
        let now = Date()
        let train = SharedContainer.readSnapshot()?.current(at: now)
        completion(NextTrainEntry(date: now, train: train ?? (context.isPreview ? Self.example : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<NextTrainEntry>) -> Void) {
        // The app reloads timelines when Units and Time changes; pick it up.
        SharedContainer.loadDisplayUnits()
        let now = Date()
        let snapshot = SharedContainer.readSnapshot()
        // Redraw when the shown train should leave and arrive, so the widget
        // moves on even if the app isn't opened in between.
        var dates = [now]
        if let shown = snapshot?.current(at: now) {
            let horizon = now.addingTimeInterval(12 * 3600).timeIntervalSince1970
            for moment in [shown.departure, shown.state.destinationArrival, shown.state.destinationArrival + 1801]
            where moment > now.timeIntervalSince1970 && moment < horizon {
                dates.append(Date(timeIntervalSince1970: moment))
            }
        }
        let entries = dates.sorted().map { NextTrainEntry(date: $0, train: snapshot?.current(at: $0)) }
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60))))
    }

    /// Shown in the widget gallery before the app has written anything.
    static let example: WidgetTrain = {
        let now = Date().timeIntervalSince1970
        return WidgetTrain(
            info: TrainActivityAttributes(
                trainNumber: "12951", trainName: "Mumbai Rajdhani", date: IST.isoDay(Date()),
                fromCode: "MMCT", toCode: "NDLS", fromName: "Mumbai Central", toName: "New Delhi"
            ),
            departure: now - 3 * 3600,
            state: TrainLiveState(
                status: .running, delayMinutes: 0, nextStopName: "Ratlam Jn", nextStopArrival: now + 40 * 60,
                destinationArrival: now + 10 * 3600, platform: "3", progress: 0.38, updatedAt: now
            )
        )
    }()
}

struct NextTrainView: View {
    @Environment(\.widgetFamily) private var family
    let entry: NextTrainEntry

    var body: some View {
        Group {
            if let train = entry.train {
                let lines = TrainLines(info: train.info, state: train.state, departed: train.departure <= entry.date.timeIntervalSince1970)
                if family == .systemMedium {
                    medium(train, lines)
                } else {
                    small(train, lines)
                }
            } else {
                empty
            }
        }
        .foregroundStyle(.white)
        .widgetURL(entry.train.map { PushTripRef(trainNumber: $0.info.trainNumber, date: $0.info.date).url })
    }

    private func header(_ train: WidgetTrain) -> some View {
        HStack(spacing: 6) {
            TramBadge(size: 22)
            Text(train.info.trainNumber).font(.caption.weight(.bold).monospacedDigit())
            Spacer(minLength: 0)
        }
    }

    private func status(_ train: WidgetTrain) -> some View {
        Text(train.state.delayText)
            .font(.caption.weight(.semibold))
            .foregroundStyle(TrainyPalette.color(for: train.state))
            .lineLimit(1)
    }

    private func small(_ train: WidgetTrain, _ lines: TrainLines) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            header(train)
            Text(train.info.trainName).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
            Spacer(minLength: 0)
            Text("\(train.info.fromCode) to \(train.info.toCode)")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white.opacity(0.65))
            status(train)
            Text(lines.main).font(.subheadline.weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
            if lines.showsProgress { ProgressTrack(value: train.state.progress, height: 4) }
        }
    }

    private func medium(_ train: WidgetTrain, _ lines: TrainLines) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    header(train)
                    Text(train.info.trainName).font(.headline).lineLimit(1)
                    status(train)
                }
                Spacer(minLength: 8)
                if let platform = train.state.platform { PlatformLabel(number: platform, size: 30) }
            }
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 1) {
                Text(lines.caption).font(.caption).foregroundStyle(.white.opacity(0.65)).lineLimit(1)
                Text(lines.main).font(.subheadline.weight(.bold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            if lines.showsProgress { ProgressTrack(value: train.state.progress, height: 5) }
            HStack {
                Text(train.info.fromCode)
                Spacer()
                Text(lines.destination)
            }
            .font(.caption2.weight(.semibold).monospacedDigit())
            .foregroundStyle(.white.opacity(0.65))
        }
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 6) {
            TramBadge(size: 26)
            Spacer(minLength: 0)
            Text("No trains coming up").font(.headline).lineLimit(2)
            Text("Add one in Trainy and it shows here.").font(.caption).foregroundStyle(.white.opacity(0.65)).lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
