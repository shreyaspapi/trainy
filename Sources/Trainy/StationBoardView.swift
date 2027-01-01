import SwiftUI
import TrainyCore

struct StationBoardView: View {
    let code: String
    var name: String?

    var body: some View {
        SheetScaffold(title: name ?? SampleData.stationName(code), subtitle: String(localized: "\(code) · Live board · Next 4 hours")) {
            StationBoardContent(code: code)
        }
    }
}

/// Departures and arrivals at one station. Tapping a train offers to follow it.
struct StationBoardContent: View {
    @Environment(AppStore.self) private var store
    let code: String
    @State private var mode = 0
    @State private var rows: [BoardRow] = []
    @State private var message: String?
    @State private var isSample = false
    @State private var loading = true
    @State private var prompt: FollowPrompt?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Picker("Board", selection: $mode) {
                Text("Departures").tag(0)
                Text("Arrivals").tag(1)
                Text("All").tag(2)
            }
            .pickerStyle(.segmented)

            if loading && rows.isEmpty {
                LoadingRow(text: String(localized: "Loading the board…"))
            } else if rows.isEmpty {
                InlineMessage(text: message ?? String(localized: "No trains to show."), retry: { Task { await load() } })
            } else {
                if isSample {
                    Text("Sample board. Connect to the Trainy server for the live one.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
                VStack(spacing: 0) {
                    ForEach(rows) { row in
                        Button { prompt = FollowPrompt(row: row) } label: { BoardRowView(row: row) }
                            .buttonStyle(.plain)
                        if row.id != rows.last?.id {
                            Divider().padding(.leading, 72)
                        }
                    }
                }
            }
        }
        .task(id: "\(code)-\(mode)") { await load() }
        .followPrompt($prompt)
    }

    private func load() async {
        loading = true
        var combined: [BoardRow] = []
        var note: String?
        var sample = false
        for arrivals in (mode == 2 ? [false, true] : [mode == 1]) {
            let result = await store.board(station: code, arrivals: arrivals)
            combined += result.value
            note = note ?? result.message
            sample = sample || result.isSample
        }
        // Another station or tab was picked meanwhile; its own load fills the list.
        guard !Task.isCancelled else { return }
        // By when they are due, not by the clock text: a 4-hour window can
        // cross midnight, where "00:15" would sort before "22:45".
        if mode == 2 { combined.sort { ($0.scheduledTime ?? .distantPast) < ($1.scheduledTime ?? .distantPast) } }
        rows = combined
        message = combined.isEmpty ? note : nil
        isSample = sample
        loading = false
    }
}

// MARK: - Following a train from a list

/// A train picked from a board or from search results, waiting for the
/// user to confirm that it should be added to My Trains.
struct FollowPrompt {
    let number: String
    let name: String
    let detail: String
    /// The day the train starts its journey; nil means the run that is on
    /// the way now (a train on a board may have set off yesterday).
    var date: Date?
    /// Title of the confirm button; nil when the train cannot be followed.
    var action: String? = String(localized: "Follow in My Trains")

    init(run: RunningTrain) {
        number = run.number
        name = run.name
        detail = run.live.description ?? run.date
        date = IST.date(isoDay: run.date)
    }

    init(row: BoardRow) {
        number = row.number
        name = row.name
        detail = "\(row.time) · \(row.place) · \(row.status)"
        if row.cancelled { action = nil }
    }

    init(result: TrainResult, date: Date, dayTitle: String) {
        number = result.number
        name = result.name
        detail = "\(result.times) · \(result.duration)"
        // A train reaching the station on day 2 started the day before:
        // follow that run, not the one starting on the picked day.
        self.date = result.startDate.flatMap(IST.date(isoDay:)) ?? date
        action = String(localized: "Follow on \(dayTitle)")
    }
}

extension View {
    /// Asks in the middle of the screen whether to follow the train, then
    /// says what happened, so neither can end up scrolled out of view.
    func followPrompt(_ prompt: Binding<FollowPrompt?>) -> some View {
        modifier(FollowPromptModifier(prompt: prompt))
    }
}

private struct FollowPromptModifier: ViewModifier {
    @Environment(AppStore.self) private var store
    @Binding var prompt: FollowPrompt?
    @State private var outcome: Outcome?
    @State private var added = 0

    private struct Outcome {
        let title: String
        let text: String
    }

    func body(content: Content) -> some View {
        content
            .alert(
                prompt.map { "\($0.number) \($0.name)" } ?? "",
                isPresented: Binding(get: { prompt != nil }, set: { if !$0 { prompt = nil } }),
                presenting: prompt
            ) { item in
                if let action = item.action {
                    Button(action) { Task { await follow(item) } }
                }
                Button("Close", role: .cancel) {}
            } message: { item in
                Text(item.detail)
            }
            .alert(
                outcome?.title ?? "",
                isPresented: Binding(get: { outcome != nil }, set: { if !$0 { outcome = nil } }),
                presenting: outcome
            ) { _ in
                Button("OK", role: .cancel) {}
            } message: { item in
                Text(item.text)
            }
            .sensoryFeedback(.success, trigger: added)
    }

    private func follow(_ item: FollowPrompt) async {
        let result: Outcome
        do {
            let pending = try await store.find(train: item.number, date: item.date)
            if store.isFollowing(pending) {
                result = Outcome(title: String(localized: "Already in My Trains"), text: String(localized: "You are already following \(item.name)."))
            } else {
                store.add(pending)
                added += 1
                result = Outcome(title: String(localized: "Added to My Trains"), text: String(localized: "\(item.number) \(item.name) now shows on the My Trains tab."))
            }
        } catch {
            result = Outcome(title: String(localized: "Could not add the train"), text: AppStore.describe(error))
        }
        // Let the first alert finish closing before the next one opens.
        try? await Task.sleep(for: .milliseconds(400))
        outcome = result
    }
}

struct BoardRowView: View {
    let row: BoardRow
    /// Wide enough for "17:00", growing with the text size.
    @ScaledMetric(relativeTo: .title3) private var timeWidth: CGFloat = 60

    var body: some View {
        HStack(spacing: 12) {
            Text(row.time)
                .font(.title3.weight(.semibold).monospacedDigit())
                .foregroundStyle(row.cancelled ? Color.secondary : Color.primary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                // "12:35 pm" needs about half as much room again.
                .frame(width: DisplayUnits.current.clock == .twelve ? timeWidth * 1.45 : timeWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                Text("\(row.number) · \(row.place)").font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                Text(row.status).font(.subheadline.weight(.semibold)).foregroundStyle(row.kind.color).lineLimit(1).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 4)
            PlatformBadge(number: row.platform, hot: row.hot)
        }
        .padding(.vertical, 10)
        .contentShape(Rectangle())
    }
}

struct LoadingRow: View {
    let text: String

    var body: some View {
        HStack(spacing: 10) {
            ProgressView()
            Text(text).foregroundStyle(Color.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28)
    }
}

/// A plain explanation where a list would be, with a way to try again.
struct InlineMessage: View {
    let text: String
    var retry: (() -> Void)?

    var body: some View {
        VStack(spacing: 10) {
            Text(text)
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
                .multilineTextAlignment(.center)
            if let retry {
                Button("Try again", action: retry).buttonStyle(.glass)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
    }
}
