import Charts
import MapKit
import SwiftUI
import TrainyCore

/// Which breakdown the stats sheet opens on.
enum PassportTopic: String, Identifiable {
    case trips, delays, trains
    var id: String { rawValue }
}

/// The Passport tab: the passport card, delays, the most travelled train
/// and the past trips. Everything else is one tap away, in the card's sheet.
struct PassportView: View {
    @Environment(AppStore.self) private var store
    @State private var sort = PastTripSort.date
    @State private var topic: PassportTopic?
    @State private var showProfile = false
    @State private var showDetail = false
    @State private var report: ReportPage?
    @State private var showSharing = false
    @State private var passportFriend: FriendTrip?
    /// A picture of the passport card, for sharing.
    @State private var cardImage: UIImage?
    @State private var showShare = false

    private var allTrips: [PastTrip] { store.pastTrips }
    private var shownTrips: [PastTrip] { Passport.sorted(allTrips, by: sort) }
    private var stats: PassportStats { Passport.stats(allTrips, year: nil) }

    var body: some View {
        PanelScaffold(startExpanded: true) {
            VStack(alignment: .leading, spacing: 14) {
                header
                Button { showDetail = true } label: {
                    PassportBooklet(
                        stats: stats,
                        insights: Passport.insights(allTrips),
                        period: "All-Time",
                        name: store.userName,
                        firstTrip: allTrips.map(\.date).min()
                    )
                }
                .buttonStyle(CardPressStyle())
                .accessibilityHint("Opens every passport stat")
                let leaderboard = store.leaderboard
                if !leaderboard.isEmpty {
                    PassportLeaderboardCard(
                        rows: leaderboard,
                        openFriend: { passportFriend = $0 },
                        openSharing: { showSharing = true }
                    )
                }
                delayCard
                mostTravelledCard
                pastTripsSection
            }
        }
        .task(id: "\(allTrips.count)-\(store.userName)") { renderCard() }
        .sheet(item: $topic) { topic in
            PassportStatsView(topic: topic, trips: shownTrips, title: stats.title.capitalized)
        }
        .fullScreenCover(isPresented: $showDetail) { PassportDetailView() }
        .fullScreenCover(item: $report) { ReportCover(page: $0) }
        .sheet(isPresented: $showProfile) { ProfileView() }
        .sheet(isPresented: $showSharing) { PassportSharingView() }
        .sheet(isPresented: $showShare) {
            PassportShareSheet(card: cardImage, message: String(localized: "My Trainy Passport: \(stats.trips) trips, \(stats.distance) by train."))
        }
        .fullScreenCover(item: $passportFriend) { friend in
            FriendPassportView(code: friend.shareCode ?? friend.id, name: friend.name, initials: friend.initials, color: Color(hex: friend.colorHex))
        }
    }

    private func renderCard() {
        let card = PassportBooklet(
            stats: stats,
            insights: Passport.insights(allTrips),
            period: "All-Time",
            name: store.userName,
            firstTrip: allTrips.map(\.date).min()
        )
        .frame(width: 380)
        .padding(12)
        .background(Color.black)
        .environment(\.colorScheme, .dark)
        let renderer = ImageRenderer(content: card)
        renderer.scale = 3
        cardImage = renderer.uiImage
    }

    private var header: some View {
        HStack(spacing: 10) {
            Text("Passport").font(.largeTitle.bold())
            Spacer()
            Button {
                if cardImage == nil { renderCard() }
                showShare = true
            } label: {
                CircleIcon(systemImage: "square.and.arrow.up")
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Share passport")
            Button { showProfile = true } label: {
                Avatar(initials: store.initials, color: Color(hex: 0xE2B340), size: 40)
                    // 44pt to touch, like the round buttons beside it.
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Profile and settings")
        }
    }

    private var delayCard: some View {
        let s = stats
        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 0) {
                Text(s.delayHours).font(.system(size: 60, weight: .bold))
                Text(Passport.delayLabel(s)).font(.title3.weight(.semibold))
                Text(s.delayNote).font(.subheadline).opacity(0.72)
            }
            linkRow(String(localized: "Delay Report"), ink: Color.white) { openReport(.delays) }
        }
        .foregroundStyle(Color.white)
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(colors: [Color(hex: 0xB01519), Color(hex: 0x7A0E12), Color(hex: 0x4A0A0D)], startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 22, style: .continuous)
        )
    }

    private var mostTravelledCard: some View {
        let navy = Color(hex: 0x16235C)
        let s = stats
        return VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 0) {
                Text("Most travelled train").font(.title3.weight(.semibold))
                Text(s.topTrain).font(.system(size: 30)).lineLimit(1).minimumScaleFactor(0.6)
                Text(s.topTrainTrips).font(.subheadline).opacity(0.7)
            }
            HStack(spacing: 0) {
                Image(systemName: "train.side.front.car")
                Image(systemName: "train.side.middle.car")
                Image(systemName: "train.side.middle.car")
                Image(systemName: "train.side.rear.car")
            }
            .font(.system(size: 44))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 4)
            .accessibilityHidden(true)
            linkRow(String(localized: "Train Stats"), ink: navy) { openReport(.trains) }
        }
        .foregroundStyle(navy)
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(colors: [Color(hex: 0xDCD3FF), Color(hex: 0xC9DBFF), Color(hex: 0xB4E0FF)], startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 22, style: .continuous)
        )
    }

    private var pastTripsSection: some View {
        let list = shownTrips
        return VStack(alignment: .leading, spacing: 12) {
            Text("Past Trips").font(.title2.bold()).padding(.top, 4)
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    ForEach(PastTripSort.allCases, id: \.self) { option in
                        Button { withAnimation(.snappy) { sort = option } } label: {
                            HStack(spacing: 4) {
                                Text(LocalizedStringKey(option.rawValue))
                                if option == sort { Image(systemName: "arrow.down").font(.caption.weight(.bold)) }
                            }
                            .font(option == sort ? .subheadline.weight(.semibold) : .subheadline)
                            .foregroundStyle(option == sort ? Color.primary : Color.secondary)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(option == sort ? Color.white.opacity(0.14) : Color.clear, in: Capsule())
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .scrollIndicators(.hidden)
            HStack {
                Text("All time").font(.headline)
                Spacer()
                Text(list.count == 1 ? String(localized: "1 TRIP") : String(localized: "\(list.count) TRIPS")).font(.caption.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            if list.isEmpty {
                Text("Trains you follow move here once they arrive.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                    .padding(.vertical, 12)
            } else {
                VStack(spacing: 0) {
                    Divider()
                    ForEach(list) { trip in
                        PastTripRow(trip: trip)
                        Divider().padding(.leading, 54)
                    }
                }
            }
        }
    }

    private func stat(_ label: String, _ value: String, size: CGFloat, note: String?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(label).font(.caption).opacity(0.72)
            Text(value).font(.system(size: size, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6)
            if let note {
                Text(note).font(.footnote).opacity(0.72).lineLimit(1).minimumScaleFactor(0.8)
            }
        }
    }

    private func openReport(_ page: ReportPage) {
        report = page
    }

    private func linkRow(_ title: String, ink: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Text(title).font(.headline)
                Spacer()
                Image(systemName: "chevron.right").font(.subheadline.weight(.semibold))
            }
            .foregroundStyle(ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(ink.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(ink.opacity(0.18), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct PastTripRow: View {
    let trip: PastTrip

    /// A steady colour per train, so the same train always looks the same.
    private var color: Color {
        let palette: [UInt32] = [0xD23B3B, 0x3B7BD2, 0x34A0C3, 0xE08A2B, 0x34C3A0, 0xB06CFF]
        let index = trip.number.unicodeScalars.reduce(0) { ($0 + Int($1.value)) % palette.count }
        return Color(hex: palette[index])
    }

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: "tram.fill")
                .foregroundStyle(color)
                .frame(width: 40, height: 40)
                .background(color.opacity(0.22), in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    Text(trip.number).foregroundStyle(Color.secondary)
                    Text("\(trip.fromCode) → \(trip.toCode)").foregroundStyle(Color.white.opacity(0.38))
                    Spacer()
                    Text(IST.date(isoDay: trip.date).map(IST.monthDayYear) ?? trip.date).foregroundStyle(Color.secondary)
                }
                .font(.subheadline)
                .lineLimit(1)
                Text("\(Text(trip.fromCity).bold()) to \(Text(trip.toCity).bold())").font(.title3).lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }
}

/// The breakdown behind the three "All … Stats" buttons.
struct PassportStatsView: View {
    let topic: PassportTopic
    let title: String
    /// Cancelled trains were never travelled, so they count towards nothing, as on the card.
    private let trips: [PastTrip]

    init(topic: PassportTopic, trips: [PastTrip], title: String) {
        self.topic = topic
        self.trips = Passport.travelled(trips)
        self.title = title
    }

    private var heading: String {
        switch topic {
        case .trips: return String(localized: "Trip Stats")
        case .delays: return String(localized: "Delay Stats")
        case .trains: return String(localized: "Train Stats")
        }
    }

    var body: some View {
        SheetScaffold(title: heading, subtitle: title) {
            if trips.isEmpty {
                Card {
                    Text("No trips yet").font(.headline)
                    Text("Stats appear after your first followed train arrives.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
            } else {
                switch topic {
                case .trips: tripStats
                case .delays: delayStats
                case .trains: trainStats
                }
            }
        }
    }

    @ViewBuilder private var tripStats: some View {
        let distance = trips.reduce(0) { $0 + $1.distanceKm }
        let minutes = trips.reduce(0) { $0 + $1.durationMinutes }
        let longest = trips.max { $0.distanceKm < $1.distanceKm }
        HStack(spacing: 8) {
            Tile(label: String(localized: "Trips"), value: "\(trips.count)")
            Tile(label: String(localized: "Distance"), value: Format.km(distance))
            Tile(label: String(localized: "On trains"), value: Format.span(minutes: minutes))
        }
        HStack(spacing: 8) {
            Tile(label: String(localized: "Average trip"), value: Format.km(distance / max(1, trips.count)))
            Tile(label: String(localized: "Longest"), value: longest.map { Format.km($0.distanceKm) } ?? "–")
        }
        ranking(String(localized: "By year"), counts(of: trips.map { String($0.date.prefix(4)) }), unit: String(localized: "trips"), sortByKey: true)
        ranking(String(localized: "By class"), counts(of: trips.map { $0.classCode.isEmpty ? String(localized: "Unknown") : $0.classCode }), unit: String(localized: "trips"))
        ranking(String(localized: "Stations visited most"), counts(of: trips.flatMap { [$0.fromCity, $0.toCity] }), unit: String(localized: "visits"))
    }

    @ViewBuilder private var delayStats: some View {
        let delayed = trips.filter { $0.delayMinutes > 0 }
        let total = delayed.reduce(0) { $0 + $1.delayMinutes }
        HStack(spacing: 8) {
            Tile(label: String(localized: "Lost to delays"), value: Format.span(minutes: total))
            Tile(label: String(localized: "On time"), value: "\(Int((Double(trips.count - delayed.count) / Double(max(1, trips.count)) * 100).rounded()))%")
            Tile(label: String(localized: "Average late"), value: delayed.isEmpty ? "–" : Format.span(minutes: total / delayed.count))
        }
        if delayed.isEmpty {
            Card {
                Text("Every trip arrived on time.").font(.headline)
            }
        } else {
            Card(spacing: 0) {
                Text("Most delayed trips").font(.headline).padding(.bottom, 6)
                let worst = delayed.sorted { $0.delayMinutes > $1.delayMinutes }.prefix(8)
                ForEach(Array(worst)) { trip in
                    HStack {
                        VStack(alignment: .leading, spacing: 1) {
                            Text("\(trip.fromCity) to \(trip.toCity)").font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text("\(trip.number) · \(IST.date(isoDay: trip.date).map(IST.monthDayYear) ?? trip.date)")
                                .font(.footnote)
                                .foregroundStyle(Color.secondary)
                        }
                        Spacer()
                        Text("\(Format.span(minutes: trip.delayMinutes)) late")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(trip.delayMinutes >= 60 ? Color.red : Color.orange)
                    }
                    .padding(.vertical, 8)
                    if trip.id != worst.last?.id { Divider() }
                }
            }
        }
    }

    @ViewBuilder private var trainStats: some View {
        ranking(String(localized: "Trains travelled most"), counts(of: trips.map(\.name)), unit: String(localized: "trips"))
        ranking(String(localized: "By train number"), counts(of: trips.map(\.number)), unit: String(localized: "trips"))
    }

    private func counts(of values: [String]) -> [String: Int] {
        var result: [String: Int] = [:]
        for value in values { result[value, default: 0] += 1 }
        return result
    }

    /// A ranked list with one bar per row, longest first (or by name for years).
    private func ranking(_ title: String, _ counts: [String: Int], unit: String, sortByKey: Bool = false) -> some View {
        let rows = counts
            .sorted { sortByKey ? $0.key > $1.key : ($0.value != $1.value ? $0.value > $1.value : $0.key < $1.key) }
            .prefix(8)
        let top = max(1, rows.map(\.value).max() ?? 1)
        return Card(spacing: 9) {
            HStack {
                Text(title).font(.headline)
                Spacer()
                Text(unit).font(.subheadline).foregroundStyle(Color.secondary)
            }
            ForEach(Array(rows), id: \.key) { row in
                HStack(spacing: 10) {
                    Text(row.key).font(.subheadline).lineLimit(1).minimumScaleFactor(0.8).frame(width: 120, alignment: .leading)
                    GeometryReader { geo in
                        UnevenRoundedRectangle(bottomTrailingRadius: 4, topTrailingRadius: 4)
                            .fill(Color.trainBlue)
                            .frame(width: max(3, geo.size.width * CGFloat(row.value) / CGFloat(top)), height: 8)
                            .frame(maxHeight: .infinity, alignment: .center)
                    }
                    .frame(height: 18)
                    Text("\(row.value)")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .frame(width: 30, alignment: .trailing)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(row.key), \(row.value) \(unit)")
            }
        }
    }
}

// MARK: - Passport details

/// Opened by tapping the passport card, full screen like Flighty's passport:
/// a pinned purple bar with the year chips, the card running edge to edge
/// with the map of routes, then the breakdowns on a white page.
struct PassportDetailView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// nil means all-time; otherwise one year.
    @State private var year: Int?
    @State private var topic: PassportTopic?
    @State private var report: ReportPage?
    /// A picture of the card for the chosen period, for sharing.
    @State private var cardImage: UIImage?
    @State private var showShare = false

    /// The purple of the bar, a shade darker than the top of the card.
    static let ink = Color(hex: 0x1B0868)
    private static let lilac = Color(hex: 0xB9A6FF)

    private var allTrips: [PastTrip] { store.pastTrips }
    private var periodTrips: [PastTrip] {
        year.map { year in allTrips.filter { $0.date.hasPrefix("\(year)-") } } ?? allTrips
    }
    private var period: String { year.map(String.init) ?? "All-Time" }

    var body: some View {
        let trips = periodTrips
        let stats = Passport.stats(allTrips, year: year)
        let insights = Passport.insights(trips)
        // The chosen year's routes, like the figures above them.
        let routes = MapScenes.passport(pastTrips: trips).routes.map(\.points)
        VStack(spacing: 0) {
            topBar(stats: stats)
            ScrollView {
                VStack(spacing: 0) {
                    PassportBooklet(
                        stats: stats,
                        insights: insights,
                        period: period,
                        name: store.userName,
                        firstTrip: allTrips.map(\.date).min(),
                        mapRoutes: routes,
                        flatBottom: true
                    )
                    VStack(alignment: .leading, spacing: 0) {
                        PassportSections(insights: insights, period: year.map(String.init) ?? String(localized: "all time"))
                        moreStats
                    }
                    .background(Color.white)
                    .environment(\.colorScheme, .light)
                }
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
            // Purple above the card and white below it, so pulling past
            // either end never shows a gap.
            .background {
                VStack(spacing: 0) {
                    Self.ink
                    Color.white
                }
                .ignoresSafeArea(edges: .bottom)
            }
        }
        .background(Self.ink.ignoresSafeArea())
        .foregroundStyle(Color.white)
        .preferredColorScheme(.dark)
        .task(id: "\(year ?? 0)-\(allTrips.count)-\(store.userName)") { renderCard(stats: stats, insights: insights) }
        .sheet(item: $topic) { topic in
            PassportStatsView(topic: topic, trips: Passport.sorted(trips, by: .date), title: stats.title.capitalized)
        }
        .fullScreenCover(item: $report) { ReportCover(page: $0) }
        .sheet(isPresented: $showShare) {
            PassportShareSheet(card: cardImage, message: String(localized: "My Trainy Passport: \(stats.trips) trips, \(stats.distance) by train."))
        }
    }

    // MARK: Top bar

    private func topBar(stats: PassportStats) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Button { dismiss() } label: { roundIcon("xmark") }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Close")
                Spacer()
                Text("Trainy Passport").font(.headline)
                Spacer()
                share(stats: stats)
            }
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    chip(String(localized: "All-Time"), selected: year == nil) { year = nil }
                    ForEach(Passport.years(allTrips), id: \.self) { value in
                        chip(String(value), selected: year == value) { year = value }
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 14)
        .background(Self.ink)
    }

    private func roundIcon(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 18, weight: .semibold))
            .foregroundStyle(Color.white)
            .frame(width: 44, height: 44)
            .background(Self.lilac.opacity(0.4), in: Circle())
    }

    private func share(stats: PassportStats) -> some View {
        Button {
            if cardImage == nil { renderCard(stats: stats, insights: Passport.insights(periodTrips)) }
            showShare = true
        } label: {
            roundIcon("square.and.arrow.up")
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Share passport")
    }

    private func chip(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            Text(title.uppercased())
                .font(.subheadline.weight(.medium))
                .kerning(0.4)
                .foregroundStyle(selected ? Color.white : Self.lilac)
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
                .background(selected ? Color.white.opacity(0.12) : Color.clear, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func renderCard(stats: PassportStats, insights: PassportInsights) {
        let card = PassportBooklet(
            stats: stats,
            insights: insights,
            period: period,
            name: store.userName,
            firstTrip: allTrips.map(\.date).min()
        )
        .frame(width: 380)
        .padding(12)
        .background(Color.black)
        .environment(\.colorScheme, .dark)
        let renderer = ImageRenderer(content: card)
        renderer.scale = 3
        cardImage = renderer.uiImage
    }

    // MARK: More stats

    private var moreStats: some View {
        VStack(alignment: .leading, spacing: 10) {
            Divider().padding(.horizontal, -20)
            Text("More Stats").font(.title2.bold()).padding(.top, 18)
            VStack(spacing: 0) {
                statLink(String(localized: "Trip Stats"), detail: String(localized: "By year, class and station"), symbol: "tram.fill") { topic = .trips }
                Divider().padding(.leading, 52)
                statLink(String(localized: "Delay Report"), detail: String(localized: "Time lost and the most delayed trips"), symbol: "clock.badge.exclamationmark") { report = .delays }
                Divider().padding(.leading, 52)
                statLink(String(localized: "Train Stats"), detail: String(localized: "Trains, classes and berths"), symbol: "train.side.front.car") { report = .trains }
            }
            .background(Color.black.opacity(0.04), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .foregroundStyle(Color.primary)
        .padding(.horizontal, 20)
        .padding(.bottom, 48)
    }

    private func statLink(_ title: String, detail: String, symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(PassportSections.bar)
                    .frame(width: 24)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.headline)
                    Text(detail).font(.footnote).foregroundStyle(Color.secondary)
                }
                Spacer()
                Image(systemName: "chevron.right").font(.subheadline.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            .padding(14)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// Shrinks a big tappable card slightly while it is pressed.
struct CardPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.snappy(duration: 0.2), value: configuration.isPressed)
    }
}

// MARK: - Passport card

/// The card at the top of the Passport, made to look like a rail passport:
/// a strip of the stations travelled, the headline numbers and a
/// machine-readable strip with the traveller's name.
struct PassportBooklet: View {
    let stats: PassportStats
    let insights: PassportInsights
    let period: String
    let name: String
    let firstTrip: String?
    /// Routes for the violet map under the station strip; the map is shown only on the details page.
    var mapRoutes: [[Coordinate]]? = nil
    /// Square bottom corners, for when the card runs into the page below it.
    var flatBottom = false

    private let ink = Color.white
    private static let violet = Color(hex: 0x7B5CFF)

    /// `period` stays English for the machine-readable strip; this is it on screen.
    private var periodLabel: String { period == "All-Time" ? String(localized: "All-Time") : period }

    private var shape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: 24,
            bottomLeadingRadius: flatBottom ? 0 : 24,
            bottomTrailingRadius: flatBottom ? 0 : 24,
            topTrailingRadius: 24,
            style: .continuous
        )
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            trail
                .padding(.top, 14)
                .padding(.bottom, 16)

            if let mapRoutes {
                PassportMap(routes: mapRoutes)
                    .frame(height: 300)
                    .padding(.horizontal, 6)
                HorizontalLine()
                    .stroke(style: StrokeStyle(lineWidth: 1, dash: [3, 4]))
                    .foregroundStyle(Color.white.opacity(0.22))
                    .frame(height: 1)
                    .padding(.top, 18)
                    .padding(.bottom, 26)
            }

            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("MY TRAINY PASSPORT")
                            .font(.system(size: 21, weight: .medium, design: .default).width(.condensed))
                            .kerning(1.2)
                        HStack(spacing: 6) {
                            Image(systemName: "person.text.rectangle").font(.caption2)
                            Text("PASSPORT · RAIL PASS · पासपोर्ट")
                                .font(.caption.weight(.medium).width(.condensed))
                                .kerning(0.6)
                        }
                        .opacity(0.7)
                    }
                    Spacer()
                    Image(systemName: "tram.fill")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(Color.onYellow)
                        .frame(width: 40, height: 40)
                        .background(
                            LinearGradient(colors: [Color.trainYellow, Color(hex: 0xFF9F0A)], startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 10, style: .continuous)
                        )
                        .accessibilityHidden(true)
                }

                HStack(alignment: .top, spacing: 0) {
                    figure(String(localized: "TRIPS"), stats.trips, size: 40)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    figure(String(localized: "DISTANCE"), Format.kmParts(insights.distanceKm).number, unit: Format.kmParts(insights.distanceKm).unit, size: 40)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack(alignment: .top, spacing: 0) {
                    figure(String(localized: "TIME ON TRAINS"), stats.time, size: 26)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    HStack(alignment: .top, spacing: 0) {
                        figure(String(localized: "STATIONS"), stats.stations, size: 26)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        figure(String(localized: "STATES"), stats.states, size: 26)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .padding(.horizontal, 18)

            machineStrip
                .padding(.top, 20)
                .padding(.bottom, 14)
        }
        .foregroundStyle(ink)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack {
                LinearGradient(
                    colors: [Color(hex: 0x2A0E8F), Color(hex: 0x1A0866), Color(hex: 0x120548)],
                    startPoint: .top, endPoint: .bottom
                )
                // A soft glow behind the numbers, like the foil on a passport page.
                RadialGradient(colors: [Self.violet.opacity(0.55), .clear], center: .topTrailing, startRadius: 10, endRadius: 320)
            }
        }
        .clipShape(shape)
        .overlay(shape.stroke(Color.white.opacity(flatBottom ? 0 : 0.1), lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Trainy Passport, \(periodLabel): \(stats.trips) trips, \(stats.distance), \(stats.time) on trains, \(stats.stations) stations, \(stats.states) states")
    }

    /// Station codes with small train marks between them, running off both edges.
    private var trail: some View {
        let codes = insights.stationTrail.isEmpty ? ["NDLS", "MMCT", "HWH", "MAS", "SBC"] : insights.stationTrail
        let colors: [Color] = [Color(hex: 0xFFB86B), Color(hex: 0xFF7AD9), Color(hex: 0xB79CFF), Color(hex: 0x6EC8FF)]
        // The strip is wider than the card on purpose. It sits in an overlay so
        // its width never feeds into the layout; otherwise it widens the whole
        // Passport page past the screen edges.
        return Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: 18)
            .overlay {
                HStack(spacing: 7) {
                    ForEach(Array(codes.suffix(8).enumerated()), id: \.offset) { index, code in
                        let color = colors[index % colors.count]
                        ForEach(0..<3, id: \.self) { _ in
                            Image(systemName: "tram.fill").font(.system(size: 9, weight: .bold)).foregroundStyle(color.opacity(0.85))
                        }
                        Text(code)
                            .font(.system(size: 13, weight: .bold, design: .rounded))
                            .foregroundStyle(color)
                    }
                }
                .fixedSize()
            }
            .clipped()
        .opacity(insights.stationTrail.isEmpty ? 0.4 : 1)
        .accessibilityHidden(true)
    }

    private var machineStrip: some View {
        let lines = Passport.machineLines(name: name, period: period, firstTrip: firstTrip, home: insights.stationTrail.first, issued: Date())
        return VStack(alignment: .leading, spacing: 2) {
            ForEach(lines, id: \.self) { line in
                Text(line)
                    .font(.system(size: 11, weight: .regular, design: .monospaced))
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
        }
        .opacity(0.6)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.black.opacity(0.18))
        .accessibilityHidden(true)
    }

    private func figure(_ label: String, _ value: String, unit: String? = nil, size: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label)
                .font(.caption.weight(.medium).width(.condensed))
                .kerning(0.8)
                .opacity(0.72)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value).font(.system(size: size, weight: .semibold).monospacedDigit())
                if let unit {
                    Text(unit).font(.system(size: size * 0.6, weight: .regular)).opacity(0.85)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.5)
        }
    }
}

// MARK: - Trips, Distance and Time

/// The three sections under the passport card.
struct PassportSections: View {
    let insights: PassportInsights
    let period: String
    @State private var byWeekday = true
    @State private var showAllStates = false

    /// Drawn on the white page of the passport details, like Flighty's.
    static let bar = Color(hex: 0x6B2BD9)
    private static let track = Color(hex: 0xC4B5F7)
    /// The fill of the region cells under States & UTs.
    private static let cell = Color(hex: 0xF4F0FF)

    var body: some View {
        VStack(spacing: 0) {
            tripsSection
            if !insights.topRoutes.isEmpty {
                Divider()
                routesSection
            }
            if !insights.states.isEmpty {
                Divider()
                statesSection
            }
            Divider()
            distanceSection
            Divider()
            timeSection
        }
        .foregroundStyle(Color.primary)
    }

    // MARK: Trips

    private var tripsSection: some View {
        section(
            String(localized: "Trips"),
            share: insights.trips == 1
                ? String(localized: "I took \(insights.trips) train trip (\(period)). Tracked with Trainy.")
                : String(localized: "I took \(insights.trips) train trips (\(period)). Tracked with Trainy.")
        ) {
            Text("\(insights.trips)").font(.system(size: 56, weight: .bold).monospacedDigit())
            VStack(alignment: .leading, spacing: 2) {
                breakdown(insights.dayTrips, String(localized: "under 8 hours"))
                breakdown(insights.overnight, String(localized: "overnight"))
                breakdown(insights.multiDay, String(localized: "longer than a day"))
            }
            HStack(spacing: 6) {
                Text("TRIPS PER").font(.caption.weight(.semibold)).kerning(0.6)
                Spacer().frame(width: 6)
                toggle(String(localized: "Month"), selected: !byWeekday) { byWeekday = false }
                toggle(String(localized: "Weekday"), selected: byWeekday) { byWeekday = true }
            }
            .padding(.top, 6)
            chart
        }
    }

    private var chart: some View {
        let weekdays = [
            String(localized: "Sun"), String(localized: "Mon"), String(localized: "Tue"), String(localized: "Wed"),
            String(localized: "Thu"), String(localized: "Fri"), String(localized: "Sat"),
        ]
        // Each month's first letter in the app's language (April and August differ in many).
        let months = [
            String(localized: "January"), String(localized: "February"), String(localized: "March"),
            String(localized: "April"), String(localized: "May"), String(localized: "June"),
            String(localized: "July"), String(localized: "August"), String(localized: "September"),
            String(localized: "October"), String(localized: "November"), String(localized: "December"),
        ].map { $0.first.map(String.init) ?? $0 }
        let labels = byWeekday ? weekdays : months
        let values = byWeekday ? insights.perWeekday : insights.perMonth
        // Months repeat letters, so bars are keyed by position and labelled separately.
        let points = values.enumerated().map { (index: $0.offset, value: $0.element) }
        let top = max(3, values.max() ?? 0)
        return Chart(points, id: \.index) { point in
            BarMark(
                x: .value("Period", point.index),
                y: .value("Trips", point.value),
                width: .ratio(0.55)
            )
            .foregroundStyle(Self.bar)
            .clipShape(UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4))
        }
        .chartXScale(domain: -0.6...(Double(values.count) - 0.4))
        .chartYScale(domain: 0...top)
        .chartXAxis {
            AxisMarks(values: Array(0..<values.count)) { value in
                AxisValueLabel {
                    if let index = value.as(Int.self), labels.indices.contains(index) {
                        Text(labels[index]).font(.caption)
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { _ in
                AxisGridLine().foregroundStyle(Color.primary.opacity(0.12))
                AxisValueLabel().font(.caption2)
            }
        }
        .frame(height: 170)
        .animation(.snappy, value: byWeekday)
        .accessibilityLabel(byWeekday ? String(localized: "Trips per weekday") : String(localized: "Trips per month"))
        .accessibilityValue(zip(byWeekday ? weekdays : [
            String(localized: "January"), String(localized: "February"), String(localized: "March"), String(localized: "April"),
            String(localized: "May"), String(localized: "June"), String(localized: "July"), String(localized: "August"),
            String(localized: "September"), String(localized: "October"), String(localized: "November"), String(localized: "December"),
        ], values).map { "\($0) \($1)" }.joined(separator: ", "))
    }

    // MARK: Top Routes

    private var routesSection: some View {
        let routes = Array(insights.topRoutes.prefix(6))
        let top = max(1, routes.first?.trips ?? 1)
        let shared = routes.prefix(3).map { "\($0.key) (\(tripCount($0.trips)))" }.joined(separator: ", ")
        return section(
            String(localized: "Top Routes"),
            share: String(localized: "My top train routes (\(period)): \(shared). Tracked with Trainy.")
        ) {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(routes, id: \.key) { route in
                    HStack(spacing: 10) {
                        Text(route.key)
                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .frame(width: 104, alignment: .leading)
                        GeometryReader { geo in
                            HStack(spacing: 6) {
                                RoundedRectangle(cornerRadius: 3, style: .continuous)
                                    .fill(Self.bar)
                                    .frame(width: max(6, (geo.size.width - 34) * CGFloat(route.trips) / CGFloat(top)), height: 10)
                                Text("\(route.trips)")
                                    .font(.footnote.monospacedDigit())
                                    .foregroundStyle(Color.secondary)
                                    .lineLimit(1)
                            }
                            .frame(maxHeight: .infinity, alignment: .center)
                        }
                        .frame(height: 20)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(routeLabel(route.key, trips: route.trips))
                }
            }
            .padding(.top, 6)
        }
    }

    // MARK: States & UTs

    private var statesSection: some View {
        let states = insights.states
        let shown = showAllStates ? states : Array(states.prefix(3))
        return section(
            String(localized: "States & UTs"),
            share: String(localized: "I have been to \(states.count) of India's \(Passport.stateCount) states and UTs by train (\(period)). Tracked with Trainy.")
        ) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("\(states.count)").font(.system(size: 56, weight: .bold).monospacedDigit())
                Text("of \(Passport.stateCount)").font(.system(size: 22)).foregroundStyle(Color.secondary)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(states.count) of \(Passport.stateCount) states and union territories")
            VStack(spacing: 0) {
                ForEach(shown, id: \.name) { state in
                    HStack(spacing: 12) {
                        Text(state.code)
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(Self.bar)
                            .frame(width: 28, height: 28)
                            .background(Self.bar.opacity(0.12), in: Circle())
                        Text(state.name).font(.body).lineLimit(1).minimumScaleFactor(0.8)
                        Spacer(minLength: 8)
                        Text(tripCount(state.trips)).font(.subheadline).foregroundStyle(Color.secondary)
                    }
                    .padding(.vertical, 7)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(state.name), \(tripCount(state.trips))")
                }
            }
            if states.count > 3 {
                Button {
                    withAnimation(.snappy) { showAllStates.toggle() }
                } label: {
                    Text(showAllStates ? String(localized: "Show Less") : String(localized: "Show All"))
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Self.bar)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(showAllStates ? String(localized: "Show fewer states") : String(localized: "Show all \(states.count) states and union territories"))
            }
            let regions = insights.regions
            Grid(horizontalSpacing: 8, verticalSpacing: 8) {
                ForEach(Array(stride(from: 0, to: regions.count, by: 3)), id: \.self) { start in
                    GridRow {
                        ForEach(regions[start..<min(start + 3, regions.count)], id: \.name) { region in
                            regionCell(region)
                        }
                    }
                }
            }
            .padding(.top, 6)
        }
    }

    private func regionCell(_ region: PassportRegion) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(region.name).font(.caption).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.8)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text("\(region.visited)")
                    .font(.title.weight(.semibold).monospacedDigit())
                    .foregroundStyle(region.visited == 0 ? Color.secondary : Color.primary)
                Spacer(minLength: 0)
                Text("of \(region.total)").font(.caption2).foregroundStyle(Color.secondary)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 9)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Self.cell, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(region.name): \(region.visited) of \(region.total) states and union territories visited")
    }

    private func tripCount(_ count: Int) -> String {
        count == 1 ? String(localized: "1 trip") : String(localized: "\(count) trips")
    }

    /// `MMCT to NDLS, 3 trips` for VoiceOver.
    private func routeLabel(_ key: String, trips: Int) -> String {
        let ends = key.components(separatedBy: "–")
        let route = ends.count == 2 ? String(localized: "\(ends[0]) to \(ends[1])") : key
        return "\(route), \(tripCount(trips))"
    }

    // MARK: Distance

    private var distanceSection: some View {
        section(
            String(localized: "Distance"),
            share: String(localized: "I travelled \(Format.km(insights.distanceKm)) by train (\(period)), \(Passport.ratio(insights.aroundEarth))× around the Earth. Tracked with Trainy.")
        ) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(Format.kmParts(insights.distanceKm).number).font(.system(size: 56, weight: .bold).monospacedDigit())
                Text(Format.kmParts(insights.distanceKm).unit).font(.system(size: 34)).foregroundStyle(Color.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            Text("Average trip: \(Format.km(insights.averageKm))").font(.subheadline)
            VStack(spacing: 8) {
                comparison(insights.aroundEarth, String(localized: "Around Earth"), symbol: "globe.asia.australia.fill", tint: Color(hex: 0x4FC3F7))
                comparison(insights.toMoon, String(localized: "To the Moon"), symbol: "moon.fill", tint: Color(hex: 0xC7C7CC))
                comparison(insights.aroundSun, String(localized: "Around the Sun"), symbol: "sun.max.fill", tint: Color(hex: 0xFFB300))
            }
            .padding(.top, 4)
            if let shortest = insights.shortest {
                Divider().padding(.vertical, 6)
                extreme(String(localized: "Shortest trip"), shortest)
            }
            if let longest = insights.longest, longest.id != insights.shortest?.id {
                Divider().padding(.vertical, 6)
                extreme(String(localized: "Longest trip"), longest)
            }
        }
    }

    /// A capsule filled as far as the ratio goes, with a minimum so it never looks empty.
    private func comparison(_ value: Double, _ label: String, symbol: String, tint: Color) -> some View {
        GeometryReader { geo in
            let height = geo.size.height
            let fill = max(height, min(geo.size.width, geo.size.width * value))
            ZStack(alignment: .leading) {
                Capsule().fill(Self.track)
                Capsule().fill(Self.bar).frame(width: fill)
                HStack {
                    Image(systemName: symbol)
                        .font(.system(size: 22))
                        .symbolRenderingMode(.multicolor)
                        .foregroundStyle(tint)
                        .frame(width: height - 4, height: height - 4)
                        .background(Color.white, in: Circle())
                        .overlay(Circle().stroke(Self.track.opacity(0.6), lineWidth: 2))
                        .padding(.leading, 2)
                    Spacer()
                    Text("\(Text("\(Passport.ratio(value))×").bold()) \(label)")
                        .font(.body)
                        .foregroundStyle(Color.white)
                        .padding(.trailing, 18)
                }
            }
        }
        .frame(height: 46)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(Passport.ratio(value)) times \(label.lowercased())")
    }

    private func extreme(_ title: String, _ trip: PastTrip) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.subheadline).foregroundStyle(Color.secondary)
            HStack(spacing: 12) {
                Image(systemName: "tram.fill")
                    .foregroundStyle(Self.bar)
                    .frame(width: 34, height: 34)
                    .background(Self.bar.opacity(0.18), in: Circle())
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 6) {
                        Text(trip.fromCity).bold()
                        Image(systemName: "arrow.right.circle.fill").font(.footnote)
                        Text(trip.toCity).bold()
                    }
                    .font(.headline)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    Text("\(trip.number) · \(IST.date(isoDay: trip.date).map(IST.monthDayYear) ?? trip.date)")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                }
                Spacer(minLength: 4)
                HStack(alignment: .firstTextBaseline, spacing: 3) {
                    Text(Format.kmParts(trip.distanceKm).number).font(.title3.weight(.semibold).monospacedDigit())
                    Text(Format.kmParts(trip.distanceKm).unit).font(.subheadline).foregroundStyle(Color.secondary)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Time

    private var timeSection: some View {
        let hours = insights.minutes / 60, minutes = insights.minutes % 60
        return section(
            String(localized: "Time on Trains"),
            share: String(localized: "I spent \(Format.span(minutes: insights.minutes)) on trains (\(period)). Tracked with Trainy.")
        ) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text("\(hours)").font(.system(size: 56, weight: .bold).monospacedDigit())
                Text("h").font(.system(size: 34)).foregroundStyle(Color.secondary)
                Text(" \(minutes)").font(.system(size: 56, weight: .bold).monospacedDigit())
                Text("m").font(.system(size: 34)).foregroundStyle(Color.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 12) {
                GridRow {
                    unit(String(localized: "Days"), insights.days)
                    unit(String(localized: "Weeks"), insights.weeks)
                }
                GridRow {
                    unit(String(localized: "Months"), insights.months)
                    unit(String(localized: "Years"), insights.years)
                }
            }
            .padding(.top, 6)
        }
    }

    private func unit(_ label: String, _ value: Double) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.subheadline).foregroundStyle(Color.secondary)
            Text(Passport.ratio(value)).font(.title2.weight(.semibold).monospacedDigit())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Building blocks

    private func section<Content: View>(_ title: String, share: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(title).font(.title2.bold())
                Spacer()
                ShareLink(item: share) {
                    Label("Share", systemImage: "square.and.arrow.up")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.primary)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 9)
                        .background(Color.white, in: Capsule())
                        .shadow(color: Color.black.opacity(0.1), radius: 8, y: 2)
                }
                .buttonStyle(.plain)
            }
            content()
        }
        .padding(.horizontal, 20)
        .padding(.top, 24)
        .padding(.bottom, 28)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func breakdown(_ count: Int, _ text: String) -> some View {
        Text("\(Text("\(count)").bold().foregroundStyle(Color.primary)) \(text)")
            .font(.title3)
            .foregroundStyle(Color.secondary)
    }

    private func toggle(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            Text(title)
                .font(.subheadline.weight(selected ? .semibold : .regular))
                .foregroundStyle(selected ? Color.primary : Color.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(selected ? Color.primary.opacity(0.07) : Color.clear, in: Capsule())
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Opens the right full-page report.
struct ReportCover: View {
    let page: ReportPage

    var body: some View {
        switch page {
        case .delays: DelayReportView()
        case .trains: TrainStatsView()
        }
    }
}
