import MapKit
import SwiftUI
import TrainyCore

/// Screens opened from a train's sheet. They are presented by `HomeView`.
enum DetailSheet: Identifiable, Hashable {
    case timeline, boarding, ticket, punctuality, share, addPNR
    case board(code: String, name: String)
    /// Add PNR with a PNR pasted from the clipboard already filled in.
    case pastePNR(String)

    var id: String {
        switch self {
        case .board(let code, _): return "board-\(code)"
        case .pastePNR(let pnr): return "paste-\(pnr)"
        default: return String(describing: self)
        }
    }
}

private extension StatusKind {
    /// The status band's background: a dark shade of the status colour.
    var bandFill: Color {
        switch self {
        case .good: return Color(hex: 0x143D1F)
        case .warn: return Color(hex: 0x4D3005)
        case .bad: return Color(hex: 0x52120F)
        case .hot, .neutral: return Color(hex: 0x2B2B30)
        }
    }
}

extension Trip {
    /// Every stop of this train as a map pin; only the two ends are named.
    var stopPins: [MapPin] {
        stops.enumerated().compactMap { index, stop in
            // Stops the server has no coordinates for are left off the map.
            guard stop.coordinate.latitude != 0 || stop.coordinate.longitude != 0 else { return nil }
            return MapPin(
                id: "stop-\(stop.code)",
                title: index == 0 || index == stops.count - 1 ? stop.name : "",
                coordinate: stop.coordinate,
                kind: .stop
            )
        }
    }

    /// The station whose board matters right now: where you get off once moving, where you board before that.
    var boardStationCode: String { isLive ? toCode : fromCode }
    var boardStationName: String { isLive ? toStation : fromStation }

    /// Where you board and get off, when the server knows the stops'
    /// coordinates. A ticket can start or end mid-route, so these are not
    /// always the ends of `route`.
    var fromCoordinate: Coordinate? { coordinate(ofStop: fromCode) ?? route.first }
    var toCoordinate: Coordinate? { coordinate(ofStop: toCode) ?? route.last }

    private func coordinate(ofStop code: String) -> Coordinate? {
        guard let stop = stops.first(where: { $0.code.uppercased() == code.uppercased() }),
              stop.coordinate.latitude != 0 || stop.coordinate.longitude != 0 else { return nil }
        return stop.coordinate
    }

    /// The rake without the locomotive.
    var coaches: [String] { formation.filter { $0 != "ENG" } }

    /// Your coach's place in the rake counted from the engine (1 is right
    /// behind it), the same wherever it is shown.
    var coachPosition: Int? {
        seat.flatMap { coaches.firstIndex(of: $0.coach) }.map { $0 + 1 }
    }
}

/// The pinned top of a train's sheet: what train, which day, where to where.
struct TrainDetailHeader: View {
    let trip: Trip
    let onClose: () -> Void

    private var day: String {
        (IST.date(isoDay: trip.journeyDate).map(IST.shortDate) ?? trip.date).uppercased()
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "tram.fill")
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(Color.onYellow)
                .frame(width: 40, height: 40)
                .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text("\(trip.number) · \(day)")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.secondary)
                    .lineLimit(1)
                Text("\(trip.fromCity) to \(trip.toCity)")
                    .font(.title2.bold())
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            Spacer(minLength: 4)
            GlassIconButton(systemImage: "xmark", label: String(localized: "Close"), action: onClose)
        }
        .accessibilityElement(children: .contain)
    }
}

/// Everything about one followed train, in the order you need it: how long
/// until it goes, the two ends, your seat, what is good to know, how this
/// train usually runs, where your coach is, and the full timetable.
struct TrainDetailPanel: View {
    @Environment(AppStore.self) private var store
    let trip: Trip
    /// Opens one of the detail screens; `HomeView` presents it.
    let onOpen: (DetailSheet) -> Void
    @State private var punctuality: Punctuality?
    /// The big departure and arrival times grow with the text size.
    @ScaledMetric(relativeTo: .largeTitle) private var timeSize: CGFloat = 46
    /// A number is on the clipboard, so the PNR tile offers to paste it.
    /// Only its kind is checked, which does not ask to paste.
    @State private var clipboardHasNumber = false
    /// The PNR was just copied; the capsule says so for a moment.
    @State private var copied = false
    @State private var copyTaps = 0
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            statusBand
            if trip.isLive {
                RideButton(title: "\(trip.number) · \(trip.name)", speed: store.train(for: trip.id)?.live?.speedKmh)
            }
            LiveActivityControl(trip: trip)
            ends
            HStack(spacing: 10) {
                ticketTile
                seatTile
            }
            goodToKnow
            forecastCard
            whereIsMyTrain
            timetable
        }
        .padding(.top, 2)
        .task(id: trip.number) {
            let result = await store.punctuality(number: trip.number)
            guard !Task.isCancelled else { return }
            punctuality = result.value
        }
        // Again when the train sets off (the departure end drops out), when a
        // delay moves the expected times, and on arrival (the card goes).
        .task(id: "\(trip.id)-\(trip.isLive)-\(trip.hasArrived)-\(trip.depTime?.timeIntervalSince1970 ?? 0)-\(trip.arrTime?.timeIntervalSince1970 ?? 0)") {
            await WeatherCenter.shared.load(for: trip)
        }
        // On opening, on coming back to the app, and once a PNR is saved.
        .task(id: "\(scenePhase == .active)-\(trip.hasTicket)") {
            await checkClipboard()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIPasteboard.changedNotification)) { _ in
            Task { await checkClipboard() }
        }
        .task(id: copyTaps) {
            guard copyTaps > 0 else { return }
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled else { return }
            copied = false
        }
    }

    // MARK: Status

    /// A coloured band across the sheet, right under the header: how the
    /// journey is going, in one line, and one line of detail under it.
    private var statusBand: some View {
        let status = self.status
        // Moving or arrived: the journey itself. Before that: how this train usually runs.
        let opensJourney = trip.isLive || trip.hasArrived
        return Button { onOpen(opensJourney ? .timeline : .punctuality) } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(status.title)
                    .font(.headline.monospacedDigit())
                    .foregroundStyle(status.kind == .neutral ? Color.primary : status.kind.color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text(status.detail)
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(Color.white.opacity(0.75))
                    .lineLimit(2)
                // Between two stops, the station the train runs through next ("we just passed X, next is Y").
                if !trip.nextStationText.isEmpty {
                    Text(trip.nextStationText)
                        .font(.footnote)
                        .foregroundStyle(Color.white.opacity(0.6))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                // The phone is riding this train, so the map shows it where you are.
                if LocationCenter.shared.isOnBoard(trip) {
                    Text("You're on board")
                        .font(.footnote)
                        .foregroundStyle(Color.white.opacity(0.6))
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(status.kind.bandFill)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint(opensJourney ? String(localized: "Opens the journey timeline") : String(localized: "Opens how this train usually runs"))
        // Edge to edge: the panel pads its content by 16 points.
        .padding(.horizontal, -16)
    }

    /// What the band says, and in which colour.
    private var status: (kind: StatusKind, title: String, detail: String) {
        if trip.isCancelled {
            let day = IST.date(isoDay: trip.journeyDate).map(IST.shortDate) ?? trip.depDay
            return (.bad, String(localized: "Cancelled"), String(localized: "\(trip.number) is not running on \(day)"))
        }
        let late = Format.span(minutes: trip.delayMinutes)
        if trip.hasArrived {
            let total = String(localized: "Total \(totalTime) · \(trip.distance)")
            return (trip.statusKind, trip.delayMinutes > 0 ? String(localized: "Arrived \(late) late") : String(localized: "Arrived on time"), total)
        }
        if trip.isLive {
            if trip.delayMinutes > 0 {
                return (trip.statusKind, String(localized: "Running \(late) late"), joined([trip.headline, trip.nextText]) ?? String(localized: "On its way. See the journey"))
            }
            return (trip.statusKind, String(localized: "On time · \(trip.headline)"), joined([trip.liveText, trip.nextText]) ?? String(localized: "On its way. See the journey"))
        }
        var parts: [String] = []
        if trip.depPlatform != "–" { parts.append(String(localized: "Platform \(trip.depPlatform)")) }
        if trip.hasTicket {
            // A waitlisted or RAC ticket says where it stands.
            if trip.statusLabel == tr("Waitlist") || (trip.statusLabel == tr("Seat") && trip.statusKind != .good) {
                parts.append(trip.statusValue)
            }
            parts.append(trip.chartPrepared ? String(localized: "Chart prepared") : String(localized: "Chart not prepared"))
        } else if let p = punctuality {
            parts.append(p.averageDelay <= 5 ? String(localized: "This train is usually on time") : String(localized: "Usually \(Format.span(minutes: p.averageDelay)) late at \(trip.toCity)"))
        }
        return (.neutral, trip.headline, joined(parts) ?? String(localized: "See how often this train runs late"))
    }

    private func joined(_ parts: [String]) -> String? {
        let parts = parts.filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// How long the journey took, door to door, once arrived.
    private var totalTime: String {
        guard let dep = trip.depTime, let arr = trip.arrTime, arr > dep else { return trip.duration }
        return Format.span(minutes: Int((arr.timeIntervalSince(dep) / 60).rounded()))
    }

    // MARK: The two ends

    private var ends: some View {
        VStack(alignment: .leading, spacing: 10) {
            end(
                symbol: "arrow.up.right.circle.fill",
                code: trip.fromCode,
                station: trip.fromStation,
                times: times(expected: trip.depTime, scheduled: trip.depScheduledTime, fallback: trip.dep),
                state: departureState,
                platform: trip.depPlatform,
                coach: trip.seat?.coach
            )
            HStack(spacing: 6) {
                Image(systemName: "clock").font(.caption2.weight(.semibold))
                Text("\(trip.duration) · \(trip.distance)").monospacedDigit()
                Rectangle().fill(Color.white.opacity(0.15)).frame(height: 1)
            }
            .font(.caption)
            .foregroundStyle(Color.secondary)
            .padding(.vertical, 2)
            .accessibilityElement(children: .combine)
            end(
                symbol: "arrow.down.right.circle.fill",
                code: trip.toCode,
                station: trip.toStation,
                times: times(expected: trip.arrTime, scheduled: trip.arrScheduledTime, fallback: trip.arr),
                state: arrivalState,
                platform: trip.arrPlatform,
                coach: nil
            )
        }
    }

    /// How one end is going: "4m late" or "On time" in its colour (nil
    /// when there is nothing live to say), then the rest of the line.
    private struct EndState {
        var lead: String?
        var kind: StatusKind = .neutral
        let rest: String
    }

    /// The time to show big, and the booked one to strike through beside it when they differ.
    private func times(expected: Date?, scheduled: Date?, fallback: String) -> (shown: String, booked: String?) {
        guard !trip.isCancelled, let expected, let scheduled else { return (fallback, nil) }
        let shown = IST.time(expected), booked = IST.time(scheduled)
        return (shown, shown == booked ? nil : booked)
    }

    private func minutesLate(_ expected: Date?, _ scheduled: Date?) -> Int {
        guard let expected, let scheduled else { return 0 }
        return max(0, Int((expected.timeIntervalSince(scheduled) / 60).rounded()))
    }

    private func minutes(until date: Date?) -> Int {
        date.map { Int(($0.timeIntervalSinceNow / 60).rounded()) } ?? 0
    }

    private var departureState: EndState {
        if trip.isCancelled { return EndState(lead: String(localized: "Cancelled"), kind: .bad, rest: trip.depDay) }
        let late = minutesLate(trip.depTime, trip.depScheduledTime)
        let lateKind: StatusKind = late >= 60 ? .bad : .warn
        if trip.isLive || trip.hasArrived {
            let ago = -minutes(until: trip.depTime)
            let rest = trip.isLive && ago > 0 ? String(localized: "departed \(Format.span(minutes: ago)) ago") : String(localized: "departed")
            return late > 0
                ? EndState(lead: String(localized: "\(Format.span(minutes: late)) late"), kind: lateKind, rest: rest)
                : EndState(lead: String(localized: "On time"), kind: .good, rest: rest)
        }
        if late > 0 { return EndState(lead: String(localized: "\(Format.span(minutes: late)) late"), kind: lateKind, rest: trip.depDay) }
        return EndState(rest: String(localized: "\(trip.depDay) · Scheduled"))
    }

    private var arrivalState: EndState {
        if trip.isCancelled { return EndState(lead: String(localized: "Cancelled"), kind: .bad, rest: trip.arrDay) }
        if trip.isLive || trip.hasArrived {
            let left = minutes(until: trip.arrTime)
            let rest = trip.hasArrived ? String(localized: "arrived") : (left > 0 ? String(localized: "arrives in \(Format.span(minutes: left))") : String(localized: "arriving now"))
            let lead = trip.delayMinutes > 0 ? String(localized: "\(Format.span(minutes: trip.delayMinutes)) late") : String(localized: "On time")
            return EndState(lead: lead, kind: trip.statusKind, rest: rest)
        }
        let late = minutesLate(trip.arrTime, trip.arrScheduledTime)
        if late > 0 { return EndState(lead: String(localized: "\(Format.span(minutes: late)) late"), kind: late >= 60 ? .bad : .warn, rest: trip.arrDay) }
        return EndState(rest: String(localized: "\(trip.arrDay) · Scheduled"))
    }

    private func end(symbol: String, code: String, station: String, times: (shown: String, booked: String?), state: EndState, platform: String, coach: String?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { onOpen(.board(code: code, name: station)) } label: {
                HStack(spacing: 6) {
                    Image(systemName: symbol)
                    Text("\(code) · \(station)").lineLimit(1).minimumScaleFactor(0.8)
                    Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(Color.secondary)
                }
                .font(.headline)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Opens the station board")
            HStack(alignment: .center) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    // "12:35 pm" on a 12-hour clock stays on one line.
                    Text(times.shown)
                        .font(.system(size: timeSize, weight: .bold).monospacedDigit())
                        .foregroundStyle(state.lead == nil ? Color.primary : state.kind.color)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    if let booked = times.booked {
                        Text(booked)
                            .font(.subheadline.monospacedDigit())
                            .strikethrough()
                            .foregroundStyle(Color.secondary)
                            .lineLimit(1)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(times.booked.map { String(localized: "\(times.shown), booked for \($0)") } ?? times.shown)
                Spacer(minLength: 8)
                HStack(alignment: .top, spacing: 8) {
                    if let coach {
                        chip(coach, caption: "Coach", label: String(localized: "Coach \(coach)"))
                    }
                    if platform != "–" {
                        chip(String(localized: "PF \(platform)"), caption: "Platform", label: String(localized: "Platform \(platform)"))
                    }
                }
            }
            Group {
                if let lead = state.lead {
                    Text("\(Text(lead).foregroundStyle(state.kind.color)) · \(state.rest)")
                } else {
                    Text(state.rest)
                }
            }
            .font(.subheadline)
            .foregroundStyle(Color.secondary)
        }
    }

    /// A yellow chip like the signs on the platform ("PF 5", "B4"), named under it.
    private func chip(_ value: String, caption: LocalizedStringKey, label: String) -> some View {
        VStack(spacing: 3) {
            Text(value)
                .font(.headline.weight(.bold).monospacedDigit())
                .foregroundStyle(Color.onYellow)
                .lineLimit(1)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            Text(caption)
                .font(.caption2)
                .foregroundStyle(Color.secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    // MARK: Ticket and seat

    private var ticketTile: some View {
        // Copy and paste sit over the tile as their own buttons: a button
        // inside another button's label would not get the tap.
        ZStack(alignment: .topTrailing) {
            tile(
                caption: "PNR",
                title: trip.hasTicket ? trip.pnr : String(localized: "Add PNR"),
                detail: trip.hasTicket
                    ? (trip.chartPrepared ? String(localized: "Chart prepared") : String(localized: "Chart not prepared"))
                    : (clipboardHasNumber ? String(localized: "Paste your PNR") : String(localized: "Tap to add")),
                detailColor: trip.hasTicket && trip.chartPrepared ? Color.green : Color.secondary,
                badge: trip.hasTicket || clipboardHasNumber ? nil : String(localized: "ADD")
            ) {
                onOpen(trip.hasTicket ? .ticket : .addPNR)
            }
            if trip.hasTicket {
                copyCapsule.padding(14)
            } else if clipboardHasNumber {
                PasteButton(payloadType: String.self) { strings in
                    let digits = strings.joined().filter(\.isNumber)
                    Task { @MainActor in onOpen(digits.count == 10 ? .pastePNR(digits) : .addPNR) }
                }
                .labelStyle(.titleOnly)
                .buttonBorderShape(.capsule)
                .controlSize(.mini)
                .tint(Color.trainYellow)
                .padding(14)
                .accessibilityLabel("Paste PNR")
            }
        }
    }

    /// Copies the PNR's digits, and says "Copied" for a moment.
    private var copyCapsule: some View {
        Button {
            UIPasteboard.general.string = trip.pnr.filter(\.isNumber)
            copied = true
            copyTaps += 1
            AccessibilityNotification.Announcement(String(localized: "PNR copied")).post()
        } label: {
            Text(copied ? String(localized: "Copied") : String(localized: "COPY"))
                .font(.caption.weight(.bold))
                .foregroundStyle(Color.trainYellow)
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(Color.trainYellow.opacity(0.18), in: Capsule())
                .touchArea(vertical: 10, horizontal: 6)
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.impact(weight: .light), trigger: copyTaps)
        .accessibilityLabel(copied ? String(localized: "PNR copied") : String(localized: "Copy PNR"))
    }

    private var seatTile: some View {
        tile(
            caption: "Seat",
            title: trip.seat.map { "\($0.coach) · \($0.berth)" } ?? (trip.hasTicket ? String(localized: "Not given yet") : "–"),
            detail: trip.seat.map { "\($0.berthType) · \($0.classCode)" } ?? (trip.hasTicket ? String(localized: "Comes with the chart") : String(localized: "Comes with your PNR")),
            badge: nil
        ) {
            onOpen(trip.hasTicket ? .ticket : .addPNR)
        }
    }

    private func tile(caption: LocalizedStringKey, title: String, detail: String, detailColor: Color = Color.secondary, badge: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(caption).textCase(.uppercase).font(.caption.weight(.semibold)).foregroundStyle(Color.secondary)
                    Spacer()
                    if let badge {
                        Text(badge)
                            .font(.caption.weight(.bold))
                            .foregroundStyle(Color.accentBlue)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(Color.accentBlue.opacity(0.16), in: Capsule())
                    }
                }
                // Room for the copy or paste capsule laid over this corner.
                .frame(minHeight: 24)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.headline.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
                    Text(detail).font(.subheadline).foregroundStyle(detailColor).lineLimit(1).minimumScaleFactor(0.8)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    /// Whether a number is on the clipboard, asked without reading it, so no paste prompt shows.
    private func checkClipboard() async {
        guard !trip.hasTicket, UIPasteboard.general.hasStrings else {
            clipboardHasNumber = false
            return
        }
        let found = (try? await UIPasteboard.general.detectedPatterns(for: [\UIPasteboard.DetectedValues.number])) ?? []
        clipboardHasNumber = found.contains(\UIPasteboard.DetectedValues.number)
    }

    // MARK: Where to stand

    /// "Stand in the middle", and which coach that is, when your coach is known.
    private var coachPlace: (title: String, detail: String)? {
        guard let coach = trip.seat?.coach, let position = trip.coachPosition, trip.coaches.count > 1 else { return nil }
        let share = Double(position - 1) / Double(trip.coaches.count - 1)
        let title = share < 0.34
            ? String(localized: "Stand near the engine")
            : (share < 0.67 ? String(localized: "Stand in the middle") : String(localized: "Stand towards the rear"))
        return (title, String(localized: "Coach \(coach) is coach \(position) of \(trip.coaches.count) from the engine"))
    }

    /// Good to Know's first row: where on the platform to wait. Opens the coach order.
    private var standRow: some View {
        Button { onOpen(.boarding) } label: {
            HStack(alignment: .center, spacing: 14) {
                PlatformBadge(number: trip.depPlatform, hot: trip.nextStop?.code == trip.fromCode)
                VStack(alignment: .leading, spacing: 2) {
                    Text(coachPlace?.title ?? String(localized: "Where to Stand")).font(.headline)
                    Text(coachPlace?.detail ?? String(localized: "Platform \(trip.depPlatform) at \(trip.fromStation). See the coach order"))
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the platform and coach order")
    }

    // MARK: Good to know

    @ViewBuilder private var goodToKnow: some View {
        Text("Good to Know").font(.title2.bold()).padding(.top, 6)
        VStack(spacing: 10) {
            standRow
            weatherRow
            ForEach(Array(notes.enumerated()), id: \.offset) { _, note in
                VStack(alignment: .leading, spacing: 0) {
                    if let station = note.station {
                        Button { onOpen(.board(code: station, name: note.stationName ?? station)) } label: {
                            HStack(spacing: 4) {
                                Text(station).font(.headline)
                                Image(systemName: "chevron.right").font(.caption.weight(.bold)).foregroundStyle(Color.secondary)
                                Spacer()
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        Divider()
                    }
                    HStack(alignment: .top, spacing: 14) {
                        Image(systemName: note.symbol)
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(note.tint)
                            .frame(width: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(note.title).font(.headline)
                            Text(note.detail).font(.subheadline).foregroundStyle(Color.secondary)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(14)
                }
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            }
        }
    }

    // MARK: Weather

    /// Good to Know's weather row: where you get off, at the time the train
    /// is there (where you board, when only that is known), with Apple's
    /// Weather mark under it as WeatherKit's terms ask.
    @ViewBuilder private var weatherRow: some View {
        if let w = WeatherCenter.shared.ends[trip.id], let end = w.arrival ?? w.departure {
            let rain = JourneyWeather.rain(end.hour.precipitationChance)
            let degrees = JourneyWeather.degrees(end.hour.celsius), condition = end.hour.condition.lowercased()
            let line = String(localized: "\(degrees), \(condition) in \(end.city)")
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 14) {
                    Image(systemName: end.hour.symbol)
                        .symbolRenderingMode(.multicolor)
                        .font(.system(size: 20, weight: .semibold))
                        .frame(width: 28)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(w.arrival == nil ? String(localized: "Departure weather") : String(localized: "Arrival weather")).font(.headline)
                        Text(rain.map { "\(line) · \($0)" } ?? line).font(.subheadline).foregroundStyle(Color.secondary)
                    }
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .combine)
                weatherAttribution.padding(.leading, 42)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
        }
    }

    /// Apple's Weather mark and a link to its data sources, as WeatherKit's terms ask.
    @ViewBuilder private var weatherAttribution: some View {
        let center = WeatherCenter.shared
        if let legal = center.legalURL {
            HStack(spacing: 8) {
                if let mark = center.markURL {
                    AsyncImage(url: mark) { image in
                        image.resizable().scaledToFit()
                    } placeholder: {
                        Text("\u{F8FF} Weather").font(.caption2.weight(.semibold))
                    }
                    .frame(height: 12)
                }
                Link("Data sources", destination: legal).font(.caption2).foregroundStyle(Color.secondary)
            }
        }
    }

    private struct Note {
        var station: String?
        var stationName: String?
        let symbol: String
        let title: String
        let detail: String
        var tint: Color = Color.primary
    }

    private var notes: [Note] {
        var list: [Note] = []
        for disruption in punctuality?.disruptions ?? [] where !disruption.title.lowercased().hasPrefix("no ") {
            list.append(Note(symbol: "exclamationmark.triangle.fill", title: disruption.title, detail: disruption.detail, tint: Color.orange))
        }
        if let w = WeatherCenter.shared.ends[trip.id], let advice = JourneyWeather.advice(departure: w.departure, arrival: w.arrival) {
            let look: (symbol: String, tint: Color) = switch advice.kind {
            case .rain: ("umbrella.fill", Color.cyan)
            case .heat: ("thermometer.sun.fill", Color.orange)
            case .cold: ("thermometer.snowflake", Color.cyan)
            }
            list.append(Note(symbol: look.symbol, title: advice.title, detail: advice.detail, tint: look.tint))
        }
        if !trip.hasArrived, !trip.isLive, trip.depPlatform != "–" {
            list.append(Note(
                station: trip.fromCode,
                stationName: trip.fromStation,
                symbol: "signpost.right.fill",
                title: String(localized: "Platform \(trip.depPlatform)"),
                detail: String(localized: "Platforms can change on the day. Trainy tells you when it does.")
            ))
        }
        if trip.isLive, trip.arrPlatform != "–" {
            list.append(Note(
                station: trip.toCode,
                stationName: trip.toStation,
                symbol: "signpost.right.fill",
                title: String(localized: "Arriving on Platform \(trip.arrPlatform)"),
                detail: String(localized: "Expected \(trip.arr). Trainy tells you if the platform changes.")
            ))
        }
        if trip.hasTicket {
            if trip.chartPrepared {
                list.append(Note(symbol: "checkmark.seal.fill", title: String(localized: "Chart prepared"), detail: String(localized: "Your coach and berth are final."), tint: Color.green))
            } else if let chance = trip.confirmChance {
                list.append(Note(symbol: "hourglass", title: String(localized: "\(Int((chance * 100).rounded()))% chance to confirm"), detail: String(localized: "Based on how this waitlist usually moves. The chart is prepared about 4 hours before departure.")))
            } else {
                list.append(Note(symbol: "doc.text", title: String(localized: "Chart not prepared yet"), detail: String(localized: "It is usually prepared about 4 hours before departure.")))
            }
        }
        if trip.depDay != trip.arrDay {
            list.append(Note(symbol: "moon.stars.fill", title: String(localized: "Overnight journey"), detail: String(localized: "Leaves on \(trip.depDay) at \(trip.dep), arrives on \(trip.arrDay) at \(trip.arr).")))
        } else {
            list.append(Note(symbol: "sun.max.fill", title: String(localized: "Same-day journey"), detail: String(localized: "Leaves at \(trip.dep) and arrives the same day at \(trip.arr).")))
        }
        return list
    }

    // MARK: Arrival forecast

    @ViewBuilder private var forecastCard: some View {
        if let p = punctuality, p.forecast.observed > 0 {
            let forecast = p.forecast
            Button { onOpen(.punctuality) } label: {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Arrival Forecast").font(.title2.bold())
                        Text("\(trip.number) over its last \(forecast.observed) runs").font(.subheadline).foregroundStyle(Color.secondary)
                    }
                    HStack(spacing: 0) {
                        figure(String(localized: "Late"), "\(Int((forecast.lateShare * 100).rounded()))%", symbol: "clock.badge.exclamationmark")
                        figure(String(localized: "Average late"), forecast.averageLate > 0 ? Format.span(minutes: forecast.averageLate) : "–", symbol: "timer")
                        figure(String(localized: "Observed"), String(localized: "\(forecast.observed) runs"), symbol: "tram")
                    }
                    VStack(spacing: 8) {
                        ForEach(forecast.bands) { band in
                            HStack(spacing: 10) {
                                Text(band.label).font(.footnote).foregroundStyle(Color.secondary).frame(width: 104, alignment: .leading)
                                GeometryReader { geo in
                                    ZStack(alignment: .leading) {
                                        Capsule().fill(Color.white.opacity(0.08))
                                        Capsule()
                                            .fill(band.kind.color)
                                            .frame(width: band.share > 0 ? max(8, geo.size.width * band.share) : 0)
                                    }
                                }
                                .frame(height: 10)
                                Text("\(Int((band.share * 100).rounded()))%")
                                    .font(.footnote.monospacedDigit())
                                    .foregroundStyle(Color.secondary)
                                    .frame(width: 38, alignment: .trailing)
                            }
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel("\(band.label): \(Int((band.share * 100).rounded())) percent")
                        }
                    }
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    private func figure(_ label: String, _ value: String, symbol: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption).foregroundStyle(Color.secondary)
            HStack(spacing: 4) {
                Image(systemName: symbol).font(.footnote)
                Text(value).font(.headline.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Where's my train

    private var whereIsMyTrain: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Where's My Train?").font(.title2.bold())
                Text(trip.formation.isEmpty ? trip.name : String(localized: "\(trip.coaches.count) coaches · \(trip.name)"))
                    .font(.subheadline)
                    .foregroundStyle(Color(hex: 0xB9D4FF))
            }
            if !trip.formation.isEmpty {
                CoachStrip(formation: trip.formation, highlight: trip.seat?.coach)
            }
            VStack(spacing: 0) {
                ForEach(Array(glance.enumerated()), id: \.offset) { index, stop in
                    HStack(spacing: 12) {
                        Circle()
                            .fill(stop.state == .departed ? Color.white.opacity(0.5) : (stop.state == .next ? Color.trainYellow : Color.clear))
                            .overlay(Circle().stroke(Color.white.opacity(0.6), lineWidth: 1.5))
                            .frame(width: 11, height: 11)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(stop.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(stop.state == .next ? String(localized: "Next · \(stop.eta)") : (stop.state == .departed ? String(localized: "Departed") : stop.eta))
                                .font(.caption)
                                .foregroundStyle(Color.white.opacity(0.65))
                        }
                        Spacer()
                        Text(stop.time).font(.subheadline.monospacedDigit())
                        Text(stop.delay).font(.caption.weight(.semibold)).foregroundStyle(stop.delayKind.color).frame(width: 64, alignment: .trailing)
                    }
                    .padding(.vertical, 8)
                    if index < glance.count - 1 { Divider().padding(.leading, 23) }
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
            .background(Color.black.opacity(0.22), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(colors: [Color(hex: 0x1F4FA0), Color(hex: 0x173A78), Color(hex: 0x10254D)], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 22, style: .continuous)
        )
        .foregroundStyle(Color.white)
    }

    /// The stop behind the train, the next one and the end of the line.
    private var glance: [Stop] {
        let stops = trip.stops
        guard let next = stops.firstIndex(where: { $0.state == .next }) else { return Array(stops.suffix(2)) }
        var picks = [next]
        if next > 0 { picks.insert(next - 1, at: 0) }
        if stops.count - 1 > next { picks.append(stops.count - 1) }
        return picks.map { stops[$0] }
    }

    // MARK: Timetable

    private var timetable: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Detailed Timetable").font(.title2.bold())
                Text("Scheduled times, with delays and platforms").font(.subheadline).foregroundStyle(Color.secondary)
            }
            Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 10) {
                GridRow {
                    Text("STATION")
                    Text("TIME")
                    Text("STATUS").gridColumnAlignment(.trailing)
                    Text("PF").gridColumnAlignment(.trailing)
                }
                .font(.caption2.weight(.semibold))
                .foregroundStyle(Color.secondary)
                ForEach(trip.stops) { stop in
                    GridRow {
                        Text(stop.name)
                            .font(.subheadline.weight(stop.state == .next ? .bold : .regular))
                            .foregroundStyle(stop.state == .departed ? Color.secondary : Color.primary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text(stop.time).font(.subheadline.monospacedDigit())
                        Text(stop.delay).font(.caption.weight(.semibold)).foregroundStyle(stop.delayKind.color).lineLimit(1)
                        Text(stop.platform).font(.subheadline.weight(.semibold).monospacedDigit())
                    }
                }
            }
            Button { onOpen(.timeline) } label: {
                HStack {
                    Text("Full Journey Timeline").font(.headline)
                    Spacer()
                    Image(systemName: "chevron.right").font(.subheadline.weight(.semibold))
                }
                .padding(.vertical, 6)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color.accentBlue)
            Link(destination: TrainyLinks.railRadar) {
                Text("Data by RailRadar").touchArea(vertical: 14, horizontal: 6)
            }
            .font(.caption2)
            .foregroundStyle(Color.secondary)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }
}

/// Floats at the bottom of a train's sheet, where the tab bar usually is.
struct TrainActionBar: View {
    @Environment(AppStore.self) private var store
    let trip: Trip
    let onOpen: (DetailSheet) -> Void
    let onRemove: () -> Void

    var body: some View {
        GlassEffectContainer(spacing: 12) {
            HStack(spacing: 12) {
                Menu {
                    Button { onOpen(.timeline) } label: { Label("Journey Timeline", systemImage: "point.topleft.down.to.point.bottomright.curvepath") }
                    Button {
                        onOpen(.boarding)
                    } label: {
                        Label("Platform & Coach", systemImage: "figure.walk")
                    }
                    if trip.hasTicket {
                        Button { onOpen(.ticket) } label: { Label("Ticket", systemImage: "ticket.fill") }
                    } else {
                        Button { onOpen(.addPNR) } label: { Label("Add PNR", systemImage: "ticket") }
                    }
                    Button { onOpen(.punctuality) } label: { Label("Punctuality", systemImage: "chart.bar.fill") }
                    Button { onOpen(.board(code: trip.boardStationCode, name: trip.boardStationName)) } label: {
                        Label("Station Board", systemImage: "list.bullet.rectangle.fill")
                    }
                    Divider()
                    Button(role: .destructive, action: onRemove) { Label("Remove from My Trains", systemImage: "trash") }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundStyle(Color.primary)
                        .frame(width: 54, height: 54)
                        .contentShape(Circle())
                }
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel("More actions")

                Spacer(minLength: 0)

                Button { onOpen(.share) } label: {
                    Label("Share", systemImage: "square.and.arrow.up")
                        .font(.headline)
                        .foregroundStyle(Color.white)
                        .padding(.horizontal, 22)
                        .frame(height: 54)
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.tint(Color.accentBlue).interactive(), in: .capsule)
            }
        }
        .frame(maxWidth: 500)
        .padding(.horizontal, 18)
        .padding(.bottom, 2)
    }
}

/// Sends this train's status as text, or your share code so friends can follow all your trains.
struct ShareTripView: View {
    @Environment(AppStore.self) private var store
    let trip: Trip
    @State private var code: String?
    @State private var message: String?
    @State private var working = false
    /// Typed here and kept until the code is created: binding the field to
    /// the store would make it disappear after the first letter.
    @State private var draftName = ""

    private var summary: String {
        String(localized: "\(trip.number) \(trip.name), \(trip.fromCity) to \(trip.toCity). \(trip.headline).")
    }

    private var storedName: String { store.userName.trimmingCharacters(in: .whitespaces) }
    private var name: String { storedName.isEmpty ? draftName.trimmingCharacters(in: .whitespaces) : storedName }

    var body: some View {
        SheetScaffold(title: String(localized: "Share Trip"), subtitle: "\(trip.number) \(trip.name) · \(trip.fromCode) → \(trip.toCode)") {
            Card {
                Text("Send the status").font(.headline)
                Text(summary).font(.subheadline).foregroundStyle(Color.secondary)
                ShareLink(item: summary) {
                    Label("Share as text", systemImage: "square.and.arrow.up")
                        .primaryLabel()
                }
                .buttonStyle(.glass)
            }

            Card {
                Text("Let friends follow live").font(.headline)
                Text("Friends type your code in their Friends tab and see this train, and the rest of My Trains, move on their map.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                if let code = code ?? store.myShare?.code {
                    Text(code)
                        .font(.system(size: 40, weight: .bold, design: .monospaced))
                        .kerning(6)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .textSelection(.enabled)
                        .accessibilityLabel("Share code \(code.map(String.init).joined(separator: " "))")
                    ShareLink(item: String(localized: "Follow my trains on Trainy: open Friends, tap Add Friend and enter \(code). \(summary)")) {
                        Label("Send code", systemImage: "paperplane.fill")
                            .primaryLabel()
                    }
                    .buttonStyle(.glassProminent)
                } else {
                    if storedName.isEmpty || !draftName.isEmpty {
                        TextField("Your first name", text: $draftName)
                            .textContentType(.givenName)
                            .submitLabel(.done)
                            .onSubmit { Task { await create() } }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(Color.white.opacity(0.1), in: Capsule())
                    }
                    Button {
                        Task { await create() }
                    } label: {
                        HStack {
                            if working { ProgressView() }
                            Text(working ? String(localized: "Creating code…") : String(localized: "Create my code")).font(.headline)
                        }
                        .primaryLabel()
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(working || name.isEmpty)
                }
                if let message {
                    Text(message).font(.footnote).foregroundStyle(Color.orange)
                }
            }
        }
    }

    private func create() async {
        guard !working, !name.isEmpty else { return }
        working = true
        message = nil
        defer { working = false }
        if storedName.isEmpty { store.userName = name }
        do {
            code = try await store.myShareCode()
        } catch {
            message = AppStore.describe(error)
        }
    }
}
