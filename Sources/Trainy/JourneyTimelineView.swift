import SwiftUI
import TrainyCore

struct JourneyTimelineView: View {
    let trip: Trip
    @State private var section = 0
    /// Indexes of the stops whose stations without a stop are shown in full.
    @State private var openGroups: Set<Int> = []

    var body: some View {
        SheetScaffold(title: String(localized: "Journey"), subtitle: "\(trip.number) · \(trip.name)") {
            Picker("Section", selection: $section) {
                Text("Timeline").tag(0)
                Text("Coaches").tag(1)
                Text("Details").tag(2)
            }
            .pickerStyle(.segmented)

            switch section {
            case 0: timeline
            case 1: coaches
            default: details
            }
        }
    }

    private var timeline: some View {
        VStack(spacing: 0) {
            ForEach(Array(trip.stops.enumerated()), id: \.element.id) { index, stop in
                StopRow(stop: stop, isFirst: index == 0, isLast: index == trip.stops.count - 1)
                let onThisLeg = trip.isLive && stop.state == .departed && index + 1 < trip.stops.count && trip.stops[index + 1].state == .next
                let rows = Passing.rows(for: stop.passing, expanded: openGroups.contains(index), showsLive: onThisLeg)
                ForEach(rows, id: \.self) { row in
                    switch row {
                    case .toggle(let count, let expanded):
                        PassingToggleRow(count: count, expanded: expanded, done: stop.state == .departed) {
                            withAnimation(.snappy) {
                                if expanded { openGroups.remove(index) } else { openGroups.insert(index) }
                            }
                        }
                    case .station(let at, let highlighted):
                        PassingStationRow(station: stop.passing[at], highlighted: highlighted)
                    case .livePosition:
                        LivePositionRow(text: trip.speed == "–" ? trip.liveText : "\(trip.liveText) · \(trip.speed)")
                    }
                }
            }
        }
        .padding(.top, 6)
    }

    private var coaches: some View {
        VStack(alignment: .leading, spacing: 14) {
            Card {
                Text("Coach order").font(.headline)
                if trip.formation.isEmpty {
                    Text("The coach order for this train is not available yet.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                } else {
                    CoachStrip(formation: trip.formation, highlight: trip.seat?.coach)
                }
                Text("Engine at the front. Order is the same at every station unless the train reverses.")
                    .font(.footnote)
                    .foregroundStyle(Color.secondary)
            }
            if let seat = trip.seat {
                HStack(spacing: 8) {
                    Tile(label: String(localized: "Coach"), value: seat.coach)
                    Tile(label: String(localized: "Berth"), value: "\(seat.berth)")
                    Tile(label: String(localized: "Class"), value: seat.className)
                }
            }
        }
    }

    private var details: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                Tile(label: String(localized: "Distance"), value: trip.distance)
                Tile(label: String(localized: "Duration"), value: trip.duration)
            }
            HStack(spacing: 8) {
                Tile(label: String(localized: "Stops"), value: "\(trip.stops.count)")
                Tile(label: String(localized: "Coaches"), value: trip.formation.isEmpty ? "–" : "\(trip.coaches.count)")
            }
            HStack(spacing: 8) {
                Tile(label: String(localized: "Departs"), value: "\(trip.fromCode) \(trip.dep)")
                Tile(label: String(localized: "Arrives"), value: "\(trip.toCode) \(trip.arr)")
            }
        }
    }
}

struct StopRow: View {
    let stop: Stop
    let isFirst: Bool
    let isLast: Bool

    private var done: Bool { stop.state == .departed }
    // Both grow with the text size, so big text isn't cut off.
    @ScaledMetric(relativeTo: .callout) private var timeColumn: CGFloat = 62
    @ScaledMetric(relativeTo: .body) private var height: CGFloat = 62

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .trailing, spacing: 1) {
                // "12:25 am" when 12-hour times are picked: shrink rather than cut.
                Text(stop.time).font(.callout.monospacedDigit()).foregroundStyle(done ? Color.secondary : Color.primary)
                    .lineLimit(1).minimumScaleFactor(0.7)
                Text(stop.delay).font(.caption).foregroundStyle(stop.delayKind.color).lineLimit(1).minimumScaleFactor(0.7)
            }
            .frame(width: timeColumn, alignment: .trailing)

            rail

            VStack(alignment: .leading, spacing: 1) {
                Text(stop.name).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
                Text("\(stop.code) · Platform \(stop.platform) · \(Format.km(stop.km))")
                    .font(.footnote)
                    .foregroundStyle(Color.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            Spacer(minLength: 4)
            Text(stop.eta).font(.footnote).foregroundStyle(Color.secondary)
        }
        .frame(height: height, alignment: .top)
    }

    private var rail: some View {
        ZStack(alignment: .top) {
            VStack(spacing: 0) {
                Rectangle()
                    .fill(isFirst ? Color.clear : (done ? Color.trainBlue : Color.white.opacity(0.3)))
                    .frame(width: 2, height: 11)
                Rectangle()
                    .fill(isLast ? Color.clear : (done ? Color.trainBlue : Color.white.opacity(0.3)))
                    .frame(width: 2)
            }
            dot.padding(.top, 5)
        }
        .frame(width: 20, height: height)
    }

    @ViewBuilder private var dot: some View {
        switch stop.state {
        case .departed:
            Circle().fill(Color.trainBlue).frame(width: 12, height: 12)
        case .next:
            Circle().fill(Color.trainYellow).frame(width: 12, height: 12)
        case .upcoming:
            Circle()
                .fill(Color(hex: 0x1C1C1E))
                .frame(width: 12, height: 12)
                .overlay(Circle().strokeBorder(Color.white.opacity(0.55), lineWidth: 2))
        }
    }
}

/// "12 stations without a stop", between two stops. Tapping it lists them.
struct PassingToggleRow: View {
    let count: Int
    let expanded: Bool
    /// True when the train has left the stop above, so this part of the line is covered.
    let done: Bool
    let action: () -> Void
    @ScaledMetric(relativeTo: .callout) private var timeColumn: CGFloat = 62
    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = 30

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Color.clear.frame(width: timeColumn, height: height)
                Rectangle()
                    .fill(done ? Color.trainBlue : Color.white.opacity(0.3))
                    .frame(width: 2)
                    .frame(width: 20, height: height)
                HStack(spacing: 4) {
                    Text(Passing.summary(count: count))
                    Image(systemName: "chevron.down")
                        .font(.caption2.weight(.bold))
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                .font(.footnote)
                .foregroundStyle(Color.secondary)
                Spacer()
            }
            .frame(height: height)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Passing.summary(count: count))
        .accessibilityHint(expanded ? "Hides these stations" : "Shows these stations" as LocalizedStringKey)
    }
}

/// A station the train runs through without stopping: smaller and quieter than a stop.
/// The next one is highlighted while the train is on its way to it.
struct PassingStationRow: View {
    let station: PassingStation
    let highlighted: Bool

    private var done: Bool { station.state == .passed }
    @ScaledMetric(relativeTo: .callout) private var timeColumn: CGFloat = 62
    @ScaledMetric(relativeTo: .subheadline) private var plainHeight: CGFloat = 30
    @ScaledMetric(relativeTo: .subheadline) private var highlightedHeight: CGFloat = 40

    var body: some View {
        HStack(spacing: 10) {
            Text(station.time)
                .font(.caption.monospacedDigit())
                .foregroundStyle(highlighted ? Color.primary : Color.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(width: timeColumn, alignment: .trailing)
            ZStack {
                Rectangle().fill(done ? Color.trainBlue : Color.white.opacity(0.3)).frame(width: 2)
                if highlighted {
                    Circle().fill(Color.trainYellow).frame(width: 9, height: 9)
                } else {
                    Circle().fill(done ? Color.trainBlue : Color.white.opacity(0.45)).frame(width: 6, height: 6)
                }
            }
            .frame(width: 20, height: highlighted ? highlightedHeight : plainHeight)
            VStack(alignment: .leading, spacing: 0) {
                Text(station.name)
                    .font(highlighted ? .subheadline.weight(.semibold) : .subheadline)
                    .foregroundStyle(highlighted ? Color.trainYellow : Color.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if highlighted {
                    Text("Next station · no stop").font(.caption).foregroundStyle(Color.secondary)
                }
            }
            Spacer(minLength: 4)
            Text(done ? "Passed" : "Passes" as LocalizedStringKey)
                .font(.caption2)
                .foregroundStyle(Color.secondary)
        }
        .frame(height: highlighted ? highlightedHeight : plainHeight)
        .accessibilityElement(children: .combine)
    }
}

struct LivePositionRow: View {
    let text: String
    @ScaledMetric(relativeTo: .callout) private var timeColumn: CGFloat = 62
    @ScaledMetric(relativeTo: .subheadline) private var height: CGFloat = 46

    var body: some View {
        HStack(spacing: 10) {
            Color.clear.frame(width: timeColumn, height: height)
            ZStack {
                VStack(spacing: 0) {
                    Rectangle().fill(Color.trainBlue).frame(width: 2)
                    Rectangle().fill(Color.white.opacity(0.3)).frame(width: 2)
                }
                Image(systemName: "tram.fill")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(Color.onYellow)
                    .frame(width: 24, height: 24)
                    .background(Color.trainYellow, in: Circle())
            }
            .frame(width: 20, height: height)
            VStack(alignment: .leading, spacing: 0) {
                Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(Color.trainYellow).lineLimit(1).minimumScaleFactor(0.8)
                Text("Live position").font(.caption).foregroundStyle(Color.secondary)
            }
            Spacer()
        }
        .frame(height: height)
    }
}

/// The class a coach code stands for, as Indian Railways letters them:
/// H first AC, A second AC, B third AC, M AC economy, S sleeper, C chair car,
/// E executive chair, D second sitting, G Garib Rath (3-tier AC), GS general.
func coachClass(_ code: String) -> String {
    let code = code.uppercased()
    switch code {
    case "ENG", "LOCO": return String(localized: "Loco")
    case "PC", "WCB": return String(localized: "Pantry")
    case "LPR", "EOG": return String(localized: "Power")
    case "VP", "VPH": return String(localized: "Parcel")
    case "SLR", "SLRD", "LSLRD": return String(localized: "Guard")
    case "GEN", "UR": return String(localized: "Gen")
    default: break
    }
    // Whole codes above, then the class letter the number follows.
    if code.hasPrefix("GS") || code.hasPrefix("UR") { return String(localized: "Gen") }
    if code.hasPrefix("HA") { return "1A/2A" }
    if code.hasPrefix("HB") { return "1A/3A" }
    if code.hasPrefix("AB") { return "2A/3A" }
    if code.hasPrefix("H") { return "1A" }
    if code.hasPrefix("A") { return "2A" }
    if code.hasPrefix("B") { return "3A" }
    if code.hasPrefix("M") { return "3E" }
    if code.hasPrefix("G") { return "3A" }
    if code.hasPrefix("S") { return "SL" }
    if code.hasPrefix("C") { return "CC" }
    if code.hasPrefix("E") { return "EC" }
    if code.hasPrefix("D") { return "2S" }
    return ""
}

/// The whole train at a glance, plus a scrollable close-up centred on your coach.
struct CoachStrip: View {
    let formation: [String]
    let highlight: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 2) {
                ForEach(Array(formation.enumerated()), id: \.offset) { index, code in
                    RoundedRectangle(cornerRadius: 2)
                        .fill(code == highlight ? Color.accentBlue : (index == 0 ? Color.trainYellow : Color.white.opacity(0.2)))
                        .frame(height: code == highlight ? 14 : 8)
                }
            }
            .frame(height: 14)
            HStack {
                Text("Engine · front")
                Spacer()
                Text("Rear")
            }
            .font(.caption2)
            .foregroundStyle(Color.secondary)

            ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    HStack(spacing: 4) {
                        ForEach(Array(formation.enumerated()), id: \.offset) { index, code in
                            let mine = code == highlight
                            VStack(spacing: 0) {
                                Text(code).font(.subheadline.weight(.semibold))
                                Text(mine ? String(localized: "You") : coachClass(code))
                                    .font(.caption2)
                                    .foregroundStyle(mine ? Color.white : Color.secondary)
                            }
                            .frame(width: 46, height: 52)
                            .background(mine ? Color.accentBlue : Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            .id(index)
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .onAppear {
                    if let highlight, let index = formation.firstIndex(of: highlight) {
                        proxy.scrollTo(index, anchor: .center)
                    }
                }
            }
        }
    }
}
