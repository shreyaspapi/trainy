import Observation
import SwiftUI
import TrainyCore

/// How stations are doing, from the Trainy server. Asked again when the
/// window or region changes, and at most every two minutes otherwise.
@MainActor @Observable
final class StationsCenter {
    static let shared = StationsCenter()

    var window: StatsWindow = .threeHours
    var region: StatsRegion = .all
    private(set) var stats: StationStatsDTO?
    private(set) var loading = false
    private(set) var message: String?

    @ObservationIgnored private var fetched: [String: (at: Date, stats: StationStatsDTO)] = [:]
    private var api: TrainyAPI { TrainyAPI(baseURL: AppConfig.server) }

    var stations: [StationDelayDTO] { stats?.stations ?? [] }

    func load(force: Bool = false) async {
        let key = "\(window.rawValue)|\(region.rawValue)"
        if !force, let cached = fetched[key], Date().timeIntervalSince(cached.at) < 120 {
            stats = cached.stats
            return
        }
        loading = true
        defer { loading = false }
        do {
            let result = try await api.stationStats(window: window, region: region)
            fetched[key] = (Date(), result)
            // Only show it if the choice hasn't changed while waiting.
            if key == "\(window.rawValue)|\(region.rawValue)" {
                stats = result
                message = nil
            }
        } catch {
            message = AppStore.describe(error)
        }
    }
}

extension StationSeverity {
    var color: Color {
        switch self {
        case .good: return Color.green
        case .minor: return Color.orange
        case .major: return Color.red
        }
    }
}

/// Stations: a panel over the map with how India's big stations are running,
/// For You first (stations on the user's trains), then the worst first.
struct StationsPanel: View {
    @Environment(AppStore.self) private var store
    let onClose: () -> Void
    /// The station whose live board is open.
    @State private var board: StationDelayDTO?

    private var center: StationsCenter { .shared }

    /// Stations on the user's upcoming trains.
    private var mine: Set<String> {
        Set(store.trips.filter { !$0.hasArrived && !$0.isSample }.flatMap { [$0.fromCode, $0.toCode] })
    }

    var body: some View {
        PanelScaffold(startExpanded: false) {
            // Pinned, so the window and region stay in reach while the list scrolls.
            header
        } panel: {
            // One stack: the scaffold pads each child it is given, so loose
            // rows would each get the bottom padding meant for the list.
            VStack(alignment: .leading, spacing: 8) {
                content
            }
            .padding(.top, 4)
        }
        .task(id: "\(center.window.rawValue)|\(center.region.rawValue)") { await center.load() }
        .sheet(item: $board) { station in
            StationBoardView(code: station.code, name: station.name)
        }
    }

    private var header: some View {
        @Bindable var center = center
        return VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    Text("Stations").font(.largeTitle.bold())
                    Spacer()
                    ShareLink(item: shareText) { CircleIcon(systemImage: "square.and.arrow.up") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Share")
                    GlassIconButton(systemImage: "xmark", label: "Close", action: onClose)
                }

                HStack(spacing: 8) {
                    Menu {
                        Picker("When", selection: $center.window) {
                            ForEach(StatsWindow.allCases) { window in
                                Text("\(window.title) · \(window.detail)").tag(window)
                            }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(center.window.title).font(.subheadline.weight(.semibold))
                            Image(systemName: "chevron.down").font(.caption.weight(.bold))
                        }
                        .foregroundStyle(Color.primary)
                        .frame(height: 44)
                        .contentShape(Rectangle())
                    }
                    Divider().frame(height: 22)
                    ScrollView(.horizontal) {
                        HStack(spacing: 4) {
                            ForEach(StatsRegion.allCases) { region in
                                Button { withAnimation(.snappy) { center.region = region } } label: {
                                    Text(region.title)
                                        .font(.subheadline.weight(center.region == region ? .semibold : .regular))
                                        .foregroundStyle(center.region == region ? Color.primary : Color.secondary)
                                        .padding(.horizontal, 14)
                                        .frame(height: 38)
                                        .background(center.region == region ? Color.white.opacity(0.14) : Color.clear, in: Capsule())
                                        // Drawn 38pt tall, touched across 44.
                                        .frame(height: 44)
                                        .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(center.region == region ? .isSelected : [])
                            }
                        }
                    }
                    .scrollIndicators(.hidden)
                }
        }
    }

    @ViewBuilder private var content: some View {
        let stations = center.stations
        let forYou = stations.filter { mine.contains($0.code) }
        if let message = center.message, stations.isEmpty {
            InlineMessage(text: message, retry: { Task { await center.load(force: true) } })
        } else if stations.isEmpty {
            if center.loading {
                ProgressView().frame(maxWidth: .infinity).padding(.vertical, 30)
            } else {
                EmptyState(
                    systemImage: "building.columns",
                    title: "Nothing to show yet",
                    message: "Trainy reads the live boards of India's busiest stations through the day, so this fills in soon. Try Today, or another region."
                )
            }
        } else {
            if !forYou.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    Text("For You").font(.headline)
                    Text("Stations on your trains").font(.footnote).foregroundStyle(Color.secondary)
                }
                .padding(.top, 4)
                ForEach(forYou) { station in
                    Button { board = station } label: {
                        HStack(spacing: 8) {
                            Circle().fill(station.severity.color).frame(width: 8, height: 8)
                            Text(station.code).font(.subheadline.weight(.bold))
                            Text(station.name).font(.subheadline).lineLimit(1)
                            Spacer(minLength: 6)
                            if let onTime = station.onTimePercent {
                                Text("\(onTime)% on time").font(.subheadline.weight(.semibold)).foregroundStyle(station.severity.color)
                            }
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Opens the live board")
                }
            }
            ForEach(StationBoardSummary.groups(stations, mine: mine), id: \.title) { group in
                Text(group.title).font(.headline).padding(.top, 10)
                ForEach(group.stations) { station in
                    Button { board = station } label: { StationStatsRow(station: station) }
                        .buttonStyle(.plain)
                        .accessibilityHint("Opens the live board")
                    if station.id != group.stations.last?.id { Divider().padding(.leading, 68) }
                }
            }
            Text("From the live boards of India's busiest stations and the trains Trainy follows, so smaller stations may be missing. On time means within 15 minutes.")
                .font(.footnote)
                .foregroundStyle(Color.secondary)
                .padding(.top, 8)
        }
    }

    private var shareText: String {
        let worst = center.stations.filter { $0.severity == .major }.prefix(3).map(\.name)
        if worst.isEmpty { return "Indian Railways stations are running well right now, says Trainy." }
        return "Delays right now at \(worst.joined(separator: ", ")), says Trainy."
    }
}

struct StationStatsRow: View {
    let station: StationDelayDTO

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 6) {
                Circle()
                    .fill(station.severity.color)
                    .frame(width: 14, height: 14)
                    .frame(width: 40, height: 40)
                    .background(station.severity.color.opacity(0.25), in: Circle())
                Text(station.code).font(.caption).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.7)
            }
            .frame(width: 54)
            VStack(alignment: .leading, spacing: 6) {
                Text(station.name).font(.title3.weight(.semibold)).lineLimit(1)
                Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 2) {
                    GridRow {
                        header("ON TIME")
                        header("AVG. DELAY")
                        header("CANCELLED")
                    }
                    row(station.departures, symbol: "arrow.up.right.circle.fill", label: "Departures")
                    row(station.arrivals, symbol: "arrow.down.right.circle.fill", label: "Arrivals")
                }
            }
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func header(_ text: String) -> some View {
        Text(text).font(.caption2.weight(.semibold)).foregroundStyle(Color.secondary)
    }

    @ViewBuilder private func row(_ summary: DelaySummaryDTO?, symbol: String, label: String) -> some View {
        if let summary {
            GridRow {
                HStack(spacing: 4) {
                    Image(systemName: symbol).font(.caption).accessibilityLabel(label)
                    Text("\(summary.onTimePercent)%")
                }
                Text(StationBoardSummary.delay(summary.averageDelayMinutes))
                Text("\(summary.cancelledPercent)%")
            }
            .font(.subheadline)
        }
    }
}
