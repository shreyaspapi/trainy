import StoreKit
import SwiftUI
import TrainyCore

/// Settings, opened as a sheet (`.sheet { SettingsView() }`). Pages push
/// inside the sheet; on iOS 26 the bar's close and back buttons are round
/// glass buttons, like the app's own.
struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.requestReview) private var requestReview
    @State private var showPro = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    proRow

                    SettingsSection(title: "Alerts") {
                        link(.myTrainAlerts, "tram", "My Trains")
                        link(.friendAlerts, "person.2", "Friends' Trains")
                    }

                    SettingsSection(title: "Automations") {
                        link(.calendar, "calendar.badge.plus", "Calendar Sync", value: CalendarSync.shared.isOn ? "On" : "Off")
                        link(.ticket, "ticket", "Add from a Ticket")
                    }

                    SettingsSection(title: "Extensions") {
                        link(.liveActivities, "platter.filled.bottom.iphone", "Live Activities")
                        link(.lockScreen, "lock.iphone", "Lock Screen Widgets")
                        link(.homeScreen, "apps.iphone", "Home Screen Widgets")
                    }

                    SettingsSection(title: "Customise") {
                        link(.units, "clock", "Units and Time", value: UnitsSettings.shared.units.summary)
                    }

                    SettingsSection(title: "Manage") {
                        link(.importPast, "clock.arrow.circlepath", "Import Past Trips")
                        link(.account, "person.crop.circle", "Account Data")
                    }

                    SettingsSection(title: "Help Centre") {
                        link(.faq, "questionmark.circle", "FAQ")
                        link(.contact, "envelope", "Contact Us")
                        link(.whatsNew, "sparkles", "What's New")
                    }

                    SettingsSection(title: "More") {
                        Button { openURL(TrainyLinks.coffee) } label: {
                            SettingsRowLabel(symbol: "cup.and.saucer.fill", title: "Buy Me a Coffee", tint: .coffee, accessory: .external)
                        }
                        .buttonStyle(.plain)
                        ShareLink(item: inviteMessage) {
                            SettingsRowLabel(symbol: "figure.2.and.child.holdinghands", title: "Invite Family")
                        }
                        .buttonStyle(.plain)
                        Button { requestReview() } label: {
                            SettingsRowLabel(symbol: "star", title: "Rate Trainy", accessory: .none)
                        }
                        .buttonStyle(.plain)
                        link(.about, "info.circle", "About")
                    }

                    Text("Chai at every station, Trainy on every journey.")
                        .font(.footnote.italic())
                        .foregroundStyle(Color.secondary)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 4)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
            .scrollIndicators(.hidden)
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("Close")
                }
            }
            .navigationDestination(for: SettingsRoute.self) { $0.page }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .formSheetOnPad()
        .fullScreenCoverOnPhone(isPresented: $showPro) { TrainyProView() }
    }

    private var proRow: some View {
        Button { showPro = true } label: {
            HStack(spacing: 14) {
                Text("PRO")
                    .font(.caption.weight(.heavy))
                    .tracking(0.6)
                    .foregroundStyle(Color.white)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .background(Color.proPurple, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text("Trainy Pro").font(.headline)
                    Text(store.isProMember ? "You're a member. Thank you." : "Passes for every traveller")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.secondary)
            }
            .padding(16)
            .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    /// What Invite Family shares: the app's link and, when there is one, the
    /// code to add you as a friend.
    private var inviteMessage: String {
        var text = "I use Trainy to follow my trains live in India. Get it here: \(TrainyLinks.appStore.absoluteString)"
        if let code = store.myShare?.code {
            text += "\nThen open Friends, tap Add Friend and enter my code \(code)."
        }
        return text
    }

    private func link(_ route: SettingsRoute, _ symbol: String, _ title: String, value: String? = nil) -> some View {
        NavigationLink(value: route) {
            SettingsRowLabel(symbol: symbol, title: title, value: value)
        }
        .buttonStyle(.plain)
    }
}

/// The pages Settings opens.
enum SettingsRoute: Hashable {
    case myTrainAlerts, friendAlerts
    case calendar, ticket
    case liveActivities, lockScreen, homeScreen
    case units
    case importPast, account
    case faq, contact, whatsNew
    case about

    @ViewBuilder var page: some View {
        switch self {
        case .myTrainAlerts: MyTrainAlertsView()
        case .friendAlerts: FriendAlertsView()
        case .calendar: CalendarSyncPage()
        case .ticket: TicketImportPage()
        case .liveActivities: LiveActivitiesPage()
        case .lockScreen: LockScreenWidgetsPage()
        case .homeScreen: HomeScreenWidgetsPage()
        case .units: UnitsPage()
        case .importPast: ImportPastTripsPage()
        case .account: AccountDataPage()
        case .faq: FAQPage()
        case .contact: ContactPage()
        case .whatsNew: WhatsNewPage()
        case .about: AboutPage()
        }
    }
}

extension Color {
    /// Buy Me a Coffee's yellow.
    static let coffee = Color(hex: 0xFFDD00)
    static let proPurple = Color(hex: 0x8E5CF7)
}

// MARK: - Building blocks

/// A group of plain rows under a small grey heading: inset hairlines between
/// the rows and a full-width one after the last.
struct SettingsSection<Content: View>: View {
    let title: String
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionLabel(text: title)
            VStack(spacing: 0) {
                Group(subviews: content) { rows in
                    ForEach(rows) { row in
                        row
                        if row.id != rows.last?.id {
                            Divider().padding(.leading, SettingsRowLabel.textInset)
                        }
                    }
                }
                Divider()
            }
        }
    }
}

/// One Settings row: symbol, label, an optional grey value and a chevron.
struct SettingsRowLabel: View {
    enum Accessory { case chevron, external, none }

    let symbol: String
    let title: String
    var value: String? = nil
    var tint: Color = .primary
    var accessory: Accessory = .chevron

    /// Where the label starts, so hairlines line up with it.
    static let textInset: CGFloat = 44

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .medium))
                .foregroundStyle(tint)
                .frame(width: 30)
            Text(title).font(.body)
            Spacer(minLength: 8)
            if let value {
                Text(value).font(.body).foregroundStyle(Color.secondary).lineLimit(1)
            }
            switch accessory {
            case .chevron:
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
            case .external:
                Image(systemName: "arrow.up.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
            case .none:
                EmptyView()
            }
        }
        .padding(.vertical, 13)
        .contentShape(Rectangle())
    }
}

/// A Settings page: big title (from the navigation bar), grey intro, then cards.
struct SettingsPageScaffold<Content: View>: View {
    let title: String
    var intro: String? = nil
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let intro {
                    Text(intro)
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                content
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 32)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.large)
    }
}

/// Grey small print under a card.
struct SettingsFootnote: View {
    let text: String

    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.footnote)
            .foregroundStyle(Color.secondary)
            .fixedSize(horizontal: false, vertical: true)
    }
}
