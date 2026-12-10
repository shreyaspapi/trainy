import SwiftUI
import TrainyCore

struct JourneyTimelineView: View {
    let trip: Trip
    @State private var section = 0

    var body: some View {
        SheetScaffold(title: "Journey", subtitle: "\(trip.number) · \(trip.name)") {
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
                if trip.isLive, stop.state == .departed, index + 1 < trip.stops.count, trip.stops[index + 1].state == .next {
                    LivePositionRow(text: trip.speed == "–" ? trip.liveText : "\(trip.liveText) · \(trip.speed)")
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
                    Tile(label: "Coach", value: seat.coach)
                    Tile(label: "Berth", value: "\(seat.berth)")
                    Tile(label: "Class", value: seat.className)
                }
            }
        }
    }

    private var details: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                Tile(label: "Distance", value: trip.distance)
                Tile(label: "Duration", value: trip.duration)
            }
            HStack(spacing: 8) {
                Tile(label: "Stops", value: "\(trip.stops.count)")
                Tile(label: "Coaches", value: trip.formation.isEmpty ? "–" : "\(trip.formation.filter { $0 != "ENG" }.count)")
            }
            HStack(spacing: 8) {
                Tile(label: "Departs", value: "\(trip.fromCode) \(trip.dep)")
                Tile(label: "Arrives", value: "\(trip.toCode) \(trip.arr)")
            }
        }
    }
}

struct StopRow: View {
    let stop: Stop
    let isFirst: Bool
    let isLast: Bool

    private var done: Bool { stop.state == .departed }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .trailing, spacing: 1) {
                Text(stop.time).font(.callout.monospacedDigit()).foregroundStyle(done ? Color.secondary : Color.primary)
                Text(stop.delay).font(.caption).foregroundStyle(stop.delayKind.color).lineLimit(1).minimumScaleFactor(0.7)
            }
            .frame(width: 62, alignment: .trailing)

            rail

            VStack(alignment: .leading, spacing: 1) {
                Text(stop.name).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
                Text("\(stop.code) · Platform \(stop.platform) · \(stop.km) km")
                    .font(.footnote)
                    .foregroundStyle(Color.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            Spacer(minLength: 4)
            Text(stop.eta).font(.footnote).foregroundStyle(Color.secondary)
        }
        .frame(height: 62, alignment: .top)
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
        .frame(width: 20, height: 62)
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

struct LivePositionRow: View {
    let text: String

    var body: some View {
        HStack(spacing: 10) {
            Color.clear.frame(width: 62, height: 46)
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
            .frame(width: 20, height: 46)
            VStack(alignment: .leading, spacing: 0) {
                Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(Color.trainYellow).lineLimit(1).minimumScaleFactor(0.8)
                Text("Live position").font(.caption).foregroundStyle(Color.secondary)
            }
            Spacer()
        }
        .frame(height: 46)
    }
}

func coachClass(_ code: String) -> String {
    if code == "ENG" { return "Loco" }
    if code == "PC" { return "Pantry" }
    if code == "LPR" || code == "EOG" { return "Power" }
    if code == "VP" { return "Parcel" }
    if code == "SLR" { return "Guard" }
    if code.hasPrefix("GS") { return "Gen" }
    if code.hasPrefix("B") { return "3A" }
    if code.hasPrefix("AE") || code.hasPrefix("A") { return "2A" }
    if code.hasPrefix("H") { return "1A" }
    if code.hasPrefix("S") { return "SL" }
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
                                Text(mine ? "You" : coachClass(code))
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
