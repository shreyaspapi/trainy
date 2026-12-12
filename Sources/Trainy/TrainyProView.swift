import StoreKit
import SwiftUI
import TrainyCore

/// Trainy Pro. Opened from a train's sheet, the Passport or Profile, never on
/// its own. Drawn as a rail pass: a yellow ticket to every line, the features
/// as stops along a route, and the plans as fares.
struct TrainyProView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(AppStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// The train a Journey Pass would be for; nil when opened away from a train.
    let tripID: String?
    @State private var fare: Fare
    @State private var notice: Notice?
    @State private var working = false
    @State private var manageSubscription = false
    @State private var appeared = false
    @State private var shine = false

    init(tripID: String? = nil) {
        self.tripID = tripID
        _fare = State(initialValue: tripID == nil ? .season : .journey)
    }

    enum Fare: String, CaseIterable, Identifiable {
        case journey, season, lifetime
        var id: String { rawValue }

        var productID: String {
            switch self {
            case .journey: return ProProduct.journey
            case .season: return ProProduct.season
            case .lifetime: return ProProduct.lifetime
            }
        }

        var title: String {
            switch self {
            case .journey: return "Journey Pass"
            case .season: return "Season Ticket"
            case .lifetime: return "Lifetime"
            }
        }

        /// The usual price, shown when the App Store can't be reached.
        var knownPrice: String {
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
            case .journey: return "Full Pro alerts, coach spot, and Live Activity for a single journey."
            case .season: return "Everything in Pro, on every train, for a year. Renews yearly."
            case .lifetime: return "Everything in Pro. Pay once and keep it for good."
            }
        }

        var badge: String? { self == .season ? "BEST VALUE" : nil }
    }

    private struct Notice: Identifiable {
        let id = UUID()
        let title: String
        let message: String
        /// Close Pro after OK, once there is nothing left to buy here.
        var closes = false
    }

    private struct Perk: Identifiable {
        let symbol: String
        let title: String
        let detail: String
        /// Not part of a Journey Pass.
        var membersOnly = false
        var id: String { title }
    }

    private let perks: [Perk] = [
        Perk(symbol: "signpost.right.fill", title: "Platform alerts", detail: "Know the moment your platform is announced or changes, before the crowd moves."),
        Perk(symbol: "chart.bar.xaxis", title: "Delay forecasts", detail: "How late your train is likely to be, from how it ran on its recent journeys."),
        Perk(symbol: "figure.walk", title: "Where to stand", detail: "Your coach's spot on the platform, so you wait at the right door."),
        Perk(symbol: "lock.iphone", title: "Live on your Lock Screen", detail: "A countdown to your next stop without opening the app."),
        Perk(symbol: "cloud.sun.rain.fill", title: "Weather on the Map", detail: "Rain and storms at the stations on your route, now or for when your train gets there.", membersOnly: true),
        Perk(symbol: "bell.and.waves.left.and.right.fill", title: "Everything on friends' trains", detail: "Every delay and the platform where they arrive, not just the basics.", membersOnly: true),
        Perk(symbol: "book.closed.fill", title: "The full Passport", detail: "Stats by year, the Delay Report and Train Stats.", membersOnly: true),
    ]

    private var purchases: Purchases { store.purchases }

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

                    if store.isProMember {
                        memberCard
                    } else {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Choose your fare").font(.title2.bold())
                            ForEach(Fare.allCases) { item in fareRow(item) }
                            if purchases.productsUnavailable, !purchases.isLoadingProducts { unavailableNote }
                            terms
                        }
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
            if !canPick(fare) { fare = .season }
            // With Reduce Motion the pass is simply there, and doesn't shine.
            guard !reduceMotion else {
                appeared = true
                return
            }
            withAnimation(.spring(duration: 0.9, bounce: 0.25)) { appeared = true }
            withAnimation(.easeInOut(duration: 2.6).repeatForever(autoreverses: false).delay(0.8)) { shine = true }
        }
        .task {
            if purchases.products.isEmpty { await purchases.loadProducts() }
            await purchases.refresh()
        }
        .manageSubscriptionsSheet(isPresented: $manageSubscription)
        .alert(
            notice?.title ?? "",
            isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } }),
            presenting: notice
        ) { item in
            Button("OK", role: .cancel) { if item.closes { dismiss() } }
        } message: { item in
            Text(item.message)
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
                ProBadge(onYellow: true)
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
                        if perk.membersOnly {
                            Text("With Season Ticket or Lifetime")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Color.trainYellow.opacity(0.85))
                                .padding(.top, 1)
                        }
                    }
                    .padding(.top, 6)
                    .padding(.bottom, index == perks.count - 1 ? 0 : 20)
                }
                .opacity(appeared ? 1 : 0)
                .offset(x: appeared ? 0 : 24)
                .animation(reduceMotion ? nil : .spring(duration: 0.6).delay(0.25 + Double(index) * 0.07), value: appeared)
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
                        .animation(reduceMotion ? nil : .easeInOut(duration: 1.1).delay(0.2), value: appeared)
                }
                .frame(width: 2)
                .padding(.vertical, 17)
                .offset(x: 16)
            }
        }
    }

    // MARK: Fares

    private func price(_ item: Fare) -> String {
        purchases.price(of: item.productID) ?? item.knownPrice
    }

    /// A Journey Pass needs a train, and isn't sold twice for the same one.
    private func canPick(_ item: Fare) -> Bool {
        guard item == .journey else { return true }
        guard let tripID else { return false }
        return !store.hasPro(tripID: tripID)
    }

    private var canBuy: Bool {
        !working && canPick(fare) && purchases.products[fare.productID] != nil
    }

    private func note(_ item: Fare) -> String? {
        guard item == .journey else { return nil }
        if tripID == nil { return "Bought from a train's screen, for that train." }
        if !canPick(item) { return "Already active for this train." }
        return nil
    }

    private func fareRow(_ item: Fare) -> some View {
        let picked = item == fare
        let available = canPick(item)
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
                    if let note = note(item) {
                        Label(note, systemImage: available ? "info.circle" : "tram.fill")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.trainYellow.opacity(0.85))
                            .padding(.top, 2)
                    }
                }
                Spacer(minLength: 6)
                VStack(alignment: .trailing, spacing: 0) {
                    Text(price(item)).font(.title3.bold().monospacedDigit())
                    Text(item.per).font(.caption).foregroundStyle(Color.white.opacity(0.6))
                }
            }
            .opacity(available ? 1 : 0.55)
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
        .disabled(!available)
        .accessibilityAddTraits(picked ? .isSelected : [])
        .accessibilityLabel("\(item.title), \(price(item)) \(item.per). \(item.detail) \(note(item) ?? "")")
    }

    /// What Apple asks a subscription paywall to say, with real links.
    private var terms: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Season Ticket is a yearly subscription at \(price(.season)) a year. It renews automatically unless cancelled at least 24 hours before the end of the current year, and your Apple Account is charged for the renewal within the 24 hours before then. You can manage or cancel it in Settings, under your Apple Account and Subscriptions. Journey Pass and Lifetime are one-time purchases.")
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(.caption)
        .foregroundStyle(Color.white.opacity(0.55))
        .padding(.top, 4)
    }

    private var unavailableNote: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Buying is paused", systemImage: "wifi.exclamationmark").font(.subheadline.weight(.semibold))
            Text("The App Store didn't return these fares just now, so the usual prices are shown and buying is off. Please try again in a little while.")
                .font(.footnote)
                .foregroundStyle(Color.white.opacity(0.65))
                .fixedSize(horizontal: false, vertical: true)
            Button("Try again") { Task { await purchases.loadProducts() } }
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color.trainYellow)
                .buttonStyle(.plain)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    // MARK: Members

    private var memberCard: some View {
        let access = purchases.access
        return VStack(alignment: .leading, spacing: 8) {
            Label("You're a Trainy Pro member", systemImage: "checkmark.seal.fill")
                .font(.headline)
                .foregroundStyle(Color.trainYellow)
            if access.lifetime {
                Text("Lifetime. Every Pro feature, on every train, for good.")
            } else if let until = access.seasonUntil {
                Text("Season Ticket. Every Pro feature, on every train. The current year ends on \(IST.monthDayYear(until)).")
            }
            if !access.lifetime {
                Button("Manage Subscription") { manageSubscription = true }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color.trainYellow)
                    .buttonStyle(.plain)
                    .padding(.top, 4)
            }
        }
        .font(.subheadline)
        .foregroundStyle(Color.white.opacity(0.75))
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.trainYellow.opacity(0.12), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Color.trainYellow.opacity(0.5), lineWidth: 1))
    }

    // MARK: Checkout

    private var checkout: some View {
        VStack(spacing: 10) {
            if !store.isProMember {
                Button {
                    Task { await buy() }
                } label: {
                    HStack(spacing: 8) {
                        if working { ProgressView().tint(Color.onYellow) }
                        Text(fare == .season ? "Get \(fare.title) · \(price(fare)) a year" : "Get \(fare.title) · \(price(fare))")
                    }
                    .font(.headline)
                    .foregroundStyle(Color.onYellow)
                    .frame(maxWidth: .infinity)
                    .frame(height: 56)
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.tint(Color.trainYellow).interactive(), in: .capsule)
                .contentTransition(.numericText())
                .disabled(!canBuy)
                .opacity(canBuy || working ? 1 : 0.5)
            }

            HStack(spacing: 14) {
                Button("Restore") { Task { await restore() } }
                    .disabled(working)
                Text("·")
                Link("Terms of Use", destination: URL(string: "https://trainy.co.in/terms")!)
                Text("·")
                Link("Privacy Policy", destination: URL(string: "https://trainy.co.in/privacy")!)
            }
            .font(.footnote)
            .foregroundStyle(Color.white.opacity(0.6))
            .buttonStyle(.plain)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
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

    private func buy() async {
        working = true
        defer { working = false }
        let bought = fare
        switch await purchases.buy(bought.productID, tripID: tripID) {
        case .bought:
            let message: String
            switch bought {
            case .journey: message = "Pro is on for this train until it arrives."
            case .season: message = "Every Pro feature is on, on every train, for a year."
            case .lifetime: message = "Every Pro feature is yours for good."
            }
            notice = Notice(title: "You're all set", message: message, closes: true)
        case .pending:
            notice = Notice(title: "Waiting for approval", message: "This purchase needs approval, for example from the family organiser. Pro switches on as soon as it is approved.")
        case .cancelled:
            break
        case .failed(let message):
            notice = Notice(title: "Purchase didn't go through", message: message)
        }
    }

    private func restore() async {
        working = true
        defer { working = false }
        guard let result = await purchases.restore() else { return }
        // A restored Journey Pass for this train is as good as membership here.
        notice = Notice(title: result.title, message: result.message, closes: store.hasPro(tripID: tripID))
    }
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
