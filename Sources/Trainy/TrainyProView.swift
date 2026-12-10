import SwiftUI
import TrainyCore

/// Trainy Pro. Opened from a train's sheet or from Profile, never on its own.
/// Drawn as a rail pass: a yellow ticket to every line, the features as stops
/// along a route, and the plans as fares.
struct TrainyProView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppStore.self) private var store
    @State private var fare: Fare = .season
    @State private var notice: String?
    @State private var appeared = false
    @State private var shine = false

    enum Fare: String, CaseIterable, Identifiable {
        case journey, season, lifetime
        var id: String { rawValue }

        var title: String {
            switch self {
            case .journey: return "Journey Pass"
            case .season: return "Season Ticket"
            case .lifetime: return "Lifetime"
            }
        }

        var price: String {
            switch self {
            case .journey: return "₹49"
            case .season: return "₹999"
            case .lifetime: return "₹2,999"
            }
        }

        var per: String {
            switch self {
            case .journey: return "one train"
            case .season: return "a year"
            case .lifetime: return "once"
            }
        }

        var detail: String {
            switch self {
            case .journey: return "Pro for a single journey, from booking to arrival."
            case .season: return "About ₹83 a month. Every train, all year."
            case .lifetime: return "Pay once and keep Pro for good."
            }
        }

        var badge: String? { self == .season ? "BEST VALUE" : nil }
    }

    private struct Perk: Identifiable {
        let symbol: String
        let title: String
        let detail: String
        var id: String { title }
    }

    private let perks: [Perk] = [
        Perk(symbol: "signpost.right.fill", title: "Platform alerts", detail: "Know the moment your platform is announced or changes, before the crowd moves."),
        Perk(symbol: "chart.bar.xaxis", title: "Delay forecasts", detail: "How late your train is likely to be, from how it ran on its recent journeys."),
        Perk(symbol: "figure.walk", title: "Where to stand", detail: "Your coach's spot on the platform, so you wait at the right door."),
        Perk(symbol: "lock.iphone", title: "Live on your Lock Screen", detail: "A countdown to your next stop without opening the app."),
        Perk(symbol: "person.2.fill", title: "Friends, live", detail: "Follow family on their train and leave for the station on time."),
        Perk(symbol: "book.closed.fill", title: "The full Passport", detail: "Every journey kept for good, with yearly stats and share cards."),
    ]

    var body: some View {
        ZStack(alignment: .topTrailing) {
            NightSky().ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    ticket
                        .padding(.top, 52)
                        .rotation3DEffect(.degrees(appeared ? 0 : 24), axis: (x: 1, y: 0, z: 0), perspective: 0.5)
                        .offset(y: appeared ? 0 : -40)
                        .opacity(appeared ? 1 : 0)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Ride ahead of\nevery delay.")
                            .font(.system(size: 36, weight: .bold))
                            .fixedSize(horizontal: false, vertical: true)
                        Text("Trainy Pro tells you what the station board doesn't, yet.")
                            .font(.title3)
                            .foregroundStyle(Color.white.opacity(0.7))
                    }

                    route

                    VStack(alignment: .leading, spacing: 10) {
                        Text("Choose your fare").font(.title2.bold())
                        ForEach(Fare.allCases) { item in fareRow(item) }
                    }
                }
                .frame(maxWidth: 520)
                .padding(.horizontal, 20)
                .padding(.bottom, 24)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
            .safeAreaInset(edge: .bottom) { checkout }

            GlassIconButton(systemImage: "xmark", label: "Close") { dismiss() }
                .padding(.trailing, 16)
                .padding(.top, 6)
        }
        .foregroundStyle(Color.white)
        .preferredColorScheme(.dark)
        .sensoryFeedback(.selection, trigger: fare)
        .onAppear {
            withAnimation(.spring(duration: 0.9, bounce: 0.25)) { appeared = true }
            withAnimation(.easeInOut(duration: 2.6).repeatForever(autoreverses: false).delay(0.8)) { shine = true }
        }
        .alert(
            notice ?? "",
            isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("This is a test build of Trainy. It doesn't sell anything yet and nothing is charged.")
        }
    }

    // MARK: The pass

    private var passenger: String {
        let name = store.userName.trimmingCharacters(in: .whitespaces)
        return name.isEmpty ? "YOU" : name.uppercased()
    }

    private var ticket: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("TRAINY").font(.system(size: 14, weight: .heavy)).tracking(4)
                Spacer()
                Text("PRO")
                    .font(.system(size: 12, weight: .black))
                    .tracking(2)
                    .foregroundStyle(Color.trainYellow)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(Color.onYellow, in: Capsule())
            }
            Spacer(minLength: 14)
            HStack(alignment: .bottom) {
                end("FROM", "ANY")
                Spacer()
                HStack(spacing: 6) {
                    dots
                    Image(systemName: "tram.fill").font(.title2)
                    dots
                }
                .padding(.bottom, 8)
                Spacer()
                end("TO", "ALL", trailing: true)
            }
            Spacer(minLength: 14)
            HorizontalLine()
                .stroke(style: StrokeStyle(lineWidth: 1.5, dash: [5, 5]))
                .foregroundStyle(Color.onYellow.opacity(0.35))
                .frame(height: 1)
                .padding(.horizontal, -4)
            Spacer(minLength: 12)
            HStack(alignment: .top) {
                field("CLASS", "Pro")
                Spacer()
                field("VALID", "Every line")
                Spacer()
                field("PASSENGER", passenger)
            }
        }
        .foregroundStyle(Color.onYellow)
        .padding(.horizontal, 22)
        .padding(.vertical, 20)
        .frame(height: 214)
        .background(
            LinearGradient(
                colors: [Color(hex: 0xFFE45C), Color.trainYellow, Color(hex: 0xF5B800)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
        )
        .overlay {
            GeometryReader { geo in
                LinearGradient(colors: [.clear, .white.opacity(0.55), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: 90)
                    .rotationEffect(.degrees(18))
                    .offset(x: shine ? geo.size.width + 90 : -180)
                    .blendMode(.softLight)
            }
            .allowsHitTesting(false)
        }
        .clipShape(TicketShape(cut: 0.7), style: FillStyle(eoFill: true))
        .shadow(color: Color.trainYellow.opacity(0.35), radius: 30, y: 12)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Trainy Pro pass, valid on every line, for \(passenger)")
    }

    private var dots: some View {
        HStack(spacing: 4) {
            ForEach(0..<3, id: \.self) { _ in Circle().frame(width: 3, height: 3) }
        }
        .opacity(0.55)
    }

    private func end(_ label: String, _ value: String, trailing: Bool = false) -> some View {
        VStack(alignment: trailing ? .trailing : .leading, spacing: 0) {
            Text(label).font(.caption2.weight(.bold)).opacity(0.6)
            Text(value).font(.system(size: 40, weight: .bold))
        }
    }

    private func field(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).font(.caption2.weight(.bold)).opacity(0.6)
            Text(value).font(.subheadline.weight(.bold)).lineLimit(1).minimumScaleFactor(0.6)
        }
    }

    // MARK: Perks, as stops on a route

    private var route: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(perks.enumerated()), id: \.element.id) { index, perk in
                HStack(alignment: .top, spacing: 14) {
                    ZStack {
                        Circle()
                            .fill(index == 0 ? Color.trainYellow : Color(hex: 0x0B1226))
                            .overlay(Circle().stroke(Color.trainYellow, lineWidth: 2))
                            .frame(width: 34, height: 34)
                        Image(systemName: perk.symbol)
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(index == 0 ? Color.onYellow : Color.trainYellow)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(perk.title).font(.headline)
                        Text(perk.detail)
                            .font(.subheadline)
                            .foregroundStyle(Color.white.opacity(0.68))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.top, 6)
                    .padding(.bottom, index == perks.count - 1 ? 0 : 20)
                }
                .opacity(appeared ? 1 : 0)
                .offset(x: appeared ? 0 : 24)
                .animation(.spring(duration: 0.6).delay(0.25 + Double(index) * 0.07), value: appeared)
                .accessibilityElement(children: .combine)
            }
        }
        .background(alignment: .topLeading) {
            // The track joining the stops, filled in as the screen opens.
            GeometryReader { geo in
                ZStack(alignment: .top) {
                    Rectangle().fill(Color.white.opacity(0.12))
                    Rectangle()
                        .fill(Color.trainYellow)
                        .frame(height: appeared ? geo.size.height : 0)
                        .frame(maxHeight: .infinity, alignment: .top)
                        .animation(.easeInOut(duration: 1.1).delay(0.2), value: appeared)
                }
                .frame(width: 2)
                .padding(.vertical, 17)
                .offset(x: 16)
            }
        }
    }

    // MARK: Fares

    private func fareRow(_ item: Fare) -> some View {
        let picked = item == fare
        return Button {
            withAnimation(.snappy(duration: 0.25)) { fare = item }
        } label: {
            HStack(spacing: 14) {
                ZStack {
                    Circle().stroke(picked ? Color.trainYellow : Color.white.opacity(0.3), lineWidth: 2)
                    if picked { Circle().fill(Color.trainYellow).padding(5) }
                }
                .frame(width: 24, height: 24)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(item.title).font(.headline)
                        if let badge = item.badge {
                            Text(badge)
                                .font(.system(size: 10, weight: .heavy))
                                .tracking(0.5)
                                .foregroundStyle(Color.onYellow)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(Color.trainYellow, in: Capsule())
                        }
                    }
                    Text(item.detail)
                        .font(.footnote)
                        .foregroundStyle(Color.white.opacity(0.65))
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 6)
                VStack(alignment: .trailing, spacing: 0) {
                    Text(item.price).font(.title3.bold().monospacedDigit())
                    Text(item.per).font(.caption).foregroundStyle(Color.white.opacity(0.6))
                }
            }
            .padding(16)
            .background(
                picked ? Color.trainYellow.opacity(0.12) : Color.white.opacity(0.06),
                in: RoundedRectangle(cornerRadius: 20, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .stroke(picked ? Color.trainYellow : Color.white.opacity(0.1), lineWidth: picked ? 2 : 1)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(picked ? .isSelected : [])
        .accessibilityLabel("\(item.title), \(item.price) \(item.per). \(item.detail)")
    }

    private var checkout: some View {
        VStack(spacing: 10) {
            Button {
                notice = "Purchases aren't switched on yet"
            } label: {
                Text("Get \(fare.title) · \(fare.price)")
                    .font(.headline)
                    .foregroundStyle(Color.onYellow)
                    .frame(maxWidth: .infinity)
                    .frame(height: 56)
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.tint(Color.trainYellow).interactive(), in: .capsule)
            .contentTransition(.numericText())

            HStack(spacing: 18) {
                Button("Restore") { notice = "Nothing to restore" }
                Text("·")
                Button("Terms") { notice = "Terms aren't written yet" }
                Text("·")
                Button("Privacy") { notice = "Your trips stay on this phone" }
            }
            .font(.footnote)
            .foregroundStyle(Color.white.opacity(0.6))
            .buttonStyle(.plain)
        }
        .frame(maxWidth: 520)
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 4)
        .frame(maxWidth: .infinity)
        .background {
            LinearGradient(colors: [Color(hex: 0x05070D, opacity: 0), Color(hex: 0x05070D)], startPoint: .top, endPoint: .center)
                .ignoresSafeArea()
        }
    }
}

extension AppStore {
    /// Purchases aren't switched on in this build, so nobody has Pro yet.
    var hasPro: Bool { false }
}

/// A railway ticket: rounded, with a notch on each side where it tears.
private struct TicketShape: Shape {
    /// Where the notches sit, as a share of the height.
    var cut: CGFloat

    func path(in rect: CGRect) -> Path {
        var path = Path(roundedRect: rect, cornerRadius: 22, style: .continuous)
        let y = rect.minY + rect.height * cut
        let r: CGFloat = 12
        path.addEllipse(in: CGRect(x: rect.minX - r, y: y - r, width: r * 2, height: r * 2))
        path.addEllipse(in: CGRect(x: rect.maxX - r, y: y - r, width: r * 2, height: r * 2))
        return path
    }
}

/// A straight line across the middle, for dashed tear lines.
struct HorizontalLine: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return path
    }
}

/// The dark sky behind Pro and the welcome screen: a signal-yellow glow above, a cool blue one below, and a few stars.
struct NightSky: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hex: 0x0B1530), Color(hex: 0x070B18), Color(hex: 0x05070D)], startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [Color.trainYellow.opacity(0.28), .clear], center: UnitPoint(x: 0.5, y: 0.05), startRadius: 0, endRadius: 360)
            RadialGradient(colors: [Color(hex: 0x2B5BD7, opacity: 0.32), .clear], center: UnitPoint(x: 0.1, y: 0.75), startRadius: 0, endRadius: 420)
            Canvas { context, size in
                // Fixed positions, so the stars don't jump when the view redraws.
                for i in 0..<70 {
                    let x = CGFloat((i * 7919) % 1000) / 1000 * size.width
                    let y = CGFloat((i * 104_729) % 1000) / 1000 * size.height * 0.7
                    let d: CGFloat = i % 9 == 0 ? 2.2 : 1.3
                    let alpha = 0.15 + Double((i * 31) % 50) / 100
                    context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: d, height: d)), with: .color(.white.opacity(alpha)))
                }
            }
        }
    }
}
