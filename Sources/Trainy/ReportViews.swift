import SwiftUI
import TrainyCore

/// Which full-page report the Passport opens.
enum ReportPage: String, Identifiable {
    case delays, trains
    var id: String { rawValue }
}

// MARK: - Delay Report

/// How late your trains ran, styled as an Indian station departure board.
struct DelayReportView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var year: Int?

    private static let bar = Color(hex: 0x2C0709)
    private static let amber = Color(hex: 0xFFB020)
    private static let blush = Color(hex: 0xFFC9C2)

    private var trips: [PastTrip] {
        year.map { y in store.pastTrips.filter { $0.date.hasPrefix("\(y)-") } } ?? store.pastTrips
    }
    private var period: String { year.map(String.init) ?? String(localized: "All-Time") }

    var body: some View {
        let report = DelayReport(trips)
        ReportScaffold(
            title: String(localized: "Delay Report"),
            ink: .white,
            barBackground: Self.bar,
            buttonFill: Color.white.opacity(0.18),
            chipFill: Color.white.opacity(0.16),
            heroColors: [Self.bar, Color(hex: 0x7A0E12), Color(hex: 0xB01519)],
            scheme: .dark,
            empty: report.journeys == 0,
            years: Passport.years(store.pastTrips),
            year: $year,
            shareText: summary(report)
        ) {
            hero(report)
        } sections: {
            sections(report)
        }
    }

    // MARK: Hero

    private func hero(_ r: DelayReport) -> some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack {
                Text("TRAINY · DELAY BOARD")
                Spacer()
                Text(period.uppercased())
            }
            .font(.system(size: 12, weight: .semibold, design: .monospaced))
            .kerning(1)
            .foregroundStyle(Self.amber)
            .padding(.bottom, 10)
            .overlay(alignment: .bottom) { Rectangle().fill(Self.amber).frame(height: 2) }

            if r.journeys == 0 {
                lostBoard(r)
                VStack(alignment: .leading, spacing: 6) {
                    Text(r.unknown > 0 ? String(localized: "No delays known yet") : String(localized: "No journeys yet")).font(.title.bold())
                    Text(r.unknown > 0
                         ? String(localized: "Trains added after they ran have no live record, so how late they were isn't known. Follow a train before it leaves and its delay shows here.")
                         : String(localized: "Trains you follow move here once they arrive, with how late they ran."))
                        .font(.subheadline)
                        .foregroundStyle(Self.blush)
                }
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(r.latePercent)%").font(.system(size: 54, weight: .bold)).kerning(-1.5)
                    Text("of my trains arrived late").font(.title3.weight(.semibold))
                    Text("\(r.late) of \(r.journeys) journeys reached after the scheduled time")
                        .font(.subheadline)
                        .foregroundStyle(Self.blush)
                    if r.unknown > 0 {
                        Text(r.unknown == 1
                             ? String(localized: "1 journey added after it ran is left out: its delay isn't known.")
                             : String(localized: "\(r.unknown) journeys added after they ran are left out: their delays aren't known."))
                            .font(.footnote)
                            .foregroundStyle(Self.blush.opacity(0.8))
                            .padding(.top, 4)
                    }
                }

                lostBoard(r)

                if let worst = r.worst {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Worst delay").font(.title2.bold())
                        ViewThatFits(in: .horizontal) {
                            worstRow(worst, pitch: 2.6)
                            worstRow(worst, pitch: 2.2)
                            worstRow(worst, pitch: 1.8)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .frame(maxWidth: .infinity)
                        .background(Color(hex: 0x0B0B0D), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("\(Format.span(minutes: worst.delayMinutes)) late on \(worst.number), \(worst.fromCode) to \(worst.toCode)")
                    }
                }

                if !r.mostDelayed.isEmpty { mostDelayed(r) }
            }
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 20)
        .padding(.top, 8)
        .padding(.bottom, 30)
    }

    private func lostBoard(_ r: DelayReport) -> some View {
        let hours = String(format: "%02d", r.lateMinutes / 60), minutes = String(format: "%02d", r.lateMinutes % 60)
        let caption = r.journeys == 0 ? String(localized: "NOTHING LOST TO DELAYS YET")
            : r.late == 0 ? String(localized: "LOST TO DELAYS · EVERY TRAIN ON TIME")
            : String(localized: "LOST TO DELAYS · LATE TRAINS AVERAGED \(Format.span(minutes: r.averageLateMinutes).uppercased())")
        return VStack(alignment: .leading, spacing: 12) {
            ViewThatFits(in: .horizontal) {
                lostRow(hours, minutes, big: 8, small: 3)
                lostRow(hours, minutes, big: 6.5, small: 2.6)
                lostRow(hours, minutes, big: 5, small: 2.2)
            }
            Text(caption)
                .font(.system(size: 10.5, weight: .medium, design: .monospaced))
                .kerning(0.6)
                .foregroundStyle(Self.amber.opacity(0.7))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(hex: 0x0B0B0D), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.black.opacity(0.6), lineWidth: 2))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(Format.span(minutes: r.lateMinutes)) lost to delays")
    }

    private func lostRow(_ hours: String, _ minutes: String, big: CGFloat, small: CGFloat) -> some View {
        HStack(alignment: .bottom, spacing: 8) {
            LEDText(text: hours, pitch: big, color: Self.amber)
            LEDText(text: "HRS", pitch: small, color: Self.amber)
            LEDText(text: minutes, pitch: big, color: Self.amber).padding(.leading, 6)
            LEDText(text: "MIN", pitch: small, color: Self.amber)
        }
    }

    /// `Format.span` kept in English: the lamp font only has Latin letters.
    private static func ledSpan(_ minutes: Int) -> String {
        let total = max(0, minutes), days = total / 1440, hours = total % 1440 / 60, mins = total % 60
        if days > 0 { return hours > 0 ? "\(days)d \(hours)h" : "\(days)d" }
        if hours > 0 { return mins > 0 ? "\(hours)h \(mins)m" : "\(hours)h" }
        return "\(mins)m"
    }

    private func worstRow(_ worst: PastTrip, pitch: CGFloat) -> some View {
        HStack(spacing: 12) {
            LEDText(text: Self.ledSpan(worst.delayMinutes), pitch: pitch, color: Color(hex: 0xFF4D3D))
            Spacer(minLength: 0)
            LEDText(text: worst.number, pitch: pitch, color: Self.amber)
            Spacer(minLength: 0)
            LEDText(text: "\(worst.fromCode)-\(worst.toCode)", pitch: pitch, color: Self.amber)
        }
    }

    private func mostDelayed(_ r: DelayReport) -> some View {
        let most = r.mostDelayed[0]
        let longest = Double(max(most.minutes, 1))
        return VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Most delayed train").font(.title2.bold())
                Text("\(most.name) · \(Format.span(minutes: most.minutes)) late in total")
                    .font(.subheadline)
                    .foregroundStyle(Self.blush)
            }
            ForEach(r.mostDelayed) { train in
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(train.number).font(.system(size: 15, weight: .semibold, design: .monospaced))
                        Text(train.name).font(.caption).foregroundStyle(Self.blush).lineLimit(1)
                    }
                    .frame(width: 112, alignment: .leading)
                    GeometryReader { geo in
                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                            .fill(Color(hex: 0xFF5A4E))
                            .frame(width: max(8, geo.size.width * Double(train.minutes) / longest))
                    }
                    .frame(height: 22)
                    Text(Format.span(minutes: train.minutes)).font(.subheadline.weight(.semibold)).frame(width: 62, alignment: .trailing)
                }
            }
        }
    }

    // MARK: White sections

    @ViewBuilder private func sections(_ r: DelayReport) -> some View {
        ReportSection(title: String(localized: "My Punctuality"), share: String(localized: "My trains ran \(Format.span(minutes: r.lateMinutes)) late in total (\(period)). Tracked with Trainy.")) {
            BigStat(value: Format.span(minutes: r.lateMinutes), unit: String(localized: "late"), note: String(localized: "across every arrival"))
            VStack(spacing: 12) {
                ForEach(r.bands) { band in
                    BandBar(label: band.label, percent: band.percent, color: tone(band.tone))
                }
            }
            .padding(.top, 10)
        }
        ReportSection(title: String(localized: "Train Performance"), share: String(localized: "\(r.latePercent)% of my trains arrived late (\(period)). Tracked with Trainy.")) {
            BigStat(value: "\(r.latePercent)%", unit: String(localized: "late arrivals"))
            VStack(spacing: 14) {
                ForEach(r.byTrain) { share in
                    ShareBar(badge: TrainKind.of(name: share.name, number: share.code).badge, badgeColor: TrainKind.of(name: share.name, number: share.code).livery.body,
                             title: "\(share.code) \(share.name)", share: share)
                }
            }
            .padding(.top, 10)
        }
        if let worst = r.worstStation {
            ReportSection(title: String(localized: "Station Performance"), share: String(localized: "\(worst.percent)% of my trains reached \(worst.name) late. Tracked with Trainy.")) {
                BigStat(value: "\(worst.percent)%", unit: String(localized: "late at \(worst.name)"))
                VStack(spacing: 14) {
                    ForEach(r.byStation) { share in
                        ShareBar(badge: share.code, badgeColor: Color(hex: 0x2B2F38), title: share.name, share: share)
                    }
                }
                .padding(.top, 10)
            }
        }
        if !r.lateTrips.isEmpty {
            ReportSection(title: String(localized: "Late Arrivals"), share: String(localized: "\(r.lateTrips.count) late arrivals, worst \(Format.span(minutes: r.lateTrips[0].delayMinutes)). Tracked with Trainy.")) {
                BigStat(value: "\(r.lateTrips.count)", unit: String(localized: "total"))
                VStack(spacing: 10) {
                    ForEach(r.lateTrips) { trip in
                        HStack(spacing: 8) {
                            Text(trip.number).font(.system(size: 16, weight: .medium, design: .monospaced)).frame(width: 60, alignment: .leading)
                            Text(Format.span(minutes: trip.delayMinutes)).font(.callout.weight(.semibold)).foregroundStyle(Color(hex: 0xE5383B)).frame(width: 72, alignment: .leading)
                            Text("\(trip.fromCode)–\(trip.toCode)").font(.callout).foregroundStyle(Color.secondary).lineLimit(1)
                            Spacer(minLength: 4)
                            Text(IST.date(isoDay: trip.date).map(IST.monthDayYear) ?? trip.date).font(.callout).foregroundStyle(Color.secondary).lineLimit(1)
                        }
                    }
                }
                .padding(.top, 10)
            }
        }
    }

    private func tone(_ tone: DelayBand.Tone) -> Color {
        switch tone {
        case .good: Color(hex: 0x12A150)
        case .warn: Color(hex: 0xF5A524)
        case .bad: Color(hex: 0xE5383B)
        case .worst: Color(hex: 0xB3141B)
        case .muted: Color(hex: 0x6B7280)
        }
    }

    private func summary(_ r: DelayReport) -> String {
        guard r.journeys > 0 else { return String(localized: "My Trainy Delay Report") }
        let lost = Format.span(minutes: r.lateMinutes)
        if let worst = r.worst {
            return String(localized: "My Trainy Delay Report (\(period)): \(r.latePercent)% of my trains arrived late, \(lost) lost to delays. Worst: \(Format.span(minutes: worst.delayMinutes)) on \(worst.number).")
        }
        return String(localized: "My Trainy Delay Report (\(period)): \(r.latePercent)% of my trains arrived late, \(lost) lost to delays.")
    }
}

/// Dot-matrix lettering, like the boards on Indian Railways platforms.
/// Each character is a 5×7 grid of lamps; `pitch` is the distance between
/// lamps, so the view is always `7 × pitch` tall and sizes itself exactly.
struct LEDText: View {
    let text: String
    let pitch: CGFloat
    let color: Color

    var body: some View {
        let glyphs = text.uppercased().map(LEDFont.glyph)
        let columns = max(glyphs.count * 6 - 1, 1)
        Canvas { context, _ in
            let lamp = pitch * 0.76
            for (index, rows) in glyphs.enumerated() {
                for row in 0..<7 {
                    for column in 0..<5 {
                        let lit = rows[row] & (1 << (4 - column)) != 0
                        let rect = CGRect(x: CGFloat(index * 6 + column) * pitch, y: CGFloat(row) * pitch, width: lamp, height: lamp)
                        context.fill(Path(ellipseIn: rect), with: .color(lit ? color : color.opacity(0.08)))
                    }
                }
            }
        }
        .frame(width: CGFloat(columns) * pitch, height: 7 * pitch)
        .shadow(color: color.opacity(0.5), radius: pitch * 0.9)
        .accessibilityLabel(text)
    }
}

/// A classic 5×7 lamp font. Each row is five bits, leftmost lamp first.
enum LEDFont {
    static func glyph(_ character: Character) -> [UInt8] {
        table[character] ?? table[" "]!
    }

    private static let table: [Character: [UInt8]] = [
        " ": [0, 0, 0, 0, 0, 0, 0],
        "-": [0, 0, 0, 0b11111, 0, 0, 0],
        ":": [0, 0b01100, 0b01100, 0, 0b01100, 0b01100, 0],
        ".": [0, 0, 0, 0, 0, 0b01100, 0b01100],
        "0": [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
        "1": [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        "2": [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
        "3": [0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110],
        "4": [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
        "5": [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
        "6": [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
        "7": [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
        "8": [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
        "9": [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
        "A": [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        "B": [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
        "C": [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
        "D": [0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100],
        "E": [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
        "F": [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
        "G": [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01111],
        "H": [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        "I": [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        "J": [0b00111, 0b00010, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100],
        "K": [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
        "L": [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
        "M": [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
        "N": [0b10001, 0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001],
        "O": [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
        "P": [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
        "Q": [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
        "R": [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
        "S": [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
        "T": [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
        "U": [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
        "V": [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
        "W": [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b10101, 0b01010],
        "X": [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
        "Y": [0b10001, 0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100],
        "Z": [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
    ]
}

// MARK: - Train Stats

/// The trains, classes and berths you travel in.
struct TrainStatsView: View {
    @Environment(AppStore.self) private var store
    @State private var year: Int?
    @State private var metric = Metric.journeys

    enum Metric: String, CaseIterable {
        case journeys = "Journeys", hours = "Hours", distance = "Distance"

        var title: String {
            switch self {
            case .journeys: String(localized: "Journeys")
            case .hours: String(localized: "Hours")
            case .distance: String(localized: "Distance")
            }
        }
    }

    static let navy = Color(hex: 0x16235C)
    private static let lavender = Color(hex: 0xDCD3FF)

    private var trips: [PastTrip] {
        year.map { y in store.pastTrips.filter { $0.date.hasPrefix("\(y)-") } } ?? store.pastTrips
    }
    private var period: String { year.map(String.init) ?? String(localized: "All-Time") }

    var body: some View {
        let stats = TrainStats(trips)
        ReportScaffold(
            title: String(localized: "Train Stats"),
            ink: Self.navy,
            barBackground: Self.lavender,
            buttonFill: Color.white.opacity(0.55),
            chipFill: Color.white.opacity(0.6),
            heroColors: [Self.lavender, Color(hex: 0xCFD9FF), Color(hex: 0xB4E0FF), Color(hex: 0x3F7FD8)],
            scheme: .light,
            empty: stats.journeys == 0,
            years: Passport.years(store.pastTrips),
            year: $year,
            shareText: summary(stats)
        ) {
            hero(stats)
        } sections: {
            sections(stats)
        }
    }

    // MARK: Hero

    private func hero(_ s: TrainStats) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            if s.journeys == 0 {
                VStack(alignment: .leading, spacing: 6) {
                    Text("No trains yet").font(.title.bold())
                    Text("Every train you finish a journey on shows up here: the kind of train, your class and your berth.")
                        .font(.subheadline)
                        .opacity(0.75)
                }
                .padding(.horizontal, 20)
                track(height: 44) { RakeView(kind: .express, cars: 3, height: 44).padding(.leading, 20).opacity(0.35) }
                    .clipped()
                    .accessibilityHidden(true)
            } else {
                HStack(alignment: .top, spacing: 10) {
                    headline(String(localized: "Total Trains"), "\(s.trains.count)", s.journeys == 1 ? String(localized: "1 journey") : String(localized: "\(s.journeys) journeys"), chip: s.topKindShare)
                    if let t = s.longest {
                        headline(String(localized: "Longest Ride"), Format.span(minutes: t.durationMinutes), "\(t.fromCode) → \(t.toCode)", chip: t.number)
                    }
                    if let t = s.shortest {
                        headline(String(localized: "Shortest Ride"), Format.span(minutes: t.durationMinutes), "\(t.fromCode) → \(t.toCode)", chip: t.number)
                    }
                }
                .padding(.horizontal, 20)

                if let top = s.mostRidden {
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Most ridden train").font(.headline)
                        Text(top.name).font(.system(size: 40, weight: .medium)).kerning(-0.8).lineLimit(1).minimumScaleFactor(0.6)
                        Text("\(top.number) · \(top.journeys == 1 ? String(localized: "1 journey") : String(localized: "\(top.journeys) journeys")) · \(Format.span(minutes: top.minutes))")
                            .font(.callout)
                            .foregroundStyle(Color(hex: 0x2C4FA8))
                    }
                    .padding(.horizontal, 20)
                    railYard(s)
                }
            }
        }
        .foregroundStyle(Self.navy)
        .padding(.top, 6)
    }

    private func headline(_ title: String, _ value: String, _ sub: String, chip: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.subheadline.weight(.semibold))
            Text(value).font(.system(size: 24, weight: .medium)).lineLimit(1).minimumScaleFactor(0.7)
            Text(sub).font(.caption).opacity(0.7).lineLimit(1).minimumScaleFactor(0.8)
            if let chip {
                Text(chip)
                    .font(.system(size: 11.5, weight: .medium, design: .monospaced))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.55), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .padding(.top, 6)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The most ridden train big on the first line, the next three on their own rails.
    private func railYard(_ s: TrainStats) -> some View {
        let others = Array(s.trains.dropFirst().prefix(3))
        return VStack(alignment: .leading, spacing: 0) {
            if let top = s.mostRidden {
                track(height: 55) { RakeView(kind: top.kind, cars: 3, height: 55).padding(.leading, 16) }
            }
            ForEach(others) { train in
                track(height: 44) {
                    HStack(alignment: .bottom, spacing: 12) {
                        VStack(alignment: .leading, spacing: 0) {
                            Text("\(train.number) \(train.name)").font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(train.journeys == 1 ? String(localized: "1 journey") : String(localized: "\(train.journeys) journeys")).font(.caption).opacity(0.75)
                        }
                        .frame(width: 140, alignment: .leading)
                        .padding(.bottom, 6)
                        RakeView(kind: train.kind, cars: 3, height: 38)
                    }
                    .padding(.leading, 20)
                }
            }
        }
        .padding(.bottom, 26)
        .frame(maxWidth: .infinity, alignment: .leading)
        .clipped()
        .accessibilityElement(children: .combine)
    }

    /// One rail line. The train sits in an overlay so a rake longer than the
    /// screen runs off the edge instead of widening the page.
    private func track<Content: View>(height: CGFloat, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.clear
                .frame(height: height)
                .overlay(alignment: .bottomLeading) { content().fixedSize() }
            Rectangle().fill(Color.white.opacity(0.4)).frame(height: 2)
            Rectangle().fill(Color.white.opacity(0.2)).frame(height: 1).padding(.top, 2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 22)
    }

    // MARK: White sections

    @ViewBuilder private func sections(_ s: TrainStats) -> some View {
        ReportSection(title: String(localized: "Train Types"), share: String(localized: "\(s.kinds.count) kinds of train so far. Tracked with Trainy.")) {
            BigStat(value: "\(s.kinds.count)", unit: s.kinds.count == 1 ? String(localized: "kind of train") : String(localized: "kinds of train"), note: String(localized: "Grouped by Indian Railways service"))
            HStack(spacing: 6) {
                ForEach(Metric.allCases, id: \.self) { m in
                    Button { withAnimation(.snappy) { metric = m } } label: {
                        Text(m.title)
                            .font(.subheadline.weight(metric == m ? .semibold : .medium))
                            .foregroundStyle(metric == m ? Color.primary : Color.secondary)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(metric == m ? Color.primary.opacity(0.06) : Color.clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(metric == m ? .isSelected : [])
                }
            }
            .padding(.vertical, 6)
            // Biggest bar first for the chosen metric; ties keep the journeys order.
            let values = s.kinds.enumerated()
                .map { (kind: $1.kind, value: value(of: $1), order: $0) }
                .sorted { $0.value != $1.value ? $0.value > $1.value : $0.order < $1.order }
            let top = Double(max(values.map(\.value).max() ?? 1, 1))
            VStack(spacing: 10) {
                ForEach(values, id: \.kind) { item in
                    HStack(spacing: 10) {
                        Text(item.kind.title).font(.callout.weight(.medium)).frame(width: 104, alignment: .leading)
                        GeometryReader { geo in
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(Color(hex: 0x1F6FEB))
                                .frame(width: max(8, geo.size.width * Double(item.value) / top))
                        }
                        .frame(height: 22)
                        Text(label(item.value)).font(.callout).foregroundStyle(Color.secondary).frame(width: 64, alignment: .trailing)
                    }
                }
            }
        }

        let classes = s.classes.filter { $0.count > 0 }
        let berths = s.berths.filter { $0.count > 0 }
        ReportSection(title: String(localized: "Class and Berth"), share: classShare(classes)) {
            if classes.isEmpty && berths.isEmpty {
                Text("Add trains with their PNR to see your classes and berths.").font(.callout).foregroundStyle(Color.secondary)
            }
            if !classes.isEmpty {
                legend(classes, colors: [0x0B2E6B, 0x1F5BD8, 0x4C8DF6, 0x8CC0FF, 0xC9DEFF, 0x6D8FD6, 0x3346A3, 0xA9B8DA])
            }
            if !classes.isEmpty && !berths.isEmpty { Divider().padding(.vertical, 4) }
            if !berths.isEmpty {
                legend(berths, colors: [0x12A150, 0xF59E0B, 0x1F5BD8, 0x6DD39B, 0x8CC0FF, 0x9AA3B5])
            }
        }

        ReportSection(title: String(localized: "Your Regulars"), share: s.regulars.first.map { String(localized: "I've taken \($0.number) \($0.name) \($0.journeys) times. Tracked with Trainy.") } ?? String(localized: "Tracked with Trainy.")) {
            if let regular = s.regulars.first {
                BigStat(value: regular.number, unit: "× \(regular.journeys)", note: String(localized: "\(regular.name) is your most repeated train"))
            } else {
                BigStat(value: String(localized: "None"), unit: "", note: String(localized: "No repeat trains yet."))
            }
        }

        if let longest = s.longest {
            ReportSection(title: String(localized: "Longest and Shortest"), share: String(localized: "Longest train ride: \(Format.span(minutes: longest.durationMinutes)) on \(longest.number). Tracked with Trainy.")) {
                HStack(alignment: .top, spacing: 12) {
                    rideCard(String(localized: "Longest ride"), longest)
                    if let shortest = s.shortest { rideCard(String(localized: "Shortest ride"), shortest) } else { Color.clear.frame(maxWidth: .infinity) }
                }
                .padding(.top, 4)
            }
        }
    }

    private func legend(_ rows: [Tally], colors: [UInt32]) -> some View {
        VStack(spacing: 10) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                HStack(spacing: 12) {
                    RoundedRectangle(cornerRadius: 5, style: .continuous)
                        .fill(Color(hex: colors[index % colors.count]))
                        .frame(width: 18, height: 18)
                    Text(row.name).font(.body)
                    Spacer()
                    Text("\(row.count)").font(.body.weight(.medium))
                    Text("\(row.percent)%").font(.body).foregroundStyle(Color.secondary).frame(width: 44, alignment: .trailing)
                }
            }
        }
    }

    private func rideCard(_ title: String, _ trip: PastTrip) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.subheadline).foregroundStyle(Color.secondary)
            Text(Format.span(minutes: trip.durationMinutes)).font(.title2.weight(.medium))
            Text(IST.date(isoDay: trip.date).map(IST.monthDayYear) ?? trip.date).font(.caption).foregroundStyle(Color.secondary)
            Color.clear
                .frame(height: 28)
                .overlay(alignment: .leading) { RakeView(kind: TrainKind.of(name: trip.name, number: trip.number), cars: 1, height: 28) }
                .clipped()
                .padding(.vertical, 10)
            Text("\(trip.number) · \(trip.fromCode)–\(trip.toCode)")
                .font(.system(size: 12, weight: .medium, design: .monospaced))
                .foregroundStyle(Color.secondary)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.primary.opacity(0.1), lineWidth: 1.5))
    }

    private func value(of share: KindShare) -> Int {
        switch metric {
        case .journeys: share.journeys
        case .hours: share.minutes
        case .distance: share.km
        }
    }

    private func label(_ value: Int) -> String {
        switch metric {
        case .journeys: "\(value)"
        case .hours: Format.span(minutes: value)
        case .distance: Format.km(value)
        }
    }

    private func classShare(_ classes: [Tally]) -> String {
        guard let top = classes.max(by: { $0.count < $1.count }) else { return String(localized: "Tracked with Trainy.") }
        return String(localized: "I travel \(top.name) most often (\(top.percent)%). Tracked with Trainy.")
    }

    private func summary(_ s: TrainStats) -> String {
        guard let top = s.mostRidden else { return String(localized: "My Trainy Train Stats") }
        return String(localized: "My Trainy Train Stats (\(period)): \(s.trains.count) trains over \(s.journeys) journeys. Most ridden: \(top.number) \(top.name).")
    }
}

// MARK: - Shared pieces

/// A pinned coloured bar (close, title, share, period chips) over a coloured
/// hero that runs into white sections, like the Passport detail page.
struct ReportScaffold<Hero: View, Sections: View>: View {
    let title: String
    let ink: Color
    let barBackground: Color
    let buttonFill: Color
    let chipFill: Color
    /// Top to bottom; the first should match `barBackground`.
    let heroColors: [Color]
    /// Status bar and system sheet style for this page.
    let scheme: ColorScheme
    /// With nothing to show, the hero fills the screen and there are no sections.
    let empty: Bool
    let years: [Int]
    @Binding var year: Int?
    let shareText: String
    @ViewBuilder let hero: () -> Hero
    @ViewBuilder let sections: () -> Sections
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Button { dismiss() } label: { round("xmark") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Close")
                    Spacer()
                    Text(title).font(.headline)
                    Spacer()
                    ShareLink(item: shareText) { round("square.and.arrow.up") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Share \(title)")
                }
                ScrollView(.horizontal) {
                    HStack(spacing: 6) {
                        chip(String(localized: "All-Time"), selected: year == nil) { year = nil }
                        ForEach(years, id: \.self) { value in
                            chip(String(value), selected: year == value) { year = value }
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            .foregroundStyle(ink)
            .padding(.horizontal, 16)
            .padding(.top, 6)
            .padding(.bottom, 14)
            .background(barBackground)

            ScrollView {
                VStack(spacing: 0) {
                    Group {
                        if empty {
                            hero().containerRelativeFrame(.vertical, alignment: .top)
                        } else {
                            hero()
                        }
                    }
                    .frame(maxWidth: 640, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .background(LinearGradient(colors: heroColors, startPoint: .top, endPoint: .bottom))

                    if !empty {
                        VStack(spacing: 0) { sections() }
                            .frame(maxWidth: 640)
                            .padding(.bottom, 48)
                            .frame(maxWidth: .infinity)
                            .background(Color.white)
                            .environment(\.colorScheme, .light)
                    }
                }
            }
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize)
            .background {
                // Overscroll shows the hero colour at the top and the page colour at the bottom.
                VStack(spacing: 0) {
                    heroColors.first ?? barBackground
                    empty ? (heroColors.last ?? barBackground) : Color.white
                }
                .ignoresSafeArea(edges: .bottom)
            }
        }
        .background(barBackground.ignoresSafeArea())
        .preferredColorScheme(scheme)
    }

    private func round(_ symbol: String) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 18, weight: .semibold))
            .frame(width: 44, height: 44)
            .background(buttonFill, in: Circle())
    }

    private func chip(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            Text(title.uppercased())
                .font(.subheadline.weight(selected ? .semibold : .medium))
                .kerning(0.4)
                .opacity(selected ? 1 : 0.7)
                .padding(.horizontal, 16)
                .padding(.vertical, 9)
                .background(selected ? chipFill : Color.clear, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// A white section with a bold title and a Share pill.
struct ReportSection<Content: View>: View {
    let title: String
    let share: String
    @ViewBuilder let content: () -> Content

    var body: some View {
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
        .foregroundStyle(Color.primary)
        .padding(.horizontal, 20)
        .padding(.top, 24)
        .padding(.bottom, 28)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .bottom) { Divider() }
    }
}

/// "7h 52m late" with the number big and the unit grey, plus an optional line under it.
struct BigStat: View {
    let value: String
    let unit: String
    var note: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(value).font(.system(size: 52, weight: .bold)).kerning(-1.5)
                Text(unit).font(.system(size: 30)).foregroundStyle(Color.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            if let note {
                Text(note).font(.body).foregroundStyle(Color.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// One delay band: label, a bar out of 100%, and the percentage.
struct BandBar: View {
    let label: String
    let percent: Int
    let color: Color

    var body: some View {
        HStack(spacing: 10) {
            Text(label).font(.callout.weight(.medium)).frame(width: 108, alignment: .leading)
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.06))
                    if percent > 0 {
                        Capsule().fill(color).frame(width: max(18, geo.size.width * Double(percent) / 100))
                    }
                }
            }
            .frame(height: 18)
            Text("\(percent)%").font(.callout).foregroundStyle(Color.secondary).frame(width: 44, alignment: .trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

/// A train or station with how often it was late, and a red bar.
struct ShareBar: View {
    let badge: String
    let badgeColor: Color
    let title: String
    let share: LateShare

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                Text(badge)
                    .font(.system(size: 11, weight: .bold))
                    .kerning(0.4)
                    .foregroundStyle(Color.white)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(badgeColor, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                Text(title).font(.body.weight(.medium)).lineLimit(1)
                Spacer(minLength: 6)
                Text("\(Text("\(share.percent)%").fontWeight(.semibold)) \(Text("(\(share.late)/\(share.total))").foregroundStyle(Color.secondary))")
                    .font(.body)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.06))
                    if share.percent > 0 {
                        Capsule().fill(Color(hex: 0xE5383B)).frame(width: geo.size.width * Double(share.percent) / 100)
                    }
                }
            }
            .frame(height: 14)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Train art

struct Livery {
    let body: Color
    let band: Color
    let roof: Color
    let loco: Color?
    let nose: Bool
}

extension TrainKind {
    var livery: Livery {
        switch self {
        case .rajdhani: Livery(body: Color(hex: 0xA8232B), band: Color(hex: 0xF1E2C2), roof: Color(hex: 0x5E1418), loco: Color(hex: 0xC9302C), nose: false)
        case .vandeBharat: Livery(body: Color(hex: 0xF7F8FB), band: Color(hex: 0x1F5BD8), roof: Color(hex: 0xC9CFDA), loco: nil, nose: true)
        case .shatabdi: Livery(body: Color(hex: 0x25408F), band: Color(hex: 0xE9DFC6), roof: Color(hex: 0x16295E), loco: Color(hex: 0x2A4FA8), nose: false)
        case .duronto: Livery(body: Color(hex: 0xF2C230), band: Color(hex: 0x2E8B57), roof: Color(hex: 0x9C7A12), loco: Color(hex: 0xC9302C), nose: false)
        case .tejas: Livery(body: Color(hex: 0xE9A23B), band: Color(hex: 0x3A2A1A), roof: Color(hex: 0x8A5A14), loco: Color(hex: 0xC9302C), nose: false)
        case .humsafar: Livery(body: Color(hex: 0x2E6FD8), band: Color(hex: 0xF4F1EA), roof: Color(hex: 0x1B3F82), loco: Color(hex: 0xC9302C), nose: false)
        case .garibRath: Livery(body: Color(hex: 0x2E8B57), band: Color(hex: 0xF2C230), roof: Color(hex: 0x1C5636), loco: Color(hex: 0xC9302C), nose: false)
        case .superfast, .express, .local: Livery(body: Color(hex: 0x3E62A8), band: Color(hex: 0xDCE5F4), roof: Color(hex: 0x24396A), loco: Color(hex: 0xC9302C), nose: false)
        }
    }

    /// Three letters for a small badge.
    var badge: String {
        switch self {
        case .rajdhani: "RAJ"
        case .vandeBharat: "VB"
        case .shatabdi: "SHT"
        case .duronto: "DRT"
        case .tejas: "TEJ"
        case .humsafar: "HSF"
        case .garibRath: "GR"
        case .superfast: "SF"
        case .express: "EXP"
        case .local: "PAS"
        }
    }
}

/// A side view of a train in its livery: engine (or Vande Bharat nose) and coaches.
struct RakeView: View {
    let kind: TrainKind
    let cars: Int
    /// The drawing is 44 points tall at scale 1; the width follows from it.
    let height: CGFloat

    private var unitWidth: CGFloat {
        let l = kind.livery
        let head: CGFloat = l.nose ? 114 : (l.loco != nil ? 88 : 0)
        return 2 + head + CGFloat(cars) * 122 + 4
    }

    var body: some View {
        Canvas { context, _ in
            let s = height / 44
            context.scaleBy(x: s, y: s)
            draw(&context)
        }
        .frame(width: unitWidth * height / 44, height: height)
        .accessibilityHidden(true)
    }

    private func draw(_ c: inout GraphicsContext) {
        let l = kind.livery
        let h: CGFloat = 44, bodyH: CGFloat = 32
        let dark = Color(hex: 0x262B36)
        var x: CGFloat = 2

        func bogie(_ bx: CGFloat, _ w: CGFloat) {
            c.fill(Path(CGRect(x: bx + 10, y: h - 9, width: w - 20, height: 3)), with: .color(Color(hex: 0x2B2F38)))
            for cx in [bx + 18, bx + 28, bx + w - 28, bx + w - 18] {
                c.fill(Path(ellipseIn: CGRect(x: cx - 4, y: h - 9, width: 8, height: 8)), with: .color(Color(hex: 0x1C1F26)))
            }
        }
        func windows(_ wx: CGFloat, _ w: CGFloat, _ y: CGFloat, _ n: Int) {
            let step = (w - 24) / CGFloat(n)
            for i in 0..<n {
                c.fill(Path(roundedRect: CGRect(x: wx + 12 + CGFloat(i) * step, y: y, width: step - 3, height: 6), cornerRadius: 1.5), with: .color(dark))
            }
        }

        if l.nose {
            // The train runs to the left, like the engine below: the sloped
            // nose is at the left end and the flat end meets the first coach.
            var p = Path()
            p.move(to: CGPoint(x: x + 110, y: bodyH))
            p.addLine(to: CGPoint(x: x + 110, y: 8))
            p.addQuadCurve(to: CGPoint(x: x + 104, y: 3), control: CGPoint(x: x + 110, y: 3))
            p.addLine(to: CGPoint(x: x + 40, y: 3))
            p.addCurve(to: CGPoint(x: x, y: bodyH), control1: CGPoint(x: x + 14, y: 3), control2: CGPoint(x: x + 6, y: bodyH - 6))
            p.closeSubpath()
            c.fill(p, with: .color(l.body))
            var glass = Path()
            glass.move(to: CGPoint(x: x + 50, y: 6))
            glass.addCurve(to: CGPoint(x: x + 12, y: 18), control1: CGPoint(x: x + 30, y: 6), control2: CGPoint(x: x + 18, y: 12))
            glass.addLine(to: CGPoint(x: x + 48, y: 18))
            glass.closeSubpath()
            c.fill(glass, with: .color(Color(hex: 0x20242E)))
            c.fill(Path(CGRect(x: x + 6, y: bodyH - 8, width: 104, height: 4)), with: .color(l.band))
            windows(x + 50, 60, 12, 4)
            bogie(x + 6, 104)
            x += 114
        } else if let loco = l.loco {
            let lw: CGFloat = 84
            var p = Path()
            p.move(to: CGPoint(x: x + 8, y: 4))
            p.addLine(to: CGPoint(x: x + lw - 4, y: 4))
            p.addQuadCurve(to: CGPoint(x: x + lw, y: 8), control: CGPoint(x: x + lw, y: 4))
            p.addLine(to: CGPoint(x: x + lw, y: bodyH))
            p.addLine(to: CGPoint(x: x, y: bodyH))
            p.addLine(to: CGPoint(x: x, y: 14))
            p.closeSubpath()
            c.fill(p, with: .color(loco))
            var cab = Path()
            cab.move(to: CGPoint(x: x + 2, y: 14))
            cab.addLine(to: CGPoint(x: x + 9, y: 6))
            cab.addLine(to: CGPoint(x: x + 20, y: 6))
            cab.addLine(to: CGPoint(x: x + 20, y: 16))
            cab.addLine(to: CGPoint(x: x + 2, y: 16))
            cab.closeSubpath()
            c.fill(cab, with: .color(Color(hex: 0x20242E)))
            c.fill(Path(CGRect(x: x, y: bodyH - 9, width: lw, height: 4)), with: .color(Color(hex: 0xF4F1EA)))
            c.fill(Path(CGRect(x: x + 30, y: 1, width: 26, height: 3)), with: .color(Color(hex: 0x3B3F48)))
            bogie(x, lw)
            x += lw + 4
        }

        for _ in 0..<cars {
            let cw: CGFloat = 118
            c.fill(Path(roundedRect: CGRect(x: x, y: 4, width: cw, height: bodyH - 4), cornerRadius: 5), with: .color(l.body))
            c.fill(Path(roundedRect: CGRect(x: x, y: 4, width: cw, height: 3), cornerRadius: 1.5), with: .color(l.roof))
            c.fill(Path(CGRect(x: x, y: 11, width: cw, height: 10)), with: .color(l.band))
            windows(x, cw, 13, 7)
            c.fill(Path(roundedRect: CGRect(x: x + 4, y: 11, width: 5, height: bodyH - 16), cornerRadius: 1), with: .color(dark.opacity(0.55)))
            bogie(x, cw)
            x += cw + 4
        }
    }
}
