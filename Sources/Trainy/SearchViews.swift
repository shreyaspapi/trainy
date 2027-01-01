import SwiftUI
import TrainyCore

/// The search tab, a sheet over the shared map like everything else: type a
/// train, a station or a PNR, or pick one of the ways to find a train.
struct SearchSheet: View {
    @Environment(AppStore.self) private var store
    let isActive: Bool
    let onClose: () -> Void

    @State private var text = ""
    @State private var page: SearchPage?
    @State private var trains: [TrainRef] = []
    @State private var stations: [StationRef] = []
    @FocusState private var focused: Bool

    enum SearchPage: Hashable {
        case route
        case train(number: String)
        case pnr(String)
        case board(StationRef)
        case pickBoard
    }

    private var digits: String { text.filter(\.isNumber) }

    var body: some View {
        PanelScaffold(startExpanded: true) {
            VStack(alignment: .leading, spacing: 14) {
                header
                if let page {
                    pageContent(page)
                        .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity))
                } else {
                    field
                    if text.trimmingCharacters(in: .whitespaces).isEmpty {
                        frequentlyUsed
                        more
                    } else {
                        results
                    }
                }
            }
        }
        .task(id: text) {
            let query = text.trimmingCharacters(in: .whitespaces)
            guard query.count >= 2 else {
                trains = []
                stations = []
                return
            }
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled else { return }
            async let foundTrains = store.searchTrains(query)
            async let foundStations = store.searchStations(query)
            let (t, s) = await (foundTrains, foundStations)
            guard !Task.isCancelled else { return }
            trains = t
            stations = s
        }
        .onChange(of: isActive) { _, active in
            if !active { focused = false }
        }
    }

    private func open(_ value: SearchPage?) {
        focused = false
        withAnimation(.snappy(duration: 0.3)) { page = value }
    }

    // MARK: Header and field

    @ViewBuilder private var header: some View {
        HStack(alignment: .top, spacing: 10) {
            if page != nil {
                GlassIconButton(systemImage: "chevron.left", label: String(localized: "Back")) { open(nil) }
            }
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.largeTitle.bold()).lineLimit(1).minimumScaleFactor(0.6)
                Text(subtitle).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
            }
            Spacer(minLength: 4)
            GlassIconButton(systemImage: "xmark", label: String(localized: "Close")) {
                focused = false
                onClose()
            }
        }
    }

    private var title: String {
        switch page {
        case nil: return String(localized: "Add Train")
        case .route: return String(localized: "Find by Route")
        case .train: return String(localized: "Train Number")
        case .pnr: return String(localized: "PNR")
        case .board(let station): return station.name
        case .pickBoard: return String(localized: "Station Board")
        }
    }

    private var subtitle: String {
        switch page {
        case nil: return String(localized: "Enter a train, station or PNR")
        case .route: return String(localized: "Direct trains between two stations")
        case .train: return String(localized: "Pick the day the train starts")
        case .pnr: return String(localized: "Brings your coach and berth along")
        case .board(let station): return String(localized: "\(station.code) · Live board · Next 4 hours")
        case .pickBoard: return String(localized: "Departures and arrivals at a station")
        }
    }

    private var field: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(Color.secondary)
            TextField("Rajdhani, NDLS or 12951", text: $text)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .focused($focused)
                .submitLabel(.go)
                .onSubmit(submit)
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(Color.secondary)
                        .touchArea(vertical: 11, horizontal: 11)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear")
            }
        }
        .trainyField()
    }

    /// The return key opens the most likely match.
    private func submit() {
        if digits.count == 10 { open(.pnr(digits)) }
        else if digits.count == 5 { open(.train(number: digits)) }
        else if let train = trains.first { open(.train(number: train.number)) }
        else if let station = stations.first { open(.board(station)) }
    }

    // MARK: Empty field

    @ViewBuilder private var frequentlyUsed: some View {
        let trainRows = Array(uniqueTrains.prefix(3))
        let stationRows = Array(uniqueStations.prefix(4 - min(3, trainRows.count) + 1))
        SectionLabel(text: store.trips.isEmpty ? String(localized: "Popular") : String(localized: "Frequently used")).padding(.top, 2)
        VStack(spacing: 0) {
            ForEach(Array(trainRows.enumerated()), id: \.element.number) { index, train in
                row(symbol: "tram.fill", title: train.name, detail: train.number, hint: index == 0) {
                    open(.train(number: train.number))
                }
            }
            ForEach(stationRows) { station in
                row(symbol: "building.columns.fill", title: station.name, detail: String(localized: "\(station.code) · Station board")) {
                    open(.board(station))
                }
            }
        }
    }

    private var uniqueTrains: [TrainRef] {
        var seen = Set<String>()
        return store.trips.compactMap { trip in
            seen.insert(trip.number).inserted ? TrainRef(number: trip.number, name: trip.name) : nil
        }
    }

    private var uniqueStations: [StationRef] {
        var seen = Set<String>()
        var list: [StationRef] = []
        for trip in store.trips {
            for (code, name) in [(trip.fromCode, trip.fromStation), (trip.toCode, trip.toStation)] where seen.insert(code).inserted {
                list.append(StationRef(code: code, name: name))
            }
        }
        for code in ["NDLS", "MMCT", "HWH", "SBC"] where seen.insert(code).inserted {
            list.append(StationRef(code: code, name: SampleData.stationName(code)))
        }
        return list
    }

    @ViewBuilder private var more: some View {
        SectionLabel(text: String(localized: "More")).padding(.top, 8)
        VStack(spacing: 0) {
            row(symbol: "point.topleft.down.to.point.bottomright.curvepath", title: String(localized: "Find by Route"), detail: String(localized: "Trains between two stations")) { open(.route) }
            row(symbol: "number", title: String(localized: "Find by Train Number"), detail: String(localized: "Any day, with live status")) { open(.train(number: "")) }
            row(symbol: "ticket.fill", title: String(localized: "Add by PNR"), detail: String(localized: "Your coach, berth and waitlist")) { open(.pnr("")) }
            row(symbol: "list.bullet.rectangle.fill", title: String(localized: "Station Board"), detail: String(localized: "What leaves and arrives soon")) { open(.pickBoard) }
            row(symbol: "dice.fill", title: String(localized: "Random Train"), detail: String(localized: "Take a look at a train somewhere in India")) {
                let numbers = SampleData.trains.map(\.number)
                if let pick = numbers.randomElement() { open(.train(number: pick)) }
            }
        }
    }

    // MARK: Typing

    @ViewBuilder private var results: some View {
        VStack(spacing: 0) {
            if digits.count == 10 {
                row(symbol: "ticket.fill", title: String(localized: "Look up PNR \(Format.pnr(digits))"), detail: String(localized: "Booking, coach and berth"), hint: true) { open(.pnr(digits)) }
            } else if digits.count == 5, !trains.contains(where: { $0.number == digits }) {
                row(symbol: "tram.fill", title: String(localized: "Train \(digits)"), detail: String(localized: "Look it up"), hint: true) { open(.train(number: digits)) }
            }
            ForEach(Array(trains.prefix(6).enumerated()), id: \.element.number) { index, train in
                row(symbol: "tram.fill", title: train.name, detail: train.number, hint: index == 0 && digits.count < 5) {
                    open(.train(number: train.number))
                }
            }
            ForEach(stations.prefix(6)) { station in
                row(symbol: "building.columns.fill", title: station.name, detail: String(localized: "\(station.code) · Station board")) {
                    open(.board(station))
                }
            }
            if trains.isEmpty, stations.isEmpty, digits.count != 10, digits.count != 5, text.count >= 2 {
                Text("No trains or stations match “\(text)”.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                    .padding(.vertical, 20)
            }
        }
    }

    // MARK: Pages

    @ViewBuilder private func pageContent(_ page: SearchPage) -> some View {
        switch page {
        case .route:
            FindTrainsContent()
        case .train(let number):
            AddTrainContent(byPNR: false, text: number, autoSearch: number.count == 5)
                .id("train-\(number)")
        case .pnr(let pnr):
            AddTrainContent(byPNR: true, text: pnr, autoSearch: pnr.count == 10)
                .id("pnr-\(pnr)")
        case .board(let station):
            StationBoardContent(code: station.code)
        case .pickBoard:
            StationList { open(.board($0)) }
        }
    }

    private func row(symbol: String, title: String, detail: String, hint: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Color.accentBlue)
                    .frame(width: 34, height: 34)
                    .background(Color.accentBlue.opacity(0.14), in: Circle())
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                    Text(detail).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                }
                Spacer(minLength: 4)
                if hint {
                    // The return key opens this row.
                    Image(systemName: "arrow.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Color.secondary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .overlay(Capsule().stroke(Color.secondary.opacity(0.5), lineWidth: 1))
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Searchable list of stations inside the Search sheet.
struct StationList: View {
    @Environment(AppStore.self) private var store
    let onPick: (StationRef) -> Void
    @State private var text = ""
    @State private var stations: [StationRef] = SampleData.stations

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(Color.secondary)
                TextField("Station name or code", text: $text)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
            }
            .trainyField()
            LazyVStack(spacing: 0) {
                ForEach(stations) { station in
                    Button { onPick(station) } label: {
                        HStack {
                            Text(station.name).font(.body).lineLimit(1)
                            Spacer()
                            Text(station.code).font(.subheadline.weight(.semibold)).foregroundStyle(Color.secondary)
                        }
                        .padding(.vertical, 12)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    Divider()
                }
            }
        }
        .task(id: text) {
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled else { return }
            let found = await store.searchStations(text)
            guard !Task.isCancelled else { return }
            stations = found
        }
    }
}

// MARK: - Trains between two stations

struct FindTrainsContent: View {
    @Environment(AppStore.self) private var store
    @State private var from = StationRef(code: "NDLS", name: "New Delhi")
    @State private var to = StationRef(code: "MMCT", name: "Mumbai Central")
    @State private var day = 1
    @State private var picking: Slot?
    @State private var results: [TrainResult] = []
    @State private var message: String?
    @State private var isSample = false
    @State private var loading = true
    @State private var prompt: FollowPrompt?

    private enum Slot: String, Identifiable {
        case from, to
        var id: String { rawValue }
    }

    /// Today and the next six days, in Indian time.
    private var days: [Date] {
        let start = IST.calendar.startOfDay(for: Date())
        return (0..<7).compactMap { IST.calendar.date(byAdding: .day, value: $0, to: start) }
    }

    private func dayTitle(_ index: Int) -> String {
        switch index {
        case 0: return String(localized: "Today")
        case 1: return String(localized: "Tomorrow")
        default: return IST.shortDate(days[index])
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                VStack(spacing: 0) {
                    stationRow(label: String(localized: "From"), station: from) { picking = .from }
                    Divider()
                    stationRow(label: String(localized: "To"), station: to) { picking = .to }
                }
                Button {
                    withAnimation(.snappy) {
                        let previous = from
                        from = to
                        to = previous
                    }
                } label: {
                    Image(systemName: "arrow.up.arrow.down")
                        .font(.system(size: 15, weight: .semibold))
                        .frame(width: 40, height: 40)
                        .background(Color.white.opacity(0.12), in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Swap stations")
            }
            .padding(.leading, 16)
            .padding(.trailing, 12)
            .padding(.vertical, 2)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))

            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(0..<days.count, id: \.self) { index in
                        Button { day = index } label: {
                            Text(dayTitle(index))
                                .font(index == day ? .subheadline.weight(.semibold) : .subheadline)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(index == day ? Color.accentBlue : Color.white.opacity(0.08), in: Capsule())
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .scrollIndicators(.hidden)

            if loading && results.isEmpty {
                LoadingRow(text: String(localized: "Finding trains…"))
            } else if results.isEmpty {
                InlineMessage(text: message ?? String(localized: "No trains found."), retry: { Task { await load() } })
            } else {
                SectionLabel(text: results.count == 1
                    ? String(localized: "\(results.count) direct train · sorted by departure")
                    : String(localized: "\(results.count) direct trains · sorted by departure"))
                if isSample {
                    Text("Sample results. Connect to the Trainy server to search real routes.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
                ForEach(results) { result in
                    Button {
                        prompt = FollowPrompt(result: result, date: days[min(day, days.count - 1)], dayTitle: dayTitle(day))
                    } label: {
                        resultCard(result)
                    }
                        .buttonStyle(.plain)
                }
            }
        }
        .task(id: "\(from.code)-\(to.code)-\(day)") { await load() }
        .sheet(item: $picking) { slot in
            StationPicker(title: slot == .from ? String(localized: "From") : String(localized: "To")) { station in
                if slot == .from { from = station } else { to = station }
            }
        }
        .followPrompt($prompt)
    }

    private func load() async {
        guard from.code != to.code else {
            results = []
            message = String(localized: "Pick two different stations.")
            loading = false
            return
        }
        loading = true
        let result = await store.trainsBetween(from: from.code, to: to.code, date: days[min(day, days.count - 1)])
        // Another route or day was picked meanwhile; its own load fills the list.
        guard !Task.isCancelled else { return }
        results = result.value
        message = result.message
        isSample = result.isSample
        loading = false
    }

    private func resultCard(_ result: TrainResult) -> some View {
        Card(padding: 14, spacing: 6) {
            HStack {
                Text(result.times).font(.title3.weight(.semibold))
                Spacer()
                Text(result.duration).font(.subheadline).foregroundStyle(Color.secondary)
            }
            HStack(spacing: 5) {
                Image(systemName: "tram.fill").font(.caption).foregroundStyle(Color.secondary)
                Text(result.title).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                Spacer(minLength: 4)
                Text(result.punctuality)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(result.punctualityKind.color)
                    .lineLimit(1)
            }
            if !result.classes.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(result.classes) { item in
                            HStack(spacing: 5) {
                                Text(item.code).font(.caption.weight(.semibold))
                                Text(item.status).font(.caption.weight(.semibold)).foregroundStyle(item.kind.color)
                                if !item.fare.isEmpty {
                                    Text(item.fare).font(.caption).foregroundStyle(Color.secondary)
                                }
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(Color.white.opacity(0.08), in: Capsule())
                        }
                    }
                }
                .scrollIndicators(.hidden)
                .padding(.top, 4)
            }
        }
        .contentShape(Rectangle())
    }

    private func stationRow(label: String, station: StationRef, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(label).font(.subheadline).foregroundStyle(Color.secondary).frame(width: 48, alignment: .leading)
                Text(station.name).font(.body).lineLimit(1)
                Spacer()
                Text(station.code).font(.subheadline.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            .padding(.vertical, 11)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(label): \(station.name)")
        .accessibilityHint("Choose another station")
    }
}

/// Search field and list for choosing one station.
struct StationPicker: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let title: String
    let onPick: (StationRef) -> Void
    @State private var text = ""
    @State private var stations: [StationRef] = SampleData.stations

    var body: some View {
        NavigationStack {
            List(stations) { station in
                Button {
                    onPick(station)
                    dismiss()
                } label: {
                    HStack {
                        Text(station.name)
                        Spacer()
                        Text(station.code).font(.subheadline.weight(.semibold)).foregroundStyle(Color.secondary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .overlay {
                if stations.isEmpty {
                    ContentUnavailableView.search(text: text)
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Station name or code")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("Close")
                }
            }
            .task(id: text) {
                // Wait for a pause in typing before asking the server.
                try? await Task.sleep(for: .milliseconds(250))
                guard !Task.isCancelled else { return }
                let found = await store.searchStations(text)
                guard !Task.isCancelled else { return }
                stations = found
            }
        }
        .presentationDetents([.large])
        .formSheetOnPad()
    }
}

// MARK: - Add a train

struct AddTrainView: View {
    /// Adds the train to the Friends tab under a friend's name instead of My Trains.
    var forFriend = false
    /// A PNR pasted in already: it is looked up straight away.
    var pnr = ""

    var body: some View {
        SheetScaffold(title: forFriend ? String(localized: "Add a Friend's Train") : String(localized: "Add Train")) {
            AddTrainContent(text: pnr, autoSearch: pnr.count == 10, forFriend: forFriend)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

/// Add a train by PNR (brings the seat and ticket along) or by train number and date.
struct AddTrainContent: View {
    @Environment(AppStore.self) private var store
    @State private var byPNR: Bool
    @State private var text: String
    /// Look the train up as soon as the view appears (used from Search).
    private let autoSearch: Bool
    /// The day the run starts; nil until one is picked, which finds the run
    /// on its way now or the next one (a train that doesn't run today included).
    @State private var date: Date?
    @State private var pending: PendingTrip?
    @State private var message: String?
    @State private var working = false
    @State private var added = false
    @State private var suggestions: [TrainRef] = []
    @State private var friendName = ""
    @FocusState private var focused: Bool
    private let forFriend: Bool

    private var digits: String { text.filter(\.isNumber) }
    private var canSearch: Bool { !working && digits.count == (byPNR ? 10 : 5) }
    private var cleanName: String { friendName.trimmingCharacters(in: .whitespacesAndNewlines) }

    init(byPNR: Bool = true, text: String = "", autoSearch: Bool = false, forFriend: Bool = false) {
        _byPNR = State(initialValue: byPNR)
        _text = State(initialValue: text)
        self.autoSearch = autoSearch
        self.forFriend = forFriend
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if forFriend {
                TextField("Friend's name", text: $friendName)
                    .textContentType(.name)
                    .submitLabel(.next)
                    .trainyField()
                    .onChange(of: friendName) { _, value in
                        if value.count > 40 { friendName = String(value.prefix(40)) }
                        added = false
                    }
            }

            Picker("Add by", selection: $byPNR) {
                Text("PNR").tag(true)
                Text("Train number").tag(false)
            }
            .pickerStyle(.segmented)

            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").foregroundStyle(Color.secondary)
                TextField(byPNR ? String(localized: "10-digit PNR") : String(localized: "5-digit train number or name"), text: $text)
                    .keyboardType(byPNR ? .numberPad : .default)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .font(.body.monospacedDigit())
                    .focused($focused)
                    .submitLabel(.search)
                    .onSubmit { Task { await search() } }
                    .toolbar {
                        // The number pad has no return key.
                        if byPNR {
                            ToolbarItemGroup(placement: .keyboard) {
                                Spacer()
                                Button("Look Up") { Task { await search() } }
                                    .fontWeight(.semibold)
                                    .disabled(!canSearch)
                            }
                        }
                    }
                if !text.isEmpty {
                    Button { text = "" } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(Color.secondary)
                            .touchArea(vertical: 11, horizontal: 11)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear")
                }
            }
            .trainyField()

            if !byPNR {
                DatePicker("Journey starts", selection: Binding(get: { date ?? Date() }, set: { date = $0 }), displayedComponents: .date)
                    // Train days are Indian days: picking 10 Dec must ask for
                    // 2026-12-10, not the next day for someone west of India in the evening.
                    .environment(\.timeZone, IST.zone)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 6)
                    .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                if date == nil {
                    // Not every train runs every day, so today could miss it.
                    Text("Finds the run on its way now, or the next one. Pick a day to choose another.")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
                if pending == nil, !suggestions.isEmpty, digits.count != 5 {
                    VStack(spacing: 0) {
                        ForEach(suggestions.prefix(6)) { train in
                            Button {
                                text = train.number
                                focused = false
                                Task { await search() }
                            } label: {
                                HStack {
                                    Image(systemName: "tram.fill").font(.caption).foregroundStyle(Color.secondary)
                                    Text("\(train.number) · \(train.name)").font(.subheadline).lineLimit(1)
                                    Spacer()
                                    Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Color.secondary)
                                }
                                .padding(.vertical, 11)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            Divider()
                        }
                    }
                }
            }

            Button {
                Task { await search() }
            } label: {
                HStack {
                    if working { ProgressView() }
                    Text(working ? String(localized: "Looking…") : (byPNR ? String(localized: "Find booking") : String(localized: "Find train"))).font(.headline)
                }
                .primaryLabel()
            }
            // The main action until something is found; then adding it is.
            .mainButtonStyle(prominent: pending == nil)
            .disabled(!canSearch)

            if let message {
                Text(message).font(.subheadline).foregroundStyle(Color.orange)
            }

            if let pending {
                found(pending)
            }
        }
        .onChange(of: text) { _, _ in
            pending = nil
            added = false
            message = nil
        }
        .onChange(of: date.map(IST.isoDay)) { _, _ in
            // A result for another day must not be added under the new one.
            pending = nil
            added = false
            message = nil
        }
        .onChange(of: byPNR) { _, _ in
            text = ""
            suggestions = []
            // The field may already have been empty, so clear the rest here too.
            pending = nil
            added = false
            message = nil
        }
        .task {
            if autoSearch { await search() }
        }
        .task(id: text) {
            guard !byPNR, text.count >= 2, digits.count != 5 else {
                suggestions = []
                return
            }
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            let found = await store.searchTrains(text)
            guard !Task.isCancelled else { return }
            suggestions = found
        }
    }

    private func search() async {
        guard canSearch else {
            message = byPNR ? String(localized: "A PNR has 10 digits.") : String(localized: "A train number has 5 digits.")
            return
        }
        focused = false
        working = true
        message = nil
        defer { working = false }
        // What was asked; an answer that arrives after it changed is dropped.
        let query = self.query
        do {
            let result = byPNR ? try await store.find(pnr: digits) : try await store.find(train: digits, date: date)
            guard query == self.query else { return }
            pending = result
            added = !forFriend && store.isFollowing(result)
        } catch {
            guard query == self.query else { return }
            pending = nil
            message = AppStore.describe(error)
        }
    }

    private var query: String {
        byPNR ? "pnr:\(digits)" : "train:\(digits):\(date.map(IST.isoDay) ?? "next")"
    }

    @ViewBuilder private func found(_ pending: PendingTrip) -> some View {
        let trip = pending.trip
        Card {
            HStack {
                Text(byPNR ? String(localized: "Booking found") : String(localized: "Train found")).font(.headline)
                Spacer()
                Pill(text: trip.statusValue, color: trip.statusKind.color)
            }
            Text("\(trip.number) · \(trip.name)").font(.subheadline).foregroundStyle(Color.secondary)
            Text("\(Text(trip.fromCity).bold()) to \(Text(trip.toCity).bold())").font(.title3).lineLimit(1).minimumScaleFactor(0.8)
            HStack(spacing: 14) {
                EndpointLabel(departing: true, code: trip.fromCode, time: trip.dep, color: Color.green)
                EndpointLabel(departing: false, code: trip.toCode, time: trip.arr, color: Color.green)
            }
            Text(trip.seat.map { String(localized: "\(trip.date) · Coach \($0.coach) · Berth \($0.berth) · \($0.className)") } ?? "\(trip.date) · \(trip.duration)")
                .font(.footnote)
                .foregroundStyle(Color.secondary)
        }

        Button {
            if forFriend {
                guard store.addForFriend(pending, name: cleanName) else {
                    message = store.isSignedIn ? String(localized: "This train couldn't be added. Try again.") : String(localized: "Sign in with Apple to add friends.")
                    return
                }
            } else {
                store.add(pending)
            }
            message = nil
            withAnimation(.snappy) { added = true }
        } label: {
            Label(addTitle(pending), systemImage: added ? "checkmark" : "plus")
                .primaryLabel()
        }
        .buttonStyle(.glassProminent)
        .disabled(added || (forFriend && cleanName.isEmpty))
        .sensoryFeedback(.success, trigger: added)
        if forFriend && cleanName.isEmpty {
            Text("Add your friend's name first.").font(.footnote).foregroundStyle(Color.secondary)
        }
    }

    private func addTitle(_ pending: PendingTrip) -> String {
        if forFriend {
            let first = cleanName.split(separator: " ").first.map(String.init) ?? ""
            if added { return String(localized: "Added to Friends") }
            return first.isEmpty ? String(localized: "Add to Friends") : String(localized: "Add as \(first)'s Train")
        }
        // A journey that's already over goes straight to the Passport.
        if store.goesToPassport(pending) { return added ? String(localized: "In Your Passport") : String(localized: "Add to Passport") }
        if !added, store.addsBooking(pending) { return String(localized: "Add Booking to This Train") }
        return added ? String(localized: "In My Trains") : String(localized: "Add to My Trains")
    }

}
