import SwiftUI
import TrainyCore

extension FriendTrip {
    var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
    /// Real friends: followed with a code, or trains added for them. Not samples.
    var isReal: Bool { shareCode != nil || addedByMe }
}

/// Friends › ⋯ › Manage Friends: everyone followed, what each one sees of
/// this phone, and a way into each friend's settings.
struct ManageFriendsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var showAdd = false
    @State private var showSharing = false

    private var friends: [FriendTrip] { store.friends.filter(\.isReal) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Choose who sees your trains, set alerts for each friend and open their Passport.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    if friends.isEmpty {
                        EmptyState(
                            systemImage: "person.2.fill",
                            title: String(localized: "No friends yet"),
                            message: String(localized: "Friends you follow show up here, with what they can see of your trains.")
                        )
                    } else {
                        VStack(spacing: 0) {
                            ForEach(friends) { friend in
                                NavigationLink { ManageFriendView(friendID: friend.id) } label: {
                                    HStack(spacing: 12) {
                                        Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 44)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(friend.name).font(.headline).lineLimit(1)
                                            Text(subtitle(friend)).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                                        }
                                        Spacer(minLength: 8)
                                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary)
                                    }
                                    .padding(.vertical, 10)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                if friend.id != friends.last?.id { Divider().padding(.leading, 56) }
                            }
                        }
                    }
                    SettingsSection(title: String(localized: "Your Passport")) {
                        Button { showSharing = true } label: {
                            SettingsRowLabel(symbol: "book.closed", title: String(localized: "Passport Sharing"), value: store.passportSharing.summary)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.top, 10)
                    SettingsFootnote(String(localized: "Friends see your trains once they add your code. You can hide your trains and Passport from anyone."))
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
            .scrollIndicators(.hidden)
            .navigationTitle("Trainy Friends")
            .navigationBarTitleDisplayMode(.large)
            .toolbarRole(.editor)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Add Friend") { showAdd = true }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: { Image(systemName: "xmark") }
                        .accessibilityLabel("Close")
                }
            }
        }
        .sheet(isPresented: $showAdd) { AddFriendView() }
        .sheet(isPresented: $showSharing) { PassportSharingView() }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .formSheetOnPad()
    }

    private func subtitle(_ friend: FriendTrip) -> String {
        guard let code = friend.shareCode else {
            let count = 1 + friend.moreTrips
            return count == 1 ? String(localized: "Added by you · 1 train") : String(localized: "Added by you · \(count) trains")
        }
        if store.hiddenFriends.contains(code) { return String(localized: "Shares with you · Your trains are hidden") }
        return store.sharesBothWays(code) ? String(localized: "Sharing both ways") : String(localized: "Shares with you · Can't see yours")
    }
}

/// One friend: what they see of this phone, their alerts, their Passport,
/// and removing them.
struct ManageFriendView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let friendID: String

    @State private var working = false
    @State private var message: String?
    @State private var confirmRemove = false
    @State private var showPassport = false

    private var friend: FriendTrip? { store.friends.first { $0.id == friendID } }

    var body: some View {
        Group {
            if let friend {
                content(friend)
            } else {
                EmptyState(systemImage: "person.fill.questionmark", title: String(localized: "Friend removed"), message: String(localized: "This friend is no longer on your list."))
            }
        }
        .fullScreenCover(isPresented: $showPassport) {
            if let friend, let code = friend.shareCode {
                FriendPassportView(code: code, name: friend.name, initials: friend.initials, color: Color(hex: friend.colorHex))
            }
        }
    }

    private func content(_ friend: FriendTrip) -> some View {
        SettingsPageScaffold(title: String(localized: "Manage Friend")) {
            VStack(spacing: 6) {
                Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 72)
                Text(friend.name).font(.title2.bold()).multilineTextAlignment(.center)
                Text(friend.shareCode == nil ? String(localized: "Trains you added for them") : String(localized: "Sharing their trains with you"))
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
            }
            .frame(maxWidth: .infinity)
            .padding(.bottom, 6)

            if let code = friend.shareCode {
                let hidden = store.hiddenFriends.contains(code)
                SectionLabel(text: String(localized: "Your Trains"))
                Button { Task { await setHidden(true, code) } } label: {
                    LevelCard(symbol: "eye.slash.fill", title: String(localized: "None"), detail: String(localized: "\(friend.firstName) can't see your trains or Passport"), selected: hidden)
                }
                .buttonStyle(.plain)
                .disabled(working)
                Button { Task { await setHidden(false, code) } } label: {
                    LevelCard(
                        symbol: "tram.fill",
                        title: store.passportSharing.isShared ? String(localized: "Trains and Passport") : String(localized: "Trains"),
                        detail: store.passportSharing.isShared
                            ? String(localized: "\(friend.firstName) sees your trains and your Passport")
                            : String(localized: "\(friend.firstName) sees your trains. Your Passport is set to Only me."),
                        selected: !hidden
                    )
                }
                .buttonStyle(.plain)
                .disabled(working)
                if working { ProgressView().frame(maxWidth: .infinity) }
                if let message { Text(message).font(.footnote).foregroundStyle(Color.orange) }
                if hidden {
                    SettingsFootnote(String(localized: "Older versions of Trainy, and anyone who only follows without a code of their own, can still see your trains (never your Passport). To stop everyone, use Stop Sharing and send a new code to the friends you want."))
                } else if store.sharesBothWays(code) {
                    SettingsFootnote(String(localized: "New trains you add show up for \(friend.firstName) too."))
                } else {
                    SettingsFootnote(String(localized: "\(friend.firstName) hasn't added your code, so they can't see your trains yet."))
                }
            }

            SettingsSection(title: String(localized: "For \(friend.firstName)")) {
                NavigationLink { FriendAlertLevelView(friendID: friend.id, name: friend.name) } label: {
                    SettingsRowLabel(symbol: "bell", title: String(localized: "Alerts"), value: store.alertLevel(for: friend.id).title)
                }
                .buttonStyle(.plain)
                if friend.shareCode != nil {
                    Button { showPassport = true } label: {
                        SettingsRowLabel(symbol: "book.closed", title: String(localized: "Passport"), value: String(localized: "Open"))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.top, 8)

            Button(role: .destructive) { confirmRemove = true } label: {
                Text("Remove Friend").primaryLabel()
            }
            .buttonStyle(.glass)
            .foregroundStyle(Color.red)
            .padding(.top, 12)
            .confirmationDialog("Remove \(friend.firstName)?", isPresented: $confirmRemove, titleVisibility: .visible) {
                Button("Remove Friend", role: .destructive) {
                    dismiss()
                    withAnimation(.snappy) { store.removeFriend(id: friend.id) }
                }
            } message: {
                Text(friend.shareCode == nil
                     ? String(localized: "The trains you added for them are removed from this phone.")
                     : String(localized: "You stop seeing their trains, and your trains and Passport are hidden from them."))
            }
        }
    }

    private func setHidden(_ hidden: Bool, _ code: String) async {
        guard store.hiddenFriends.contains(code) != hidden else { return }
        working = true
        message = nil
        defer { working = false }
        do {
            try await store.setHidden(hidden, friend: code)
        } catch {
            message = AppStore.describe(error)
        }
    }
}

/// A friend's Passport, as their share shows it: the card for each year,
/// their delays, "You vs Aarav" and their recent trips by month.
struct FriendPassportView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let code: String
    let name: String
    let initials: String
    let color: Color

    @State private var year: Int?

    private static let ink = PassportDetailView.ink
    private static let lilac = Color(hex: 0xB9A6FF)
    private static let page = Color.white.opacity(0.08)

    private var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
    private var passport: SharePassportDTO? { store.friendPassport(code: code) }

    var body: some View {
        VStack(spacing: 0) {
            topBar
            if let passport, let period = passport.period(year) ?? passport.period(nil) {
                content(passport, period)
            } else if let passport, !passport.recent.isEmpty {
                // Their stats are private (Passport Sharing), their trips aren't.
                ScrollView {
                    VStack(alignment: .leading, spacing: 22) {
                        Text("\(firstName) keeps their stats private.")
                            .font(.subheadline)
                            .foregroundStyle(Color.secondary)
                        recent(passport.recent)
                    }
                    .padding(16)
                    .padding(.bottom, 24)
                    .frame(maxWidth: 640, alignment: .leading)
                    .frame(maxWidth: .infinity)
                }
                .safeAreaInset(edge: .bottom) { closeBar(compare: nil) }
            } else {
                Spacer()
                EmptyState(
                    systemImage: "book.closed",
                    title: String(localized: "No Passport yet"),
                    message: String(localized: "\(firstName)'s Passport shows here once they update Trainy and finish a journey.")
                )
                Spacer()
                closeBar(compare: nil)
            }
        }
        .background(Self.ink.ignoresSafeArea())
        .foregroundStyle(Color.white)
        .preferredColorScheme(.dark)
    }

    private var topBar: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Avatar(initials: initials, color: color, size: 36)
                Text("\(firstName)'s Passport").font(.headline)
                Spacer()
            }
            if let passport, !passport.years.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 6) {
                        chip(String(localized: "All-Time"), selected: year == nil) { year = nil }
                        ForEach(passport.years, id: \.self) { value in
                            chip(String(value), selected: year == value) { year = value }
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 14)
    }

    private func content(_ passport: SharePassportDTO, _ period: PassportPeriodDTO) -> some View {
        let mine = store.myPassport.period(period.year) ?? Passport.period([], key: period.key)
        return ScrollViewReader { reader in
            ScrollView {
                VStack(spacing: 0) {
                    PassportBooklet(
                        stats: Passport.stats(period, recent: passport.recent),
                        insights: Passport.insights(period, stationCodes: passport.stationCodes),
                        period: period.year.map(String.init) ?? "All-Time",
                        name: name,
                        firstTrip: passport.firstTrip,
                        flatBottom: true
                    )
                    VStack(alignment: .leading, spacing: 22) {
                        // Left out when they don't share their delays.
                        if period.knownDelays > 0 { delays(period) }
                        comparison(mine: mine, theirs: period).id("compare")
                        recent(passport.recent.filter { period.year == nil || $0.month.hasPrefix("\(period.year!)-") })
                    }
                    .padding(16)
                    .padding(.bottom, 24)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxWidth: 640)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
            .background(Self.ink.ignoresSafeArea(edges: .bottom))
            .safeAreaInset(edge: .bottom) {
                closeBar { withAnimation(.snappy) { reader.scrollTo("compare", anchor: .top) } }
            }
        }
    }

    // MARK: Sections

    /// The red delays card, as on your own Passport tab.
    private func delays(_ period: PassportPeriodDTO) -> some View {
        let stats = Passport.stats(period, recent: [])
        return VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                Text(stats.delayHours).font(.system(size: 60, weight: .bold))
                Text(Passport.delayLabel(stats)).font(.title3.weight(.semibold))
                Text(stats.delayNote).font(.subheadline).opacity(0.72)
            }
            Text("Arrived on time: \(Int((Double(period.knownDelays - period.delayedTrips) / Double(period.knownDelays) * 100).rounded()))%")
                .font(.subheadline.weight(.semibold))
                .opacity(0.85)
        }
        .foregroundStyle(Color.white)
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(colors: [Color(hex: 0xB01519), Color(hex: 0x7A0E12), Color(hex: 0x4A0A0D)], startPoint: .topLeading, endPoint: .bottomTrailing),
            in: RoundedRectangle(cornerRadius: 22, style: .continuous)
        )
    }

    private func comparison(mine: PassportPeriodDTO, theirs: PassportPeriodDTO) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            heading(String(localized: "You vs \(firstName)"))
            if let headline = PassportComparison.headline(mine: mine, theirs: theirs, name: firstName) {
                Text(headline).font(.title3.bold())
            }
            ForEach(PassportComparison.rows(mine: mine, theirs: theirs).filter { $0.label != tr("Lost to delays") || theirs.knownDelays > 0 }, id: \.label) { row in
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(row.mine).font(.subheadline.weight(.semibold))
                        Spacer()
                        Text(row.label).font(.footnote).foregroundStyle(Color.secondary)
                        Spacer()
                        Text(row.theirs).font(.subheadline.weight(.semibold))
                    }
                    GeometryReader { geo in
                        HStack(spacing: 2) {
                            Capsule().fill(Color(hex: 0x7B5CFF)).frame(width: max(4, (geo.size.width - 2) * row.myShare))
                            Capsule().fill(color)
                        }
                    }
                    .frame(height: 8)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(row.label): you \(row.mine), \(firstName) \(row.theirs)")
            }
            HStack(spacing: 14) {
                legend(Color(hex: 0x7B5CFF), String(localized: "You"))
                legend(color, firstName)
            }
            .font(.footnote)
            .foregroundStyle(Color.secondary)
        }
    }

    @ViewBuilder private func recent(_ trips: [PassportRecentDTO]) -> some View {
        if !trips.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                heading(String(localized: "Recent Trips"))
                let months = trips.reduce(into: [String]()) { if $0.last != $1.month { $0.append($1.month) } }
                ForEach(months, id: \.self) { month in
                    Text(Self.monthTitle(month)).font(.footnote.weight(.semibold)).foregroundStyle(Color.secondary).padding(.top, 4)
                    ForEach(Array(trips.filter { $0.month == month }.enumerated()), id: \.offset) { _, trip in
                        HStack(spacing: 12) {
                            Image(systemName: "tram.fill")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(Color.onYellow)
                                .frame(width: 32, height: 32)
                                .background(Color.trainYellow, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            VStack(alignment: .leading, spacing: 1) {
                                Text("\(trip.fromCode) to \(trip.toCode)").font(.headline)
                                Text("\(trip.trainNumber) \(trip.trainName)").font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                            }
                            Spacer(minLength: 8)
                            Text(Self.delayText(trip))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(trip.cancelled ? Color.red : (trip.delayMinutes ?? 0) > 15 ? Color.orange : Color.green)
                        }
                        .padding(12)
                        .background(Self.page, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                }
            }
        }
    }

    // MARK: Pieces

    private func closeBar(compare: (() -> Void)?) -> some View {
        HStack(spacing: 10) {
            if let compare {
                Button(action: compare) {
                    Label("Compare with You", systemImage: "person.2.fill")
                        .primaryLabel()
                }
                .buttonStyle(.glassProminent)
            } else {
                Spacer()
            }
            Button { dismiss() } label: {
                Image(systemName: "xmark").font(.headline).frame(width: 36, height: 36)
            }
            .buttonStyle(.glass)
            .accessibilityLabel("Close")
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.title2.bold())
    }

    private func tile(value: String, label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title2.bold()).lineLimit(1).minimumScaleFactor(0.7)
            Text(label).font(.footnote).foregroundStyle(Color.secondary)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Self.page, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private func legend(_ color: Color, _ text: String) -> some View {
        HStack(spacing: 5) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(text)
        }
    }

    private func chip(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            Text(title.uppercased())
                .font(.subheadline.weight(.medium))
                .kerning(0.4)
                .foregroundStyle(selected ? Color.white : Self.lilac)
                .padding(.horizontal, 18)
                .padding(.vertical, 9)
                .background(selected ? Color.white.opacity(0.12) : Color.clear, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    static func delayText(_ trip: PassportRecentDTO) -> String {
        if trip.cancelled { return String(localized: "Cancelled") }
        guard let delay = trip.delayMinutes else { return "–" }
        return delay <= 0 ? String(localized: "On time") : String(localized: "\(Format.span(minutes: delay)) late")
    }

    private static let monthParser: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = IST.zone
        formatter.dateFormat = "yyyy-MM"
        return formatter
    }()

    private static let monthFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_IN")
        formatter.timeZone = IST.zone
        formatter.dateFormat = "MMMM yyyy"
        return formatter
    }()

    /// `2026-11` as "November 2026".
    static func monthTitle(_ month: String) -> String {
        monthParser.date(from: month).map(monthFormatter.string(from:)) ?? month
    }
}
