import SwiftUI
import TrainyCore
import TrainyShared
import WidgetKit

/// Home Screen widget: the saved train on its way now, or the next one to leave.
struct NextTrainWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.nextTrain, provider: TrainsProvider()) { entry in
            NextTrainView(entry: entry)
                .containerBackground(for: .widget) { WidgetBackground() }
        }
        .configurationDisplayName("Next train")
        .description("Your train on its way, or the next one you take.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct NextTrainView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TrainsEntry

    var body: some View {
        Group {
            if let train = entry.current {
                let lines = train.lines(at: entry.date)
                if family == .systemMedium {
                    WidgetJourneyCard(lines: lines, codeSize: 30, spacing: 7)
                } else if lines.phase == .upcoming || lines.phase == .cancelled {
                    SmallNextTripWidgetView(train: train, now: entry.date)
                } else {
                    SmallLiveWidgetView(lines: lines)
                }
            } else {
                EmptyTrainsWidgetView()
            }
        }
        .widgetURL(entry.current?.url)
    }
}

/// Large Home Screen widget: every train in My Trains, the nearest one big.
struct MyTrainsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.myTrains, provider: TrainsProvider()) { entry in
            MyTrainsEntryView(entry: entry)
                .containerBackground(for: .widget) { WidgetBackground() }
        }
        .configurationDisplayName("My Trains")
        .description("The train on its way and the ones coming up.")
        .supportedFamilies([.systemLarge])
    }
}

struct MyTrainsEntryView: View {
    let entry: TrainsEntry

    var body: some View {
        if let snapshot = entry.snapshot, !snapshot.remaining(at: entry.date).isEmpty {
            MyTrainsWidgetView(
                current: snapshot.current(at: entry.date),
                later: snapshot.later(at: entry.date, limit: 2),
                count: snapshot.remaining(at: entry.date).count,
                updated: Date(timeIntervalSince1970: snapshot.writtenAt),
                now: entry.date
            )
            .widgetURL(entry.current?.url)
        } else {
            EmptyTrainsWidgetView()
        }
    }
}

// MARK: Lock Screen

/// Lock Screen widgets for the train on its way: a ring counting down to
/// your stop, a rectangle with the platform, and a line by the date.
struct ArrivalAccessoryWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.arrival, provider: TrainsProvider()) { entry in
            ArrivalAccessoryView(entry: entry)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName("Arrival")
        .description("How long until your train gets in, and on which platform.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct ArrivalAccessoryView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TrainsEntry

    var body: some View {
        if let train = entry.current {
            let lines = train.lines(at: entry.date)
            switch family {
            case .accessoryCircular:
                Gauge(value: lines.phase == .upcoming ? 0 : lines.progress) {
                    Image(systemName: "tram.fill")
                } currentValueLabel: {
                    VStack(spacing: -1) {
                        Text(lines.countdownTarget == nil ? lines.status : lines.countdown)
                            .font(.system(size: 15, weight: .bold).monospacedDigit())
                            .minimumScaleFactor(0.5)
                        Text(lines.phase == .upcoming ? train.info.fromCode : train.info.toCode)
                            .font(.system(size: 9, weight: .semibold))
                    }
                }
                .gaugeStyle(.accessoryCircularCapacity)
                .widgetAccentable()
                .widgetURL(train.url)
            case .accessoryInline:
                Text(inline(train, lines))
                    .widgetURL(train.url)
            default:
                VStack(alignment: .leading, spacing: 0) {
                    Text("\(train.info.trainNumber) · \(lines.status)")
                        .font(.caption.weight(.semibold))
                        .widgetAccentable()
                    Text(lines.phase == .upcoming
                         ? "\(train.info.fromName) \(IST.time(train.departureDate))"
                         : "\(train.info.toName) \(IST.time(train.state.destinationDate))")
                        .font(.headline)
                        .minimumScaleFactor(0.7)
                    Text(lines.platformLine).font(.caption).foregroundStyle(.secondary)
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(train.url)
            }
        } else {
            switch family {
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "tram.fill").font(.title3)
                }
            case .accessoryInline:
                Text("No trains coming up")
            default:
                VStack(alignment: .leading, spacing: 0) {
                    Text("Trainy").font(.caption.weight(.semibold)).widgetAccentable()
                    Text("No trains coming up").font(.headline)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    /// `NDLS 08:32 on time`, beside the date.
    private func inline(_ train: WidgetTrain, _ lines: WidgetLines) -> String {
        switch lines.phase {
        case .upcoming: return "\(train.info.fromCode) \(IST.time(train.departureDate)) \(lines.status.lowercased())"
        case .running: return "\(train.info.toCode) \(IST.time(train.state.destinationDate)) \(lines.status.lowercased())"
        case .arrived: return String(localized: "\(train.info.toCode) arrived")
        case .cancelled: return String(localized: "\(train.info.trainNumber) cancelled")
        }
    }
}

/// A round Lock Screen widget with just your platform: `PF 3`.
struct PlatformAccessoryWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WidgetKinds.platform, provider: TrainsProvider()) { entry in
            PlatformAccessoryView(entry: entry)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName("Platform")
        .description("Your platform: where you board before the train leaves, where you get off after.")
        .supportedFamilies([.accessoryCircular])
    }
}

struct PlatformAccessoryView: View {
    let entry: TrainsEntry

    var body: some View {
        let platform = entry.current.flatMap { $0.lines(at: entry.date).platform }
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: -2) {
                Text("PF").font(.system(size: 10, weight: .semibold))
                Text(platform ?? "–")
                    .font(.system(size: 24, weight: .bold).monospacedDigit())
                    .minimumScaleFactor(0.5)
                    .widgetAccentable()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(platform.map { String(localized: "Platform \($0)") } ?? String(localized: "No platform yet"))
        .widgetURL(entry.current?.url)
    }
}
