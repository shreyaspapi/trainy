import SwiftUI
import TrainyCore

/// Platform number, where to stand, and the berth inside its bay.
struct BoardingView: View {
    let trip: Trip

    private var arriving: Bool { trip.isLive }
    private var station: String { arriving ? trip.toStation : trip.fromStation }
    private var platform: String { arriving ? trip.arrPlatform : trip.depPlatform }

    var body: some View {
        SheetScaffold(title: arriving ? "Arriving" : "Boarding", subtitle: "\(trip.number) \(trip.name) · \(station)") {
            Card {
                HStack(spacing: 16) {
                    PlatformHero(number: platform)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(trip.headline).font(.title3.weight(.semibold))
                        Text("\(arriving ? trip.arr : trip.dep) · \(arriving ? trip.statusValue : "Scheduled")")
                            .font(.callout)
                            .foregroundStyle(arriving ? trip.statusKind.color : Color.secondary)
                        Text(platform == "–" ? "Platform not announced yet" : "\(station) · Platform \(platform)").font(.footnote).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.8)
                    }
                }
            }

            Card {
                HStack {
                    Text("Where to stand").font(.headline)
                    Spacer()
                    if let seat = trip.seat, let index = trip.formation.firstIndex(of: seat.coach) {
                        Text("Coach \(index + 1) of \(trip.formation.count) from engine")
                            .font(.subheadline)
                            .foregroundStyle(Color.secondary)
                    }
                }
                if trip.formation.isEmpty {
                    Text("The coach order for this train is not available yet.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                } else {
                    CoachStrip(formation: trip.formation, highlight: trip.seat?.coach)
                }
            }

            if let seat = trip.seat {
                HStack(spacing: 8) {
                    Tile(label: "Coach", value: seat.coach)
                    Tile(label: "Berth", value: "\(seat.berth)")
                    Tile(label: "Class", value: seat.className)
                }
                Card {
                    HStack {
                        Text("Your bay").font(.headline)
                        Spacer()
                        Text("Berth \(seat.berth) · \(seat.berthType)")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color.accentBlue)
                    }
                    BayView(seat: seat)
                }
            } else {
                Card {
                    Text("Seat not assigned yet").font(.headline)
                    Text("Your coach and berth appear here once the ticket is confirmed or the chart is prepared.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            }

            Text("Platforms can change. Trainy adds an alert when yours does.")
                .font(.footnote)
                .foregroundStyle(Color.secondary)
        }
    }
}

struct BayView: View {
    let seat: Seat

    private var columns: [[(number: Int, type: String)]] {
        if seat.classCode == "3A" || seat.classCode == "SL" {
            let base = ((seat.berth - 1) / 8) * 8
            return [
                [(base + 3, "Upper"), (base + 2, "Middle"), (base + 1, "Lower")],
                [(base + 6, "Upper"), (base + 5, "Middle"), (base + 4, "Lower")],
                [(base + 8, "Side U"), (base + 7, "Side L")],
            ]
        }
        let base = ((seat.berth - 1) / 6) * 6
        return [
            [(base + 2, "Upper"), (base + 1, "Lower")],
            [(base + 4, "Upper"), (base + 3, "Lower")],
            [(base + 6, "Side U"), (base + 5, "Side L")],
        ]
    }

    var body: some View {
        let cols = columns
        HStack(alignment: .top, spacing: 6) {
            ForEach(0..<cols.count, id: \.self) { c in
                VStack(spacing: 6) {
                    ForEach(0..<cols[c].count, id: \.self) { r in
                        cell(cols[c][r].number, cols[c][r].type)
                    }
                }
            }
        }
    }

    private func cell(_ number: Int, _ type: String) -> some View {
        let mine = number == seat.berth
        return HStack {
            Text("\(number)").font(.subheadline.weight(.semibold))
            Spacer(minLength: 2)
            Text(type)
                .font(.caption)
                .foregroundStyle(mine ? Color.white : Color.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(mine ? Color.accentBlue : Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}
