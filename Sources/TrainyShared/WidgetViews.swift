import SwiftUI
import TrainyCore

// The departure-board pieces the Dynamic Island and the widgets are drawn
// with: big station codes, a yellow track with the train on it, a status
// pill and the NEXT STOP / ARRIVES IN / PLATFORM cells. The Lock Screen Live
// Activity has its own card, `LiveActivityCard`. The app draws its Settings
// previews with the same views.

/// The yellow square with a tram, as on every train in the app.
public struct WidgetTramBadge: View {
    var size: CGFloat
    var round: Bool

    public init(size: CGFloat = 22, round: Bool = false) {
        self.size = size
        self.round = round
    }

    public var body: some View {
        Image(systemName: "tram.fill")
            .font(.system(size: size * 0.5, weight: .bold))
            .foregroundStyle(TrainyPalette.onYellow)
            .frame(width: size, height: size)
            .background(TrainyPalette.yellow, in: RoundedRectangle(cornerRadius: round ? size / 2 : size * 0.24, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// A dot and a few words in a tinted capsule: `● On time`.
public struct WidgetStatusPill: View {
    let text: String
    let color: Color
    var dot: Bool

    public init(_ text: String, color: Color, dot: Bool = true) {
        self.text = text
        self.color = color
        self.dot = dot
    }

    public var body: some View {
        HStack(spacing: 5) {
            if dot { Circle().fill(color).frame(width: 6, height: 6) }
            Text(text).lineLimit(1)
        }
        .font(.caption.weight(.semibold))
        .foregroundStyle(color)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(color.opacity(0.18), in: Capsule())
    }
}

/// `MMCT ●━━━━[tram]────● NDLS`: the codes at both ends and the train on
/// the line between them, yellow up to where it is.
public struct WidgetRouteTrack: View {
    let from: String
    let to: String
    let progress: Double
    var codeSize: CGFloat
    var marker: Bool

    public init(from: String, to: String, progress: Double, codeSize: CGFloat = 34, marker: Bool = true) {
        self.from = from
        self.to = to
        self.progress = progress
        self.codeSize = codeSize
        self.marker = marker
    }

    private var markerSize: CGFloat { max(14, codeSize * 0.7) }

    public var body: some View {
        HStack(spacing: codeSize * 0.22) {
            code(from)
            track
            code(to)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(from) to \(to)")
        .accessibilityValue(marker ? String(localized: "\(Int((clamped * 100).rounded())) percent of the way") : "")
    }

    private var clamped: Double { min(1, max(0, progress)) }

    private func code(_ text: String) -> some View {
        Text(text)
            .font(.system(size: codeSize, weight: .bold))
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .layoutPriority(1)
    }

    private var track: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let mid = geo.size.height / 2
            let dot: CGFloat = max(5, codeSize * 0.17)
            let x = dot / 2 + (width - dot) * clamped
            ZStack(alignment: .topLeading) {
                Capsule()
                    .fill(TrainyPalette.track)
                    .frame(width: width, height: 2.5)
                    .offset(y: mid - 1.25)
                if marker {
                    Capsule()
                        .fill(TrainyPalette.yellow)
                        .frame(width: max(0, x), height: 3)
                        .offset(y: mid - 1.5)
                }
                Circle()
                    .fill(marker ? TrainyPalette.yellow : Color.white.opacity(0.55))
                    .frame(width: dot, height: dot)
                    .offset(y: mid - dot / 2)
                Circle()
                    .fill(Color.white.opacity(0.55))
                    .frame(width: dot, height: dot)
                    .offset(x: width - dot, y: mid - dot / 2)
                if marker {
                    WidgetTramBadge(size: markerSize, round: true)
                        .offset(x: min(max(0, x - markerSize / 2), width - markerSize), y: mid - markerSize / 2)
                }
            }
        }
        .frame(height: marker ? markerSize : max(5, codeSize * 0.17))
        .frame(minWidth: 24)
    }
}

/// A grey caps heading over a value: one cell of the departure board.
public struct WidgetCell: View {
    let label: String
    let value: Text
    var tint: Color

    public init(_ label: String, value: Text, tint: Color = .white) {
        self.label = label
        self.value = value
        self.tint = tint
    }

    public init(_ label: String, _ value: String, tint: Color = .white) {
        self.init(label, value: Text(value), tint: tint)
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label.uppercased())
                .font(.system(size: 10, weight: .semibold))
                .kerning(0.5)
                .foregroundStyle(Color.white.opacity(0.55))
                .lineLimit(1)
            value
                .font(.subheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(tint)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .accessibilityElement(children: .combine)
    }
}

/// `Left` in grey with `17:00` in white, from a line such as "Left 17:00".
public func widgetLabelled(_ line: String) -> Text {
    guard let space = line.firstIndex(of: " ") else { return Text(line) }
    let word = String(line[..<space])
    let rest = String(line[line.index(after: space)...])
    return Text("\(Text(word).foregroundStyle(Color.white.opacity(0.6))) \(Text(rest).fontWeight(.semibold).foregroundStyle(Color.white))")
}

/// The big departure-board card: train and status, the track between the
/// two codes, when it left and arrives, then the three cells. The medium
/// widget and the large widget's top card.
public struct WidgetJourneyCard: View {
    let lines: WidgetLines
    let countdown: Text
    var codeSize: CGFloat
    var showsName: Bool
    var spacing: CGFloat
    var note: String?

    /// `countdown` fills ARRIVES IN; the Live Activity passes a live timer.
    /// `note` (such as "Updated 22:10") takes the departure time's place.
    public init(lines: WidgetLines, countdown: Text? = nil, codeSize: CGFloat = 34, showsName: Bool = true, spacing: CGFloat = 10, note: String? = nil) {
        self.lines = lines
        self.countdown = countdown ?? Text(lines.countdown)
        self.codeSize = codeSize
        self.showsName = showsName
        self.spacing = spacing
        self.note = note
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: spacing) {
            HStack(spacing: 8) {
                WidgetTramBadge(size: 22)
                Text(showsName ? "\(lines.info.trainNumber) · \(lines.info.trainName)" : lines.info.trainNumber)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.white.opacity(0.85))
                    .lineLimit(1)
                Spacer(minLength: 6)
                WidgetStatusPill(lines.status, color: TrainyPalette.color(for: lines.state))
            }
            VStack(spacing: 2) {
                WidgetRouteTrack(from: lines.info.fromCode, to: lines.info.toCode, progress: lines.progress, codeSize: codeSize)
                HStack {
                    if let note {
                        Text(note).foregroundStyle(Color.white.opacity(0.6))
                    } else if !lines.departureLine.isEmpty {
                        widgetLabelled(lines.departureLine)
                    }
                    Spacer(minLength: 6)
                    widgetLabelled(lines.arrivalLine)
                }
                .font(.caption.monospacedDigit())
                .lineLimit(1)
            }
            Rectangle().fill(Color.white.opacity(0.12)).frame(height: 1)
            WidgetBoardCells(lines: lines, countdown: countdown)
        }
        .foregroundStyle(Color.white)
    }
}

/// NEXT STOP · ARRIVES IN · PLATFORM.
public struct WidgetBoardCells: View {
    let lines: WidgetLines
    let countdown: Text

    public init(lines: WidgetLines, countdown: Text? = nil) {
        self.lines = lines
        self.countdown = countdown ?? Text(lines.countdown)
    }

    public var body: some View {
        HStack(alignment: .top, spacing: 10) {
            WidgetCell(lines.stopLabel, lines.stop)
                .frame(maxWidth: .infinity, alignment: .leading)
                .layoutPriority(1)
            if lines.countdownTarget != nil {
                WidgetCell(lines.countdownLabel, value: countdown)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            WidgetCell(String(localized: "Platform"), lines.platform ?? "–", tint: lines.platform == nil ? .white : TrainyPalette.yellow)
                .fixedSize()
        }
    }
}

// MARK: Lock Screen Live Activity

/// The Lock Screen Live Activity: the train and your seat, both ends with
/// their times and delays, then a curved line with the time left while it
/// moves, or a tinted band before departure and once it is over. Draws its
/// own padding so the band can run to the card's edges.
public struct LiveActivityCard: View {
    let lines: WidgetLines
    var note: String?

    /// `note` (such as "Updated 22:10") says the reading is old.
    public init(lines: WidgetLines, note: String? = nil) {
        self.lines = lines
        self.note = note
    }

    private var tint: Color { TrainyPalette.color(for: lines.state) }
    private static let secondary = Color.white.opacity(0.6)

    public var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                header
                ends
            }
            .padding(.horizontal, 16)
            .padding(.top, 13)
            if lines.phase == .running {
                moving
                    .padding(.horizontal, 16)
                    .padding(.top, 6)
                    .padding(.bottom, 11)
            } else {
                band.padding(.top, 11)
            }
        }
        .foregroundStyle(Color.white)
    }

    /// `12951 · Mumbai Rajdhani` and `B4 · 23`.
    private var header: some View {
        HStack(spacing: 8) {
            Text("\(lines.info.trainNumber) · \(lines.info.trainName)")
                .lineLimit(1)
            Spacer(minLength: 6)
            if let seat = lines.info.seat {
                Text(seat)
                    .monospacedDigit()
                    .lineLimit(1)
                    .fixedSize()
                    .accessibilityLabel("Seat \(seat)")
            }
        }
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(Self.secondary)
    }

    /// `MMCT 17:04 · · 🚆 · · 08:56 NDLS`, each end's delay under it.
    private var ends: some View {
        let cancelled = lines.phase == .cancelled
        let departColor = cancelled ? TrainyPalette.bad : lines.departureDelay.map(TrainyPalette.color(delayMinutes:)) ?? tint
        let arriveColor = cancelled ? TrainyPalette.bad : lines.arrivalDelay.map(TrainyPalette.color(delayMinutes:)) ?? tint
        let departTime = lines.departureTime.map { IST.time($0) }
        let arriveTime = IST.time(lines.state.destinationDate)
        return VStack(spacing: 1) {
            HStack(spacing: 6) {
                Group {
                    if let departTime {
                        Text("\(lines.info.fromCode) \(Text(departTime).foregroundStyle(departColor))")
                    } else {
                        Text(lines.info.fromCode)
                    }
                }
                .layoutPriority(1)
                ViewThatFits(in: .horizontal) {
                    Text("· ·  \(Image(systemName: "tram.fill"))  · ·")
                    Image(systemName: "tram.fill")
                    Color.clear.frame(width: 0, height: 0)
                }
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Self.secondary)
                .frame(maxWidth: .infinity)
                Text("\(Text(arriveTime).foregroundStyle(arriveColor)) \(lines.info.toCode)")
                    .layoutPriority(1)
            }
            .font(.system(size: 22, weight: .bold).monospacedDigit())
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            if lines.departureStatus != nil || lines.arrivalStatus != nil {
                HStack(spacing: 8) {
                    if let status = lines.departureStatus {
                        Text(status).foregroundStyle(departColor)
                    }
                    Spacer(minLength: 6)
                    if let status = lines.arrivalStatus {
                        Text(status).foregroundStyle(arriveColor)
                    }
                }
                .font(.system(size: 13, weight: .medium))
                .lineLimit(1)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(endsLabel(departTime: departTime, arriveTime: arriveTime))
    }

    private func endsLabel(departTime: String?, arriveTime: String) -> String {
        let from = [lines.info.fromName, departTime.map { lines.phase == .running || lines.phase == .arrived ? String(localized: "left \($0)") : String(localized: "leaves \($0)") }, lines.departureStatus]
        let to = [lines.info.toName, lines.phase == .arrived ? String(localized: "arrived \(arriveTime)") : String(localized: "arrives \(arriveTime)"), lines.arrivalStatus]
        let fromText = from.compactMap { $0 }.joined(separator: ", ")
        let toText = to.compactMap { $0 }.joined(separator: ", ")
        return String(localized: "From \(fromText). To \(toText).")
    }

    /// The curve with the train on it, the time left and where to.
    private var moving: some View {
        VStack(spacing: 2) {
            WidgetJourneyCurve(progress: lines.progress, tint: tint)
                .frame(height: 20)
            VStack(spacing: 2) {
                countdown
                Text(caption)
                    .font(.system(size: 10, weight: .semibold))
                    .kerning(0.6)
                    .textCase(.uppercase)
                    .foregroundStyle(Self.secondary)
                    .lineLimit(1)
            }
            .accessibilityElement(children: .combine)
        }
        .frame(maxWidth: .infinity)
    }

    private var countdown: some View {
        Group {
            if let target = lines.countdownTarget, target > Date() {
                // Counts down by itself between pushes.
                Text(timerInterval: Date()...target, countsDown: true, showsHours: true)
            } else {
                Text("Arriving now")
            }
        }
        .font(.system(size: 17, weight: .semibold).monospacedDigit())
        .foregroundStyle(tint)
        .multilineTextAlignment(.center)
        .lineLimit(1)
    }

    private var caption: String {
        note.map { String(localized: "To \(lines.info.toName) · \($0)") } ?? lines.destinationLine
    }

    /// Before departure: `Departs in 2:36:00` and the platform. After:
    /// `Arrived 24m late` or `Cancelled`.
    private var band: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                bandTitle
                    .font(.system(size: 17, weight: .semibold).monospacedDigit())
                    .foregroundStyle(tint)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text(note ?? lines.bandLine)
                    .font(.system(size: 12))
                    .foregroundStyle(Color.white.opacity(0.7))
                    .lineLimit(1)
            }
            .accessibilityElement(children: .combine)
            Spacer(minLength: 6)
            if lines.phase != .cancelled, let platform = lines.platform {
                Text("PF \(platform)")
                    .font(.system(size: 15, weight: .bold).monospacedDigit())
                    .foregroundStyle(TrainyPalette.onYellow)
                    .lineLimit(1)
                    .fixedSize()
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(TrainyPalette.yellow, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .accessibilityLabel("Platform \(platform)")
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity)
        .background(tint.opacity(0.2))
    }

    @ViewBuilder private var bandTitle: some View {
        if let ended = lines.endedTitle {
            Text(ended)
        } else if let target = lines.countdownTarget, target > Date() {
            Text("Departs in \(Text(timerInterval: Date()...target, countsDown: true, showsHours: true))")
        } else if let time = lines.departureTime {
            Text("Departs \(IST.time(time))")
        } else {
            Text("Not left yet")
        }
    }
}

/// A gentle hump from one end of the journey to the other: a faint track,
/// the part travelled in `tint` and a dot where the train is now.
public struct WidgetJourneyCurve: View {
    let progress: Double
    let tint: Color

    public init(progress: Double, tint: Color) {
        self.progress = progress
        self.tint = tint
    }

    private static let dot: CGFloat = 8

    public var body: some View {
        GeometryReader { geo in
            let curve = Self.curve(in: geo.size)
            let share = min(1, max(0, progress))
            let travelled = curve.trimmedPath(from: 0, to: share)
            let here = share > 0 ? (travelled.currentPoint ?? Self.point(at: share, in: geo.size)) : Self.point(at: 0, in: geo.size)
            ZStack(alignment: .topLeading) {
                curve.stroke(Color.white.opacity(0.22), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                travelled.stroke(tint, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                Circle()
                    .fill(tint)
                    .frame(width: Self.dot, height: Self.dot)
                    .position(here)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Journey progress")
        .accessibilityValue("\(Int((min(1, max(0, progress)) * 100).rounded())) percent of the way")
    }

    /// Both ends low, the middle at the top, inset so the dot fits.
    private static func ends(in size: CGSize) -> (start: CGPoint, c1: CGPoint, c2: CGPoint, end: CGPoint) {
        let inset = dot / 2
        let low = max(inset, size.height - inset)
        // A cubic with both control points at `lift` peaks a quarter of the
        // way from the ends' height to it, so this puts the top at `inset`.
        let lift = (4 * inset - low) / 3
        let width = max(0, size.width - 2 * inset)
        return (
            CGPoint(x: inset, y: low),
            CGPoint(x: inset + width * 0.3, y: lift),
            CGPoint(x: inset + width * 0.7, y: lift),
            CGPoint(x: inset + width, y: low)
        )
    }

    static func curve(in size: CGSize) -> Path {
        let p = ends(in: size)
        var path = Path()
        path.move(to: p.start)
        path.addCurve(to: p.end, control1: p.c1, control2: p.c2)
        return path
    }

    /// The point `t` of the way along the curve's parameter: close to the
    /// same share of its length for a curve this gentle.
    static func point(at t: Double, in size: CGSize) -> CGPoint {
        let p = ends(in: size)
        let u = 1 - t
        let a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
        return CGPoint(
            x: a * p.start.x + b * p.c1.x + c * p.c2.x + d * p.end.x,
            y: a * p.start.y + b * p.c1.y + c * p.c2.y + d * p.end.y
        )
    }
}

// MARK: Home Screen widgets

/// Small widget while the train is on its way: `Arrives in 10h 22m`.
public struct SmallLiveWidgetView: View {
    let lines: WidgetLines

    public init(lines: WidgetLines) { self.lines = lines }

    public var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                WidgetTramBadge(size: 22)
                Text(lines.info.trainNumber).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Color.white.opacity(0.85))
                Spacer(minLength: 4)
                Text(lines.status).font(.caption.weight(.semibold)).foregroundStyle(TrainyPalette.color(for: lines.state)).lineLimit(1)
            }
            Spacer(minLength: 6)
            Text(lines.countdownLabel).font(.caption).foregroundStyle(Color.white.opacity(0.6))
            Text(lines.countdown)
                .font(.system(size: 30, weight: .bold).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            WidgetRouteTrack(from: lines.info.fromCode, to: lines.info.toCode, progress: lines.progress, codeSize: 13, marker: lines.phase == .running || lines.phase == .arrived)
                .padding(.top, 4)
            Spacer(minLength: 6)
            widgetLabelled(lines.nextLine).font(.caption).lineLimit(1).minimumScaleFactor(0.8)
        }
        .foregroundStyle(Color.white)
    }
}

/// Small widget before the next train leaves: `Leaves in 1d 18h`.
public struct SmallNextTripWidgetView: View {
    let train: WidgetTrain
    let lines: WidgetLines

    public init(train: WidgetTrain, now: Date) {
        self.train = train
        self.lines = train.lines(at: now)
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                WidgetTramBadge(size: 22)
                Text(train.info.trainNumber).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Color.white.opacity(0.85))
                Spacer(minLength: 4)
                Text(IST.weekday(train.departureDate)).font(.caption.weight(.semibold)).foregroundStyle(Color.white.opacity(0.6))
            }
            Spacer(minLength: 6)
            Text(lines.countdownLabel).font(.caption).foregroundStyle(Color.white.opacity(0.6))
            Text(lines.countdown)
                .font(.system(size: 30, weight: .bold).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            WidgetRouteTrack(from: train.info.fromCode, to: train.info.toCode, progress: 0, codeSize: 13, marker: false)
                .padding(.top, 4)
            Spacer(minLength: 6)
            HStack {
                Text(IST.time(train.departureDate)).font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(Color.white.opacity(0.6))
                Spacer(minLength: 4)
                if lines.phase == .cancelled {
                    Text("Cancelled").font(.caption.weight(.semibold)).foregroundStyle(TrainyPalette.bad)
                } else if let booking = train.booking {
                    Text(booking).font(.caption.weight(.semibold)).foregroundStyle(train.bookingConfirmed == true ? TrainyPalette.good : TrainyPalette.warn)
                } else {
                    Text(lines.status).font(.caption.weight(.semibold)).foregroundStyle(TrainyPalette.color(for: lines.state))
                }
            }
            .lineLimit(1)
        }
        .foregroundStyle(Color.white)
    }
}

/// The large My Trains widget: the train on its way (or next) in a big
/// card, then the ones after it with their countdowns.
public struct MyTrainsWidgetView: View {
    let current: WidgetTrain?
    let later: [WidgetTrain]
    let count: Int
    let updated: Date?
    let now: Date

    public init(current: WidgetTrain?, later: [WidgetTrain], count: Int, updated: Date?, now: Date) {
        self.current = current
        self.later = later
        self.count = count
        self.updated = updated
        self.now = now
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                WidgetTramBadge(size: 26)
                Text("My Trains").font(.headline)
                Spacer()
                Text(count == 1 ? String(localized: "1 train") : String(localized: "\(count) trains")).font(.subheadline).foregroundStyle(Color.white.opacity(0.55))
            }
            if let current {
                WidgetJourneyCard(lines: current.lines(at: now), codeSize: 30, spacing: 8)
                    .padding(14)
                    .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
            VStack(spacing: 0) {
                ForEach(Array(later.enumerated()), id: \.element.id) { index, train in
                    if index > 0 { Rectangle().fill(Color.white.opacity(0.12)).frame(height: 1).padding(.leading, 62) }
                    row(train)
                }
            }
            Spacer(minLength: 0)
            if let updated {
                Text("Updated \(IST.time(updated))").font(.caption2).foregroundStyle(Color.white.opacity(0.45))
            }
        }
        .foregroundStyle(Color.white)
    }

    private func row(_ train: WidgetTrain) -> some View {
        let minutes = Int((train.departure - now.timeIntervalSince1970) / 60)
        let countdown = Format.countdown(minutes: minutes)
        return HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                Text(countdown.big).font(.system(size: 24, weight: .bold).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.6)
                Text(countdown.small).font(.system(size: 8, weight: .semibold)).foregroundStyle(Color.white.opacity(0.55)).lineLimit(1)
            }
            .frame(width: 50, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text("\(train.info.fromCode) → \(train.info.toCode)").font(.headline).lineLimit(1)
                Text("\(IST.time(train.departureDate)) – \(IST.time(train.state.destinationDate)) · \(train.info.trainNumber) \(Format.shortTrainName(train.info.trainName))")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(Color.white.opacity(0.6))
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            if train.state.status == .cancelled {
                WidgetStatusPill(String(localized: "Cancelled"), color: TrainyPalette.bad)
            } else if let booking = train.booking {
                WidgetStatusPill(booking, color: train.bookingConfirmed == true ? TrainyPalette.good : TrainyPalette.warn)
            }
        }
        .padding(.vertical, 8)
    }
}

/// "No trains coming up".
public struct EmptyTrainsWidgetView: View {
    public init() {}

    public var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            WidgetTramBadge(size: 28)
            Spacer(minLength: 0)
            Text("No trains coming up").font(.headline).lineLimit(2)
            Text("Add one in Trainy and it shows here.").font(.caption).foregroundStyle(Color.white.opacity(0.6)).lineLimit(2)
        }
        .foregroundStyle(Color.white)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: A made-up train for previews

public enum WidgetSample {
    /// 12951 Mumbai Rajdhani, 10h 22m from New Delhi, as in the designs.
    public static func running(now: Date = Date()) -> WidgetTrain {
        let t = now.timeIntervalSince1970
        return WidgetTrain(
            info: TrainActivityAttributes(
                trainNumber: "12951", trainName: "Mumbai Rajdhani", date: IST.isoDay(now),
                fromCode: "MMCT", toCode: "NDLS", fromName: "Mumbai Central", toName: "New Delhi",
                departure: t - (5 * 60 + 10) * 60, seat: "B4 · 23"
            ),
            departure: t - (5 * 60 + 10) * 60,
            state: TrainLiveState(
                status: .running, delayMinutes: 0, nextStopName: "Ratlam Jn", nextStopArrival: t + (2 * 60 + 15) * 60,
                destinationArrival: t + (10 * 60 + 22) * 60, platform: "3", progress: 0.38, updatedAt: t
            )
        )
    }

    /// 12302 Howrah Rajdhani, leaving in a day and a half, confirmed.
    public static func upcoming(now: Date = Date()) -> WidgetTrain {
        let t = now.timeIntervalSince1970
        return WidgetTrain(
            info: TrainActivityAttributes(
                trainNumber: "12302", trainName: "Howrah Rajdhani", date: IST.isoDay(now.addingTimeInterval(42 * 3600)),
                fromCode: "NDLS", toCode: "HWH", fromName: "New Delhi", toName: "Howrah Jn"
            ),
            departure: t + 42 * 3600,
            state: TrainLiveState(
                status: .upcoming, delayMinutes: 0, nextStopName: "New Delhi", nextStopArrival: t + 42 * 3600,
                destinationArrival: t + (59 * 60 + 5) * 60, platform: "9", progress: 0, updatedAt: t
            ),
            booking: String(localized: "Confirmed"),
            bookingConfirmed: true
        )
    }
}
