import MapKit
import SwiftUI
import TrainyCore

/// Screens opened from a train's sheet. They are presented by `HomeView`.
enum DetailSheet: Identifiable, Hashable {
    case timeline, boarding, ticket, punctuality, share, addPNR
    case board(code: String, name: String)

    var id: String {
        switch self {
        case .board(let code, _): return "board-\(code)"
        default: return String(describing: self)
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

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            statusCard
            if trip.isLive {
                RideButton(title: "\(trip.number) · \(trip.name)", speed: store.train(for: trip.id)?.live?.speedKmh)
            }
            LiveActivityControl(trip: trip)
            ends
            HStack(spacing: 10) {
                ticketTile
                seatTile
            }
            standCard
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
    }

    // MARK: Status

    private var statusCard: some View {
        // Moving or arrived: the journey itself. Before that: how this train usually runs.
        Button { onOpen(trip.isLive || trip.hasArrived ? .timeline : .punctuality) } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(trip.headline).font(.title3.weight(.semibold).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer(minLength: 6)
                    Text(trip.statusValue).font(.subheadline.weight(.semibold)).foregroundStyle(trip.statusKind.color)
                }
                if trip.isLive {
                    ProgressBar(value: trip.progress).padding(.vertical, 6)
                }
                HStack(spacing: 4) {
                    Text(statusNote)
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                }
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
                .lineLimit(2)
                // Between two stops, the station the train runs through next ("we just passed X, next is Y").
                if !trip.nextStationText.isEmpty {
                    Text(trip.nextStationText)
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                // The phone is riding this train, so the map shows it where you are.
                if LocationCenter.shared.isOnBoard(trip) {
                    Text("You're on board")
                        .font(.footnote)
                        .foregroundStyle(Color.secondary)
                        .lineLimit(1)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var statusNote: String {
        if trip.isLive {
            let parts = [trip.liveText, trip.nextText].filter { !$0.isEmpty }
            return parts.isEmpty ? String(localized: "On its way. See the journey") : parts.joined(separator: " · ")
        }
        if trip.hasArrived { return String(localized: "Arrived. See how the journey went") }
        if let p = punctuality {
            return p.averageDelay <= 5 ? String(localized: "This train is usually on time") : String(localized: "Usually \(Format.span(minutes: p.averageDelay)) late at \(trip.toCity)")
        }
        return String(localized: "See how often this train runs late")
    }

    // MARK: The two ends

    private var ends: some View {
        VStack(alignment: .leading, spacing: 10) {
            end(
                symbol: "arrow.up.right.circle.fill",
                code: trip.fromCode,
                station: trip.fromStation,
                time: trip.dep,
                note: trip.isLive || trip.hasArrived ? String(localized: "Departed") : String(localized: "\(trip.depDay) · Scheduled"),
                noteColor: Color.secondary,
                platform: trip.depPlatform
            )
            HStack(spacing: 8) {
                Image(systemName: "clock")
                Text("\(trip.duration) · \(trip.distance)").monospacedDigit()
                Rectangle().fill(Color.white.opacity(0.15)).frame(height: 1)
            }
            .font(.subheadline)
            .foregroundStyle(Color.secondary)
            .padding(.vertical, 2)
            end(
                symbol: "arrow.down.right.circle.fill",
                code: trip.toCode,
                station: trip.toStation,
                time: trip.arr,
                note: trip.isLive || trip.hasArrived ? trip.statusValue : String(localized: "\(trip.arrDay) · Scheduled"),
                noteColor: trip.isLive || trip.hasArrived ? trip.statusKind.color : Color.secondary,
                platform: trip.arrPlatform
            )
        }
    }

    private func end(symbol: String, code: String, station: String, time: String, note: String, noteColor: Color, platform: String) -> some View {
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
            HStack(alignment: .firstTextBaseline) {
                // "12:35 pm" on a 12-hour clock stays on one line.
                Text(time)
                    .font(.system(size: timeSize, weight: .bold).monospacedDigit())
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Spacer(minLength: 8)
                if platform != "–" {
                    VStack(alignment: .trailing, spacing: 0) {
                        Text("PLATFORM").font(.caption2.weight(.semibold)).foregroundStyle(Color.secondary)
                        Text(platform).font(.title.weight(.bold).monospacedDigit()).foregroundStyle(Color.trainYellow)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            Text(note).font(.subheadline).foregroundStyle(noteColor)
        }
    }

    // MARK: Ticket and seat

    private var ticketTile: some View {
        tile(
            symbol: "ticket.fill",
            title: trip.hasTicket ? String(localized: "PNR \(trip.pnr)") : String(localized: "Booking (PNR)"),
            detail: trip.hasTicket ? trip.chart : String(localized: "Tap to add"),
            badge: trip.hasTicket ? nil : String(localized: "ADD")
        ) {
            onOpen(trip.hasTicket ? .ticket : .addPNR)
        }
    }

    private var seatTile: some View {
        tile(
            symbol: "chair.lounge.fill",
            title: trip.seat.map { "\($0.coach) · \($0.berth)" } ?? String(localized: "Seat"),
            detail: trip.seat.map { "\($0.berthType) · \($0.classCode)" } ?? (trip.hasTicket ? String(localized: "Not given yet") : String(localized: "Comes with your PNR")),
            badge: nil
        ) {
            onOpen(trip.hasTicket ? .ticket : .addPNR)
        }
    }

    private func tile(symbol: String, title: String, detail: String, badge: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Image(systemName: symbol).font(.system(size: 20, weight: .semibold))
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
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
                    Text(detail).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.8)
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

    // MARK: Where to stand

    private var coachPlace: String? {
        guard let coach = trip.seat?.coach, let position = trip.coachPosition, trip.coaches.count > 1 else { return nil }
        let share = Double(position - 1) / Double(trip.coaches.count - 1)
        let count = trip.coaches.count
        if share < 0.34 { return String(localized: "Coach \(coach) stops near the engine: coach \(position) of \(count) from the engine") }
        if share < 0.67 { return String(localized: "Coach \(coach) stops in the middle: coach \(position) of \(count) from the engine") }
        return String(localized: "Coach \(coach) stops towards the rear: coach \(position) of \(count) from the engine")
    }

    private var standCard: some View {
        Button { onOpen(.boarding) } label: {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 8) {
                    Image(systemName: "figure.walk").font(.system(size: 20, weight: .semibold))
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Where to Stand").font(.headline)
                        Text(coachPlace ?? String(localized: "Platform \(trip.depPlatform) at \(trip.fromStation). See the coach order"))
                            .font(.subheadline)
                            .foregroundStyle(Color.secondary)
                            .lineLimit(2)
                    }
                }
                Spacer(minLength: 4)
                PlatformBadge(number: trip.depPlatform, hot: trip.nextStop?.code == trip.fromCode)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: Good to know

    @ViewBuilder private var goodToKnow: some View {
        Text("Good to Know").font(.title2.bold()).padding(.top, 6)
        VStack(spacing: 10) {
            weatherCard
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

    /// The forecast where you board and where you get off, for the times the train is there.
    @ViewBuilder private var weatherCard: some View {
        if let w = WeatherCenter.shared.ends[trip.id], !w.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                if let departure = w.departure, let arrival = w.arrival {
                    HStack(alignment: .top, spacing: 0) {
                        weatherEnd(departure, leaving: true)
                        Rectangle().fill(Color.white.opacity(0.1)).frame(width: 1, height: 84).padding(.horizontal, 14)
                        weatherEnd(arrival, leaving: false)
                    }
                } else if let only = w.arrival ?? w.departure {
                    weatherSingle(only, leaving: w.arrival == nil)
                }
                weatherAttribution
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
        }
    }

    private func weatherEnd(_ end: EndWeather, leaving: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(endLabel(end, leaving: leaving))
                .font(.caption.weight(.semibold))
                .foregroundStyle(Color.secondary)
                .lineLimit(1)
            HStack(spacing: 8) {
                Image(systemName: end.hour.symbol)
                    .symbolRenderingMode(.multicolor)
                    .font(.system(size: 26))
                Text(JourneyWeather.degrees(end.hour.celsius))
                    .font(.system(size: 30, weight: .bold).monospacedDigit())
            }
            Text(end.hour.condition).font(.subheadline).lineLimit(1).minimumScaleFactor(0.8)
            if let rain = JourneyWeather.rain(end.hour.precipitationChance) {
                Label(rain, systemImage: "drop.fill").font(.caption.weight(.semibold)).foregroundStyle(Color.cyan)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func endLabel(_ end: EndWeather, leaving: Bool) -> String {
        let time = IST.time(end.time)
        return leaving ? String(localized: "Leaving \(end.code) · \(time)") : String(localized: "Arriving \(end.code) · \(time)")
    }

    /// One end only (on board, the departure is behind you): the conditions move to the right.
    private func weatherSingle(_ end: EndWeather, leaving: Bool) -> some View {
        HStack(alignment: .bottom) {
            VStack(alignment: .leading, spacing: 4) {
                Text(endLabel(end, leaving: leaving))
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.secondary)
                HStack(spacing: 8) {
                    Image(systemName: end.hour.symbol).symbolRenderingMode(.multicolor).font(.system(size: 26))
                    Text(JourneyWeather.degrees(end.hour.celsius)).font(.system(size: 30, weight: .bold).monospacedDigit())
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 4) {
                Text(end.hour.condition).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                if let rain = JourneyWeather.rain(end.hour.precipitationChance) {
                    Label(rain, systemImage: "drop.fill").font(.caption.weight(.semibold)).foregroundStyle(Color.cyan)
                }
            }
        }
        .accessibilityElement(children: .combine)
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
                            Text(working ? "Creating code…" : "Create my code" as LocalizedStringKey).font(.headline)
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
