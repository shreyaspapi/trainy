import SwiftUI
import TrainyCore

/// Settings › Alerts › My Trains: which notifications Trainy sends about the
/// user's own trains, and the wake-up alarm before their stop.
struct MyTrainAlertsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var showPro = false
    @State private var alarmDenied = false
    private var push: PushCenter { .shared }

    var body: some View {
        @Bindable var store = store
        SettingsPageScaffold(title: "My Trains", intro: "Trainy sends these as notifications, even when the app is closed.") {
            if !store.isProMember {
                ProBanner(text: "Platform and coach alerts come with Trainy Pro.") { showPro = true }
            }

            AlertToggleCard(
                symbol: "bell.fill",
                title: "Basics",
                detail: "Delays, cancellations, chart prepared and waitlist moves.",
                isOn: Binding(
                    get: { store.notifyDelays || store.notifyChart },
                    set: { store.notifyDelays = $0; store.notifyChart = $0 }
                )
            )
            AlertToggleCard(
                symbol: "signpost.right.fill",
                title: "Platform and Coach",
                detail: "Your platform as soon as it's known, any change to it, and where your coach stops.",
                isOn: $store.notifyPlatform,
                locked: !store.isProMember
            ) { showPro = true }
            AlertToggleCard(
                symbol: "map.fill",
                title: "Along the Way",
                detail: "When your train leaves and when it starts losing or making up time on the way.",
                isOn: $store.notifyJourney
            )
            AlertToggleCard(
                symbol: "mappin.and.ellipse",
                title: "Arrival",
                detail: "About 30 minutes before your stop, and again when you arrive.",
                isOn: $store.notifyArrival
            )
            AlertToggleCard(
                symbol: "alarm.fill",
                title: "Wake-up Alarm",
                detail: "On overnight trains, an alarm rings 45 minutes before your stop, even in Silent mode. It moves if the train runs late.",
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
                    title: "Notifications are off",
                    message: "Turn on notifications for Trainy in Settings to get these alerts while the app is closed."
                ) { openSettings(UIApplication.openNotificationSettingsURLString) }
            }
            if alarmDenied || (store.wakeAlarm == false && WakeAlarmCenter.shared.isDenied) {
                SettingsNotice(
                    title: "Alarms are off",
                    message: "Allow Trainy to set alarms in Settings to use the wake-up alarm."
                ) { openSettings(UIApplication.openSettingsURLString) }
            }
        }
        .fullScreenCoverOnPhone(isPresented: $showPro) { TrainyProView() }
    }

    private func openSettings(_ string: String) {
        if let url = URL(string: string) { openURL(url) }
    }
}

/// Settings › Alerts › Friends' Trains: the alerts every friend gets unless
/// they have their own, and each friend's own choice.
struct FriendAlertsView: View {
    @Environment(AppStore.self) private var store
    @State private var showPro = false

    /// Sample friends can't get alerts, so only real ones are listed.
    private var friends: [FriendTrip] { store.friends.filter { $0.shareCode != nil || $0.addedByMe } }

    var body: some View {
        SettingsPageScaffold(title: "Friends' Trains", intro: "What Trainy tells you about the trains of friends you follow. Each friend can have their own.") {
            SectionLabel(text: "Default")
            FriendLevelPicker(
                selected: store.friendAlertDefault,
                isPro: store.isProMember,
                onPro: { showPro = true }
            ) { level in
                store.friendAlertDefault = level
                if level != .none { PushCenter.shared.askPermission() }
            }

            if !friends.isEmpty {
                SectionLabel(text: "Friends").padding(.top, 8)
                VStack(spacing: 0) {
                    ForEach(friends) { friend in
                        NavigationLink {
                            FriendAlertLevelView(friendID: friend.id, name: friend.name)
                        } label: {
                            HStack(spacing: 12) {
                                Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 34)
                                Text(friend.name).font(.body).lineLimit(1)
                                Spacer(minLength: 8)
                                Text(store.ownAlertLevel(for: friend.id).map(\.title) ?? "Default")
                                    .foregroundStyle(Color.secondary)
                                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
                            }
                            .padding(.vertical, 10)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if friend.id != friends.last?.id { Divider().padding(.leading, 46) }
                    }
                }
            }

            SettingsFootnote("Everything is part of Trainy Pro. Without it, friends set to Everything get the basics.")
        }
        .fullScreenCoverOnPhone(isPresented: $showPro) { TrainyProView() }
    }
}

/// One friend's alerts: the default, or a level of their own.
struct FriendAlertLevelView: View {
    @Environment(AppStore.self) private var store
    @State private var showPro = false
    let friendID: String
    let name: String

    private var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }

    var body: some View {
        let own = store.ownAlertLevel(for: friendID)
        SettingsPageScaffold(title: "\(firstName)'s Alerts", intro: "What Trainy tells you about \(firstName)'s trains.") {
            Button {
                store.setAlertLevel(nil, for: friendID)
            } label: {
                LevelCard(
                    symbol: "arrow.uturn.backward",
                    title: "Use My Default",
                    detail: "Same as your other friends: \(store.friendAlertDefault.title).",
                    selected: own == nil
                )
            }
            .buttonStyle(.plain)

            FriendLevelPicker(
                selected: own,
                isPro: store.isProMember,
                onPro: { showPro = true }
            ) { level in
                store.setAlertLevel(level, for: friendID)
                if level != .none { PushCenter.shared.askPermission() }
            }
        }
        .fullScreenCoverOnPhone(isPresented: $showPro) { TrainyProView() }
    }
}

// MARK: - Building blocks

/// The four friend alert levels as radio cards.
struct FriendLevelPicker: View {
    let selected: FriendAlertLevel?
    let isPro: Bool
    let onPro: () -> Void
    let onSelect: (FriendAlertLevel) -> Void

    var body: some View {
        ForEach(FriendAlertLevel.allCases, id: \.self) { level in
            let locked = level.needsPro && !isPro
            Button {
                if locked { onPro() } else { withAnimation(.snappy) { onSelect(level) } }
            } label: {
                LevelCard(symbol: level.symbol, title: level.title, detail: level.detail, selected: selected == level, pro: level.needsPro, locked: locked)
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
    var pro = false
    var locked = false

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(selected ? Color.onYellow : Color.primary)
                .frame(width: 36, height: 36)
                .background(selected ? Color.trainYellow : Color.white.opacity(0.1), in: Circle())
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(title).font(.headline)
                    if pro { ProTag() }
                }
                Text(detail).font(.subheadline).foregroundStyle(Color.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            Image(systemName: locked ? "lock.fill" : selected ? "checkmark.circle.fill" : "circle")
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

/// A card with a symbol, a switch and what the switch does. When locked the
/// switch is replaced by a Pro button.
struct AlertToggleCard: View {
    let symbol: String
    let title: String
    let detail: String
    @Binding var isOn: Bool
    var locked = false
    var onLocked: () -> Void = {}

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Color.onYellow)
                .frame(width: 36, height: 36)
                .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(title).font(.headline)
                    if locked { ProTag() }
                }
                Text(detail).font(.subheadline).foregroundStyle(Color.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            if locked {
                Button(action: onLocked) {
                    Image(systemName: "lock.fill").font(.subheadline.weight(.semibold))
                        .frame(width: 44, height: 32)
                }
                .buttonStyle(.glass)
                .accessibilityLabel("\(title) comes with Trainy Pro")
            } else {
                Toggle(title, isOn: $isOn).labelsHidden().tint(Color.green)
            }
        }
        .padding(14)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

/// The small purple PRO label.
struct ProTag: View {
    var body: some View {
        Text("PRO")
            .font(.system(size: 10, weight: .heavy))
            .tracking(0.5)
            .foregroundStyle(Color.white)
            .padding(.horizontal, 6)
            .padding(.vertical, 3)
            .background(Color.proPurple, in: RoundedRectangle(cornerRadius: 5, style: .continuous))
    }
}

/// "Get Trainy Pro" strip at the top of a page.
struct ProBanner: View {
    let text: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                ProTag()
                Text(text).font(.subheadline).multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
            }
            .padding(14)
            .background(Color.proPurple.opacity(0.18), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Color.proPurple.opacity(0.4), lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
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
