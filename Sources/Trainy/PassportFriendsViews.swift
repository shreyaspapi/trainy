import SwiftUI
import TrainyCore

/// "Friends this year" on the Passport tab: everyone ranked by distance,
/// you among them. Tapping a friend opens their Passport.
struct PassportLeaderboardCard: View {
    @Environment(AppStore.self) private var store
    let rows: [LeaderboardEntry]
    let openFriend: (FriendTrip) -> Void
    let openSharing: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text("Friends this year").font(.title3.weight(.semibold))
                Spacer()
                Text("By distance").font(.subheadline).foregroundStyle(Color.secondary)
            }
            .padding(.bottom, 6)
            ForEach(rows) { row in
                if row.isMe {
                    line(row).background(Self.me.opacity(0.16), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                } else if let friend = friend(row) {
                    Button { openFriend(friend) } label: { line(row) }
                        .buttonStyle(.plain)
                        .accessibilityHint("Opens \(row.name)'s Passport")
                } else {
                    line(row)
                }
            }
            HStack {
                Text("Tap a friend to open their Passport").font(.footnote).foregroundStyle(Color.secondary)
                Spacer(minLength: 8)
                Button(action: openSharing) {
                    HStack(spacing: 3) {
                        Text("Sharing")
                        Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                    }
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.secondary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Passport Sharing")
            }
            .padding(.top, 8)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.white.opacity(0.06), lineWidth: 1))
    }

    /// The avatar colour used for you everywhere.
    static let me = Color(hex: 0xE2B340)

    private func friend(_ row: LeaderboardEntry) -> FriendTrip? {
        store.friendsWithCodes.first { $0.shareCode == row.id }
    }

    private func color(_ row: LeaderboardEntry) -> Color {
        if row.isMe { return Self.me }
        return friend(row).map { Color(hex: $0.colorHex) } ?? Color.gray
    }

    private func initials(_ row: LeaderboardEntry) -> String {
        row.isMe ? store.initials : (friend(row)?.initials ?? Format.initials(row.name))
    }

    private func line(_ row: LeaderboardEntry) -> some View {
        let tint = color(row)
        return HStack(spacing: 12) {
            Text("\(row.rank)")
                .font(.headline.monospacedDigit())
                .foregroundStyle(row.rank == 1 ? Color.trainYellow : Color.secondary)
                .frame(width: 16)
            Avatar(initials: initials(row), color: tint, size: 36)
            VStack(alignment: .leading, spacing: 7) {
                Text(row.name).font(.headline).lineLimit(1)
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.white.opacity(0.1))
                        Capsule().fill(tint).frame(width: max(6, geo.size.width * row.share))
                    }
                }
                .frame(height: 5)
            }
            Spacer(minLength: 10)
            VStack(alignment: .trailing, spacing: 1) {
                Text(Format.km(Int(row.distanceKm.rounded()))).font(.headline.monospacedDigit()).lineLimit(1)
                Text(row.tripsText).font(.footnote).foregroundStyle(Color.secondary)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(row.rank). \(row.name), \(Format.km(Int(row.distanceKm.rounded()))), \(row.tripsText)")
    }
}

/// Passport Sharing: who can open your Passport, and what friends see of it.
struct PassportSharingView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let sharing = store.passportSharing
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Choose who can open your Passport.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)

                    Button { set(\.audience, .friends) } label: {
                        LevelCard(symbol: "person.2.fill", title: String(localized: "Friends"), detail: String(localized: "Everyone who follows you with your code"), selected: sharing.audience == .friends)
                    }
                    .buttonStyle(.plain)
                    Button { set(\.audience, .onlyMe) } label: {
                        LevelCard(symbol: "lock.fill", title: String(localized: "Only me"), detail: String(localized: "Your Passport stays private"), selected: sharing.audience == .onlyMe)
                    }
                    .buttonStyle(.plain)

                    SectionLabel(text: String(localized: "What friends see")).padding(.top, 8)
                    Card(padding: 0, spacing: 0) {
                        toggle(String(localized: "Stats and map"), symbol: "chart.bar.fill", \.stats)
                        Divider().padding(.leading, 56)
                        toggle(String(localized: "Past trips"), symbol: "clock.arrow.circlepath", \.pastTrips)
                        Divider().padding(.leading, 56)
                        toggle(String(localized: "Delays"), symbol: "hourglass", \.delays)
                        if ServerFeatures.leaderboardOptOut {
                            Divider().padding(.leading, 56)
                            toggle(String(localized: "Friends leaderboard"), symbol: "list.number", \.leaderboard, needsStats: true)
                        }
                    }
                    .disabled(sharing.audience == .onlyMe)
                    .opacity(sharing.audience == .onlyMe ? 0.45 : 1)

                    SettingsFootnote(String(localized: "Friends see the month of each trip, never the exact date. PNR, coach and seat numbers are never shared."))
                    if sharing.audience == .friends && !sharing.isShared {
                        SettingsFootnote(String(localized: "With Stats and map and Past trips both off, friends see nothing of your Passport."))
                    }
                    if store.myShare == nil {
                        SettingsFootnote(String(localized: "Friends can open your Passport once you share your trains with them from the Friends tab."))
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
            .scrollIndicators(.hidden)
            .navigationTitle("Passport Sharing")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .formSheetOnPad()
        .sensoryFeedback(.selection, trigger: sharing)
    }

    private func set<Value>(_ path: WritableKeyPath<PassportSharing, Value>, _ value: Value) {
        var copy = store.passportSharing
        copy[keyPath: path] = value
        withAnimation(.snappy) { store.passportSharing = copy }
    }

    private func toggle(_ title: String, symbol: String, _ path: WritableKeyPath<PassportSharing, Bool>, needsStats: Bool = false) -> some View {
        let blocked = needsStats && !store.passportSharing.stats
        return HStack(spacing: 14) {
            Image(systemName: symbol)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(Color.onYellow)
                .frame(width: 30, height: 30)
                .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            Toggle(title, isOn: Binding(
                get: { store.passportSharing[keyPath: path] && !blocked },
                set: { set(path, $0) }
            ))
            .tint(Color.green)
            .disabled(blocked)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }
}
