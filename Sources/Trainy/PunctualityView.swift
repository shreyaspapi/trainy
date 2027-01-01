import SwiftUI
import TrainyCore

struct PunctualityView: View {
    @Environment(AppStore.self) private var store
    let trip: Trip
    @State private var data: Punctuality?
    @State private var message: String?
    @State private var isSample = false
    @State private var loading = true

    var body: some View {
        SheetScaffold(title: String(localized: "Punctuality"), subtitle: String(localized: "\(trip.number) \(trip.name) · Recent runs")) {
            if let data {
                content(data)
            } else if loading {
                LoadingRow(text: String(localized: "Loading delay history…"))
            } else {
                InlineMessage(text: message ?? String(localized: "No delay history for this train yet."), retry: { Task { await load() } })
            }
        }
        .task { await load() }
    }

    private func load() async {
        loading = true
        let result = await store.punctuality(number: trip.number)
        data = result.value
        message = result.message
        isSample = result.isSample
        loading = false
    }

    @ViewBuilder private func content(_ data: Punctuality) -> some View {
        let maxDelay = max(1, data.stations.map(\.minutes).max() ?? 1)
        let slowest = data.stations.max { $0.minutes < $1.minutes }

        if isSample {
            Text("Sample figures. Connect to the Trainy server for this train's real history.")
                .font(.footnote)
                .foregroundStyle(Color.secondary)
        }

        Card(spacing: 0) {
            Text("Average arrival delay at \(trip.toStation)")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("\(data.averageDelay)").font(.system(size: 48, weight: .bold))
                Text(data.averageDelay == 0 ? "min · on time" : "min late" as LocalizedStringKey).font(.title3).foregroundStyle(Color.secondary)
            }
        }

        HStack(spacing: 8) {
            Tile(label: String(localized: "On time"), value: data.onTimePercent.map { "\($0)%" } ?? "–")
            Tile(label: String(localized: "Runs shown"), value: "\(data.lastRuns.count)")
            Tile(label: String(localized: "Slowest stop"), value: slowest?.name ?? "–")
        }

        if !data.stations.isEmpty {
            Card(spacing: 9) {
                HStack {
                    Text("Average delay by station").font(.headline)
                    Spacer()
                    Text("on arrival").font(.subheadline).foregroundStyle(Color.secondary)
                }
                ForEach(data.stations, id: \.name) { item in
                    HStack(spacing: 10) {
                        Text(item.name).font(.subheadline).lineLimit(1).minimumScaleFactor(0.8).frame(width: 104, alignment: .leading)
                        GeometryReader { geo in
                            UnevenRoundedRectangle(bottomTrailingRadius: 4, topTrailingRadius: 4)
                                .fill(Color.trainBlue)
                                .frame(width: max(3, geo.size.width * CGFloat(item.minutes) / CGFloat(maxDelay)), height: 8)
                                .frame(maxHeight: .infinity, alignment: .center)
                        }
                        .frame(height: 18)
                        Text("\(item.minutes) min")
                            .font(.subheadline)
                            .foregroundStyle(Color.secondary)
                            .frame(width: 58, alignment: .trailing)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(item.name), \(item.minutes) minutes late on average")
                }
            }
        }

        if !data.lastRuns.isEmpty {
            Card {
                HStack {
                    Text("Last \(data.lastRuns.count) runs").font(.headline)
                    Spacer()
                    Text("minutes late at destination").font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.8)
                }
                HStack(spacing: 5) {
                    ForEach(Array(data.lastRuns.enumerated()), id: \.offset) { _, run in
                        VStack(spacing: 1) {
                            Text(run.delay).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                            Text(run.day).font(.caption2).foregroundStyle(Color.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 7)
                        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                }
            }
        }

        if data.disruptions.isEmpty {
            disruption(title: String(localized: "No disruptions reported"), detail: String(localized: "Cancellations and diversions show up here."), calm: true)
        } else {
            ForEach(Array(data.disruptions.enumerated()), id: \.offset) { _, item in
                disruption(title: item.title, detail: item.detail, calm: item.title.lowercased().hasPrefix("no "))
            }
        }
    }

    private func disruption(title: String, detail: String, calm: Bool) -> some View {
        Card {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: calm ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                    .font(.title2)
                    .foregroundStyle(calm ? Color.green : Color.orange)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.body)
                    Text(detail).font(.footnote).foregroundStyle(Color.secondary)
                }
            }
        }
    }
}
