import SwiftUI
import TrainyCore

/// Settings › Alerts › My Trains: which notifications Trainy sends about the
/// user's own trains, and the wake-up alarm before their stop.
struct MyTrainAlertsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var alarmDenied = false
    private var push: PushCenter { .shared }

    var body: some View {
        @Bindable var store = store
        SettingsPageScaffold(title: String(localized: "My Train Alerts"), intro: String(localized: "Pick the alerts you get for your trains.")) {

            AlertToggleCard(
                symbol: "bell.fill",
                title: String(localized: "Basics"),
                detail: String(localized: "Delays, cancellations and the chart being prepared."),
                isOn: Binding(
                    get: { store.notifyDelays || store.notifyChart },
                    set: { store.notifyDelays = $0; store.notifyChart = $0 }
                )
            )
            AlertToggleCard(
                symbol: "signpost.right.fill",
                title: String(localized: "Platform and Coach"),
                detail: String(localized: "Your platform as soon as it's announced or changed, and where your coach stops."),
                isOn: $store.notifyPlatform
            )
            AlertToggleCard(
                symbol: "map.fill",
                title: String(localized: "Along the Way"),
                detail: String(localized: "When your train leaves your station, and when your stop is the next one."),
                isOn: $store.notifyJourney
            )
            AlertToggleCard(
                symbol: "mappin.and.ellipse",
                title: String(localized: "Arrival"),
                detail: String(localized: "30 minutes before your stop, and when you arrive."),
                isOn: $store.notifyArrival
            )
            AlertToggleCard(
                symbol: "alarm.fill",
                title: String(localized: "Wake-up Alarm"),
                detail: String(localized: "An alarm 45 minutes before your stop on overnight trains. It rings even in Silent mode, and moves with delays each time Trainy refreshes your train."),
                isOn: Binding(
                    get: { store.wakeAlarm },
                    set: { on in
                        guard on else { store.wakeAlarm = false; return }
                        Task {
                            let allowed = await WakeAlarmCenter.shared.requestAccess()
                            store.wakeAlarm = allowed
                            alarmDenied = !allowed
                        }
                    }
                )
            )

            if push.authorization == .denied {
                SettingsNotice(
                    title: String(localized: "Notifications are off"),
                    message: String(localized: "Turn on notifications for Trainy in Settings to get these alerts while the app is closed.")
                ) { openSettings(UIApplication.openNotificationSettingsURLString) }
            }
            if alarmDenied || (store.wakeAlarm == false && WakeAlarmCenter.shared.isDenied) {
                SettingsNotice(
                    title: String(localized: "Alarms are off"),
                    message: String(localized: "Allow Trainy to set alarms in Settings to use the wake-up alarm.")
                ) { openSettings(UIApplication.openSettingsURLString) }
            }
            if store.wakeAlarm, !WakeAlarmCenter.shared.failedTripIDs.isEmpty {
                Card {
                    Label("Wake-up alarm not set", systemImage: "exclamationmark.triangle.fill").font(.headline).foregroundStyle(Color.orange)
                    Text("iOS didn't let Trainy set the alarm for one of your trains. Trainy tries again each time your trains refresh; set an alarm yourself if you need one for sure.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
            }
        }
    }

    private func openSettings(_ string: String) {
        if let url = URL(string: string) { openURL(url) }
    }
}

/// Settings › Alerts › Friends' Trains: the alerts every friend gets unless
/// they have their own, and each friend's own choice.
struct FriendAlertsView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        SettingsPageScaffold(
            title: String(localized: "Friends' Train Alerts"),
            intro: String(localized: "Pick the alerts you get about friends' trains.\nChange it for one friend in Manage Friends.")
        ) {
            FriendLevelPicker(
                selected: store.friendAlertDefault
            ) { level in
                store.friendAlertDefault = level
                if level != .none { PushCenter.shared.askPermission() }
            }
        }
    }
}

/// One friend's alerts: the default, or a level of their own.
struct FriendAlertLevelView: View {
    @Environment(AppStore.self) private var store
    let friendID: String
    let name: String

    private var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }

    var body: some View {
        let own = store.ownAlertLevel(for: friendID)
        SettingsPageScaffold(title: String(localized: "\(firstName)'s Alerts"), intro: String(localized: "What Trainy tells you about \(firstName)'s trains.")) {
            Button {
                store.setAlertLevel(nil, for: friendID)
            } label: {
                LevelCard(
                    symbol: "arrow.uturn.backward",
                    title: String(localized: "Use My Default"),
                    detail: String(localized: "Same as your other friends: \(store.friendAlertDefault.title)."),
                    selected: own == nil
                )
            }
            .buttonStyle(.plain)

            FriendLevelPicker(
                selected: own
            ) { level in
                store.setAlertLevel(level, for: friendID)
                if level != .none { PushCenter.shared.askPermission() }
            }
        }
    }
}

// MARK: - Building blocks

/// The four friend alert levels as radio cards.
struct FriendLevelPicker: View {
    let selected: FriendAlertLevel?
    let onSelect: (FriendAlertLevel) -> Void

    var body: some View {
        ForEach(FriendAlertLevel.allCases, id: \.self) { level in
            Button {
                withAnimation(.snappy) { onSelect(level) }
            } label: {
                LevelCard(symbol: level.symbol, title: level.title, detail: level.detail, selected: selected == level)
            }
            .buttonStyle(.plain)
        }
    }
}

/// A radio card: symbol, title, grey detail and a check when chosen.
struct LevelCard: View {
    let symbol: String
    let title: String
    let detail: String
    let selected: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(selected ? Color.onYellow : Color.primary)
                .frame(width: 36, height: 36)
                .background(selected ? Color.trainYellow : Color.white.opacity(0.1), in: Circle())
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(Color.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                .font(.title3)
                .foregroundStyle(selected ? Color.trainYellow : Color.secondary)
        }
        .padding(14)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(selected ? Color.trainYellow.opacity(0.7) : Color.clear, lineWidth: 1.5))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

struct AlertToggleCard: View {
    let symbol: String
    let title: String
    let detail: String
    @Binding var isOn: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Color.onYellow)
                .frame(width: 36, height: 36)
                .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(Color.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Toggle(title, isOn: $isOn).labelsHidden().tint(Color.green)
        }
        .padding(14)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

/// A tappable card saying something is switched off in iOS Settings.
struct SettingsNotice: View {
    let title: String
    let message: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Card {
                Label(title, systemImage: "exclamationmark.triangle.fill").font(.headline).foregroundStyle(Color.orange)
                Text(message).font(.subheadline).foregroundStyle(Color.secondary)
                Text("Open Settings").font(.subheadline.weight(.semibold)).foregroundStyle(Color.trainYellow)
            }
        }
        .buttonStyle(.plain)
    }
}
