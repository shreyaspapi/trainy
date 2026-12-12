import MapKit
import SwiftUI
import TrainyCore

struct FriendsView: View {
    @Environment(AppStore.self) private var store
    @State private var showAdd = false
    @State private var showProfile = false
    @State private var showShare = false
    @State private var showManage = false
    @State private var showSettings = false
    @State private var manageID: ManagedFriend?
    @State private var passportFriend: FriendTrip?
    /// "Add a Friend" was chosen inside the share sheet: open Add Friend once
    /// that sheet has gone, not while it is still sliding away.
    @State private var addAfterShare = false
    /// The friend the map is zoomed to; tapping the same row again zooms back
    /// out. Owned by `RootView`, which also draws the map.
    @Binding var focusedID: String?

    private var friends: [FriendTrip] { store.friends }
    private var focused: FriendTrip? { friends.first { $0.id == focusedID } }
    /// Friends whose Passport can be opened: followed with a code.
    private var withPassports: [FriendTrip] { friends.filter { $0.shareCode != nil } }

    struct ManagedFriend: Identifiable { let id: String }

    var body: some View {
        PanelScaffold {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 10) {
                    Text("Friends").font(.largeTitle.bold())
                    Spacer()
                    GlassIconButton(systemImage: "square.and.arrow.up", label: "Share my trains") { showShare = true }
                    moreMenu
                }
                .padding(.bottom, 4)

                chips

                if !friends.isEmpty || store.refreshFailed { StaleBanner() } else if store.isOffline { OfflineBanner { Task { await store.refresh() } } }

                if friends.isEmpty {
                    EmptyState(
                        systemImage: "person.2.fill",
                        title: "No one is travelling yet",
                        message: "Tap Add Friend and enter the code a friend sent you, or share your own trains with the button at the top.",
                        actionTitle: "Add Friend"
                    ) { showAdd = true }
                } else if let focused, focused.route.isEmpty {
                    idleCard(focused)
                } else {
                    if !friends.contains(where: \.travelling) { nobodyTravelling }
                    section("Travelling now", friends.filter(\.travelling))
                    // Friends with nothing coming up stay in the chips above.
                    section("Upcoming", friends.filter { !$0.travelling && !$0.route.isEmpty })
                }
            }
        }
        .sensoryFeedback(.selection, trigger: focusedID)
        .sheet(isPresented: $showAdd) { AddFriendView() }
        .sheet(isPresented: $showProfile) { ProfileView() }
        .sheet(isPresented: $showManage) { ManageFriendsView() }
        .sheet(isPresented: $showSettings) { SettingsView() }
        .sheet(item: $manageID) { item in
            NavigationStack {
                ManageFriendView(friendID: item.id)
                    .toolbar {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button { manageID = nil } label: { Image(systemName: "xmark") }
                                .accessibilityLabel("Close")
                        }
                    }
            }
            .presentationDetents([.large])
            .formSheetOnPad()
        }
        .fullScreenCover(item: $passportFriend) { friend in
            FriendPassportView(code: friend.shareCode ?? friend.id, name: friend.name, initials: friend.initials, color: Color(hex: friend.colorHex))
        }
        .sheet(isPresented: $showShare, onDismiss: {
            if addAfterShare {
                addAfterShare = false
                showAdd = true
            }
        }) {
            ShareChooserView { addAfterShare = true }
                .formSheetOnPad()
        }
    }

    /// ⋯ at the top: profile, friends and Settings.
    private var moreMenu: some View {
        Menu {
            // Your name at the top, as in the design.
            Section(store.userName.trimmingCharacters(in: .whitespaces)) {
                Button { showProfile = true } label: { Label("Edit Profile", systemImage: "person.crop.circle") }
            }
            Button { showManage = true } label: { Label("Manage Friends", systemImage: "person.2") }
            Button { showSettings = true } label: { Label("Settings", systemImage: "gearshape") }
        } label: {
            CircleIcon(systemImage: "ellipsis")
        }
        .accessibilityLabel("More")
    }

    /// A focused friend with nothing coming up.
    private func idleCard(_ friend: FriendTrip) -> some View {
        Card {
            Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 56)
                .frame(maxWidth: .infinity)
            Text("\(friend.firstName) Has No Upcoming Trains")
                .font(.title3.bold())
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
            Text("Their next train shows up here as soon as they add it.")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
            if friend.shareCode != nil {
                Button { passportFriend = friend } label: {
                    Label("Explore \(friend.firstName)'s Passport", systemImage: "book.closed.fill")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.glassProminent)
                .padding(.top, 4)
            }
            if friend.isReal {
                Button { manageID = ManagedFriend(id: friend.id) } label: {
                    Text("Manage \(friend.firstName)").font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity)
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.secondary)
                .padding(.top, 4)
            }
        }
        .padding(.top, 8)
    }

    /// Everyone is at home: say so, and offer their Passports instead.
    private var nobodyTravelling: some View {
        Card {
            Text("No One Is Travelling").font(.title3.bold())
            Text("Tap Add Friend to follow someone's train.")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
            if !withPassports.isEmpty {
                Text("Or explore your friends' latest Passports.").font(.subheadline).foregroundStyle(Color.secondary)
                ScrollView(.horizontal) {
                    HStack(spacing: 14) {
                        ForEach(withPassports) { friend in
                            Button { passportFriend = friend } label: {
                                VStack(spacing: 4) {
                                    Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 48)
                                    Text(friend.firstName).font(.caption).lineLimit(1)
                                }
                                .frame(width: 64)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("\(friend.firstName)'s Passport")
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
        }
        .padding(.top, 8)
    }

    /// Everyone, one chip per friend, and Add Friend. A friend chip zooms the
    /// map to their train, like tapping their row.
    private var chips: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                chip(selected: focused == nil) {
                    Text("Everyone").font(.subheadline.weight(.semibold))
                } action: {
                    focusedID = nil
                }
                ForEach(friends) { friend in
                    chip(selected: focused?.id == friend.id) {
                        HStack(spacing: 6) {
                            Avatar(initials: String(friend.initials.prefix(1)), color: Color(hex: friend.colorHex), size: 24)
                            Text(friend.name.split(separator: " ").first.map(String.init) ?? friend.name)
                                .font(.subheadline.weight(focused?.id == friend.id ? .semibold : .regular))
                        }
                    } action: {
                        focusedID = focused?.id == friend.id ? nil : friend.id
                    }
                }
                chip(selected: false) {
                    HStack(spacing: 6) {
                        Image(systemName: "plus")
                            .font(.caption.weight(.bold))
                            .frame(width: 24, height: 24)
                            .background(Color.white.opacity(0.2), in: Circle())
                        Text("Add Friend").font(.subheadline)
                    }
                } action: {
                    showAdd = true
                }
            }
            .padding(.vertical, 2)
        }
        .scrollIndicators(.hidden)
        .padding(.bottom, 6)
    }

    private func chip<Label: View>(selected: Bool, @ViewBuilder label: () -> Label, action: @escaping () -> Void) -> some View {
        Button {
            withAnimation(.snappy) { action() }
        } label: {
            label()
                .foregroundStyle(selected ? Color.primary : Color.secondary)
                .padding(.leading, 10)
                .padding(.trailing, 14)
                .frame(height: 38)
                .background(selected ? Color.white.opacity(0.14) : Color.clear, in: Capsule())
                .overlay(Capsule().stroke(Color.white.opacity(selected ? 0.18 : 0), lineWidth: 1))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder private func section(_ title: String, _ list: [FriendTrip]) -> some View {
        if !list.isEmpty {
            SectionLabel(text: title).padding(.top, 8)
            ForEach(list) { friend in
                Button {
                    withAnimation(.snappy) { focusedID = focused?.id == friend.id ? nil : friend.id }
                } label: {
                    FriendRow(friend: friend, selected: focused?.id == friend.id)
                }
                .buttonStyle(.plain)
                .contextMenu {
                    if friend.shareCode != nil {
                        Button { passportFriend = friend } label: {
                            Label("\(friend.firstName)'s Passport", systemImage: "book.closed")
                        }
                    }
                    if friend.isReal {
                        Button { manageID = ManagedFriend(id: friend.id) } label: {
                            Label("Manage \(friend.firstName)", systemImage: "slider.horizontal.3")
                        }
                    }
                    Button(role: .destructive) {
                        if focusedID == friend.id { focusedID = nil }
                        withAnimation(.snappy) { store.removeFriend(id: friend.id) }
                    } label: {
                        Label("Remove Friend", systemImage: "person.badge.minus")
                    }
                }
                if friend.id != list.last?.id {
                    Divider().padding(.leading, 76)
                }
            }
        }
    }
}

struct FriendRow: View {
    let friend: FriendTrip
    var selected = false

    private var accent: Color { friend.kind == .warn || friend.kind == .bad ? Color.orange : Color.green }

    var body: some View {
        HStack(spacing: 14) {
            Avatar(initials: friend.initials, color: Color(hex: friend.colorHex), size: 48, ring: selected)
                .frame(width: 62)
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(friend.name).font(.headline).lineLimit(1)
                    Spacer()
                    Text(friend.status).font(.subheadline.weight(.semibold)).foregroundStyle(friend.kind.color).lineLimit(1)
                }
                HStack(spacing: 5) {
                    Image(systemName: "tram.fill").font(.caption).foregroundStyle(Color.secondary)
                    Text(friend.train).font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1).minimumScaleFactor(0.8)
                }
                if !friend.route.isEmpty {
                    HStack(spacing: 14) {
                        EndpointLabel(departing: true, code: friend.fromCode, time: friend.dep, color: accent)
                        EndpointLabel(departing: false, code: friend.toCode, time: friend.arr, color: accent)
                    }
                }
                if friend.moreTrips > 0 || friend.addedByMe {
                    Text([
                        friend.moreTrips > 0 ? (friend.moreTrips == 1 ? "1 more train coming up" : "\(friend.moreTrips) more trains coming up") : nil,
                        friend.addedByMe ? "Added by you" : nil,
                    ].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(Color.secondary)
                }
            }
        }
        .padding(.vertical, 12)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint(selected ? "Shows all friends on the map" : "Shows this friend's train on the map")
    }
}

/// Follow a friend by typing the 6-character code they shared, or add a
/// train yourself for a friend who doesn't share theirs.
struct AddFriendView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var message: String?
    @State private var working = false
    @State private var showFriendTrain = false
    @FocusState private var focused: Bool

    private var cleaned: String { code.trimmingCharacters(in: .whitespaces).uppercased() }

    var body: some View {
        SheetScaffold(title: "Add Friend") {
            // Free, so family can follow each other without buying Pro.
            if store.isSignedIn { addCards } else { signInCard }
        }
        .sheet(isPresented: $showFriendTrain) { AddTrainView(forFriend: true) }
        .task {
            // Asking for the keyboard while the sheet is still sliding up is
            // ignored, so wait until it has settled.
            try? await Task.sleep(for: .milliseconds(450))
            if store.isSignedIn { focused = true }
        }
    }

    /// Friends are tied to an account, so adding one needs Sign in with Apple.
    private var signInCard: some View {
        Card {
            Label("Sign in to add friends", systemImage: "person.crop.circle.badge.checkmark")
                .font(.headline)
            Text("Friends you follow are kept with your Apple account, so they come back on a new phone. Trainy only gets your name.")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
            AppleSignInButton { focused = true }
                .padding(.top, 4)
        }
    }

    @ViewBuilder private var addCards: some View {
            Card {
                Text("Enter a share code").font(.headline)
                Text("Your friend taps Share on their Friends tab and sends you a 6-character code. You'll see all their trains, including ones they add later.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                TextField("ABC123", text: $code)
                    .font(.system(size: 30, weight: .bold, design: .monospaced))
                    .multilineTextAlignment(.center)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .focused($focused)
                    .submitLabel(.done)
                    .onSubmit { Task { await add() } }
                    .padding(.vertical, 10)
                    .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .onChange(of: code) { _, value in
                        if value.count > 6 { code = String(value.prefix(6)) }
                        message = nil
                    }
                Button {
                    Task { await add() }
                } label: {
                    HStack {
                        if working { ProgressView() }
                        Text(working ? "Finding friend…" : "Follow friend").font(.headline)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.glassProminent)
                .disabled(working || cleaned.count != 6)
                if let message {
                    Text(message).font(.footnote).foregroundStyle(Color.orange)
                }
            }

            Card {
                Text("Friend not sharing?").font(.headline)
                Text("Add their train yourself with its PNR or train number. It shows here under their name. Only you see it.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                Button {
                    focused = false
                    showFriendTrain = true
                } label: {
                    Label("Add a Friend's Train", systemImage: "tram.fill")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.glass)
            }

            if !store.canShare {
                Card {
                    Label("You're offline", systemImage: "wifi.exclamationmark").font(.headline)
                    Text("Share codes can be checked once your phone is back online.")
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
            }
    }

    private func add() async {
        guard cleaned.count == 6 else { return }
        working = true
        defer { working = false }
        do {
            _ = try await store.addFriend(code: cleaned)
            dismiss()
        } catch {
            message = AppStore.describe(error)
        }
    }
}

/// "Share My Trains": one code that lets friends follow every train in My
/// Trains, including ones added later. Or follow a friend with their code.
struct ShareChooserView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// Asks for the screen for entering a friend's code; the owner opens it
    /// once this sheet has been dismissed.
    let onEnterCode: () -> Void

    @State private var showingCode = false

    var body: some View {
        VStack(spacing: 16) {
            HStack {
                if showingCode {
                    GlassIconButton(systemImage: "chevron.left", label: "Back") {
                        withAnimation(.snappy) { showingCode = false }
                    }
                }
                Spacer()
                GlassIconButton(systemImage: "xmark", label: "Close") { dismiss() }
            }
            if showingCode {
                ScrollView { MyCodeCard() }
                    .scrollIndicators(.hidden)
            } else {
                intro
            }
        }
        .padding(20)
        .presentationDetents(showingCode ? [.large] : [.medium])
        .presentationCornerRadius(40)
        .animation(.snappy, value: showingCode)
    }

    private var intro: some View {
        VStack(spacing: 14) {
            HStack(spacing: -14) {
                bubble("person.2.fill", Color(hex: 0x5AC8FA))
                bubble("square.and.arrow.up", Color(hex: 0xFF9F0A)).zIndex(1).scaleEffect(1.15)
                bubble("tram.fill", Color(hex: 0x34C759))
            }
            .accessibilityHidden(true)
            Text("Share My Trains").font(.title2.bold())
            Text("Friends enter your code once and see every train in My Trains, including ones you add later.")
                .font(.subheadline)
                .foregroundStyle(Color.secondary)
                .multilineTextAlignment(.center)
            Button {
                withAnimation(.snappy) { showingCode = true }
            } label: {
                Label(store.myShare == nil ? "Get My Code" : "Show My Code", systemImage: "qrcode")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.glassProminent)
            Button {
                onEnterCode()
                dismiss()
            } label: {
                Label("Add a Friend", systemImage: "person.badge.plus")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.glass)
            Spacer(minLength: 0)
        }
    }

    private func bubble(_ symbol: String, _ color: Color) -> some View {
        Image(systemName: symbol)
            .font(.system(size: 24, weight: .semibold))
            .foregroundStyle(Color.white)
            .frame(width: 62, height: 62)
            .background(color.gradient, in: Circle())
            .overlay(Circle().stroke(Color.black.opacity(0.25), lineWidth: 2))
    }
}

/// Your personal share code, the trains it shows, a way to send it, and a
/// way to stop. Used from the Friends tab and from a train's Share sheet.
struct MyCodeCard: View {
    @Environment(AppStore.self) private var store
    @State private var code: String?
    @State private var working = false
    @State private var message: String?
    @State private var confirmStop = false
    /// Typed here and kept until the code is created: binding the field to
    /// the store would make it disappear after the first letter.
    @State private var draftName = ""

    private var shared: [Trip] { store.trips.filter { !$0.hasArrived } }
    private var storedName: String { store.userName.trimmingCharacters(in: .whitespaces) }
    private var name: String { storedName.isEmpty ? draftName.trimmingCharacters(in: .whitespaces) : storedName }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("My Code").font(.largeTitle.bold())

            if let code = code ?? store.myShare?.code {
                Text(code)
                    .font(.system(size: 40, weight: .bold, design: .monospaced))
                    .kerning(6)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                    .background(Color.cardFill, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .textSelection(.enabled)
                    .accessibilityLabel("Your share code \(code.map(String.init).joined(separator: " "))")
                ShareLink(item: "Follow my trains on Trainy: open Friends, tap Add Friend and enter \(code).") {
                    Label("Send to a Friend", systemImage: "paperplane.fill")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                .buttonStyle(.glassProminent)
            } else if !store.isSignedIn {
                // Codes belong to an account, like friends, so they stay linked both ways.
                Text("Sign in with Apple to get your code. Friends who enter it see every train in My Trains, and you see theirs. Your PNR and seat stay private.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                AppleSignInButton()
            } else {
                Text("Friends who enter your code see every train in My Trains, including ones you add later. Your PNR and seat stay private.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
                if storedName.isEmpty || !draftName.isEmpty {
                    TextField("Your first name", text: $draftName)
                        .textContentType(.givenName)
                        .submitLabel(.done)
                        .onSubmit { Task { await create() } }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(Color.white.opacity(0.1), in: Capsule())
                }
                Button {
                    Task { await create() }
                } label: {
                    HStack {
                        if working { ProgressView() }
                        Text(working ? "Creating code…" : "Create My Code").font(.headline)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                }
                .buttonStyle(.glassProminent)
                .disabled(working || name.isEmpty || !store.canShare)
            }

            if !store.canShare {
                InlineMessage(text: "Sharing needs an internet connection. Try again once you're back online.")
            }
            if let message {
                Text(message).font(.footnote).foregroundStyle(Color.orange)
            }

            SectionLabel(text: shared.isEmpty ? "No trains to show yet" : "Friends see \(shared.count == 1 ? "1 train" : "\(shared.count) trains")")
                .padding(.top, 6)
            if shared.isEmpty {
                Text("Add a train to My Trains and it shows up for your friends.")
                    .font(.subheadline)
                    .foregroundStyle(Color.secondary)
            }
            ForEach(shared) { trip in
                HStack(spacing: 12) {
                    Image(systemName: "tram.fill").foregroundStyle(Color.secondary)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("\(trip.fromCity) to \(trip.toCity)").font(.headline).lineLimit(1)
                        Text("\(trip.number) \(trip.name) · \(trip.date)").font(.subheadline).foregroundStyle(Color.secondary).lineLimit(1)
                    }
                    Spacer()
                }
                .padding(.vertical, 6)
            }

            if store.myShare != nil {
                Button(role: .destructive) { confirmStop = true } label: {
                    Text("Stop Sharing").font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity)
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.red)
                .padding(.top, 10)
                .confirmationDialog("Stop sharing your trains?", isPresented: $confirmStop, titleVisibility: .visible) {
                    Button("Stop Sharing", role: .destructive) { Task { await stop() } }
                } message: {
                    Text("Friends with your code will no longer see your trains. Sharing again gives you a new code.")
                }
            }
        }
        .task { if store.myShare != nil { await store.syncShare() } }
    }

    private func create() async {
        guard !working, !name.isEmpty, store.canShare else { return }
        working = true
        message = nil
        defer { working = false }
        if storedName.isEmpty { store.userName = name }
        do {
            code = try await store.myShareCode()
        } catch {
            message = AppStore.describe(error)
        }
    }

    private func stop() async {
        do {
            try await store.stopSharing()
            code = nil
        } catch {
            message = AppStore.describe(error)
        }
    }
}
