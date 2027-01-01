import SwiftUI
import TrainyCore

struct TicketView: View {
    @Environment(AppStore.self) private var store
    let trip: Trip

    var body: some View {
        SheetScaffold(title: String(localized: "Ticket"), subtitle: String(localized: "PNR \(trip.pnr)")) {
            Card(spacing: 12) {
                HStack {
                    Image(systemName: "tram.fill").font(.caption).foregroundStyle(Color.secondary)
                    Text("\(trip.number) · \(trip.name)").font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                    Spacer()
                    Pill(text: trip.chartPrepared ? String(localized: "Chart prepared") : String(localized: "Chart not prepared"), color: trip.chartPrepared ? Color.green : Color.orange)
                }
                HStack(alignment: .center) {
                    endpoint(code: trip.fromCode, name: trip.fromStation, time: "\(trip.depDay) \(trip.dep)", alignment: .leading)
                    Spacer()
                    VStack(spacing: 3) {
                        Image(systemName: "tram.fill").foregroundStyle(Color.trainBlue)
                        Text(trip.duration).font(.caption.weight(.semibold)).foregroundStyle(Color.secondary)
                        Text(trip.distance).font(.caption2).foregroundStyle(Color.secondary)
                    }
                    Spacer()
                    endpoint(code: trip.toCode, name: trip.toStation, time: "\(trip.arrDay) \(trip.arr)", alignment: .trailing)
                }
                Divider()
                Text(trip.seat.map { "\(trip.date) · \($0.className)" } ?? trip.date)
                    .font(.footnote)
                    .foregroundStyle(Color.secondary)
            }

            if let chance = trip.confirmChance {
                Card(spacing: 8) {
                    HStack {
                        Text("Confirmation chance").font(.headline)
                        Spacer()
                        Text("\(Int((chance * 100).rounded()))%").font(.title2.bold()).foregroundStyle(chance >= 0.6 ? Color.green : Color.orange)
                    }
                    ProgressBar(value: chance, color: chance >= 0.6 ? Color.green : Color.orange)
                    Text(chance >= 0.6 ? "Likely to confirm before the chart is prepared" : "May not confirm. Consider a backup" as LocalizedStringKey)
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
            }

            Card(padding: 0, spacing: 0) {
                ForEach(trip.passengers) { passenger in
                    HStack {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(passenger.name).font(.body)
                            Text(passenger.booked).font(.footnote).foregroundStyle(Color.secondary)
                        }
                        Spacer()
                        Pill(text: passenger.current, color: passenger.kind.color)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    if passenger.id != trip.passengers.last?.id {
                        Divider().padding(.leading, 16)
                    }
                }
            }

            HStack(spacing: 8) {
                Tile(label: String(localized: "Fare"), value: trip.fare)
                Tile(label: String(localized: "Boarding"), value: trip.fromCode)
                Tile(label: String(localized: "Platform"), value: trip.depPlatform)
            }

            Card {
                Toggle(isOn: Binding(get: { store.notifyChart }, set: { store.notifyChart = $0 })) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Status alerts").font(.body)
                        Text("Waitlist moves, chart, coach & berth").font(.footnote).foregroundStyle(Color.secondary)
                    }
                }
                .tint(Color.green)
            }
        }
    }

    private func endpoint(code: String, name: String, time: String, alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 1) {
            Text(code).font(.title.bold())
            Text(name).font(.footnote).foregroundStyle(Color.secondary).lineLimit(1)
            Text(time).font(.callout)
        }
    }
}
