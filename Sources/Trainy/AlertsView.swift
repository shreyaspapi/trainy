import SwiftUI
import TrainyCore
import TrainyShared

/// Changes Trainy noticed on your trains (platform, delay, chart, arrival),
/// plus a preview of the lock-screen card.
///
/// The switches also decide which push notifications the Trainy server sends
/// (see `PushCenter`); the real Lock Screen card is a Live Activity started
/// from a train's sheet (see `LiveActivityCenter`).
struct AlertsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    private var push: PushCenter { .shared }
    private var live: LiveActivityCenter { .shared }

    private var liveTrip: Trip? { store.trips.first { $0.isLive } }

    var body: some View {
        SheetScaffold(title: String(localized: "Alerts")) {
            if let trip = liveTrip {
                SectionLabel(text: String(localized: "Lock screen preview"))
                liveActivity(trip)
            }

            HStack {
                SectionLabel(text: String(localized: "Recent"))
                if !store.alerts.isEmpty {
                    Button("Clear") { withAnimation(.snappy) { store.clearAlerts() } }
                        .font(.footnote.weight(.semibold))
                }
            }
            if store.alerts.isEmpty {
                Card {
                    Text("Nothing yet").font(.headline)
                    Text("When a platform changes, a train runs late, a chart is prepared or you arrive, it is listed here.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
            }
            ForEach(store.alerts) { alert in
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: "tram.fill")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(Color.onYellow)
                        .frame(width: 38, height: 38)
                        .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    VStack(alignment: .leading, spacing: 1) {
                        HStack {
                            Text(alert.title).font(.subheadline.weight(.semibold))
                            Spacer()
                            Text(Self.age(of: alert.date)).font(.footnote).foregroundStyle(Color.secondary)
                        }
                        Text(alert.body).font(.subheadline)
                    }
                }
                .padding(12)
                .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }

            SettingsSection(title: String(localized: "Settings")) {
                NavigationLink { MyTrainAlertsView() } label: {
                    SettingsRowLabel(symbol: "tram", title: String(localized: "My Trains"))
                }
                .buttonStyle(.plain)
                NavigationLink { FriendAlertsView() } label: {
                    SettingsRowLabel(symbol: "person.2", title: String(localized: "Friends' Trains"), value: store.friendAlertDefault.title)
                }
                .buttonStyle(.plain)
                NavigationLink { LiveActivitiesPage() } label: {
                    SettingsRowLabel(symbol: "platter.filled.bottom.iphone", title: String(localized: "Live Activities"), value: live.autoStart ? String(localized: "On") : String(localized: "Off"))
                }
                .buttonStyle(.plain)
            }
            .padding(.top, 8)

            if push.authorization == .denied {
                SettingsNotice(
                    title: String(localized: "Notifications are off"),
                    message: String(localized: "Turn on notifications for Trainy in Settings to get these alerts while the app is closed.")
                ) {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
            }
        }
    }

    static func age(of date: Date) -> String {
        let seconds = Date().timeIntervalSince(date)
        if seconds < 60 { return String(localized: "now") }
        if seconds < 3600 { return String(localized: "\(Int(seconds / 60))m ago") }
        if seconds < 86_400 { return String(localized: "\(Int(seconds / 3600))h ago") }
        if seconds < 172_800 { return String(localized: "Yesterday") }
        return String(localized: "\(Int(seconds / 86_400))d ago")
    }

    /// The Lock Screen card for the train on its way, as the Live Activity draws it.
    @ViewBuilder private func liveActivity(_ trip: Trip) -> some View {
        if let train = store.train(for: trip.id) {
            let item = WidgetTrain.make(train: train, fromCode: trip.fromCode, toCode: trip.toCode, now: Date())
            let info = trip.liveActivityAttributes(train: train)
            LiveActivityCard(lines: WidgetLines(info: info, state: item.state, departure: item.departure, now: Date()))
                .background(TrainyPalette.navy)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
        } else {
            summaryCard(trip)
        }
    }

    /// Before the train's reading has loaded.
    private func summaryCard(_ trip: Trip) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "tram.fill")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(Color.onYellow)
                    .frame(width: 22, height: 22)
                    .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                Text("\(trip.number) · \(trip.name)").font(.subheadline.weight(.semibold)).lineLimit(1)
                Spacer()
                Text(trip.statusValue).font(.subheadline.weight(.semibold)).foregroundStyle(trip.statusKind.color)
            }
            HStack {
                VStack(alignment: .leading, spacing: 0) {
                    Text("Arriving at \(trip.toStation) in").font(.footnote).foregroundStyle(Color.secondary).lineLimit(1)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(trip.countdownBig).font(.system(size: 42, weight: .bold))
                        Text("\(trip.countdownSmall.lowercased()) · \(trip.arr)").font(.title3).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.7)
                    }
                }
                Spacer()
                PlatformHero(number: trip.arrPlatform, size: 70)
            }
            ProgressBar(value: trip.progress)
            HStack {
                Text("\(trip.fromCode) \(trip.dep)")
                Spacer()
                Text("\(trip.toCode) \(trip.arr)")
            }
            .font(.caption)
            .foregroundStyle(Color.secondary)
        }
        .padding(16)
        .background(Color(hex: 0x1C1C1E), in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }
}
