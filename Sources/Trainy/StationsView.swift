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

    var stations: [StationDelayDTO] {
        guard stats?.window == window.rawValue, stats?.region == region.rawValue else { return [] }
        return stats?.stations ?? []
    }

    func load(force: Bool = false) async {
        let key = "\(window.rawValue)|\(region.rawValue)"
        if !force, let cached = fetched[key], Date().timeIntervalSince(cached.at) < 120 {
            message = nil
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
            if !Task.isCancelled { message = AppStore.describe(error) }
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

struct StationsPanel: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var phase
    @Bindable var explorer: RailExplorer
    let onClose: () -> Void
    let onOpenTrain: (String) -> Void
    @FocusState private var searching: Bool
    @State private var request: UUID?
    @State private var prompt: FollowPrompt?
    private var center: StationsCenter { .shared }

    private var mine: Set<String> {
        Set(store.trips.filter { !$0.hasArrived && !$0.isSample }.flatMap { [$0.fromCode, $0.toCode] })
    }

    private var selection: String? { explorer.station?.code ?? explorer.selectedID }

    var body: some View {
        PanelScaffold {
            header
        } panel: {
            VStack(alignment: .leading, spacing: 10) {
                if let station = explorer.station {
                    if station.coordinate == nil {
                        Text("No map location available.").font(.footnote).foregroundStyle(.secondary)
                    }
                    StationBoardContent(code: station.code)
                } else if explorer.mode == .delays {
                    content
                } else if explorer.mode == .stations {
                    directoryList
                } else {
                    runningList
                }
            }
        }
        // Picking from an expanded list brings the map back into view.
        .id(selection ?? explorer.mode.rawValue)
        .onChange(of: explorer.mode) { request = nil }
        .onChange(of: explorer.query) { request = nil }
        .onChange(of: selection) { searching = false }
        .task { await explorer.prepare() }
        .task(id: "\(phase)-\(explorer.mode)-\(center.window)-\(center.region)") {
            guard phase == .active, explorer.mode != .stations else { return }
            while !Task.isCancelled {
                if explorer.mode == .delays { await center.load() }
                else { await explorer.refresh() }
                try? await Task.sleep(for: .seconds(60))
            }
        }
        .task(id: request) {
            if request != nil, canLookup, selection == nil { await explorer.find(explorer.query) }
        }
        .task(id: "\(phase)-\(explorer.selectedID ?? "")") {
            guard phase == .active, let id = explorer.selectedID,
                  let run = explorer.runs(store).first(where: { $0.id == id }) else { return }
            if explorer.lookup.map({ "\($0.number):\($0.date)" }) != id {
                await explorer.find(run.number, date: run.date)
            }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(90))
                if !Task.isCancelled { await explorer.find(run.number, date: run.date) }
            }
        }
        .followPrompt($prompt)
    }

    private var header: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                if selection != nil {
                    GlassIconButton(systemImage: "chevron.left", label: String(localized: "Back")) {
                        request = nil
                        explorer.clearSelection()
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    if let station = explorer.station {
                        Text(station.name).font(.title2.bold()).lineLimit(2)
                        Text("\(station.code) · Next 4 hours").font(.subheadline).foregroundStyle(.secondary)
                    } else if let id = explorer.selectedID {
                        Text("Train \(id.prefix(5))").font(.title2.bold())
                    } else {
                        Text(explorer.mode == .trains ? "Running now" : "Stations" as LocalizedStringKey).font(.title.bold())
                    }
                }
                Spacer(minLength: 0)
                if explorer.mode == .delays && selection == nil && !center.stations.isEmpty {
                    ShareLink(item: shareText) { CircleIcon(systemImage: "square.and.arrow.up") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Share")
                }
                GlassIconButton(systemImage: "xmark", label: String(localized: "Close"), action: onClose)
            }
            if selection == nil {
                Picker("View", selection: $explorer.mode) {
                    ForEach(RailExplorer.Mode.allCases, id: \.self) { mode in Text(mode.title).tag(mode) }
                }
                .pickerStyle(.segmented)
                if explorer.mode == .delays { filters } else { search }
            }
        }
    }

    private var search: some View {
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField(explorer.mode == .stations ? "Station name or code" : "Train name or number" as LocalizedStringKey, text: $explorer.query)
                .autocorrectionDisabled()
                .focused($searching)
                .submitLabel(.search)
                .onSubmit { if canLookup { lookup() } }
            if !explorer.query.isEmpty {
                Button { explorer.query = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                    .accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 44)
        .background(Color.cardFill, in: Capsule())
    }

    @ViewBuilder private var directoryList: some View {
        if explorer.directory == nil {
            LoadingRow(text: String(localized: "Loading stations…"))
        } else if explorer.matches.isEmpty {
            InlineMessage(text: String(localized: "No matching stations. Try another name or code."))
        } else {
            Text("\(explorer.matches.count) active stations · Tap a group to zoom")
                .font(.footnote).foregroundStyle(.secondary)
            LazyVStack(spacing: 0) {
                ForEach(explorer.matches) { station in
                    Button { explorer.station = station } label: {
                        HStack(spacing: 12) {
                            Text(station.code).font(.subheadline.bold()).foregroundStyle(Color.trainBlue)
                                .frame(width: 62, height: 34).background(Color.trainBlue.opacity(0.13), in: .rect(cornerRadius: 10))
                            Text(station.name).lineLimit(2)
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.secondary)
                        }
                        .frame(minHeight: 56)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Shows this station and its live board")
                }
            }
        }
    }

    private var canLookup: Bool {
        explorer.mode == .trains && explorer.query.count == 5 && explorer.query.allSatisfy(\.isNumber)
    }

    private func lookup() {
        searching = false
        request = UUID()
    }

    @ViewBuilder private var runningList: some View {
        let runs = explorer.runs(store)
        if let id = explorer.selectedID {
            if let run = runs.first(where: { $0.id == id }) {
                trainDetail(run)
            } else {
                InlineMessage(text: String(localized: "No recent position. Return to Running for other trains."))
            }
        } else {
            if !runs.isEmpty {
                HStack(spacing: 12) {
                    Text("\(runs.count) trains").bold()
                    Spacer(minLength: 0)
                    ForEach(["≤15m", "16–45m", ">45m"], id: \.self) { label in
                        HStack(spacing: 4) {
                            Circle().fill(label == "≤15m" ? Color.mint : label == ">45m" ? .pink : .trainYellow)
                                .frame(width: 8, height: 8)
                            Text(label)
                        }
                    }
                }.font(.caption).accessibilityLabel("\(runs.count) trains, colored by delay in minutes")
            }
            if canLookup {
                Button("Locate train \(explorer.query)", systemImage: "location.fill", action: lookup)
                    .buttonStyle(.glass).disabled(explorer.finding)
            }
            if explorer.finding || (explorer.loading && runs.isEmpty) {
                LoadingRow(text: String(localized: "Checking positions…"))
            } else if request != nil, let error = explorer.lookupError {
                Text(error).font(.subheadline).foregroundStyle(.secondary)
            }
            Text(explorer.networkError
                 ? "Network map unavailable. Showing recent positions on this phone."
                 : "Trains seen by Trainy in the past 20 minutes. Coverage varies." as LocalizedStringKey)
                .font(.footnote).foregroundStyle(.secondary)
            if runs.isEmpty && !explorer.loading && !explorer.finding {
                InlineMessage(text: String(localized: "No recent matches. Enter a 5-digit train number to locate a train."))
                RideButton()
            }
            LazyVStack(spacing: 8) {
                ForEach(runs) { run in
                    Button {
                        request = nil
                        explorer.selectedID = run.id
                    } label: {
                        HStack(spacing: 12) {
                            Text(run.number).font(.subheadline.bold().monospacedDigit()).foregroundStyle(run.mapColor)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(run.name).font(.headline).lineLimit(1)
                                Text(run.live.description ?? explorer.named(run.live.nextStationCode))
                                    .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                                reading(run)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 6).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func reading(_ run: RunningTrain) -> some View {
        let time = run.live.updatedAt.map(IST.time) ?? "–"
        return Text(run.live.estimated == false ? String(localized: "Reported · Reading at \(time)") : String(localized: "Estimated · Reading at \(time)"))
            .font(.caption.weight(.medium)).foregroundStyle(Color.trainBlue)
    }

    private func trainDetail(_ run: RunningTrain) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(run.name).font(.title2.bold()).lineLimit(2)
                Spacer()
                RideButton(title: "\(run.number) · \(run.name)", speed: run.live.speedKmh)
            }
            if let detail = run.live.description { Text(detail).foregroundStyle(.secondary) }
            reading(run)
            if let train = explorer.lookup, train.number == run.number, train.date == run.date {
                let trip = TripBuilder.trip(train: train, pnr: nil, now: explorer.now)
                VStack(spacing: 6) {
                    HStack {
                        Text(train.from.code)
                        Spacer()
                        Text("\(Int(trip.progress * 100))%").foregroundStyle(Color.trainBlue)
                        Spacer()
                        Text(train.to.code)
                    }.font(.caption.bold().monospacedDigit())
                    ProgressBar(value: trip.progress)
                }.accessibilityElement(children: .combine)
            }
            Card(spacing: 8) {
                Label("Next stop", systemImage: "arrow.up.right.circle").font(.subheadline).foregroundStyle(.secondary)
                Text(explorer.named(run.live.nextStationCode)).font(.headline)
                HStack {
                    if let speed = run.live.speedKmh { Text(Format.speed(kmh: speed)) }
                    Spacer()
                    if let delay = run.live.delayMinutes {
                        Text(delay > 0 ? String(localized: "\(Format.span(minutes: Int(delay))) late") : String(localized: "On time"))
                            .foregroundStyle(delay > 15 ? Color.orange : Color.green)
                    }
                }.font(.subheadline.bold())
            }
            if let trip = store.trips.first(where: { $0.number == run.number && $0.journeyDate == run.date }) {
                Button("Open in My Trains") { onOpenTrain(trip.id) }.buttonStyle(.glass)
            } else {
                Button("Follow in My Trains", systemImage: "plus") { prompt = FollowPrompt(run: run) }.buttonStyle(.glass)
            }
        }
    }

    private var filters: some View {
        @Bindable var center = center
        return HStack(spacing: 8) {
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
                    title: String(localized: "Nothing to show yet"),
                    message: String(localized: "Trainy reads the live boards of India's busiest stations through the day, so this fills in soon. Try Today, or another region.")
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
                    Button { open(station) } label: {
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
                    Button { open(station) } label: { StationStatsRow(station: station) }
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

    private func open(_ item: StationDelayDTO) {
        explorer.station = RailStation(code: item.code, name: item.name,
                                       coordinate: item.coordinate ?? explorer.directory?.byCode[item.code]?.coordinate)
    }

    private var shareText: String {
        let worst = center.stations.filter { $0.severity == .major }.prefix(3).map(\.name)
        if worst.isEmpty { return String(localized: "Indian Railways stations are running well right now, says Trainy.") }
        return String(localized: "Delays right now at \(worst.joined(separator: ", ")), says Trainy.")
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
                        header(String(localized: "ON TIME"))
                        header(String(localized: "AVG. DELAY"))
                        header(String(localized: "CANCELLED"))
                    }
                    row(station.departures, symbol: "arrow.up.right.circle.fill", label: String(localized: "Departures"))
                    row(station.arrivals, symbol: "arrow.down.right.circle.fill", label: String(localized: "Arrivals"))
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
